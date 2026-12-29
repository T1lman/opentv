import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adoptPendingDraft,
  PENDING_DRAFT_SCOPE,
  resolveComposerScope,
} from '../web/src/components/agent/useCanvasDraftField.ts';

test('resolveComposerScope uses pending only while account status is unloaded without owner', () => {
  assert.equal(resolveComposerScope(false, 'local'), PENDING_DRAFT_SCOPE);
  assert.equal(resolveComposerScope(true, 'local'), 'local');
  assert.equal(resolveComposerScope(true, '["user-1","ws-1"]'), '["user-1","ws-1"]');
  assert.equal(resolveComposerScope(false, 'local', '["user-1","ws-1"]'), '["user-1","ws-1"]');
  assert.equal(resolveComposerScope(false, 'local', '["user-1","ws-1"]', 'origin'), 'origin');
});

test('adoptPendingDraft migrates startup draft text, mentions, and attachments once into resolved workspace', () => {
  const suffix = ':proj:canvas:sess';
  const signedIn = '["user-1","ws-1"]';
  const otherAccount = '["user-2","ws-2"]';

  const textFields = adoptPendingDraft({ [PENDING_DRAFT_SCOPE + suffix]: 'unsent prompt' }, signedIn, suffix);
  assert.equal(textFields[signedIn + suffix], 'unsent prompt');
  assert.equal(Object.hasOwn(textFields, PENDING_DRAFT_SCOPE + suffix), false);

  // Reopening under another account must not see the migrated draft.
  const isolated = adoptPendingDraft(textFields, otherAccount, suffix);
  assert.equal(isolated[otherAccount + suffix], undefined);
  assert.equal(isolated[signedIn + suffix], 'unsent prompt');

  const mentions = [{ kind: 'node', value: '@node:1', label: 'Shot 1' }];
  const mentionFields = adoptPendingDraft({ [PENDING_DRAFT_SCOPE + suffix]: mentions }, signedIn, suffix);
  assert.deepEqual(mentionFields[signedIn + suffix], mentions);
  assert.equal(Object.hasOwn(mentionFields, PENDING_DRAFT_SCOPE + suffix), false);
});

test('adoptPendingDraft preserves existing draft when no startup edit occurred and respects intentional clear', () => {
  const suffix = ':proj:canvas:sess';
  const signedIn = '["user-1","ws-1"]';

  // No pending edit: existing signed-in draft stays intact.
  const existing = { [signedIn + suffix]: 'keep me' };
  assert.equal(adoptPendingDraft(existing, signedIn, suffix), existing);

  // Intentional clear during startup: empty string overrides on adopt.
  const cleared = adoptPendingDraft(
    { [signedIn + suffix]: 'old', [PENDING_DRAFT_SCOPE + suffix]: '' },
    signedIn,
    suffix,
  );
  assert.equal(cleared[signedIn + suffix], '');
  assert.equal(Object.hasOwn(cleared, PENDING_DRAFT_SCOPE + suffix), false);

  // Confirmed local draft is never migrated into signed-in scope.
  const localOnly = { ['local' + suffix]: 'local secret' };
  const afterSignIn = adoptPendingDraft(localOnly, signedIn, suffix);
  assert.equal(afterSignIn[signedIn + suffix], undefined);
  assert.equal(afterSignIn['local' + suffix], 'local secret');
});
