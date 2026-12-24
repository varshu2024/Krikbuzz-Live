import test from 'node:test';
import assert from 'node:assert/strict';
import { getBucket, scorePrediction } from '../../server/src/services/matchStats.js';

test('getBucket maps boundary runs accurately', () => {
  assert.equal(getBucket(0), '0-5');
  assert.equal(getBucket(5), '0-5');
  assert.equal(getBucket(6), '6-10');
  assert.equal(getBucket(10), '6-10');
  assert.equal(getBucket(11), '11+');
  assert.equal(getBucket(28), '11+');
});

test('scorePrediction awards 10 for exact, 3 for adjacent, 0 for opposite', () => {
  assert.deepEqual(scorePrediction('0-5', 4), { actualBucket: '0-5', points: 10, outcome: 'exact' });
  assert.deepEqual(scorePrediction('0-5', 8), { actualBucket: '6-10', points: 3, outcome: 'close' });
  assert.deepEqual(scorePrediction('0-5', 14), { actualBucket: '11+', points: 0, outcome: 'miss' });

  assert.deepEqual(scorePrediction('6-10', 5), { actualBucket: '0-5', points: 3, outcome: 'close' });
  assert.deepEqual(scorePrediction('6-10', 10), { actualBucket: '6-10', points: 10, outcome: 'exact' });
  assert.deepEqual(scorePrediction('6-10', 11), { actualBucket: '11+', points: 3, outcome: 'close' });

  assert.deepEqual(scorePrediction('11+', 3), { actualBucket: '0-5', points: 0, outcome: 'miss' });
  assert.deepEqual(scorePrediction('11+', 9), { actualBucket: '6-10', points: 3, outcome: 'close' });
  assert.deepEqual(scorePrediction('11+', 18), { actualBucket: '11+', points: 10, outcome: 'exact' });
});
