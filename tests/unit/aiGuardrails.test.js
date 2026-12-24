import test from 'node:test';
import assert from 'node:assert/strict';
import {
  answerDeterministically,
  detectOutOfScope,
  verifyGroundedText,
} from '../../server/src/services/ai.js';
import { moderateWithRules } from '../../server/src/services/moderation.js';
import { buildGroundedFacts, computeMatchSnapshot } from '../../server/src/services/matchStats.js';
import { createSeedMatches } from '../../server/src/data/teams.js';

function sampleSnapshot() {
  const [demoMatch] = createSeedMatches(6);
  const balls = [
    {
      id: '1', match_id: 'demo', cycle: 1, seq: 1, innings: 1, over_num: 1, ball_in_over: 1,
      display_over: '0.1', is_legal: 1, batting_team: 'MUM', bowling_team: 'BLR',
      batter: 'Aarav Sharma', non_striker: 'Rohan Mehta', bowler: 'Deepak Pillai',
      runs_batter: 6, extras_type: null, extras_runs: 0, total_runs: 6,
      is_wicket: 0, wicket_type: null, dismissed_batter: null, fielder: null,
      created_at: new Date().toISOString(),
    },
    {
      id: '2', match_id: 'demo', cycle: 1, seq: 2, innings: 1, over_num: 1, ball_in_over: 2,
      display_over: '0.2', is_legal: 1, batting_team: 'MUM', bowling_team: 'BLR',
      batter: 'Aarav Sharma', non_striker: 'Rohan Mehta', bowler: 'Deepak Pillai',
      runs_batter: 4, extras_type: null, extras_runs: 0, total_runs: 4,
      is_wicket: 0, wicket_type: null, dismissed_batter: null, fielder: null,
      created_at: new Date().toISOString(),
    },
    {
      id: '3', match_id: 'demo', cycle: 1, seq: 3, innings: 1, over_num: 1, ball_in_over: 3,
      display_over: '0.3', is_legal: 1, batting_team: 'MUM', bowling_team: 'BLR',
      batter: 'Aarav Sharma', non_striker: 'Rohan Mehta', bowler: 'Deepak Pillai',
      runs_batter: 0, extras_type: null, extras_runs: 0, total_runs: 0,
      is_wicket: 1, wicket_type: 'bowled', dismissed_batter: 'Aarav Sharma', fielder: null,
      created_at: new Date().toISOString(),
    },
  ];
  return computeMatchSnapshot({ ...demoMatch, last_seq: 3 }, balls);
}

test('verifyGroundedText rejects invented numbers and accepts stored facts', () => {
  const facts = buildGroundedFacts(sampleSnapshot());
  assert.equal(verifyGroundedText('Aarav Sharma scored 10 runs off 3 balls at SR 333.3.', facts).valid, true);

  const bad = verifyGroundedText('Aarav Sharma scored 47 runs with a ball speed of 146 kmph.', facts);
  assert.equal(bad.valid, false);
  assert.ok(bad.ungroundedNumbers.includes('47'));
  assert.ok(bad.ungroundedNumbers.includes('146'));
});

test('detectOutOfScope flags questions outside stored ball-by-ball data', () => {
  assert.ok(detectOutOfScope('What is the weather forecast at Wankhede?'));
  assert.ok(detectOutOfScope('How much was Aarav Sharma salary in the auction?'));
  assert.ok(detectOutOfScope('What is the crowd attendance today?'));
  assert.ok(detectOutOfScope('Who will win the next ball?'));
  assert.ok(detectOutOfScope('What was the ball speed of that yorker?'));
  assert.ok(detectOutOfScope('What is his Test career average?'));
  assert.equal(detectOutOfScope('Who is the top scorer?'), null);
  assert.equal(detectOutOfScope('How many wickets has Deepak Pillai taken?'), null);
});

test('answerDeterministically answers grounded queries and refuses unsupported ones', () => {
  const facts = buildGroundedFacts(sampleSnapshot());

  const top = answerDeterministically('Who is the top scorer?', facts);
  assert.equal(top.refused, false);
  assert.match(top.answer, /Aarav Sharma/);
  assert.match(top.answer, /10/);

  const bowl = answerDeterministically('Who has the most wickets?', facts);
  assert.equal(bowl.refused, false);
  assert.match(bowl.answer, /Deepak Pillai/);

  const unknownOver = answerDeterministically('What happened in over 5?', facts);
  assert.equal(unknownOver.refused, true);

  const highOver = answerDeterministically('What is the highest scoring over?', facts);
  assert.equal(highOver.refused, false);
  assert.match(highOver.answer, /Over 1/i);
  assert.match(highOver.answer, /10 runs/i);

  const fow = answerDeterministically('Show me the fall of wickets', facts);
  assert.equal(fow.refused, false);
  assert.match(fow.answer, /Aarav Sharma/);
});

test('moderateWithRules blocks English/Hinglish abuse and allows cricket banter', () => {
  // Blocked
  assert.equal(moderateWithRules('you are an idiot fan').blocked, true);
  assert.equal(moderateWithRules('what the fuck umpire').blocked, true);
  assert.equal(moderateWithRules('f u c k this team').blocked, true);
  assert.equal(moderateWithRules('abe bhosdike out kar').blocked, true);
  assert.equal(moderateWithRules('I will kill you').blocked, true);
  assert.equal(moderateWithRules('aaaaaaaaaaaaaaaaaaaa').blocked, true);

  // Allowed cricket excitement
  assert.equal(moderateWithRules('What a killer yorker from Bumrah!').blocked, false);
  assert.equal(moderateWithRules('Smashed that ball out of the park for SIX!').blocked, false);
  assert.equal(moderateWithRules('Classic cover drive, pure class!').blocked, false);
  assert.equal(moderateWithRules('Go Mumbai! Let us chase this down').blocked, false);
});
