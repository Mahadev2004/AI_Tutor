import test from 'node:test';
import assert from 'node:assert/strict';
import { safeLiveError } from '../server/live.mjs';

test('a Live close for an unsupported server region gets its own authored message', () => {
  const error = safeLiveError({ closeCode: 1007, reason: 'User location is not supported for the API use.' });
  assert.equal(error.code, 'LIVE_REGION_UNAVAILABLE');
  assert.doesNotMatch(error.message, /User location/);
});
