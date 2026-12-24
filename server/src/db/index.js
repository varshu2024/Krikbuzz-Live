import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_STATEMENTS } from './schema.js';

function toPgSql(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => {
    index += 1;
    return `$${index}`;
  });
}

function createSqliteAdapter(sqlitePath) {
  if (sqlitePath !== ':memory:') {
    fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });
  }
  const conn = new DatabaseSync(sqlitePath);
  conn.exec('PRAGMA journal_mode = WAL;');
  conn.exec('PRAGMA busy_timeout = 5000;');
  conn.exec('PRAGMA foreign_keys = ON;');

  let txDepth = 0;

  const executor = {
    async get(sql, params = []) {
      const row = conn.prepare(sql).get(...params);
      return row ?? null;
    },
    async all(sql, params = []) {
      return conn.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      const res = conn.prepare(sql).run(...params);
      return { changes: Number(res.changes ?? 0), lastInsertRowid: res.lastInsertRowid };
    },
    async exec(sql) {
      conn.exec(sql);
    },
  };

  return {
    dialect: 'sqlite',
    ...executor,
    async transaction(fn) {
      if (txDepth > 0) {
        return fn(executor);
      }
      txDepth += 1;
      conn.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(executor);
        conn.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          conn.exec('ROLLBACK');
        } catch {
          // ignore rollback error when already closed/rolled back
        }
        throw err;
      } finally {
        txDepth -= 1;
      }
    },
    isUniqueViolation(err) {
      const msg = String(err?.message || '');
      return (
        err?.code === 'ERR_SQLITE_ERROR' && /UNIQUE constraint failed/i.test(msg)
      ) || /UNIQUE constraint failed/i.test(msg);
    },
    async close() {
      conn.close();
    },
  };
}

async function createPostgresAdapter(databaseUrl) {
  const pgMod = await import('pg');
  const Pool = pgMod.default?.Pool || pgMod.Pool;
  const pool = new Pool({ connectionString: databaseUrl, max: 20 });

  function makeExecutor(client) {
    return {
      async get(sql, params = []) {
        const res = await client.query(toPgSql(sql), params);
        return res.rows[0] ?? null;
      },
      async all(sql, params = []) {
        const res = await client.query(toPgSql(sql), params);
        return res.rows;
      },
      async run(sql, params = []) {
        const res = await client.query(toPgSql(sql), params);
        return { changes: res.rowCount ?? 0, lastInsertRowid: null };
      },
      async exec(sql) {
        await client.query(sql);
      },
    };
  }

  const rootExec = makeExecutor(pool);

  return {
    dialect: 'postgres',
    ...rootExec,
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(makeExecutor(client));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      } finally {
        client.release();
      }
    },
    isUniqueViolation(err) {
      return err?.code === '23505';
    },
    async close() {
      await pool.end();
    },
  };
}

export async function createDatabase(config) {
  const db = config.databaseUrl
    ? await createPostgresAdapter(config.databaseUrl)
    : createSqliteAdapter(config.sqlitePath);

  for (const stmt of SCHEMA_STATEMENTS) {
    await db.exec(stmt);
  }

  return db;
}
