import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clearSourceDraft,
  PENDING_SOURCE_SCOPE,
  sourceDraftStore,
} from '../web/src/components/remake/source-draft.ts';
import type { Preferences } from '../web/src/store/preferences.ts';

function memoryPrefs(backing = new Map<string, string>()): Preferences {
  return {
    get: (key: string) => backing.get(key) ?? null,
    set: (key: string, value: string) => { backing.set(key, value); },
    remove: (key: string) => { backing.delete(key); },
  } as Preferences;
}

test('story draft entered before account loads is adopted and persisted on sign-in', () => {
  const backing = new Map<string, string>();
  const prefs = memoryPrefs(backing);
  const signedIn = '["user-1","ws-1"]';

  // User opens /remake while accountStatus is still null and enters a story draft.
  const pending = sourceDraftStore(prefs, PENDING_SOURCE_SCOPE, false);
  pending.setState({ sourceTab: 'story', storyTitle: 'Pilot', storyText: 'Opening scene.' });

  // Account resolves to signed-in workspace -> pending draft moves and persists.
  const resolved = sourceDraftStore(prefs, signedIn, true);
  assert.deepEqual(resolved.getState(), {
    sourceTab: 'story',
    videoUrl: '',
    storyTitle: 'Pilot',
    storyText: 'Opening scene.',
  });

  // Simulate app reopen with a fresh Preferences wrapper over the same storage.
  const reopened = sourceDraftStore(memoryPrefs(backing), signedIn, true);
  assert.deepEqual(reopened.getState(), resolved.getState());

  // Another account must never see or inherit the adopted draft.
  const other = sourceDraftStore(prefs, '["user-2","ws-2"]', true);
  assert.equal(other.getState().storyTitle, '');
  assert.equal(other.getState().storyText, '');
});

test('no startup edit preserves existing saved draft and intentional clear persists', () => {
  const backing = new Map<string, string>();
  const signedIn = '["user-1","ws-1"]';
  backing.set('homeDraft.adapt.' + signedIn, JSON.stringify({
    sourceTab: 'story',
    videoUrl: '',
    storyTitle: 'Saved Title',
    storyText: 'Saved Body',
  }));

  const prefs = memoryPrefs(backing);
  // Open during startup without making any edit.
  sourceDraftStore(prefs, PENDING_SOURCE_SCOPE, false);
  const resolved = sourceDraftStore(prefs, signedIn, true);
  assert.equal(resolved.getState().storyTitle, 'Saved Title');
  assert.equal(resolved.getState().storyText, 'Saved Body');

  // Intentional clear during startup overwrites saved draft once resolved.
  const prefs2 = memoryPrefs(backing);
  const pending2 = sourceDraftStore(prefs2, PENDING_SOURCE_SCOPE, false);
  pending2.setState({ sourceTab: 'story', storyTitle: '', storyText: '' });
  const cleared = sourceDraftStore(prefs2, signedIn, true);
  assert.equal(cleared.getState().storyTitle, '');
  assert.equal(cleared.getState().storyText, '');
  assert.equal(sourceDraftStore(memoryPrefs(backing), signedIn, true).getState().storyTitle, '');
});

test('confirmed local scope stays separate and clearSourceDraft keeps in-flight edits', () => {
  const prefs = memoryPrefs();
  const local = sourceDraftStore(prefs, 'local', true);
  local.setState({ sourceTab: 'story', storyTitle: 'Local Draft', storyText: 'Offline' });
  const signedIn = sourceDraftStore(prefs, '["user-1","ws-1"]', true);
  assert.equal(signedIn.getState().storyTitle, '');

  const submitted = { ...local.getState() };
  local.setState({ storyText: 'Edited while in flight' });
  clearSourceDraft(local, submitted);
  assert.equal(local.getState().storyText, 'Edited while in flight');
});
