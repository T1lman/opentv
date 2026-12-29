import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Preferences } from '../../store/preferences.ts';

export type SourceTab = 'link' | 'story' | 'upload';

interface SourceDraft {
  sourceTab: SourceTab;
  videoUrl: string;
  storyTitle: string;
  storyText: string;
}

function readDraft(preferences: Preferences, key: string | undefined): SourceDraft {
  let saved: Partial<SourceDraft> | null = null;
  try {
    if (key) saved = JSON.parse(preferences.get(key) ?? 'null');
  } catch { /* fail-open: Storage can be disabled or contain an invalid draft. */ }
  const tab = saved?.sourceTab;
  return {
    sourceTab: tab === 'story' || tab === 'upload' ? tab : 'link',
    videoUrl: typeof saved?.videoUrl === 'string' ? saved.videoUrl : '',
    storyTitle: typeof saved?.storyTitle === 'string' ? saved.storyTitle : '',
    storyText: typeof saved?.storyText === 'string' ? saved.storyText : '',
  };
}

export const PENDING_SOURCE_SCOPE = 'pending';

// Share the live draft across route mounts, including when storage is unavailable
// or a pending analysis completes after the user has returned to the composer.
const stores = new WeakMap<Preferences, Map<string, StoreApi<SourceDraft>>>();
const editedPendingFields = new WeakMap<StoreApi<SourceDraft>, Set<keyof SourceDraft>>();
const adoptedTargets = new WeakMap<StoreApi<SourceDraft>, StoreApi<SourceDraft>>();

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
  if (scope !== PENDING_SOURCE_SCOPE) {
    const pendingSlot = 'memory.' + PENDING_SOURCE_SCOPE;
    pendingStore = scopes.get(pendingSlot);
    if (pendingStore) {
      scopes.delete(pendingSlot);
      const edited = editedPendingFields.get(pendingStore);
      if (edited && edited.size > 0) {
        const state = pendingStore.getState();
        pendingPatch = {};
        for (const key of edited) {
          pendingPatch[key] = state[key] as never;
        }
      }
    }
  }
  let store = scopes.get(slot);
  if (!store) {
    // Both standalone and hosted preferences reserve homeDraft.* for scoped draft slots.
    const key = scope !== PENDING_SOURCE_SCOPE && persist ? slot : undefined;
    store = createStore<SourceDraft>(() => readDraft(preferences, key));
    scopes.set(slot, store);
    if (scope === PENDING_SOURCE_SCOPE) {
      const rawSetState = store.setState;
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
    }
    store.subscribe(value => {
      if (scope === PENDING_SOURCE_SCOPE) return;
      try { if (key) preferences.set(key, JSON.stringify(value)); }
      catch { /* fail-open: Keep the in-memory draft when storage is full. */ }
    });
  }
  if (pendingStore) adoptedTargets.set(pendingStore, store);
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
  const target = adoptedTargets.get(store) ?? store;
  const current = target.getState();
  switch (submitted.sourceTab) {
    case 'link':
      if (current.videoUrl === submitted.videoUrl) target.setState({ videoUrl: '' });
      break;
    case 'story':
      if (current.storyTitle === submitted.storyTitle && current.storyText === submitted.storyText) {
        target.setState({ storyTitle: '', storyText: '' });
      }
      break;
  }
}
