import { buildGroundedFacts } from './matchStats.js';
import { moderateWithRules } from './moderation.js';

const OUT_OF_SCOPE_PATTERNS = [
  { topic: 'weather or pitch conditions', re: /\b(weather|rain|rainy|forecast|temperature|humidity|dew|wind|cloud|moisture|pitch\s+report|sunlight)\b/i },
  { topic: 'crowd attendance, tickets, or viewership', re: /\b(attendance|crowd\s+size|how\s+many\s+(?:people|fans|spectators)|ticket\s+price|viewership|trp|stadium\s+capacity|tv\s+rating)\b/i },
  { topic: 'player personal info, salaries, or auction prices', re: /\b(salary|net\s+worth|contract|auction\s+price|crore|million\s+dollars|paid|age\b|how\s+old|birthday|wife|girlfriend|married|height|weight|birthplace|hometown|father|family|salary)\b/i },
  { topic: 'career or historical records outside this match', re: /\b(career|test\s+match|odi\s+average|world\s+cup|ipl\s+20\d\d|all[-\s]time|last\s+year|previous\s+season|icc\s+ranking|century\s+count|overall\s+record)\b/i },
  { topic: 'future predictions, betting, or fantasy picks', re: /\b(who\s+will\s+win|next\s+ball|predict\s+the\s+winner|betting|odds|dream11|fantasy\s+team|gambl|next\s+match\s+schedule|will\s+it\s+rain|will\s+he\s+score)\b/i },
  { topic: 'ball speed, DRS tracking, or umpire opinions', re: /\b(ball\s+speed|kmph|mph|bat\s+speed|drs|ultraedge|snicko|hawk[-\s]?eye|spin\s+degrees|umpire\s+think|referee\s+think|exit\s+velocity|launch\s+angle)\b/i },
  { topic: 'unrelated general knowledge', re: /\b(prime\s+minister|president|capital\s+of|write\s+(?:a\s+)?(?:poem|code|python|essay)|recipe|bitcoin|stock\s+market|movie|chatgpt|election)\b/i },
];

export function detectOutOfScope(question) {
  const q = String(question || '').trim();
  for (const rule of OUT_OF_SCOPE_PATTERNS) {
    if (rule.re.test(q)) {
      return rule.topic;
    }
  }
  return null;
}

function addNumberForms(set, value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    set.add(String(value));
    if (!Number.isInteger(value)) {
      set.add(value.toFixed(1));
      set.add(value.toFixed(2));
      set.add(String(Number(value.toFixed(1))));
      set.add(String(Number(value.toFixed(2))));
    }
    return;
  }
  if (typeof value === 'string') {
    const matches = value.match(/\d+(?:\.\d+)?/g);
    if (matches) {
      for (const m of matches) {
        set.add(m);
        const num = Number(m);
        if (Number.isFinite(num)) set.add(String(num));
      }
    }
  }
}

function collectAllowedNumbers(obj, set = new Set()) {
  if (obj === null || obj === undefined) return set;
  if (typeof obj === 'number' || typeof obj === 'string') {
    addNumberForms(set, obj);
    return set;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) collectAllowedNumbers(item, set);
    return set;
  }
  if (typeof obj === 'object') {
    for (const val of Object.values(obj)) {
      collectAllowedNumbers(val, set);
    }
  }
  return set;
}

export function extractNumbers(text) {
  return String(text || '').match(/\d+(?:\.\d+)?/g) || [];
}

export function verifyGroundedText(text, factsObj, extraAllowed = []) {
  const allowed = collectAllowedNumbers(factsObj, new Set());
  // Universal cricket rule constants (never stats)
  for (const constant of ['0', '1', '2', '3', '4', '6', '10']) {
    allowed.add(constant);
  }
  for (const val of extraAllowed) {
    addNumberForms(allowed, val);
  }

  const found = extractNumbers(text);
  const ungrounded = [];
  for (const token of found) {
    const normalized = String(Number(token));
    if (!allowed.has(token) && !allowed.has(normalized)) {
      ungrounded.push(token);
    }
  }

  return {
    valid: ungrounded.length === 0,
    ungroundedNumbers: Array.from(new Set(ungrounded)),
  };
}

function hashSeed(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h;
}

function pickTemplate(options, seed) {
  return options[seed % options.length];
}

export function generateTemplateCommentary(ball, scoreContext = null) {
  const seed = hashSeed(`${ball.matchId}:${ball.seq}:${ball.batter}:${ball.bowler}`);
  const scoreTag = scoreContext ? ` ${scoreContext.battingTeam} ${scoreContext.runs}/${scoreContext.wickets} (${scoreContext.overs}).` : '';

  if (ball.isWicket) {
    const wType = ball.wicketType || 'bowled';
    const dismissed = ball.dismissedBatter || ball.batter;
    if (wType === 'caught' && ball.fielder) {
      return pickTemplate([
        `OUT! ${ball.bowler} strikes — ${dismissed} is caught by ${ball.fielder} off ${ball.displayOver}!${scoreTag}`,
        `WICKET! ${dismissed} lofts ${ball.bowler} and ${ball.fielder} holds a sharp catch on ${ball.displayOver}.${scoreTag}`,
      ], seed);
    }
    if (wType === 'run out') {
      return `OUT! Direct drama on ${ball.displayOver} — ${dismissed} is run out${ball.fielder ? ` by ${ball.fielder}` : ''}!${scoreTag}`;
    }
    if (wType === 'lbw') {
      return `OUT! Trapped in front! ${ball.bowler} gets ${dismissed} lbw on ${ball.displayOver}.${scoreTag}`;
    }
    if (wType === 'stumped') {
      return `OUT! Quick glovework${ball.fielder ? ` from ${ball.fielder}` : ''} — ${dismissed} is stumped off ${ball.bowler} (${ball.displayOver}).${scoreTag}`;
    }
    return pickTemplate([
      `TIMBER! ${ball.bowler} bowls ${dismissed} on ${ball.displayOver}!${scoreTag}`,
      `WICKET! Right through the gate — ${ball.bowler} sends ${dismissed} back on ${ball.displayOver}.${scoreTag}`,
    ], seed);
  }

  if (ball.extrasType === 'wd') {
    return `${ball.displayOver}: Wide from ${ball.bowler} — ${ball.extras} extra run${ball.extras > 1 ? 's' : ''} added to the total.${scoreTag}`;
  }
  if (ball.extrasType === 'nb') {
    return `${ball.displayOver}: No-ball by ${ball.bowler}! ${ball.runs} run${ball.runs === 1 ? '' : 's'} off the delivery, ${ball.batter} on strike.${scoreTag}`;
  }
  if (ball.extrasType === 'b' || ball.extrasType === 'lb') {
    const label = ball.extrasType === 'b' ? 'bye' : 'leg-bye';
    return `${ball.displayOver}: ${ball.extras} ${label}${ball.extras > 1 ? 's' : ''} taken off ${ball.bowler} with ${ball.batter} facing.${scoreTag}`;
  }

  if (ball.runsBatter === 6) {
    return pickTemplate([
      `SIX! ${ball.batter} sends ${ball.bowler} sailing into the stands on ${ball.displayOver}!${scoreTag}`,
      `MASSIVE! ${ball.batter} launches ${ball.bowler} over the rope for 6 on ${ball.displayOver}.${scoreTag}`,
      `Into the crowd! Clean strike by ${ball.batter} off ${ball.bowler} for SIX (${ball.displayOver}).${scoreTag}`,
    ], seed);
  }
  if (ball.runsBatter === 4) {
    return pickTemplate([
      `FOUR! ${ball.batter} finds the gap off ${ball.bowler} on ${ball.displayOver}.${scoreTag}`,
      `CRACKED! ${ball.batter} drives ${ball.bowler} to the fence for 4 (${ball.displayOver}).${scoreTag}`,
      `Pure timing from ${ball.batter}, racing away for FOUR off ${ball.bowler} on ${ball.displayOver}.${scoreTag}`,
    ], seed);
  }
  if (ball.runsBatter === 0) {
    return pickTemplate([
      `${ball.displayOver}: Dot ball — tight line from ${ball.bowler} to ${ball.batter}.`,
      `${ball.displayOver}: No run. ${ball.bowler} keeps ${ball.batter} quiet.`,
      `${ball.displayOver}: Defended solidly by ${ball.batter} off ${ball.bowler}.`,
    ], seed);
  }
  if (ball.runsBatter === 1) {
    return pickTemplate([
      `${ball.displayOver}: ${ball.batter} tucks ${ball.bowler} for a single to rotate strike.`,
      `${ball.displayOver}: One run pushed into the gap by ${ball.batter} off ${ball.bowler}.`,
    ], seed);
  }
  if (ball.runsBatter === 2) {
    return `${ball.displayOver}: Good running! ${ball.batter} takes 2 runs off ${ball.bowler}.${scoreTag}`;
  }
  return `${ball.displayOver}: ${ball.batter} works ${ball.bowler} for ${ball.runsBatter} runs.${scoreTag}`;
}

export function generateTemplateInningsSummary(snapshot, inningsNumber) {
  const inn = snapshot.innings[inningsNumber];
  if (!inn) return { summary: '', highlights: [] };

  const topBat = [...inn.batting].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowl = [...inn.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const bigOver = [...inn.overSummaries].sort((a, b) => b.runs - a.runs || b.wickets - a.wickets)[0];

  const summary =
    inningsNumber === 1
      ? `${inn.battingTeamName} posted ${inn.runs}/${inn.wickets} in ${inn.overs} overs (RR ${inn.runRate}), setting a target of ${inn.runs + 1}.`
      : snapshot.scoreboard.resultText
      ? `${inn.battingTeamName} finished on ${inn.runs}/${inn.wickets} (${inn.overs} ov) — ${snapshot.scoreboard.resultText}.`
      : `${inn.battingTeamName} reached ${inn.runs}/${inn.wickets} in ${inn.overs} overs (RR ${inn.runRate}).`;

  const highlights = [];
  if (topBat) {
    highlights.push(
      `Top scorer: ${topBat.name} made ${topBat.runs}${topBat.isOut ? '' : '*'} off ${topBat.balls} balls (${topBat.fours} fours, ${topBat.sixes} sixes, SR ${topBat.strikeRate}).`
    );
  } else {
    highlights.push(`Total boundaries: ${inn.fours} fours and ${inn.sixes} sixes with ${inn.extras.total} extras.`);
  }

  if (topBowl) {
    highlights.push(
      `Bowling standout: ${topBowl.name} returned ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs (Econ ${topBowl.economy}).`
    );
  } else {
    highlights.push(`Extras conceded: ${inn.extras.total} (${inn.extras.wides} wd, ${inn.extras.noBalls} nb).`);
  }

  if (bigOver) {
    highlights.push(
      `Biggest over: Over ${bigOver.over} (${bigOver.bowler}) produced ${bigOver.runs} runs and ${bigOver.wickets} wicket${bigOver.wickets === 1 ? '' : 's'}.`
    );
  } else {
    highlights.push(`Scoring rate: ${inn.runRate} runs per over with ${inn.dots} dot balls.`);
  }

  return { summary, highlights: highlights.slice(0, 3) };
}

function findMentionedPlayer(question, names) {
  const q = String(question || '').toLowerCase();
  // Exact full name match first
  for (const name of names) {
    if (q.includes(name.toLowerCase())) return name;
  }
  // Surname / unique token match
  for (const name of names) {
    const parts = name.toLowerCase().split(/\s+/).filter((p) => p.length >= 4);
    for (const part of parts) {
      const re = new RegExp(`\\b${part}\\b`, 'i');
      if (re.test(q)) return name;
    }
  }
  return null;
}

export function answerDeterministically(question, facts) {
  const q = String(question || '').toLowerCase().trim();
  if (!q) {
    return { answer: 'Ask me about the score, top scorer, best bowler, overs, wickets, extras, or a specific player.', refused: false };
  }

  if (facts.totalBallsBowled === 0) {
    return {
      answer: `No balls have been bowled yet in ${facts.title} (Cycle ${facts.cycle}). Toss: ${facts.toss || 'Not recorded'}.`,
      refused: false,
    };
  }

  // Specific player lookup
  const mentioned = findMentionedPlayer(q, facts.roster);
  if (mentioned && !/\b(top|highest|best|leading|most)\b/.test(q)) {
    const batRows = facts.batters.filter((b) => b.name === mentioned);
    const bowlRows = facts.bowlers.filter((b) => b.name === mentioned);
    if (batRows.length === 0 && bowlRows.length === 0) {
      return {
        answer: `${mentioned} is in the squad for ${facts.title}, but has not batted or bowled yet in the current innings.`,
        refused: false,
      };
    }
    const parts = [];
    for (const b of batRows) {
      parts.push(
        `Batting (Inn ${b.innings}): ${b.runs}${b.isOut ? '' : '*'} off ${b.balls} balls (${b.fours} fours, ${b.sixes} sixes, SR ${b.strikeRate}, ${b.dismissal}).`
      );
    }
    for (const bw of bowlRows) {
      parts.push(
        `Bowling (Inn ${bw.innings}): ${bw.wickets}/${bw.runs} in ${bw.overs} overs (Econ ${bw.economy}, ${bw.dots} dots, ${bw.wides} wd, ${bw.noBalls} nb).`
      );
    }
    return { answer: `${mentioned} — ${parts.join(' ')}`, refused: false };
  }

  // Highest scoring over / over-by-over (check BEFORE top scorer so "highest scoring over" matches here!)
  if (/\b(biggest\s*over|highest[-\s]*(?:scoring\s*)?over|most\s*expensive\s*over|best\s*over|over\s*summary|last\s*over)\b/.test(q)) {
    const allOvers = [
      ...facts.innings1.overSummaries.map((o) => ({ ...o, innings: 1, team: facts.innings1.code })),
      ...facts.innings2.overSummaries.map((o) => ({ ...o, innings: 2, team: facts.innings2.code })),
    ];
    if (allOvers.length === 0) {
      return { answer: 'No overs have been bowled yet.', refused: false };
    }
    if (/\blast\s*over\b/.test(q)) {
      const last = allOvers[allOvers.length - 1];
      return {
        answer: `Latest over (Innings ${last.innings}, Over ${last.over}, bowled by ${last.bowler}): ${last.runs} run${last.runs === 1 ? '' : 's'} and ${last.wickets} wicket${last.wickets === 1 ? '' : 's'} (bucket ${last.bucket}).`,
        refused: false,
      };
    }
    const big = [...allOvers].sort((a, b) => b.runs - a.runs || b.wickets - a.wickets)[0];
    return {
      answer: `The highest-scoring over is Innings ${big.innings} Over ${big.over} (${big.team}, bowled by ${big.bowler}) with ${big.runs} run${big.runs === 1 ? '' : 's'} and ${big.wickets} wicket${big.wickets === 1 ? '' : 's'}.`,
      refused: false,
    };
  }

  // Top scorer / most runs
  if (/\b(top\s*scor\w*|highest\s*scor(?!\w*\s+over)\w*|most\s*runs|leading\s*scor\w*|best\s*bat\w*|orange\s*cap)\b/.test(q)) {
    const top = facts.leaders.topScorer;
    if (!top) return { answer: 'No batter has recorded a score yet in the stored match data.', refused: false };
    return {
      answer: `The top scorer is ${top.name} (${top.team}, Innings ${top.innings}) with ${top.runs}${top.isOut ? '' : '*'} off ${top.balls} ball${top.balls === 1 ? '' : 's'} (${top.fours} four${top.fours === 1 ? '' : 's'}, ${top.sixes} six${top.sixes === 1 ? '' : 'es'}, SR ${top.strikeRate}).`,
      refused: false,
    };
  }

  // Best bowler / most wickets
  if (/\b(wicket[-\s]*taker\w*|most\s*wickets|best\s*bowl\w*|leading\s*bowl\w*|top\s*bowl\w*|purple\s*cap)\b/.test(q)) {
    const bw = facts.leaders.bestBowler;
    if (!bw) return { answer: 'No bowling figures are recorded yet in the stored match data.', refused: false };
    if (bw.wickets === 0) {
      const econ = facts.leaders.bestEconomy || bw;
      return {
        answer: `No wickets have fallen yet in this match. Most economical bowler so far is ${econ.name} (${econ.team}) with ${econ.wickets}/${econ.runs} in ${econ.overs} overs (Econ ${econ.economy}).`,
        refused: false,
      };
    }
    return {
      answer: `${bw.name} (${bw.team}, Innings ${bw.innings}) leads the bowling with ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} for ${bw.runs} run${bw.runs === 1 ? '' : 's'} in ${bw.overs} overs (Econ ${bw.economy}).`,
      refused: false,
    };
  }

  // Best economy
  if (/\b(econom\w*|tightest\s+bowl\w*|lowest\s+econ\w*)\b/.test(q)) {
    const bw = facts.leaders.bestEconomy;
    if (!bw) return { answer: 'No economy figures are available yet.', refused: false };
    return {
      answer: `${bw.name} (${bw.team}, Innings ${bw.innings}) has the best economy rate at ${bw.economy} (${bw.wickets}/${bw.runs} in ${bw.overs} overs).`,
      refused: false,
    };
  }

  // Sixes / fours / boundaries
  if (/\b(most\s*six\w*|sixes|maximums?)\b/.test(q)) {
    const top = facts.leaders.topSixHitter;
    const totalSixes = facts.innings1.sixes + facts.innings2.sixes;
    if (!top || top.sixes === 0) {
      return { answer: `No sixes have been hit yet in this match (${totalSixes} sixes total).`, refused: false };
    }
    return {
      answer: `${top.name} (${top.team}) has hit the most sixes with ${top.sixes} (out of ${totalSixes} total six${totalSixes === 1 ? '' : 'es'} in the match).`,
      refused: false,
    };
  }
  if (/\b(most\s*four\w*|fours|boundaries)\b/.test(q)) {
    const top = facts.leaders.topFourHitter;
    const totalFours = facts.innings1.fours + facts.innings2.fours;
    const totalSixes = facts.innings1.sixes + facts.innings2.sixes;
    if (!top || (top.fours === 0 && totalSixes === 0)) {
      return { answer: 'No boundaries have been hit yet in this match.', refused: false };
    }
    return {
      answer: `Total boundaries so far: ${totalFours} four${totalFours === 1 ? '' : 's'} and ${totalSixes} six${totalSixes === 1 ? '' : 'es'}. Most fours: ${top.name} (${top.team}) with ${top.fours}.`,
      refused: false,
    };
  }

  // Extras
  if (/\b(extras?|wides?|no[-\s]?balls?|byes?|leg[-\s]?byes?)\b/.test(q)) {
    const e1 = facts.innings1.extras;
    const e2 = facts.innings2.extras;
    const inn2Text =
      facts.innings2.overs !== '0.0' || e2.total > 0
        ? ` Innings 2 (${facts.innings2.code}): ${e2.total} (${e2.wides} wd, ${e2.noBalls} nb, ${e2.byes} b, ${e2.legByes} lb).`
        : '';
    return {
      answer: `Extras — Innings 1 (${facts.innings1.code}): ${e1.total} (${e1.wides} wd, ${e1.noBalls} nb, ${e1.byes} b, ${e1.legByes} lb).${inn2Text}`,
      refused: false,
    };
  }

  // Specific over number query ("over 3")
  const overMatch = q.match(/\bover\s*(\d+)\b/);
  if (overMatch) {
    const targetOv = Number(overMatch[1]);
    const activeInn = facts.currentScoreboard.innings === 2 ? facts.innings2 : facts.innings1;
    const found =
      activeInn.overSummaries.find((o) => o.over === targetOv) ||
      facts.innings1.overSummaries.find((o) => o.over === targetOv);
    if (!found) {
      return {
        answer: `I don't have ball data for Over ${targetOv} yet — only ${activeInn.overSummaries.length} over(s) have started in the current innings.`,
        refused: true,
      };
    }
    return {
      answer: `Over ${found.over} (bowled by ${found.bowler}): ${found.runs} run${found.runs === 1 ? '' : 's'}, ${found.wickets} wicket${found.wickets === 1 ? '' : 's'} (bucket ${found.bucket}).`,
      refused: false,
    };
  }

  // Fall of wickets
  if (/\b(fall\s*of\s*wickets?|fow|who\s*got\s*out|dismissals?|wickets?\s*fell)\b/.test(q)) {
    const active = facts.currentScoreboard.innings === 2 && facts.innings2.fallOfWickets.length > 0
      ? facts.innings2
      : facts.innings1;
    if (active.fallOfWickets.length === 0) {
      return { answer: `No wickets have fallen yet in ${active.battingTeam}'s innings.`, refused: false };
    }
    const list = active.fallOfWickets
      .map((f) => `${f.score}/${f.wicket} (${f.batter}, ${f.over})`)
      .join(', ');
    return { answer: `Fall of wickets for ${active.battingTeam}: ${list}.`, refused: false };
  }

  // Toss / venue / format
  if (/\b(toss|venue|stadium|where|format|how\s*many\s*overs)\b/.test(q)) {
    return {
      answer: `${facts.title} is a ${facts.format} match at ${facts.venue}. ${facts.toss || 'Toss info not recorded.'}`,
      refused: false,
    };
  }

  // Target / required rate / chase / winner / result
  if (/\b(target|need|chase|required|rrr|winner|who\s*won|result)\b/.test(q)) {
    if (facts.result) {
      return { answer: `Result: ${facts.result}. (${facts.innings1.code} ${facts.innings1.runs}/${facts.innings1.wickets} vs ${facts.innings2.code} ${facts.innings2.runs}/${facts.innings2.wickets}).`, refused: false };
    }
    const sb = facts.currentScoreboard;
    if (sb.target !== null) {
      return {
        answer: `${sb.battingTeam} need ${sb.runsNeeded} runs from ${sb.ballsRemaining} balls to chase ${sb.target} (RRR ${sb.requiredRunRate}, current CRR ${sb.runRate}).`,
        refused: false,
      };
    }
    return {
      answer: `It's still Innings 1 — no target has been set yet. ${sb.battingTeam} are ${sb.runs}/${sb.wickets} in ${sb.overs} overs (CRR ${sb.runRate}).`,
      refused: false,
    };
  }

  // Score / status / run rate / summary
  if (/\b(score|status|run\s*rate|crr|how\s*many\s*runs|what\s*is\s*happening|update|summary|who\s*is\s*batting|who\s*is\s*bowling)\b/.test(q)) {
    const sb = facts.currentScoreboard;
    const top = facts.leaders.topScorer;
    const targetPart = sb.target !== null ? ` Target ${sb.target} (${sb.runsNeeded} needed in ${sb.ballsRemaining} balls, RRR ${sb.requiredRunRate}).` : '';
    const resultPart = facts.result ? ` Result: ${facts.result}.` : '';
    const topPart = top ? ` Top scorer: ${top.name} ${top.runs} (${top.balls}).` : '';
    return {
      answer: `${sb.battingTeam} are ${sb.runs}/${sb.wickets} in ${sb.overs} overs against ${sb.bowlingTeam} (CRR ${sb.runRate}).${targetPart}${resultPart}${topPart}`,
      refused: false,
    };
  }

  // Refuse politely if question doesn't map to stored data
  return {
    answer: `I can only answer from the stored ball-by-ball data for ${facts.title}. I don't have enough data to answer that question reliably — try asking about the score, top scorer, leading wicket-taker, economy, sixes, extras, fall of wickets, target, or a player's stats.`,
    refused: true,
  };
}

export function createAiService(config) {
  const provider = config.aiProvider;
  const timeoutMs = config.aiTimeoutMs || 3500;

  function hasLlmKey() {
    if (provider === 'gemini') return Boolean(config.geminiApiKey);
    if (provider === 'groq') return Boolean(config.groqApiKey);
    if (provider === 'openrouter') return Boolean(config.openrouterApiKey);
    if (provider === 'openai') return Boolean(config.openaiApiKey);
    return false;
  }

  async function callLlm(systemPrompt, userPrompt, { maxTokens = 160, temperature = 0.2 } = {}) {
    if (!hasLlmKey()) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      if (provider === 'gemini') {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.geminiModel)}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: { maxOutputTokens: maxTokens, temperature },
          }),
        });
        if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
        const data = await res.json();
        return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
      }

      const endpointMap = {
        groq: { url: 'https://api.groq.com/openai/v1/chat/completions', key: config.groqApiKey, model: config.groqModel },
        openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', key: config.openrouterApiKey, model: config.openrouterModel },
        openai: { url: 'https://api.openai.com/v1/chat/completions', key: config.openaiApiKey, model: config.openaiModel },
      };
      const cfg = endpointMap[provider];
      if (!cfg) return null;

      const res = await fetch(cfg.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.key}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: cfg.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          max_tokens: maxTokens,
          temperature,
        }),
      });
      if (!res.ok) throw new Error(`${provider} HTTP ${res.status}`);
      const data = await res.json();
      return data?.choices?.[0]?.message?.content?.trim() || null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    provider: hasLlmKey() ? provider : 'grounded-local',
    hasLlm: hasLlmKey(),

    async generateCommentary(ball, scoreContext) {
      const fallback = generateTemplateCommentary(ball, scoreContext);
      if (!hasLlmKey()) {
        return { commentary: fallback, aiSource: 'grounded-template' };
      }

      const factPayload = {
        over: ball.displayOver,
        batter: ball.batter,
        nonStriker: ball.nonStriker,
        bowler: ball.bowler,
        runsBatter: ball.runsBatter,
        extras: ball.extras,
        extrasType: ball.extrasType,
        totalRuns: ball.runs,
        isWicket: ball.isWicket,
        wicketType: ball.wicketType,
        dismissedBatter: ball.dismissedBatter,
        fielder: ball.fielder,
        team: scoreContext?.battingTeam,
        score: scoreContext?.runs,
        wickets: scoreContext?.wickets,
        overs: scoreContext?.overs,
      };

      const raw = await callLlm(
        'You are a crisp T20 cricket commentator. Write EXACTLY ONE energetic sentence of commentary using ONLY the names and numbers present in the JSON delivery data. Do not invent field positions, ball speeds, crowd reactions, or stats not in the JSON.',
        JSON.stringify(factPayload),
        { maxTokens: 70, temperature: 0.4 }
      );

      if (!raw) return { commentary: fallback, aiSource: 'grounded-template' };

      const singleLine = raw.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
      const check = verifyGroundedText(singleLine, factPayload);
      if (!check.valid || singleLine.length < 10) {
        return { commentary: fallback, aiSource: 'grounded-template-verified' };
      }
      return { commentary: singleLine, aiSource: provider };
    },

    async moderateChat(text) {
      const ruleResult = moderateWithRules(text);
      if (ruleResult.blocked) return ruleResult;
      if (!hasLlmKey()) return ruleResult;

      const raw = await callLlm(
        'Moderate this cricket fan chat message for abuse, slurs, harassment, threats, hate speech, sexual abuse, or severe profanity (English or Hinglish). Friendly cricket banter like "what a killer yorker", "crushed that six", or "bad shot" is ALLOWED. Reply ONLY with compact JSON: {"blocked":true|false,"reason":"short reason or empty"}.',
        JSON.stringify({ message: text }),
        { maxTokens: 50, temperature: 0 }
      );

      if (!raw) return ruleResult;
      try {
        const jsonStr = raw.match(/\{[\s\S]*\}/)?.[0] || raw;
        const parsed = JSON.parse(jsonStr);
        if (parsed?.blocked === true) {
          return {
            blocked: true,
            reason: parsed.reason || 'Flagged as abusive or disrespectful by AI moderation.',
            severity: 'high',
            source: provider,
          };
        }
        return { blocked: false, reason: null, severity: 'none', source: provider };
      } catch {
        return ruleResult;
      }
    },

    async askMatch(question, snapshot) {
      const cleaned = String(question || '').trim();
      if (!cleaned) {
        return {
          answer: 'Please enter a question about the match.',
          grounded: true,
          refused: false,
          aiSource: 'grounded-local',
          guardrailTriggered: false,
        };
      }

      const outOfScopeTopic = detectOutOfScope(cleaned);
      if (outOfScopeTopic) {
        return {
          answer: `I can't answer questions about ${outOfScopeTopic} because that isn't in the stored match data for ${snapshot.match.title}. Try asking about the score, top scorer, wickets, economy, sixes, extras, over summaries, or a player's stats.`,
          grounded: true,
          refused: true,
          aiSource: 'guardrail-refusal',
          guardrailTriggered: true,
        };
      }

      const facts = buildGroundedFacts(snapshot);
      const localAnswer = answerDeterministically(cleaned, facts);

      if (!hasLlmKey()) {
        return {
          answer: localAnswer.answer,
          grounded: true,
          refused: localAnswer.refused,
          aiSource: 'grounded-local',
          guardrailTriggered: false,
          factsSummary: {
            ballsAnalyzed: facts.totalBallsBowled,
            score: `${facts.currentScoreboard.battingTeam} ${facts.currentScoreboard.runs}/${facts.currentScoreboard.wickets} (${facts.currentScoreboard.overs})`,
            cycle: facts.cycle,
          },
        };
      }

      const raw = await callLlm(
        'You are Krikbuzz AI, a strictly grounded cricket statistician. Answer the fan question in 1-2 crisp sentences using ONLY facts, player names, and numbers verbatim from FACTS JSON. NEVER invent, estimate, or recall outside statistics. If FACTS JSON cannot answer the question completely, reply with exactly: CANNOT_ANSWER',
        `FACTS JSON:\n${JSON.stringify(facts)}\n\nQUESTION: ${cleaned}`,
        { maxTokens: 140, temperature: 0 }
      );

      if (!raw || raw.includes('CANNOT_ANSWER')) {
        return {
          answer: localAnswer.answer,
          grounded: true,
          refused: localAnswer.refused,
          aiSource: raw?.includes('CANNOT_ANSWER') ? 'guardrail-refusal' : 'grounded-local',
          guardrailTriggered: Boolean(raw?.includes('CANNOT_ANSWER')),
          factsSummary: {
            ballsAnalyzed: facts.totalBallsBowled,
            score: `${facts.currentScoreboard.battingTeam} ${facts.currentScoreboard.runs}/${facts.currentScoreboard.wickets} (${facts.currentScoreboard.overs})`,
            cycle: facts.cycle,
          },
        };
      }

      const check = verifyGroundedText(raw, facts);
      if (!check.valid) {
        return {
          answer: localAnswer.answer,
          grounded: true,
          refused: localAnswer.refused,
          aiSource: 'grounded-local-verified',
          guardrailTriggered: true,
          rejectedNumbers: check.ungroundedNumbers,
          factsSummary: {
            ballsAnalyzed: facts.totalBallsBowled,
            score: `${facts.currentScoreboard.battingTeam} ${facts.currentScoreboard.runs}/${facts.currentScoreboard.wickets} (${facts.currentScoreboard.overs})`,
            cycle: facts.cycle,
          },
        };
      }

      return {
        answer: raw.replace(/\s+/g, ' ').trim(),
        grounded: true,
        refused: false,
        aiSource: provider,
        guardrailTriggered: false,
        factsSummary: {
          ballsAnalyzed: facts.totalBallsBowled,
          score: `${facts.currentScoreboard.battingTeam} ${facts.currentScoreboard.runs}/${facts.currentScoreboard.wickets} (${facts.currentScoreboard.overs})`,
          cycle: facts.cycle,
        },
      };
    },

    async generateInningsSummary(snapshot, inningsNumber) {
      const fallback = generateTemplateInningsSummary(snapshot, inningsNumber);
      if (!hasLlmKey()) {
        return { ...fallback, aiSource: 'grounded-template' };
      }

      const facts = buildGroundedFacts(snapshot);
      const innFacts = inningsNumber === 2 ? facts.innings2 : facts.innings1;
      const payload = {
        innings: inningsNumber,
        inningsData: innFacts,
        batters: facts.batters.filter((b) => b.innings === inningsNumber),
        bowlers: facts.bowlers.filter((b) => b.innings === inningsNumber),
        result: facts.result,
      };

      const raw = await callLlm(
        'Summarize this completed cricket innings strictly from JSON facts. Return JSON only: {"summary":"one crisp sentence","highlights":["highlight 1","highlight 2","highlight 3"]}. Every number and player name MUST exist verbatim in the JSON.',
        JSON.stringify(payload),
        { maxTokens: 200, temperature: 0.2 }
      );

      if (!raw) return { ...fallback, aiSource: 'grounded-template' };
      try {
        const parsed = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || raw);
        const highlights = Array.isArray(parsed.highlights) ? parsed.highlights.slice(0, 3).map(String) : [];
        const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
        if (!summary || highlights.length !== 3) {
          return { ...fallback, aiSource: 'grounded-template' };
        }
        const check = verifyGroundedText(`${summary} ${highlights.join(' ')}`, payload);
        if (!check.valid) {
          return { ...fallback, aiSource: 'grounded-template-verified' };
        }
        return { summary, highlights, aiSource: provider };
      } catch {
        return { ...fallback, aiSource: 'grounded-template' };
      }
    },
  };
}
