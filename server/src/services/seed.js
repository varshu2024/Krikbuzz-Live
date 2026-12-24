import crypto from 'node:crypto';
import { createSeedMatches } from '../data/teams.js';
import { hashPassword } from './auth.js';

export async function seedDatabase(db, config, simulator = null) {
  const now = new Date().toISOString();

  // 1. Seed admin account idempotently
  const existingAdmin = await db.get('SELECT id, role FROM users WHERE email = ?', [config.adminEmail]);
  if (!existingAdmin) {
    await db.run(
      'INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [
        crypto.randomUUID(),
        config.adminEmail,
        hashPassword(config.adminPassword),
        config.adminName,
        'admin',
        now,
      ]
    );
  } else if (existingAdmin.role !== 'admin') {
    await db.run('UPDATE users SET role = ? WHERE id = ?', ['admin', existingAdmin.id]);
  }

  // 2. Seed matches idempotently
  const seedMatches = createSeedMatches(config.demoMaxOvers);
  for (const m of seedMatches) {
    await db.run(
      `INSERT INTO matches (
        id, title, short_title, venue, format, max_overs, team_a_json, team_b_json,
        toss_json, status, cycle, last_seq, is_demo, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO NOTHING`,
      [
        m.id,
        m.title,
        m.short_title,
        m.venue,
        m.format,
        m.max_overs,
        m.team_a_json,
        m.team_b_json,
        m.toss_json,
        m.status,
        m.cycle,
        m.last_seq,
        m.is_demo,
        m.created_at,
        m.updated_at,
      ]
    );
  }

  // 3. Seed 12 balls for ind-aus-t20 if empty so switching matches shows immediate action
  if (simulator) {
    const indCount = await db.get('SELECT COUNT(*) AS cnt FROM balls WHERE match_id = ?', ['ind-aus-t20']);
    if (Number(indCount?.cnt ?? 0) === 0) {
      for (let i = 0; i < 12; i += 1) {
        await simulator.bowlOneBall('ind-aus-t20', { allowAutoReset: false });
      }
    }
  }
}
