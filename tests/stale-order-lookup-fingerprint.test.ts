import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fingerprint, type captureRunInputs } from '../server/workflows/run-review.ts';

type Snapshot = Awaited<ReturnType<typeof captureRunInputs>>;

function makeSnapshot(inputs: Record<string, unknown>): Snapshot {
  return {
    projectId: 'proj-1',
    canvasId: 'canvas-1',
    nodeId: 'node-1',
    inputs,
    incoming: [],
    aspectRatio: '16:9',
    entities: undefined,
    lock: undefined,
    files: [],
    imageDigest: undefined,
  } as unknown as Snapshot;
}

test('fingerprint never lets prior spec overwrite explicit resolution or duration choices', () => {
  const original = fingerprint(makeSnapshot({ model: 'm1', resolution: '720p', durationSec: 5 }));

  // Creator changes resolution 720p -> 1080p; prior order lookup supplies 720p.
  const changedRes = fingerprint(
    makeSnapshot({ model: 'm1', resolution: '1080p', durationSec: 5 }),
    { resolution: '720p', durationSec: 5 },
  );
  assert.notEqual(changedRes, original);

  // Creator changes duration 5s -> 10s; prior order lookup supplies 5s.
  const changedDur = fingerprint(
    makeSnapshot({ model: 'm1', resolution: '720p', durationSec: 10 }),
    { resolution: '720p', durationSec: 5 },
  );
  assert.notEqual(changedDur, original);

  // Creator changes image resolution 1K -> 2K; prior order lookup supplies 1K.
  const origImg = fingerprint(makeSnapshot({ model: 'img1', resolution: '1K' }));
  const changedImg = fingerprint(
    makeSnapshot({ model: 'img1', resolution: '2K' }),
    { resolution: '1K' },
  );
  assert.notEqual(changedImg, origImg);

  // Reverting to original settings matches the original fingerprint.
  const reverted = fingerprint(
    makeSnapshot({ model: 'm1', resolution: '720p', durationSec: 5 }),
    { resolution: '720p', durationSec: 5 },
  );
  assert.equal(reverted, original);
});

test('fingerprint still inherits recorded spec values when node settings are omitted', () => {
  const explicit = fingerprint(makeSnapshot({ model: 'm1', resolution: '720p', durationSec: 5 }));
  const inherited = fingerprint(
    makeSnapshot({ model: 'm1' }),
    { resolution: '720p', durationSec: 5 },
  );
  assert.equal(inherited, explicit);
});
