import { Router } from 'express';

export function createAskRouter({ simulator, aiService, askLimiter, optionalAuth }) {
  const router = Router();

  router.post('/:id/ask', optionalAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const question = String(req.body?.question ?? '').trim();
      if (!question) {
        return res.status(400).json({ error: 'Please provide a non-empty "question".' });
      }
      if (question.length > 300) {
        return res.status(400).json({ error: 'Question must be 300 characters or fewer.' });
      }

      const key = req.user?.id || req.ip || 'anon';
      const rl = await askLimiter.check(`ask:${key}`);
      if (!rl.allowed) {
        return res.status(429).json({
          error: 'Too many AI questions right now. Please wait a few seconds.',
          retryAfterMs: rl.retryAfterMs,
        });
      }

      const state = await simulator.loadMatchState(matchId);
      if (!state) {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }

      const result = await aiService.askMatch(question, state.snapshot);
      return res.status(200).json({
        matchId,
        question,
        ...result,
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
