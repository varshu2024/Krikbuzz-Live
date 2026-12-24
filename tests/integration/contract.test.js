import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../../server/src/index.js';

function waitForWsMessages(ws, predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const collected = [];
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for WS messages; received ${collected.length}: ${JSON.stringify(collected.map((m) => ({ type: m.type, seq: m.seq })))}`));
    }, timeoutMs);

    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      collected.push(msg);
      if (predicate(collected, msg)) {
        clearTimeout(timer);
        resolve(collected);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function reqJson(baseUrl, path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('full Krikbuzz Live API & WebSocket contract suite', async () => {
  const srv = await startServer({
    port: 0,
    sqlitePath: ':memory:',
    autoStartDemoSim: false,
    demoMaxOvers: 2,
    aiProvider: 'none',
    redisUrl: '',
  });

  try {
    // 1. Health contract
    const health = await reqJson(srv.baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');

    // 2. Auth: signup (attempts role escalation -> server MUST force 'fan')
    const signup = await reqJson(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'fan1@test.dev', password: 'Password123', name: 'Asha Fan', role: 'admin' },
    });
    assert.equal(signup.status, 201);
    assert.ok(signup.data.token);
    assert.equal(signup.data.user.role, 'fan');
    assert.equal(signup.data.user.password_hash, undefined);
    const fanToken = signup.data.token;

    // Duplicate email rejected
    const dup = await reqJson(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'fan1@test.dev', password: 'Password123', name: 'Asha Dup' },
    });
    assert.equal(dup.status, 409);

    // Bad login rejected
    const badLogin = await reqJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'fan1@test.dev', password: 'wrong' },
    });
    assert.equal(badLogin.status, 401);

    // Admin login
    const adminLogin = await reqJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: srv.config.adminEmail, password: srv.config.adminPassword },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'admin');
    const adminToken = adminLogin.data.token;

    // 3. Matches list includes demo
    const matches = await reqJson(srv.baseUrl, '/api/matches');
    assert.equal(matches.status, 200);
    assert.ok(matches.data.matches.some((m) => m.id === 'demo'));

    // 4. Role enforcement on POST /api/matches/demo/simulate
    const simNoAuth = await reqJson(srv.baseUrl, '/api/matches/demo/simulate', { method: 'POST', body: {} });
    assert.equal(simNoAuth.status, 401);
    const simFan = await reqJson(srv.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      body: {},
      token: fanToken,
    });
    assert.equal(simFan.status, 403);

    // 5. Predictions BEFORE Over 1 starts (allowed) + no double prediction
    const pred1 = await reqJson(srv.baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      body: { innings: 1, over: 1, bucket: '6-10' },
      token: fanToken,
    });
    assert.equal(pred1.status, 201);

    const predDup = await reqJson(srv.baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      body: { innings: 1, over: 1, bucket: '0-5' },
      token: fanToken,
    });
    assert.equal(predDup.status, 409);

    // 6. Admin simulates 2 balls -> Over 1 is now LOCKED
    const sim1 = await reqJson(srv.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      body: { count: 2 },
      token: adminToken,
    });
    assert.equal(sim1.status, 200);
    assert.equal(sim1.data.balls.length, 2);

    const fan2 = await reqJson(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'fan2@test.dev', password: 'Password123', name: 'Ravi Fan' },
    });
    const predLocked = await reqJson(srv.baseUrl, '/api/matches/demo/predictions', {
      method: 'POST',
      body: { innings: 1, over: 1, bucket: '11+' },
      token: fan2.data.token,
    });
    assert.equal(predLocked.status, 409);

    // 7. REST ?since= replay
    const ballsAfter1 = await reqJson(srv.baseUrl, '/api/matches/demo/balls?since=1');
    assert.equal(ballsAfter1.status, 200);
    assert.equal(ballsAfter1.data.balls.length, 1);
    assert.equal(ballsAfter1.data.balls[0].seq, 2);

    // 8. WebSocket replay + live fan-out
    const ws = new WebSocket(`${srv.wsUrl}?matchId=demo&since=1`);
    const replayAndLivePromise = waitForWsMessages(
      ws,
      (msgs) => msgs.filter((m) => m.type === 'ball').length >= 3
    );
    await new Promise((resolve) => ws.on('open', resolve));

    // Simulate 2 more balls while WS is open
    await reqJson(srv.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      body: { count: 2 },
      token: adminToken,
    });

    const received = await replayAndLivePromise;
    const ballSeqs = received.filter((m) => m.type === 'ball').map((m) => m.seq);
    assert.deepEqual(ballSeqs, [2, 3, 4]);
    ws.close();

    // 9. Complete Over 1 -> prediction gets scored & leaderboard updates!
    await reqJson(srv.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      body: { action: 'over' },
      token: adminToken,
    });

    const lb = await reqJson(srv.baseUrl, '/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    assert.equal(lb.data.leaderboard.length, 1);
    assert.equal(lb.data.leaderboard[0].name, 'Asha Fan');
    assert.ok([0, 3, 10].includes(lb.data.leaderboard[0].points));

    // 10. G2: Finish Innings 1 -> verify innings summary with 3 highlights is persisted
    await reqJson(srv.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      body: { action: 'innings' },
      token: adminToken,
    });
    // Wait briefly for async setImmediate summary generation
    await new Promise((r) => setTimeout(r, 150));
    const snapAfterInn1 = await reqJson(srv.baseUrl, '/api/matches/demo');
    assert.equal(snapAfterInn1.data.inningsSummaries.length, 1);
    assert.equal(snapAfterInn1.data.inningsSummaries[0].highlights.length, 3);
    const seqBeforeReset = snapAfterInn1.data.match.lastSeq;

    // 11. Cycle reset keeps seq strictly monotonic
    const resetRes = await reqJson(srv.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      body: { action: 'reset' },
      token: adminToken,
    });
    assert.equal(resetRes.status, 200);
    const nextBall = await reqJson(srv.baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      body: { count: 1 },
      token: adminToken,
    });
    assert.ok(nextBall.data.ball.seq > seqBeforeReset);

    // 12. Chat: moderation (HTTP 422) + rate limit (5 per 10s -> 6th returns 429)
    const abusive = await reqJson(srv.baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      body: { text: 'you are an idiot fan' },
      token: fanToken,
    });
    assert.equal(abusive.status, 422);

    const abusiveHinglish = await reqJson(srv.baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      body: { text: 'abe bhosdike match fixed hai' },
      token: fan2.data.token,
    });
    assert.equal(abusiveHinglish.status, 422);

    // Use a fresh fan so abusive attempt doesn't consume quota
    const fan3 = await reqJson(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'fan3@test.dev', password: 'Password123', name: 'Kiran Fan' },
    });
    for (let i = 1; i <= 5; i += 1) {
      const okMsg = await reqJson(srv.baseUrl, '/api/matches/demo/chat', {
        method: 'POST',
        body: { text: `Great shot number ${i}!` },
        token: fan3.data.token,
      });
      assert.equal(okMsg.status, 201);
    }
    const rateLimited = await reqJson(srv.baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      body: { text: 'Message 6 should be blocked' },
      token: fan3.data.token,
    });
    assert.equal(rateLimited.status, 429);

    // 13. Ask the match: grounded stat + honest refusal
    const askTop = await reqJson(srv.baseUrl, '/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'Who is the top scorer?' },
    });
    assert.equal(askTop.status, 200);
    assert.equal(typeof askTop.data.answer, 'string');
    assert.ok(askTop.data.answer.length > 5);
    assert.equal(askTop.data.grounded, true);
    assert.equal(askTop.data.refused, false);
    assert.match(askTop.data.answer, /top scorer/i);

    const askWeather = await reqJson(srv.baseUrl, '/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'What is the weather and humidity at the stadium?' },
    });
    assert.equal(askWeather.status, 200);
    assert.equal(askWeather.data.refused, true);

    // 14. Web Push VAPID public key endpoint
    const vapid = await reqJson(srv.baseUrl, '/api/push/vapid-public-key');
    assert.equal(vapid.status, 200);
    assert.equal(vapid.data.enabled, true);
    assert.ok(vapid.data.publicKey);
  } finally {
    await new Promise((r) => setTimeout(r, 80));
    await srv.close();
  }
});
