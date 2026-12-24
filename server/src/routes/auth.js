import crypto from 'node:crypto';
import { Router } from 'express';
import { hashPassword, sanitizeUser, signJwt, verifyPassword } from '../services/auth.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createAuthRouter({ db, config, requireAuth }) {
  const router = Router();

  router.post('/signup', async (req, res, next) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const name = String(req.body?.name || '').trim();

      if (!EMAIL_RE.test(email)) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
      }
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      }
      if (name.length < 2 || name.length > 60) {
        return res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
      }

      const existing = await db.get('SELECT id FROM users WHERE email = ?', [email]);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      // Security: always enforce 'fan' on self-signup, ignoring any client-supplied role
      const now = new Date().toISOString();
      const userRow = {
        id: crypto.randomUUID(),
        email,
        password_hash: hashPassword(password),
        name,
        role: 'fan',
        created_at: now,
      };

      try {
        await db.run(
          'INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [userRow.id, userRow.email, userRow.password_hash, userRow.name, userRow.role, userRow.created_at]
        );
      } catch (err) {
        if (db.isUniqueViolation(err)) {
          return res.status(409).json({ error: 'An account with this email already exists.' });
        }
        throw err;
      }

      const user = sanitizeUser(userRow);
      const token = signJwt({ sub: user.id, role: user.role, email: user.email }, config.jwtSecret, config.jwtExpiresInSeconds);
      return res.status(201).json({ token, user });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }

      const userRow = await db.get('SELECT * FROM users WHERE email = ?', [email]);
      if (!userRow || !verifyPassword(password, userRow.password_hash)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const user = sanitizeUser(userRow);
      const token = signJwt({ sub: user.id, role: user.role, email: user.email }, config.jwtSecret, config.jwtExpiresInSeconds);
      return res.status(200).json({ token, user });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', requireAuth, async (req, res) => {
    return res.status(200).json({ user: req.user });
  });

  return router;
}
