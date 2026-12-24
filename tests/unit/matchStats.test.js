import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMatchSnapshot,
  formatOvers,
  isOverLocked,
} from '../../server/src/services/matchStats.js';
import { createSeedMatches } from '../../server/src/data/teams.js';

function makeBall(overrides) {
  return {
    id: `b-${overrides.seq}`,
    match_id: 'demo',
    cycle: 1,
    innings: 1,
    over_num: 1,
    ball_in_over: 1,
    display_over: '0.1',
    is_legal: 1,
    batting_team: 'MUM',
    bowling_team: 'BLR',
    batter: 'Aarav Sharma',
    non_striker: 'Rohan Mehta',
    bowler: 'Deepak Pillai',
    runs_batter: 0,
    extras_type: null,
    extras_runs: 0,
    total_runs: 0,
    is_wicket: 0,
    wicket_type: null,
    dismissed_batter: null,
    fielder: null,
    commentary: null,
    ai_source: null,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

test('formatOvers formats legal balls strictly in cricket notation', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(1), '0.1');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(7), '1.1');
  assert.equal(formatOvers(14), '2.2');
  assert.equal(formatOvers(36), '6.0');
});

test('scoreboard computes wides, no-balls, byes, run-outs, and maidens accurately', () => {
  const [demoMatch] = createSeedMatches(6);
  const balls = [
    // Over 1: wide, no-ball + 4, 1 bye, dot, 6, dot, run-out (on 5th legal), dot (6th legal)
    makeBall({ seq: 1, over_num: 1, ball_in_over: 1, display_over: '0.0', is_legal: 0, extras_type: 'wd', extras_runs: 1, total_runs: 1 }),
    makeBall({ seq: 2, over_num: 1, ball_in_over: 1, display_over: '0.0', is_legal: 0, runs_batter: 4, extras_type: 'nb', extras_runs: 1, total_runs: 5 }),
    makeBall({ seq: 3, over_num: 1, ball_in_over: 1, display_over: '0.1', is_legal: 1, extras_type: 'b', extras_runs: 1, total_runs: 1 }),
    // Odd bye rotates strike to Rohan Mehta
    makeBall({ seq: 4, over_num: 1, ball_in_over: 2, display_over: '0.2', is_legal: 1, batter: 'Rohan Mehta', non_striker: 'Aarav Sharma', runs_batter: 0, total_runs: 0 }),
    makeBall({ seq: 5, over_num: 1, ball_in_over: 3, display_over: '0.3', is_legal: 1, batter: 'Rohan Mehta', non_striker: 'Aarav Sharma', runs_batter: 6, total_runs: 6 }),
    makeBall({ seq: 6, over_num: 1, ball_in_over: 4, display_over: '0.4', is_legal: 1, batter: 'Rohan Mehta', non_striker: 'Aarav Sharma', runs_batter: 0, total_runs: 0 }),
    makeBall({
      seq: 7, over_num: 1, ball_in_over: 5, display_over: '0.5', is_legal: 1,
      batter: 'Rohan Mehta', non_striker: 'Aarav Sharma',
      is_wicket: 1, wicket_type: 'run out', dismissed_batter: 'Rohan Mehta', fielder: 'Manish Rao',
    }),
    // New batter Kabir Nair faces 6th legal ball
    makeBall({ seq: 8, over_num: 1, ball_in_over: 6, display_over: '0.6', is_legal: 1, batter: 'Kabir Nair', non_striker: 'Aarav Sharma', runs_batter: 0, total_runs: 0 }),
    // Over 2: full maiden over (6 dots) by Manish Rao
    ...[1, 2, 3, 4, 5, 6].map((b) =>
      makeBall({
        seq: 8 + b, over_num: 2, ball_in_over: b, display_over: `1.${b}`, is_legal: 1,
        batter: 'Aarav Sharma', non_striker: 'Kabir Nair', bowler: 'Manish Rao',
      })
    ),
  ];

  const snap = computeMatchSnapshot({ ...demoMatch, last_seq: 14 }, balls);
  assert.equal(snap.scoreboard.runs, 13);
  assert.equal(snap.scoreboard.wickets, 1);
  assert.equal(snap.scoreboard.legalBalls, 12);
  assert.equal(snap.scoreboard.overs, '2.0');
  assert.equal(snap.scoreboard.runRate, 6.5);

  const inn1 = snap.innings[1];
  assert.equal(inn1.extras.total, 3);
  assert.equal(inn1.extras.wides, 1);
  assert.equal(inn1.extras.noBalls, 1);
  assert.equal(inn1.extras.byes, 1);

  const aarav = inn1.batting.find((b) => b.name === 'Aarav Sharma');
  assert.equal(aarav.runs, 4);
  assert.equal(aarav.balls, 8); // no-ball + bye + 6 dots (wide does NOT count!)
  assert.equal(aarav.fours, 1);

  const deepak = inn1.bowling.find((b) => b.name === 'Deepak Pillai');
  assert.equal(deepak.overs, '1.0');
  assert.equal(deepak.runs, 12); // excludes 1 bye!
  assert.equal(deepak.wickets, 0); // run out is NOT credited to bowler!

  const manish = inn1.bowling.find((b) => b.name === 'Manish Rao');
  assert.equal(manish.maidens, 1);
  assert.equal(manish.runs, 0);
});

test('isOverLocked opens before over starts and locks on first delivery', () => {
  const [demoMatch] = createSeedMatches(6);
  const emptySnap = computeMatchSnapshot(demoMatch, []);
  assert.equal(isOverLocked(emptySnap, 1, 1).locked, false);
  assert.equal(isOverLocked(emptySnap, 1, 2).locked, false);
  assert.equal(isOverLocked(emptySnap, 1, 7).locked, true);

  // Even a wide ball starts Over 1 and locks predictions for Over 1
  const afterWide = computeMatchSnapshot(
    { ...demoMatch, last_seq: 1 },
    [makeBall({ seq: 1, over_num: 1, display_over: '0.0', is_legal: 0, extras_type: 'wd', extras_runs: 1, total_runs: 1 })]
  );
  assert.equal(isOverLocked(afterWide, 1, 1).locked, true);
  assert.equal(isOverLocked(afterWide, 1, 2).locked, false);
});

test('cycle separation resets scoreboard while keeping lastSeq monotonic', () => {
  const [demoMatch] = createSeedMatches(6);
  const balls = [
    makeBall({ seq: 1, cycle: 1, runs_batter: 6, total_runs: 6, display_over: '0.1' }),
    makeBall({ seq: 2, cycle: 1, runs_batter: 4, total_runs: 4, display_over: '0.2' }),
    makeBall({ seq: 3, cycle: 2, runs_batter: 1, total_runs: 1, display_over: '0.1' }),
  ];

  const snap = computeMatchSnapshot({ ...demoMatch, cycle: 2, last_seq: 3 }, balls);
  assert.equal(snap.scoreboard.runs, 1);
  assert.equal(snap.scoreboard.overs, '0.1');
  assert.equal(snap.scoreboard.lastSeq, 3);
  assert.equal(snap.match.cycle, 2);
});
