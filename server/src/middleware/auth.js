import { sanitizeUser, verifyJwt } from '../services/auth.js';

export function createAuthMiddleware(db, config) {
  async function resolveUser(req) {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return null;
    const token = header.slice(7).trim();
    if (!token) return null;

    const payload = verifyJwt(token, config.jwtSecret);
    if (!payload?.sub) return null;

    // Always re-read role & user from DB so server-side role enforcement is authoritative
    const userRow = await db.get('SELECT id, email, name, role, created_at FROM users WHERE id = ?', [
      payload.sub,
    ]);
    if (!userRow) return null;
    return sanitizeUser(userRow);
  }

  async function requireAuth(req, res, next) {
    try {
      const user = await resolveUser(req);
      if (!user) {
        return res.status(401).json({ error: 'Authentication required. Provide a valid Bearer token.' });
      }
      req.user = user;
      return next();
    } catch (err) {
      return next(err);
    }
  }

  async function optionalAuth(req, _res, next) {
    try {
      req.user = await resolveUser(req);
      return next();
    } catch (err) {
      return next(err);
    }
  }

  function requireRole(role) {
    return (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      if (req.user.role !== role) {
        return res.status(403).json({ error: `Forbidden. This action requires the '${role}' role.` });
      }
      return next();
    };
  }

  return { requireAuth, optionalAuth, requireRole };
}
