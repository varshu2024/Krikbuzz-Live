export const BUCKETS = ['0-5', '6-10', '11+'];

export function formatOvers(legalBalls) {
  const safe = Math.max(0, Number(legalBalls) || 0);
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

export function getBucket(runs) {
  const total = Math.max(0, Number(runs) || 0);
  if (total <= 5) return '0-5';
  if (total <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = getBucket(actualRuns);
  const predIdx = BUCKETS.indexOf(predictedBucket);
  const actualIdx = BUCKETS.indexOf(actualBucket);
  if (predIdx === -1) {
    return { actualBucket, points: 0, outcome: 'invalid' };
  }
  const distance = Math.abs(predIdx - actualIdx);
  if (distance === 0) return { actualBucket, points: 10, outcome: 'exact' };
  if (distance === 1) return { actualBucket, points: 3, outcome: 'close' };
  return { actualBucket, points: 0, outcome: 'miss' };
}

export function serializeMatch(row) {
  const teamA = typeof row.team_a_json === 'string' ? JSON.parse(row.team_a_json) : row.team_a_json;
  const teamB = typeof row.team_b_json === 'string' ? JSON.parse(row.team_b_json) : row.team_b_json;
  const toss = typeof row.toss_json === 'string' ? JSON.parse(row.toss_json) : row.toss_json;
  return {
    id: row.id,
    title: row.title,
    shortTitle: row.short_title,
    venue: row.venue,
    format: row.format,
    maxOvers: Number(row.max_overs),
    teamA: { code: teamA.code, name: teamA.name, color: teamA.color, batters: teamA.batters, bowlers: teamA.bowlers },
    teamB: { code: teamB.code, name: teamB.name, color: teamB.color, batters: teamB.batters, bowlers: teamB.bowlers },
    toss,
    status: row.status,
    cycle: Number(row.cycle),
    lastSeq: Number(row.last_seq ?? 0),
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function serializeBall(row) {
  const totalRuns = Number(row.total_runs ?? 0);
  const runsBatter = Number(row.runs_batter ?? 0);
  const extrasRuns = Number(row.extras_runs ?? 0);
  const isWicket = Boolean(row.is_wicket);
  const extrasType = row.extras_type || null;

  let badge = String(totalRuns);
  if (isWicket) {
    badge = totalRuns > 0 ? `W+${totalRuns}` : 'W';
  } else if (extrasType === 'wd') {
    badge = extrasRuns > 1 ? `${extrasRuns}wd` : 'wd';
  } else if (extrasType === 'nb') {
    badge = runsBatter > 0 ? `nb+${runsBatter}` : 'nb';
  } else if (extrasType === 'lb') {
    badge = `${extrasRuns}lb`;
  } else if (extrasType === 'b') {
    badge = `${extrasRuns}b`;
  }

  return {
    id: row.id,
    matchId: row.match_id,
    cycle: Number(row.cycle),
    seq: Number(row.seq),
    innings: Number(row.innings),
    over: Number(row.over_num),
    ballInOver: Number(row.ball_in_over),
    displayOver: row.display_over,
    isLegal: Boolean(row.is_legal),
    battingTeam: row.batting_team,
    bowlingTeam: row.bowling_team,
    batter: row.batter,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    runs: totalRuns,
    runsBatter,
    extras: extrasRuns,
    extrasType,
    isWicket,
    wicketType: row.wicket_type || null,
    dismissedBatter: row.dismissed_batter || null,
    fielder: row.fielder || null,
    badge,
    commentary: row.commentary || null,
    aiSource: row.ai_source || null,
    createdAt: row.created_at,
  };
}

function getBattingOrderTeams(match) {
  const tossWinner = match.toss?.winner || match.teamA.code;
  const decision = match.toss?.decision || 'bat';
  const teamA = match.teamA;
  const teamB = match.teamB;
  const firstBatting =
    (tossWinner === teamA.code && decision === 'bat') ||
    (tossWinner === teamB.code && decision === 'bowl')
      ? teamA
      : teamB;
  const secondBatting = firstBatting.code === teamA.code ? teamB : teamA;
  return { firstBatting, secondBatting };
}

function emptyInnings(inningsNumber, battingTeam, bowlingTeam) {
  return {
    innings: inningsNumber,
    battingTeam: battingTeam.code,
    battingTeamName: battingTeam.name,
    battingTeamColor: battingTeam.color,
    bowlingTeam: bowlingTeam.code,
    bowlingTeamName: bowlingTeam.name,
    bowlingTeamColor: bowlingTeam.color,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    fours: 0,
    sixes: 0,
    dots: 0,
    extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 },
    batting: [],
    bowling: [],
    fallOfWickets: [],
    overSummaries: [],
    partnerships: [],
    recentBalls: [],
    activePair: {
      striker: battingTeam.batters[0],
      nonStriker: battingTeam.batters[1],
    },
    currentBowler: bowlingTeam.bowlers[0],
    nextBatterIndex: 2,
    dismissedSet: [],
    completed: false,
    allOut: false,
  };
}

function computeInnings(inningsNumber, battingTeam, bowlingTeam, rawBalls, maxOvers) {
  const inn = emptyInnings(inningsNumber, battingTeam, bowlingTeam);
  const balls = rawBalls
    .filter((b) => Number(b.innings) === inningsNumber)
    .sort((a, b) => Number(a.seq) - Number(b.seq));

  if (balls.length === 0) return inn;

  const battersMap = new Map();
  const bowlersMap = new Map();
  const oversMap = new Map();
  const dismissedSet = new Set();

  function ensureBatter(name) {
    if (!battersMap.has(name)) {
      battersMap.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        dismissal: 'not out',
      });
    }
    return battersMap.get(name);
  }

  function ensureBowler(name) {
    if (!bowlersMap.has(name)) {
      bowlersMap.set(name, {
        name,
        legalBalls: 0,
        runs: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        dots: 0,
        maidens: 0,
      });
    }
    return bowlersMap.get(name);
  }

  let currentStriker = balls[0].batter;
  let currentNonStriker = balls[0].non_striker;
  let partnershipRuns = 0;
  let partnershipBalls = 0;
  let partnershipBatters = [currentStriker, currentNonStriker];
  const partnerships = [];

  for (const ball of balls) {
    const runsBatter = Number(ball.runs_batter ?? 0);
    const extrasRuns = Number(ball.extras_runs ?? 0);
    const totalRuns = Number(ball.total_runs ?? 0);
    const extrasType = ball.extras_type || null;
    const isLegal = Boolean(ball.is_legal);
    const isWicket = Boolean(ball.is_wicket);
    const overNum = Number(ball.over_num);

    const bat = ensureBatter(ball.batter);
    ensureBatter(ball.non_striker);
    const bowl = ensureBowler(ball.bowler);

    inn.runs += totalRuns;
    if (isLegal) {
      inn.legalBalls += 1;
      bowl.legalBalls += 1;
    }

    // Batter balls & runs (wides do not count as balls faced; no-balls do)
    if (extrasType !== 'wd') {
      bat.balls += 1;
    }
    bat.runs += runsBatter;
    if (runsBatter === 4) {
      bat.fours += 1;
      inn.fours += 1;
    }
    if (runsBatter === 6) {
      bat.sixes += 1;
      inn.sixes += 1;
    }

    // Extras & bowler conceded runs (byes/leg-byes do not count against bowler)
    if (extrasRuns > 0) {
      inn.extras.total += extrasRuns;
      if (extrasType === 'wd') {
        inn.extras.wides += extrasRuns;
        bowl.wides += extrasRuns;
        bowl.runs += extrasRuns;
      } else if (extrasType === 'nb') {
        inn.extras.noBalls += extrasRuns;
        bowl.noBalls += 1;
        bowl.runs += totalRuns;
      } else if (extrasType === 'b') {
        inn.extras.byes += extrasRuns;
      } else if (extrasType === 'lb') {
        inn.extras.legByes += extrasRuns;
      }
    } else {
      bowl.runs += runsBatter;
    }

    if (totalRuns === 0 && isLegal) {
      inn.dots += 1;
      bowl.dots += 1;
    }

    // Over summary tracking
    if (!oversMap.has(overNum)) {
      oversMap.set(overNum, {
        over: overNum,
        displayIndex: overNum - 1,
        bowler: ball.bowler,
        runs: 0,
        bowlerRuns: 0,
        wickets: 0,
        legalBalls: 0,
        dots: 0,
        boundaries: 0,
        balls: [],
      });
    }
    const ov = oversMap.get(overNum);
    ov.runs += totalRuns;
    ov.bowlerRuns += extrasType === 'b' || extrasType === 'lb' ? 0 : totalRuns;
    if (isLegal) ov.legalBalls += 1;
    if (isWicket) ov.wickets += 1;
    if (totalRuns === 0 && isLegal) ov.dots += 1;
    if (runsBatter === 4 || runsBatter === 6) ov.boundaries += 1;
    ov.balls.push(serializeBall(ball));

    partnershipRuns += totalRuns;
    if (isLegal) partnershipBalls += 1;

    // Strike rotation from runs on this delivery
    let strikerAfter = ball.batter;
    let nonStrikerAfter = ball.non_striker;
    const swapRuns = extrasType === 'b' || extrasType === 'lb' ? extrasRuns : runsBatter;
    if (swapRuns % 2 === 1) {
      [strikerAfter, nonStrikerAfter] = [nonStrikerAfter, strikerAfter];
    }

    if (isWicket) {
      inn.wickets += 1;
      const dismissedName = ball.dismissed_batter || ball.batter;
      const dismissedBat = ensureBatter(dismissedName);
      dismissedBat.isOut = true;
      dismissedSet.add(dismissedName);

      const wType = ball.wicket_type || 'bowled';
      if (wType === 'caught') {
        dismissedBat.dismissal = ball.fielder ? `c ${ball.fielder} b ${ball.bowler}` : `c & b ${ball.bowler}`;
        bowl.wickets += 1;
      } else if (wType === 'bowled') {
        dismissedBat.dismissal = `b ${ball.bowler}`;
        bowl.wickets += 1;
      } else if (wType === 'lbw') {
        dismissedBat.dismissal = `lbw b ${ball.bowler}`;
        bowl.wickets += 1;
      } else if (wType === 'stumped') {
        dismissedBat.dismissal = ball.fielder ? `st ${ball.fielder} b ${ball.bowler}` : `st b ${ball.bowler}`;
        bowl.wickets += 1;
      } else if (wType === 'hit wicket') {
        dismissedBat.dismissal = `hit wicket b ${ball.bowler}`;
        bowl.wickets += 1;
      } else if (wType === 'run out') {
        dismissedBat.dismissal = ball.fielder ? `run out (${ball.fielder})` : 'run out';
        // Run outs are not credited to bowler
      } else {
        dismissedBat.dismissal = `${wType} b ${ball.bowler}`;
        bowl.wickets += 1;
      }

      inn.fallOfWickets.push({
        wicket: inn.wickets,
        score: inn.runs,
        over: ball.display_over,
        batter: dismissedName,
        dismissal: dismissedBat.dismissal,
      });

      partnerships.push({
        wicket: inn.wickets,
        batters: [...partnershipBatters],
        runs: partnershipRuns,
        balls: partnershipBalls,
      });
      partnershipRuns = 0;
      partnershipBalls = 0;

      // Bring in next batter if wickets < 10
      const nextBatter =
        battingTeam.batters.find((n) => !dismissedSet.has(n) && n !== strikerAfter && n !== nonStrikerAfter) || null;
      if (dismissedName === strikerAfter) {
        strikerAfter = nextBatter || strikerAfter;
      } else if (dismissedName === nonStrikerAfter) {
        nonStrikerAfter = nextBatter || nonStrikerAfter;
      }
      partnershipBatters = [strikerAfter, nonStrikerAfter];
    }

    // End of completed over: swap ends and pick next bowler indicator
    if (isLegal && ov.legalBalls === 6) {
      if (ov.bowlerRuns === 0) {
        bowl.maidens += 1;
      }
      [strikerAfter, nonStrikerAfter] = [nonStrikerAfter, strikerAfter];
      partnershipBatters = [strikerAfter, nonStrikerAfter];
    }

    currentStriker = strikerAfter;
    currentNonStriker = nonStrikerAfter;
  }

  if (partnershipRuns > 0 || partnershipBalls > 0) {
    partnerships.push({
      wicket: inn.wickets + 1,
      batters: [...partnershipBatters],
      runs: partnershipRuns,
      balls: partnershipBalls,
      unbroken: true,
    });
  }

  inn.overs = formatOvers(inn.legalBalls);
  inn.runRate = inn.legalBalls > 0 ? Number(((inn.runs * 6) / inn.legalBalls).toFixed(2)) : 0;
  inn.batting = Array.from(battersMap.values()).map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0,
  }));
  inn.bowling = Array.from(bowlersMap.values()).map((b) => ({
    ...b,
    overs: formatOvers(b.legalBalls),
    economy: b.legalBalls > 0 ? Number(((b.runs * 6) / b.legalBalls).toFixed(2)) : 0,
  }));
  inn.overSummaries = Array.from(oversMap.values())
    .sort((a, b) => a.over - b.over)
    .map((ov) => ({
      over: ov.over,
      displayIndex: ov.displayIndex,
      label: `Ov ${ov.over}`,
      bowler: ov.bowler,
      runs: ov.runs,
      wickets: ov.wickets,
      legalBalls: ov.legalBalls,
      completed: ov.legalBalls >= 6,
      bucket: getBucket(ov.runs),
      dots: ov.dots,
      boundaries: ov.boundaries,
      balls: ov.balls.map((b) => b.badge),
    }));
  inn.partnerships = partnerships;
  inn.recentBalls = balls.slice(-12).map(serializeBall);
  inn.dismissedSet = Array.from(dismissedSet);
  inn.allOut = inn.wickets >= 10;
  inn.completed = inn.allOut || inn.legalBalls >= maxOvers * 6;

  // Next bowler indicator if the latest over completed
  const lastBall = balls[balls.length - 1];
  const lastOver = oversMap.get(Number(lastBall.over_num));
  const lastOverDone = Boolean(lastOver && lastOver.legalBalls >= 6);
  if (lastOverDone && !inn.completed) {
    const candidates = bowlingTeam.bowlers.filter((n) => n !== lastBall.bowler);
    inn.currentBowler = candidates[Number(lastBall.over_num) % candidates.length] || bowlingTeam.bowlers[0];
  } else {
    inn.currentBowler = lastBall.bowler;
  }

  inn.activePair = {
    striker: currentStriker,
    nonStriker: currentNonStriker,
  };
  inn.nextBatterIndex = Math.min(
    battingTeam.batters.length,
    Math.max(2, battersMap.size)
  );

  return inn;
}

export function computeMatchSnapshot(matchRow, allCycleBalls = [], summaryRows = []) {
  const match = serializeMatch(matchRow);
  const { firstBatting, secondBatting } = getBattingOrderTeams(match);
  const cycleBalls = allCycleBalls
    .filter((b) => Number(b.cycle) === match.cycle)
    .sort((a, b) => Number(a.seq) - Number(b.seq));

  const inn1 = computeInnings(1, firstBatting, secondBatting, cycleBalls, match.maxOvers);
  const inn2Raw = cycleBalls.filter((b) => Number(b.innings) === 2);
  const target = inn1.completed ? inn1.runs + 1 : null;
  const inn2 = computeInnings(2, secondBatting, firstBatting, cycleBalls, match.maxOvers);

  if (target !== null && inn2.runs >= target) {
    inn2.completed = true;
  }

  const hasInn2Started = inn2Raw.length > 0;
  let currentInnings = 1;
  if (inn1.completed && (hasInn2Started || match.status !== 'innings_break')) {
    if (hasInn2Started) {
      currentInnings = 2;
    } else if (match.status === 'live') {
      currentInnings = 2;
    }
  }

  const activeInn = currentInnings === 2 ? inn2 : inn1;
  const activeInnBalls = cycleBalls.filter((b) => Number(b.innings) === currentInnings);
  const completedOversInActive = Math.floor(activeInn.legalBalls / 6);
  const currentOverNum = Math.min(match.maxOvers, completedOversInActive + 1);
  const ballsInCurrentOver = activeInnBalls.filter((b) => Number(b.over_num) === currentOverNum);
  const overInProgress = ballsInCurrentOver.length > 0 && !activeInn.completed;

  const isCompleted =
    match.status === 'completed' ||
    (inn1.completed && inn2.completed) ||
    (target !== null && inn2.runs >= target);

  let resultText = null;
  if (isCompleted && target !== null) {
    if (inn2.runs >= target) {
      const wicketsLeft = Math.max(1, 10 - inn2.wickets);
      resultText = `${secondBatting.name} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (inn2.runs === inn1.runs) {
      resultText = 'Match tied!';
    } else {
      const margin = inn1.runs - inn2.runs;
      resultText = `${firstBatting.name} won by ${margin} run${margin === 1 ? '' : 's'}`;
    }
  }

  const ballsRemaining =
    currentInnings === 2 && target !== null
      ? Math.max(0, match.maxOvers * 6 - inn2.legalBalls)
      : null;
  const runsNeeded =
    currentInnings === 2 && target !== null ? Math.max(0, target - inn2.runs) : null;
  const requiredRunRate =
    currentInnings === 2 && target !== null && ballsRemaining > 0 && runsNeeded > 0
      ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2))
      : currentInnings === 2 && target !== null && runsNeeded === 0
      ? 0
      : null;

  // Next open prediction window
  let predictionWindow = null;
  if (!isCompleted) {
    if (currentInnings === 1) {
      if (inn1.completed) {
        predictionWindow = { innings: 2, over: 1, displayRange: '0.1 - 0.6', status: 'open' };
      } else if (!overInProgress) {
        predictionWindow = {
          innings: 1,
          over: currentOverNum,
          displayRange: `${currentOverNum - 1}.1 - ${currentOverNum - 1}.6`,
          status: 'open',
        };
      } else if (currentOverNum < match.maxOvers) {
        const nextOv = currentOverNum + 1;
        predictionWindow = {
          innings: 1,
          over: nextOv,
          displayRange: `${nextOv - 1}.1 - ${nextOv - 1}.6`,
          status: 'open',
        };
      } else {
        predictionWindow = { innings: 2, over: 1, displayRange: '0.1 - 0.6', status: 'open' };
      }
    } else if (!inn2.completed) {
      if (!overInProgress) {
        predictionWindow = {
          innings: 2,
          over: currentOverNum,
          displayRange: `${currentOverNum - 1}.1 - ${currentOverNum - 1}.6`,
          status: 'open',
        };
      } else if (currentOverNum < match.maxOvers) {
        const nextOv = currentOverNum + 1;
        predictionWindow = {
          innings: 2,
          over: nextOv,
          displayRange: `${nextOv - 1}.1 - ${nextOv - 1}.6`,
          status: 'open',
        };
      }
    }
  }

  const inningsSummaries = summaryRows
    .filter((s) => Number(s.cycle) === match.cycle)
    .sort((a, b) => Number(a.innings) - Number(b.innings))
    .map((s) => ({
      innings: Number(s.innings),
      cycle: Number(s.cycle),
      summary: s.summary,
      highlights: typeof s.highlights_json === 'string' ? JSON.parse(s.highlights_json) : s.highlights_json,
      aiSource: s.ai_source,
      createdAt: s.created_at,
    }));

  const currentOverSummary =
    activeInn.overSummaries.find((o) => o.over === currentOverNum) || null;

  const lastSeq = cycleBalls.length > 0 ? Number(cycleBalls[cycleBalls.length - 1].seq) : match.lastSeq;

  return {
    match: {
      ...match,
      status: isCompleted ? 'completed' : match.status,
      lastSeq: Math.max(match.lastSeq, lastSeq),
    },
    scoreboard: {
      cycle: match.cycle,
      innings: currentInnings,
      battingTeam: activeInn.battingTeam,
      battingTeamName: activeInn.battingTeamName,
      battingTeamColor: activeInn.battingTeamColor,
      bowlingTeam: activeInn.bowlingTeam,
      bowlingTeamName: activeInn.bowlingTeamName,
      runs: activeInn.runs,
      wickets: activeInn.wickets,
      legalBalls: activeInn.legalBalls,
      overs: activeInn.overs,
      maxOvers: match.maxOvers,
      runRate: activeInn.runRate,
      target,
      runsNeeded,
      ballsRemaining,
      requiredRunRate,
      resultText,
      lastSeq: Math.max(match.lastSeq, lastSeq),
      totalCycleBalls: cycleBalls.length,
      currentOver: currentOverNum,
      overInProgress,
      currentOverBalls: currentOverSummary?.balls || [],
      currentOverRuns: currentOverSummary?.runs || 0,
      striker: activeInn.batting.find((b) => b.name === activeInn.activePair.striker) || {
        name: activeInn.activePair.striker,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
      },
      nonStriker: activeInn.batting.find((b) => b.name === activeInn.activePair.nonStriker) || {
        name: activeInn.activePair.nonStriker,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
      },
      bowler: activeInn.bowling.find((b) => b.name === activeInn.currentBowler) || {
        name: activeInn.currentBowler,
        overs: '0.0',
        runs: 0,
        wickets: 0,
        economy: 0,
        maidens: 0,
      },
      recentBalls: activeInn.recentBalls,
      firstInningsSummaryLine: inn1.legalBalls > 0 || inn1.runs > 0
        ? `${inn1.battingTeam} ${inn1.runs}/${inn1.wickets} (${inn1.overs} ov)`
        : null,
    },
    innings: {
      1: {
        ...inn1,
        dismissedSet: undefined,
        nextBatterIndex: undefined,
      },
      2: {
        ...inn2,
        dismissedSet: undefined,
        nextBatterIndex: undefined,
      },
    },
    _internal: {
      1: { activePair: inn1.activePair, currentBowler: inn1.currentBowler, dismissedSet: inn1.dismissedSet, completed: inn1.completed, allOut: inn1.allOut, legalBalls: inn1.legalBalls },
      2: { activePair: inn2.activePair, currentBowler: inn2.currentBowler, dismissedSet: inn2.dismissedSet, completed: inn2.completed, allOut: inn2.allOut, legalBalls: inn2.legalBalls },
    },
    predictionWindow,
    inningsSummaries,
  };
}

export function isOverLocked(snapshot, inningsNum, overNum) {
  const { match, _internal, innings } = snapshot;
  if (match.status === 'completed') {
    return { locked: true, reason: 'Match is already completed.' };
  }
  if (![1, 2].includes(inningsNum)) {
    return { locked: true, reason: 'Innings must be 1 or 2.' };
  }
  if (!Number.isInteger(overNum) || overNum < 1 || overNum > match.maxOvers) {
    return { locked: true, reason: `Over must be an integer between 1 and ${match.maxOvers}.` };
  }
  if (inningsNum < snapshot.scoreboard.innings) {
    return { locked: true, reason: `Innings ${inningsNum} is already complete.` };
  }
  if (_internal[inningsNum].completed) {
    return { locked: true, reason: `Innings ${inningsNum} is already complete.` };
  }
  const hasBallInOver = innings[inningsNum].overSummaries.some((o) => o.over === overNum);
  if (hasBallInOver) {
    return { locked: true, reason: `Predictions for Innings ${inningsNum} Over ${overNum} are locked because the over has already started.` };
  }
  const expectedMinOver = Math.floor(_internal[inningsNum].legalBalls / 6) + 1;
  if (overNum < expectedMinOver) {
    return { locked: true, reason: `Over ${overNum} has already finished.` };
  }
  return { locked: false, reason: null };
}

export function buildGroundedFacts(snapshot) {
  const { match, scoreboard, innings } = snapshot;
  const allBatters = [];
  const allBowlers = [];

  for (const innNum of [1, 2]) {
    const inn = innings[innNum];
    if (inn.legalBalls === 0 && inn.runs === 0 && inn.batting.length === 0) continue;
    for (const b of inn.batting) {
      allBatters.push({
        innings: innNum,
        team: inn.battingTeam,
        name: b.name,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        strikeRate: b.strikeRate,
        isOut: b.isOut,
        dismissal: b.dismissal,
      });
    }
    for (const bw of inn.bowling) {
      allBowlers.push({
        innings: innNum,
        team: inn.bowlingTeam,
        name: bw.name,
        overs: bw.overs,
        legalBalls: bw.legalBalls,
        maidens: bw.maidens,
        runs: bw.runs,
        wickets: bw.wickets,
        economy: bw.economy,
        wides: bw.wides,
        noBalls: bw.noBalls,
        dots: bw.dots,
      });
    }
  }

  const topScorer = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] || null;
  const topSixHitter = [...allBatters].sort((a, b) => b.sixes - a.sixes || b.runs - a.runs)[0] || null;
  const topFourHitter = [...allBatters].sort((a, b) => b.fours - a.fours || b.runs - a.runs)[0] || null;
  const bestBowler =
    [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs || a.economy - b.economy)[0] || null;
  const bestEconomy =
    [...allBowlers]
      .filter((b) => b.legalBalls >= 6)
      .sort((a, b) => a.economy - b.economy || b.wickets - a.wickets)[0] ||
    [...allBowlers].sort((a, b) => a.economy - b.economy)[0] ||
    null;

  const roster = [
    ...match.teamA.batters,
    ...match.teamA.bowlers,
    ...match.teamB.batters,
    ...match.teamB.bowlers,
  ];

  return {
    matchId: match.id,
    title: match.title,
    venue: match.venue,
    format: match.format,
    maxOvers: match.maxOvers,
    status: match.status,
    cycle: match.cycle,
    toss: match.toss?.text || null,
    result: scoreboard.resultText,
    totalBallsBowled: scoreboard.totalCycleBalls,
    currentScoreboard: {
      innings: scoreboard.innings,
      battingTeam: scoreboard.battingTeamName,
      bowlingTeam: scoreboard.bowlingTeamName,
      runs: scoreboard.runs,
      wickets: scoreboard.wickets,
      overs: scoreboard.overs,
      runRate: scoreboard.runRate,
      target: scoreboard.target,
      runsNeeded: scoreboard.runsNeeded,
      ballsRemaining: scoreboard.ballsRemaining,
      requiredRunRate: scoreboard.requiredRunRate,
    },
    innings1: {
      battingTeam: innings[1].battingTeamName,
      code: innings[1].battingTeam,
      runs: innings[1].runs,
      wickets: innings[1].wickets,
      overs: innings[1].overs,
      runRate: innings[1].runRate,
      fours: innings[1].fours,
      sixes: innings[1].sixes,
      dots: innings[1].dots,
      extras: innings[1].extras,
      completed: innings[1].completed,
      overSummaries: innings[1].overSummaries.map(({ over, bowler, runs, wickets, bucket }) => ({
        over,
        bowler,
        runs,
        wickets,
        bucket,
      })),
      fallOfWickets: innings[1].fallOfWickets,
    },
    innings2: {
      battingTeam: innings[2].battingTeamName,
      code: innings[2].battingTeam,
      runs: innings[2].runs,
      wickets: innings[2].wickets,
      overs: innings[2].overs,
      runRate: innings[2].runRate,
      fours: innings[2].fours,
      sixes: innings[2].sixes,
      dots: innings[2].dots,
      extras: innings[2].extras,
      completed: innings[2].completed,
      overSummaries: innings[2].overSummaries.map(({ over, bowler, runs, wickets, bucket }) => ({
        over,
        bowler,
        runs,
        wickets,
        bucket,
      })),
      fallOfWickets: innings[2].fallOfWickets,
    },
    leaders: {
      topScorer,
      bestBowler,
      bestEconomy,
      topSixHitter,
      topFourHitter,
    },
    batters: allBatters,
    bowlers: allBowlers,
    roster: Array.from(new Set(roster)),
  };
}
