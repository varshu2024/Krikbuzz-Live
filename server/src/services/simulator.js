import crypto from 'node:crypto';
import {
  computeMatchSnapshot,
  formatOvers,
  scorePrediction,
  serializeBall,
} from './matchStats.js';

function weightedPick(items) {
  const total = items.reduce((acc, item) => acc + item.w, 0);
  let r = Math.random() * total;
  for (const item of items) {
    r -= item.w;
    if (r <= 0) return item;
  }
  return items[items.length - 1];
}

function chooseDeliveryOutcome(snapshot) {
  const { scoreboard, match } = snapshot;
  const oversRatio = scoreboard.legalBalls / Math.max(1, match.maxOvers * 6);
  const chasingPressure =
    scoreboard.innings === 2 && scoreboard.requiredRunRate !== null
      ? Math.min(2, Math.max(0.5, scoreboard.requiredRunRate / 10))
      : 1;

  // Higher boundary & wicket rates in death overs / chases for exciting live demo
  const wktWeight = oversRatio > 0.7 ? 8.5 : 5.5;
  const sixWeight = oversRatio > 0.65 ? 11 * chasingPressure : 7;
  const fourWeight = oversRatio > 0.5 ? 15 : 13;

  return weightedPick([
    { kind: 'dot', w: 22 },
    { kind: '1', w: 28 },
    { kind: '2', w: 10 },
    { kind: '3', w: 2 },
    { kind: '4', w: fourWeight },
    { kind: '6', w: sixWeight },
    { kind: 'wd', w: 3.5 },
    { kind: 'nb', w: 1.5 },
    { kind: 'lb', w: 2 },
    { kind: 'b', w: 1 },
    { kind: 'wicket', w: wktWeight },
  ]);
}

function randomFrom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

export async function getLeaderboard(db, matchId) {
  const rows = await db.all(
    `SELECT
       p.user_id AS user_id,
       u.name AS user_name,
       SUM(p.points) AS total_points,
       SUM(CASE WHEN p.scored = 1 AND p.points = 10 THEN 1 ELSE 0 END) AS exact_hits,
       SUM(CASE WHEN p.scored = 1 AND p.points = 3 THEN 1 ELSE 0 END) AS close_hits,
       SUM(CASE WHEN p.scored = 1 THEN 1 ELSE 0 END) AS total_scored,
       COUNT(*) AS total_predictions
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = ?
     GROUP BY p.user_id, u.name
     ORDER BY total_points DESC, exact_hits DESC, close_hits DESC, total_scored ASC, u.name ASC`,
    [matchId]
  );

  return rows.map((r, idx) => {
    const totalScored = Number(r.total_scored ?? 0);
    const exactHits = Number(r.exact_hits ?? 0);
    const closeHits = Number(r.close_hits ?? 0);
    return {
      rank: idx + 1,
      userId: r.user_id,
      name: r.user_name,
      points: Number(r.total_points ?? 0),
      exactHits,
      closeHits,
      totalScored,
      totalPredictions: Number(r.total_predictions ?? 0),
      accuracy: totalScored > 0 ? Math.round(((exactHits + closeHits * 0.3) / totalScored) * 100) : 0,
    };
  });
}

export function createSimulator({ db, eventBus, aiService, pushService, config }) {
  let demoTimer = null;
  let demoBusy = false;
  let demoResumeAt = 0;

  async function loadMatchState(matchId) {
    const matchRow = await db.get('SELECT * FROM matches WHERE id = ?', [matchId]);
    if (!matchRow) return null;
    const cycleBalls = await db.all(
      'SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC',
      [matchId, matchRow.cycle]
    );
    const summaries = await db.all(
      'SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC',
      [matchId, matchRow.cycle]
    );
    return { matchRow, cycleBalls, summaries, snapshot: computeMatchSnapshot(matchRow, cycleBalls, summaries) };
  }

  async function resetMatchCycle(matchId) {
    const now = new Date().toISOString();
    const updated = await db.transaction(async (tx) => {
      const row = await tx.get('SELECT * FROM matches WHERE id = ?', [matchId]);
      if (!row) return null;
      const nextCycle = Number(row.cycle) + 1;
      await tx.run(
        'UPDATE matches SET cycle = ?, status = ?, updated_at = ? WHERE id = ?',
        [nextCycle, 'live', now, matchId]
      );
      return tx.get('SELECT * FROM matches WHERE id = ?', [matchId]);
    });
    if (!updated) return null;
    const snapshot = computeMatchSnapshot(updated, [], []);
    await eventBus.publish({
      type: 'match_reset',
      matchId,
      cycle: snapshot.match.cycle,
      lastSeq: snapshot.match.lastSeq,
      scoreboard: snapshot.scoreboard,
    });
    return snapshot;
  }

  async function scoreOverPredictions(matchId, cycle, innings, overNum, actualRuns) {
    const pending = await db.all(
      `SELECT id, user_id, bucket FROM predictions
       WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND scored = 0`,
      [matchId, cycle, innings, overNum]
    );

    const now = new Date().toISOString();
    let actualBucket = null;
    const scoredItems = [];

    for (const pred of pending) {
      const { actualBucket: ab, points, outcome } = scorePrediction(pred.bucket, actualRuns);
      actualBucket = ab;
      await db.run(
        `UPDATE predictions
         SET scored = 1, points = ?, actual_runs = ?, actual_bucket = ?, scored_at = ?
         WHERE id = ?`,
        [points, actualRuns, actualBucket, now, pred.id]
      );
      scoredItems.push({ userId: pred.user_id, bucket: pred.bucket, points, outcome });
    }

    const leaderboard = await getLeaderboard(db, matchId);
    await eventBus.publish({
      type: 'prediction_scored',
      matchId,
      cycle,
      innings,
      over: overNum,
      actualRuns,
      actualBucket: actualBucket ?? (actualRuns <= 5 ? '0-5' : actualRuns <= 10 ? '6-10' : '11+'),
      scoredCount: scoredItems.length,
      leaderboard,
    });
    return leaderboard;
  }

  async function bowlOneBall(matchId, { allowAutoReset = false, forcedOutcome = null } = {}) {
    const txResult = await db.transaction(async (tx) => {
      const matchRow = await tx.get('SELECT * FROM matches WHERE id = ?', [matchId]);
      if (!matchRow) return { error: 'not_found' };

      const cycleBalls = await tx.all(
        'SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC',
        [matchId, matchRow.cycle]
      );
      let snapshot = computeMatchSnapshot(matchRow, cycleBalls, []);

      // If match already completed
      if (snapshot.match.status === 'completed') {
        if (!allowAutoReset) {
          return { error: 'completed', snapshot };
        }
        const nextCycle = Number(matchRow.cycle) + 1;
        const nowReset = new Date().toISOString();
        await tx.run(
          'UPDATE matches SET cycle = ?, status = ?, updated_at = ? WHERE id = ?',
          [nextCycle, 'live', nowReset, matchId]
        );
        const refreshed = await tx.get('SELECT * FROM matches WHERE id = ?', [matchId]);
        snapshot = computeMatchSnapshot(refreshed, [], []);
        return { didReset: true, resetSnapshot: snapshot, matchRow: refreshed, cycleBalls: [] };
      }

      // Transition from innings break to live innings 2
      let currentInnings = snapshot.scoreboard.innings;
      if (matchRow.status === 'innings_break' || snapshot._internal[1].completed) {
        currentInnings = 2;
        if (matchRow.status === 'innings_break') {
          await tx.run('UPDATE matches SET status = ?, updated_at = ? WHERE id = ?', [
            'live',
            new Date().toISOString(),
            matchId,
          ]);
        }
      }

      const activeInn = snapshot.innings[currentInnings];
      const activeInternal = snapshot._internal[currentInnings];
      const battingTeamObj =
        activeInn.battingTeam === snapshot.match.teamA.code ? snapshot.match.teamA : snapshot.match.teamB;
      const bowlingTeamObj =
        activeInn.bowlingTeam === snapshot.match.teamA.code ? snapshot.match.teamA : snapshot.match.teamB;

      const overNum = Math.floor(activeInternal.legalBalls / 6) + 1;
      const prevLegalInOver = activeInternal.legalBalls % 6;
      const outcome = forcedOutcome || chooseDeliveryOutcome(snapshot);

      let runsBatter = 0;
      let extrasType = null;
      let extrasRuns = 0;
      let isLegal = 1;
      let isWicket = 0;
      let wicketType = null;
      let dismissedBatter = null;
      let fielder = null;

      if (outcome.kind === 'dot') {
        runsBatter = 0;
      } else if (['1', '2', '3', '4', '6'].includes(outcome.kind)) {
        runsBatter = Number(outcome.kind);
      } else if (outcome.kind === 'wd') {
        extrasType = 'wd';
        extrasRuns = Math.random() < 0.12 ? 2 : 1;
        isLegal = 0;
      } else if (outcome.kind === 'nb') {
        extrasType = 'nb';
        extrasRuns = 1;
        runsBatter = weightedPick([
          { v: 0, w: 40 },
          { v: 1, w: 30 },
          { v: 4, w: 20 },
          { v: 6, w: 10 },
        ]).v;
        isLegal = 0;
      } else if (outcome.kind === 'lb' || outcome.kind === 'b') {
        extrasType = outcome.kind;
        extrasRuns = Math.random() < 0.2 ? 2 : 1;
        isLegal = 1;
      } else if (outcome.kind === 'wicket') {
        isWicket = 1;
        isLegal = 1;
        wicketType = weightedPick([
          { v: 'caught', w: 50 },
          { v: 'bowled', w: 24 },
          { v: 'lbw', w: 12 },
          { v: 'run out', w: 8 },
          { v: 'stumped', w: 6 },
        ]).v;
        dismissedBatter =
          wicketType === 'run out' && Math.random() < 0.3
            ? activeInternal.activePair.nonStriker
            : activeInternal.activePair.striker;
        if (wicketType === 'caught' || wicketType === 'run out' || wicketType === 'stumped') {
          fielder = randomFrom(bowlingTeamObj.batters);
        }
      }

      const totalRuns = runsBatter + extrasRuns;
      const newLegalInOver = isLegal ? prevLegalInOver + 1 : prevLegalInOver;
      const ballInOver = isLegal ? newLegalInOver : prevLegalInOver + 1;
      const displayOver = formatOvers(activeInternal.legalBalls + (isLegal ? 1 : 0));

      // Atomic monotonically increasing sequence number per match
      const seqRow = await tx.get(
        'UPDATE matches SET last_seq = last_seq + 1, updated_at = ? WHERE id = ? RETURNING last_seq',
        [new Date().toISOString(), matchId]
      );
      const nextSeq = Number(seqRow.last_seq);
      const now = new Date().toISOString();

      const ballRow = {
        id: crypto.randomUUID(),
        match_id: matchId,
        cycle: Number(matchRow.cycle),
        seq: nextSeq,
        innings: currentInnings,
        over_num: overNum,
        ball_in_over: ballInOver,
        display_over: displayOver,
        is_legal: isLegal,
        batting_team: battingTeamObj.code,
        bowling_team: bowlingTeamObj.code,
        batter: activeInternal.activePair.striker,
        non_striker: activeInternal.activePair.nonStriker,
        bowler: activeInternal.currentBowler,
        runs_batter: runsBatter,
        extras_type: extrasType,
        extras_runs: extrasRuns,
        total_runs: totalRuns,
        is_wicket: isWicket,
        wicket_type: wicketType,
        dismissed_batter: dismissedBatter,
        fielder,
        commentary: null,
        ai_source: null,
        created_at: now,
      };

      await tx.run(
        `INSERT INTO balls (
          id, match_id, cycle, seq, innings, over_num, ball_in_over, display_over, is_legal,
          batting_team, bowling_team, batter, non_striker, bowler, runs_batter, extras_type,
          extras_runs, total_runs, is_wicket, wicket_type, dismissed_batter, fielder,
          commentary, ai_source, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ballRow.id,
          ballRow.match_id,
          ballRow.cycle,
          ballRow.seq,
          ballRow.innings,
          ballRow.over_num,
          ballRow.ball_in_over,
          ballRow.display_over,
          ballRow.is_legal,
          ballRow.batting_team,
          ballRow.bowling_team,
          ballRow.batter,
          ballRow.non_striker,
          ballRow.bowler,
          ballRow.runs_batter,
          ballRow.extras_type,
          ballRow.extras_runs,
          ballRow.total_runs,
          ballRow.is_wicket,
          ballRow.wicket_type,
          ballRow.dismissed_batter,
          ballRow.fielder,
          ballRow.commentary,
          ballRow.ai_source,
          ballRow.created_at,
        ]
      );

      const updatedBalls = [...cycleBalls, ballRow];
      const postSnapshot = computeMatchSnapshot(
        { ...matchRow, last_seq: nextSeq },
        updatedBalls,
        []
      );

      const overCompleted = isLegal === 1 && newLegalInOver === 6;
      const innings1JustEnded =
        currentInnings === 1 && postSnapshot._internal[1].completed && !snapshot._internal[1].completed;
      const matchJustEnded =
        postSnapshot.match.status === 'completed' && snapshot.match.status !== 'completed';

      let nextStatus = matchRow.status === 'innings_break' ? 'live' : matchRow.status;
      if (matchJustEnded) {
        nextStatus = 'completed';
      } else if (innings1JustEnded) {
        nextStatus = 'innings_break';
      }

      if (nextStatus !== matchRow.status) {
        await tx.run('UPDATE matches SET status = ?, updated_at = ? WHERE id = ?', [
          nextStatus,
          now,
          matchId,
        ]);
      }

      const overRuns = updatedBalls
        .filter(
          (b) => Number(b.innings) === currentInnings && Number(b.over_num) === overNum
        )
        .reduce((sum, b) => sum + Number(b.total_runs), 0);

      return {
        didReset: false,
        ballRow,
        postSnapshot: { ...postSnapshot, match: { ...postSnapshot.match, status: nextStatus } },
        overCompleted,
        overRuns,
        innings1JustEnded,
        matchJustEnded,
        completedInningsNum: currentInnings,
      };
    });

    if (txResult?.didReset) {
      await eventBus.publish({
        type: 'match_reset',
        matchId,
        cycle: txResult.resetSnapshot.match.cycle,
        lastSeq: txResult.resetSnapshot.match.lastSeq,
        scoreboard: txResult.resetSnapshot.scoreboard,
      });
      return bowlOneBall(matchId, { allowAutoReset: false, forcedOutcome });
    }

    if (txResult?.error) {
      return txResult;
    }

    const { ballRow, postSnapshot, overCompleted, overRuns, innings1JustEnded, matchJustEnded } = txResult;
    const serialized = serializeBall(ballRow);

    // 1. Immediately broadcast the ball (never blocked by AI!)
    await eventBus.publish({
      type: 'ball',
      matchId,
      ...serialized,
      scoreboard: postSnapshot.scoreboard,
      predictionWindow: postSnapshot.predictionWindow,
      matchStatus: postSnapshot.match.status,
    });

    // 2. If over completed, score predictions & broadcast updated leaderboard
    if (overCompleted) {
      await scoreOverPredictions(matchId, ballRow.cycle, ballRow.innings, ballRow.over_num, overRuns);
    }

    // 3. Fire-and-forget async AI commentary (never blocks live delivery!)
    const scoreCtx = {
      battingTeam: postSnapshot.innings[ballRow.innings].battingTeam,
      runs: postSnapshot.innings[ballRow.innings].runs,
      wickets: postSnapshot.innings[ballRow.innings].wickets,
      overs: postSnapshot.innings[ballRow.innings].overs,
    };
    setImmediate(async () => {
      try {
        const { commentary, aiSource } = await aiService.generateCommentary(serialized, scoreCtx);
        await db.run('UPDATE balls SET commentary = ?, ai_source = ? WHERE id = ?', [
          commentary,
          aiSource,
          ballRow.id,
        ]);
        await eventBus.publish({
          type: 'commentary',
          matchId,
          seq: serialized.seq,
          cycle: serialized.cycle,
          commentary,
          aiSource,
        });
      } catch (err) {
        console.warn('[simulator] commentary async error:', err.message);
      }
    });

    // 4. Fire-and-forget wicket Web Push notification
    if (serialized.isWicket && pushService?.enabled) {
      const dismissed = serialized.dismissedBatter || serialized.batter;
      setImmediate(() => {
        pushService
          .notifyWicket(matchId, {
            seq: serialized.seq,
            title: `${scoreCtx.battingTeam} ${scoreCtx.runs}/${scoreCtx.wickets} (${serialized.displayOver})`,
            body: `${dismissed} OUT (${serialized.wicketType}) b ${serialized.bowler}`,
          })
          .catch(() => {});
      });
    }

    // 5. G2: Fire-and-forget AI innings summary with 3 highlights when innings ends
    if (innings1JustEnded || matchJustEnded) {
      const innToSummarize = innings1JustEnded ? 1 : 2;
      if (matchId === 'demo') {
        demoResumeAt =
          Date.now() + (innings1JustEnded ? config.demoInningsBreakMs : config.demoResetPauseMs);
      }
      setImmediate(async () => {
        try {
          const { summary, highlights, aiSource } = await aiService.generateInningsSummary(
            postSnapshot,
            innToSummarize
          );
          const nowIso = new Date().toISOString();
          await db.run(
            `INSERT INTO innings_summaries (id, match_id, cycle, innings, summary, highlights_json, ai_source, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(match_id, cycle, innings) DO NOTHING`,
            [
              crypto.randomUUID(),
              matchId,
              ballRow.cycle,
              innToSummarize,
              summary,
              JSON.stringify(highlights),
              aiSource,
              nowIso,
            ]
          );
          await eventBus.publish({
            type: 'innings_summary',
            matchId,
            cycle: ballRow.cycle,
            innings: innToSummarize,
            summary,
            highlights,
            aiSource,
            createdAt: nowIso,
          });
        } catch (err) {
          console.warn('[simulator] innings summary error:', err.message);
        }
      });
    }

    return {
      ball: serialized,
      scoreboard: postSnapshot.scoreboard,
      predictionWindow: postSnapshot.predictionWindow,
      matchStatus: postSnapshot.match.status,
      overCompleted,
      inningsEnded: innings1JustEnded || matchJustEnded,
    };
  }

  async function runDemoTick() {
    if (demoBusy) return;
    if (Date.now() < demoResumeAt) return;
    demoBusy = true;
    try {
      const isLeader = await eventBus.acquireLeaderLock('demo-sim', Math.max(9000, config.demoSimIntervalMs * 3));
      if (!isLeader) return;

      const row = await db.get('SELECT status FROM matches WHERE id = ?', ['demo']);
      if (!row) return;
      if (row.status === 'completed') {
        await resetMatchCycle('demo');
        return;
      }
      await bowlOneBall('demo', { allowAutoReset: true });
    } catch (err) {
      console.error('[simulator] demo tick error:', err.message);
    } finally {
      demoBusy = false;
    }
  }

  return {
    loadMatchState,
    bowlOneBall,
    resetMatchCycle,
    async simulateAction(matchId, { action = 'ball', count = 1 } = {}) {
      if (action === 'reset') {
        const snapshot = await resetMatchCycle(matchId);
        if (!snapshot) return { error: 'not_found' };
        return { action: 'reset', snapshot };
      }

      if (action === 'over') {
        const balls = [];
        for (let i = 0; i < 12; i += 1) {
          const res = await bowlOneBall(matchId, { allowAutoReset: matchId === 'demo' });
          if (res.error) return balls.length ? { action: 'over', balls } : res;
          balls.push(res.ball);
          if (res.overCompleted || res.inningsEnded) break;
        }
        return { action: 'over', balls, latest: balls[balls.length - 1] };
      }

      if (action === 'innings') {
        const balls = [];
        for (let i = 0; i < 150; i += 1) {
          const res = await bowlOneBall(matchId, { allowAutoReset: false });
          if (res.error) return balls.length ? { action: 'innings', balls } : res;
          balls.push(res.ball);
          if (res.inningsEnded) break;
        }
        return { action: 'innings', balls, latest: balls[balls.length - 1] };
      }

      const safeCount = Math.min(30, Math.max(1, Number.parseInt(count, 10) || 1));
      const balls = [];
      for (let i = 0; i < safeCount; i += 1) {
        const res = await bowlOneBall(matchId, { allowAutoReset: matchId === 'demo' });
        if (res.error) return balls.length ? { action: 'ball', balls } : res;
        balls.push(res.ball);
        if (res.inningsEnded && safeCount > 1) break;
      }
      return { action: 'ball', count: balls.length, ball: balls[balls.length - 1], balls };
    },
    startDemoLoop() {
      if (demoTimer) return;
      const interval = Math.max(500, config.demoSimIntervalMs);
      demoTimer = setInterval(runDemoTick, interval);
      // Fire an initial ball shortly after startup if demo has zero balls
      setTimeout(() => {
        runDemoTick();
      }, 600);
      console.log(`[simulator] Demo loop active every ${interval}ms on ${config.instanceId}`);
    },
    stopDemoLoop() {
      if (demoTimer) {
        clearInterval(demoTimer);
        demoTimer = null;
      }
    },
  };
}
