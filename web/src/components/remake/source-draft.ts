import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Preferences } from '../../store/preferences.ts';

export type SourceTab = 'link' | 'story' | 'upload';

interface SourceDraft {
  sourceTab: SourceTab;
  videoUrl: string;
  storyTitle: string;
  storyText: string;
}

const SOURCE_DRAFT_KEYS = ['sourceTab', 'videoUrl', 'storyTitle', 'storyText'] as const;

function emptyDraft(): SourceDraft {
  return {
    sourceTab: 'link',
    videoUrl: '',
    storyTitle: '',
    storyText: '',
  };
}

function readDraft(preferences: Preferences, key: string | undefined): { draft: SourceDraft; readFailed: boolean } {
  if (!key) return { draft: emptyDraft(), readFailed: false };
  let raw: string | null;
  try {
    raw = preferences.get(key);
  } catch {
    return { draft: emptyDraft(), readFailed: true };
  }
  let saved: Partial<SourceDraft> | null = null;
  try {
    saved = JSON.parse(raw ?? 'null');
  } catch { /* fail-open: Storage can contain an invalid draft. */ }
  const tab = saved?.sourceTab;
  return {
    draft: {
      sourceTab: tab === 'story' || tab === 'upload' ? tab : 'link',
      videoUrl: typeof saved?.videoUrl === 'string' ? saved.videoUrl : '',
      storyTitle: typeof saved?.storyTitle === 'string' ? saved.storyTitle : '',
      storyText: typeof saved?.storyText === 'string' ? saved.storyText : '',
    },
    readFailed: false,
  };
}

export const PENDING_SOURCE_SCOPE = 'pending';

// Share the live draft across route mounts, including when storage is unavailable
// or a pending analysis completes after the user has returned to the composer.
const stores = new WeakMap<Preferences, Map<string, StoreApi<SourceDraft>>>();
const editedPendingFields = new WeakMap<StoreApi<SourceDraft>, Set<keyof SourceDraft>>();
const pendingRawSetState = new WeakMap<StoreApi<SourceDraft>, StoreApi<SourceDraft>['setState']>();
const adoptedMeta = new WeakMap<StoreApi<SourceDraft>, { target: StoreApi<SourceDraft>; restored: Partial<SourceDraft> }>();
const unreadStores = new WeakMap<StoreApi<SourceDraft>, {
  key: string;
  edited: Set<keyof SourceDraft>;
  rawSetState: StoreApi<SourceDraft>['setState'];
}>();

export function snapshotPendingEdits(store: StoreApi<SourceDraft>): ReadonlySet<keyof SourceDraft> | null {
  return pendingRawSetState.has(store) ? new Set(editedPendingFields.get(store) ?? []) : null;
}

export function restorePendingEdits(store: StoreApi<SourceDraft>, snapshot: ReadonlySet<keyof SourceDraft> | null) {
  if (snapshot !== null && pendingRawSetState.has(store) && !adoptedMeta.has(store)) {
    editedPendingFields.set(store, new Set(snapshot));
  }
}

function rehydrateUnreadStore(preferences: Preferences, store: StoreApi<SourceDraft>): boolean {
  const unread = unreadStores.get(store);
  if (!unread) return true;
  const { draft: savedDraft, readFailed } = readDraft(preferences, unread.key);
  if (readFailed) return false;
  unreadStores.delete(store);
  const current = store.getState();
  const merged: SourceDraft = { ...savedDraft };
  for (const k of unread.edited) {
    merged[k] = current[k] as never;
  }
  unread.rawSetState(merged, true);
  try { preferences.set(unread.key, JSON.stringify(merged)); }
  catch { /* fail-open: Keep the in-memory draft when storage is full. */ }
  return true;
}

export function sourceDraftStore(preferences: Preferences, scope: string, persist: boolean) {
  let scopes = stores.get(preferences);
  if (!scopes) {
    scopes = new Map();
    stores.set(preferences, scopes);
  }
  const slot = scope === PENDING_SOURCE_SCOPE
    ? 'memory.' + PENDING_SOURCE_SCOPE
    : persist
      ? 'homeDraft.adapt.' + scope
      : 'memory.' + scope;
  let pendingStore: StoreApi<SourceDraft> | undefined;
  let pendingPatch: Partial<SourceDraft> | undefined;
  let pendingEdited: Set<keyof SourceDraft> | undefined;
  if (scope !== PENDING_SOURCE_SCOPE) {
    const pendingSlot = 'memory.' + PENDING_SOURCE_SCOPE;
    pendingStore = scopes.get(pendingSlot);
    if (pendingStore) {
      scopes.delete(pendingSlot);
      pendingEdited = editedPendingFields.get(pendingStore);
      if (pendingEdited && pendingEdited.size > 0) {
        const state = pendingStore.getState();
        pendingPatch = {};
        for (const key of pendingEdited) {
          pendingPatch[key] = state[key] as never;
        }
      }
    }
  }
  let store = scopes.get(slot);
  if (store) {
    if (unreadStores.has(store)) rehydrateUnreadStore(preferences, store);
  } else {
    // Both standalone and hosted preferences reserve homeDraft.* for scoped draft slots.
    const key = scope !== PENDING_SOURCE_SCOPE && persist ? slot : undefined;
    const { draft, readFailed } = readDraft(preferences, key);
    store = createStore<SourceDraft>(() => draft);
    scopes.set(slot, store);
    if (scope === PENDING_SOURCE_SCOPE) {
      const rawSetState = store.setState;
      pendingRawSetState.set(store, rawSetState);
      store.setState = ((partial, replace) => {
        const patch = typeof partial === 'function' ? partial(store!.getState()) : partial;
        rawSetState(partial, replace as never);
        if (patch && typeof patch === 'object') {
          let edited = editedPendingFields.get(store!);
          if (!edited) {
            edited = new Set();
            editedPendingFields.set(store!, edited);
          }
          for (const k of Object.keys(patch) as (keyof SourceDraft)[]) {
            if (patch[k] !== undefined) edited.add(k);
          }
        }
      }) as typeof store.setState;
    } else if (key && readFailed) {
      const rawSetState = store.setState;
      const unread = { key, edited: new Set<keyof SourceDraft>(), rawSetState };
      unreadStores.set(store, unread);
      store.setState = ((partial, replace) => {
        const patch = typeof partial === 'function' ? partial(store!.getState()) : partial;
        if (unreadStores.has(store!) && patch && typeof patch === 'object') {
          for (const k of Object.keys(patch) as (keyof SourceDraft)[]) {
            if (patch[k] !== undefined) unread.edited.add(k);
          }
        }
        rawSetState(partial, replace as never);
      }) as typeof store.setState;
    }
    store.subscribe(value => {
      if (scope === PENDING_SOURCE_SCOPE) return;
      if (unreadStores.has(store!)) {
        rehydrateUnreadStore(preferences, store!);
        return;
      }
      try { if (key) preferences.set(key, JSON.stringify(value)); }
      catch { /* fail-open: Keep the in-memory draft when storage is full. */ }
    });
  }
  if (pendingStore) {
    const targetState = store.getState();
    const restored: Partial<SourceDraft> = {};
    for (const k of SOURCE_DRAFT_KEYS) {
      if (!pendingEdited?.has(k)) {
        restored[k] = targetState[k] as never;
      }
    }
    adoptedMeta.set(pendingStore, { target: store, restored });
  }
  if (pendingPatch) store.setState(pendingPatch);
  return store;
}

export function adoptPendingSourceDraft(preferences: Preferences, scope: string, persist: boolean) {
  if (scope === PENDING_SOURCE_SCOPE) return;
  const scopes = stores.get(preferences);
  if (!scopes?.has('memory.' + PENDING_SOURCE_SCOPE)) return;
  sourceDraftStore(preferences, scope, persist);
}

// A late success must not discard edits made while the request was in flight.
export function clearSourceDraft(store: StoreApi<SourceDraft>, submitted: SourceDraft) {
  const meta = adoptedMeta.get(store);
  const rawSetState = pendingRawSetState.get(store);
  if (!meta && rawSetState) {
    const current = store.getState();
    const edited = editedPendingFields.get(store);
    switch (submitted.sourceTab) {
      case 'link':
        if (current.videoUrl === submitted.videoUrl) {
          rawSetState({ videoUrl: '' });
          edited?.delete('videoUrl');
        }
        break;
      case 'story':
        if (current.storyTitle === submitted.storyTitle && current.storyText === submitted.storyText) {
          rawSetState({ storyTitle: '', storyText: '' });
          edited?.delete('storyTitle');
          edited?.delete('storyText');
        }
        break;
    }
    return;
  }
  const target = meta?.target ?? store;
  const current = target.getState();
  switch (submitted.sourceTab) {
    case 'link':
      if (current.videoUrl === submitted.videoUrl) target.setState({ videoUrl: '' });
      break;
    case 'story':
      if (current.storyTitle === submitted.storyTitle && current.storyText === submitted.storyText) {
        target.setState({ storyTitle: '', storyText: '' });
      } else if (
        meta &&
        'storyTitle' in meta.restored &&
        submitted.storyTitle === '' &&
        current.storyTitle === meta.restored.storyTitle &&
        current.storyText === submitted.storyText
      ) {
        target.setState({ storyText: '' });
      }
      break;
  }
}
