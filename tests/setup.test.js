import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameProblem } from '../public/js/setup.js';

const GOOD_IMAGE = { naturalWidth: 1080, naturalHeight: 1920 };

test('accepts a full-size frame whose window touches the canvas edges', () => {
  assert.equal(frameProblem({ window: { x: 0, y: 0, w: 1080, h: 1920 } }, GOOD_IMAGE), null);
});

test('rejects an image that is not 1080 x 1920', () => {
  const frame = { window: { x: 0, y: 0, w: 1080, h: 1920 } };

  assert.match(frameProblem(frame, { naturalWidth: 1920, naturalHeight: 1080 }), /1920x1080/);
});

test('rejects windows that are missing, malformed, empty or outside the canvas', () => {
  const badWindows = [
    undefined,
    { x: 0, y: 0, w: 100 },
    { x: '0', y: 0, w: 100, h: 100 },
    { x: 0, y: 0, w: 0, h: 100 },
    { x: -1, y: 0, w: 100, h: 100 },
    { x: 200, y: 0, w: 900, h: 100 },
    { x: 0, y: 1900, w: 100, h: 100 }
  ];
  for (const window of badWindows) {
    assert.ok(frameProblem({ window }, GOOD_IMAGE), JSON.stringify(window));
  }
});
