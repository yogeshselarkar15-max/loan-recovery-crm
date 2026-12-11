const fs = require('node:fs');
const path = require('node:path');
const { hashPassword } = require('./utils/password');

const DATABASE_URL = process.env.DATABASE_URL ? String(process.env.DATABASE_URL).trim() : '';
const isPg = Boolean(DATABASE_URL);

let sqliteDb = null;
let pgPool = null;

function toPgSql(sql) {
  let out = '';
  let idx = 0;
  let inSingle = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingle && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
      out += ch;
    } else if (ch === '?' && !inSingle) {
      idx++;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function sqlDate(expr) {
  return isPg ? `(${expr})::date` : `date(${expr})`;
}

function sqlToday() {
  return isPg ? 'CURRENT_DATE' : "date('now')";
}

async function queryAll(sql, params = []) {
  if (isPg) {
    const res = await pgPool.query(toPgSql(sql), params);
    return res.rows;
  }
  return sqliteDb.prepare(sql).all(...params);
}

async function queryGet(sql, params = []) {
  if (isPg) {
    const res = await pgPool.query(toPgSql(sql), params);
    return res.rows[0];
  }
  return sqliteDb.prepare(sql).get(...params);
}

async function queryRun(sql, params = []) {
  if (isPg) {
    const res = await pgPool.query(toPgSql(sql), params);
    return { changes: res.rowCount || 0 };
  }
  const info = sqliteDb.prepare(sql).run(...params);
  return { changes: info.changes || 0, lastInsertRowid: Number(info.lastInsertRowid) };
}

async function queryInsert(sql, params = []) {
  if (isPg) {
    const pgSql = /\bRETURNING\b/i.test(sql) ? toPgSql(sql) : `${toPgSql(sql)} RETURNING id`;
    const res = await pgPool.query(pgSql, params);
    return { lastInsertRowid: Number(res.rows[0]?.id) };
  }
  const info = sqliteDb.prepare(sql).run(...params);
  return { lastInsertRowid: Number(info.lastInsertRowid) };
}

function sqliteEnsureColumn(table, col, definition) {
  const cols = sqliteDb.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === col)) {
    sqliteDb.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${definition}`);
  }
}

async function initSqliteSchema() {
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_code TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      role TEXT NOT NULL CHECK(role IN ('admin', 'owner', 'tl', 'agent')),
      assigned_zone TEXT DEFAULT '',
      tl_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      monthly_target REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loan_cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_account_no TEXT NOT NULL UNIQUE,
      borrower_name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      alt_phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      city TEXT DEFAULT '',
      pincode TEXT DEFAULT '',
      area_zone TEXT DEFAULT '',
      bank_nbfc TEXT DEFAULT '',
      product_type TEXT DEFAULT 'Personal Loan',
      bucket_dpd TEXT DEFAULT '0-30',
      dpd_days INTEGER NOT NULL DEFAULT 0,
      emi_amount REAL NOT NULL DEFAULT 0,
      overdue_amount REAL NOT NULL DEFAULT 0,
      total_outstanding REAL NOT NULL DEFAULT 0,
      total_collected REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'New',
      assigned_tl_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      assigned_agent_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      last_visit_at TEXT DEFAULT NULL,
      next_followup_date TEXT DEFAULT NULL,
      ptp_date TEXT DEFAULT NULL,
      ptp_amount REAL DEFAULT NULL,
      settlement_amount REAL DEFAULT NULL,
      settlement_status TEXT DEFAULT '',
      latitude REAL DEFAULT NULL,
      longitude REAL DEFAULT NULL,
      batch_name TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL REFERENCES loan_cases(id) ON DELETE CASCADE,
      agent_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      visit_status TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      accuracy REAL,
      address_captured TEXT DEFAULT '',
      photo_path TEXT DEFAULT '',
      ptp_date TEXT DEFAULT NULL,
      ptp_amount REAL DEFAULT NULL,
      collected_amount REAL NOT NULL DEFAULT 0,
      payment_mode TEXT DEFAULT '',
      receipt_no TEXT DEFAULT '',
      capture_source TEXT DEFAULT 'camera',
      distance_from_case_m REAL DEFAULT NULL,
      remarks TEXT DEFAULT '',
      next_followup_date TEXT DEFAULT NULL,
      visited_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS case_activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL REFERENCES loan_cases(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      activity_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS agent_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      accuracy REAL DEFAULT NULL,
      battery_level REAL DEFAULT NULL,
      is_on_duty INTEGER NOT NULL DEFAULT 1,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS agent_live_status (
      agent_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      latitude REAL,
      longitude REAL,
      accuracy REAL DEFAULT NULL,
      battery_level REAL DEFAULT NULL,
      is_on_duty INTEGER NOT NULL DEFAULT 0,
      last_ping_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS agent_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      work_date TEXT NOT NULL,
      punch_in_at TEXT NOT NULL DEFAULT (datetime('now')),
      punch_in_lat REAL,
      punch_in_lng REAL,
      punch_in_photo TEXT DEFAULT '',
      punch_out_at TEXT DEFAULT NULL,
      punch_out_lat REAL,
      punch_out_lng REAL,
      punch_out_photo TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Present',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS geo_cache (
      cache_key TEXT PRIMARY KEY,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Upgrade legacy SQLite users CHECK constraint if created before TL role existed
  const usersMeta = sqliteDb.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
  if (usersMeta && usersMeta.sql && !usersMeta.sql.includes("'tl'")) {
    sqliteDb.exec('PRAGMA foreign_keys = OFF;');
    sqliteDb.exec(`
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        agent_code TEXT NOT NULL UNIQUE,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        full_name TEXT NOT NULL,
        phone TEXT DEFAULT '',
        email TEXT DEFAULT '',
        role TEXT NOT NULL CHECK(role IN ('admin', 'owner', 'tl', 'agent')),
        assigned_zone TEXT DEFAULT '',
        tl_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        monthly_target REAL NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO users_new (id, agent_code, username, password_hash, full_name, phone, email, role, assigned_zone, is_active, created_at, updated_at)
      SELECT id, agent_code, username, password_hash, full_name, phone, email, role, assigned_zone, is_active, created_at, updated_at FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
    `);
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
  }

  sqliteEnsureColumn('users', 'tl_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  sqliteEnsureColumn('users', 'monthly_target', 'REAL NOT NULL DEFAULT 0');
  sqliteEnsureColumn('loan_cases', 'assigned_tl_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  sqliteEnsureColumn('loan_cases', 'settlement_amount', 'REAL DEFAULT NULL');
  sqliteEnsureColumn('loan_cases', 'settlement_status', "TEXT DEFAULT ''");
  sqliteEnsureColumn('loan_cases', 'latitude', 'REAL DEFAULT NULL');
  sqliteEnsureColumn('loan_cases', 'longitude', 'REAL DEFAULT NULL');
  sqliteEnsureColumn('visits', 'receipt_no', "TEXT DEFAULT ''");
  sqliteEnsureColumn('visits', 'capture_source', "TEXT DEFAULT 'camera'");
  sqliteEnsureColumn('visits', 'distance_from_case_m', 'REAL DEFAULT NULL');

  sqliteDb.exec(`
    CREATE INDEX IF NOT EXISTS idx_users_tl ON users(tl_id);
    CREATE INDEX IF NOT EXISTS idx_cases_tl ON loan_cases(assigned_tl_id);
    CREATE INDEX IF NOT EXISTS idx_cases_agent ON loan_cases(assigned_agent_id);
    CREATE INDEX IF NOT EXISTS idx_cases_bank ON loan_cases(bank_nbfc);
    CREATE INDEX IF NOT EXISTS idx_cases_bucket ON loan_cases(bucket_dpd);
    CREATE INDEX IF NOT EXISTS idx_cases_zone ON loan_cases(area_zone);
    CREATE INDEX IF NOT EXISTS idx_cases_status ON loan_cases(status);
    CREATE INDEX IF NOT EXISTS idx_visits_case ON visits(case_id);
    CREATE INDEX IF NOT EXISTS idx_visits_agent_date ON visits(agent_id, visited_at);
    CREATE INDEX IF NOT EXISTS idx_locations_agent_time ON agent_locations(agent_id, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_attendance_agent_date ON agent_attendance(agent_id, work_date);
  `);
}

async function initPgSchema() {
  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      agent_code TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      role TEXT NOT NULL CHECK(role IN ('admin', 'owner', 'tl', 'agent')),
      assigned_zone TEXT DEFAULT '',
      tl_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      monthly_target DOUBLE PRECISION NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS loan_cases (
      id SERIAL PRIMARY KEY,
      loan_account_no TEXT NOT NULL UNIQUE,
      borrower_name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      alt_phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      city TEXT DEFAULT '',
      pincode TEXT DEFAULT '',
      area_zone TEXT DEFAULT '',
      bank_nbfc TEXT DEFAULT '',
      product_type TEXT DEFAULT 'Personal Loan',
      bucket_dpd TEXT DEFAULT '0-30',
      dpd_days INTEGER NOT NULL DEFAULT 0,
      emi_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      overdue_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      total_outstanding DOUBLE PRECISION NOT NULL DEFAULT 0,
      total_collected DOUBLE PRECISION NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'New',
      assigned_tl_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      assigned_agent_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      last_visit_at TIMESTAMPTZ DEFAULT NULL,
      next_followup_date TEXT DEFAULT NULL,
      ptp_date TEXT DEFAULT NULL,
      ptp_amount DOUBLE PRECISION DEFAULT NULL,
      settlement_amount DOUBLE PRECISION DEFAULT NULL,
      settlement_status TEXT DEFAULT '',
      latitude DOUBLE PRECISION DEFAULT NULL,
      longitude DOUBLE PRECISION DEFAULT NULL,
      batch_name TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS visits (
      id SERIAL PRIMARY KEY,
      case_id INTEGER NOT NULL REFERENCES loan_cases(id) ON DELETE CASCADE,
      agent_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      visit_status TEXT NOT NULL,
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      accuracy DOUBLE PRECISION,
      address_captured TEXT DEFAULT '',
      photo_path TEXT DEFAULT '',
      ptp_date TEXT DEFAULT NULL,
      ptp_amount DOUBLE PRECISION DEFAULT NULL,
      collected_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      payment_mode TEXT DEFAULT '',
      receipt_no TEXT DEFAULT '',
      capture_source TEXT DEFAULT 'camera',
      distance_from_case_m REAL DEFAULT NULL,
      remarks TEXT DEFAULT '',
      next_followup_date TEXT DEFAULT NULL,
      visited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS case_activities (
      id SERIAL PRIMARY KEY,
      case_id INTEGER NOT NULL REFERENCES loan_cases(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      activity_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      details TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS agent_locations (
      id SERIAL PRIMARY KEY,
      agent_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      latitude DOUBLE PRECISION NOT NULL,
      longitude DOUBLE PRECISION NOT NULL,
      accuracy DOUBLE PRECISION DEFAULT NULL,
      battery_level DOUBLE PRECISION DEFAULT NULL,
      is_on_duty INTEGER NOT NULL DEFAULT 1,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS agent_live_status (
      agent_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      accuracy DOUBLE PRECISION DEFAULT NULL,
      battery_level DOUBLE PRECISION DEFAULT NULL,
      is_on_duty INTEGER NOT NULL DEFAULT 0,
      last_ping_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS agent_attendance (
      id SERIAL PRIMARY KEY,
      agent_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      work_date TEXT NOT NULL,
      punch_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      punch_in_lat DOUBLE PRECISION,
      punch_in_lng DOUBLE PRECISION,
      punch_in_photo TEXT DEFAULT '',
      punch_out_at TIMESTAMPTZ DEFAULT NULL,
      punch_out_lat DOUBLE PRECISION,
      punch_out_lng DOUBLE PRECISION,
      punch_out_photo TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Present',
      notes TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS geo_cache (
      cache_key TEXT PRIMARY KEY,
      latitude DOUBLE PRECISION NOT NULL,
      longitude DOUBLE PRECISION NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Safe migrations for existing Supabase PostgreSQL databases
  await pgPool.query(`
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'owner', 'tl', 'agent'));
    ALTER TABLE users ADD COLUMN IF NOT EXISTS tl_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS monthly_target DOUBLE PRECISION NOT NULL DEFAULT 0;
    ALTER TABLE loan_cases ADD COLUMN IF NOT EXISTS assigned_tl_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE loan_cases ADD COLUMN IF NOT EXISTS settlement_amount DOUBLE PRECISION DEFAULT NULL;
    ALTER TABLE loan_cases ADD COLUMN IF NOT EXISTS settlement_status TEXT DEFAULT '';
    ALTER TABLE loan_cases ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION DEFAULT NULL;
    ALTER TABLE loan_cases ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION DEFAULT NULL;
    ALTER TABLE visits ADD COLUMN IF NOT EXISTS receipt_no TEXT DEFAULT '';
    ALTER TABLE visits ADD COLUMN IF NOT EXISTS capture_source TEXT DEFAULT 'camera';
    ALTER TABLE visits ADD COLUMN IF NOT EXISTS distance_from_case_m DOUBLE PRECISION DEFAULT NULL;

    CREATE INDEX IF NOT EXISTS idx_users_tl ON users(tl_id);
    CREATE INDEX IF NOT EXISTS idx_cases_tl ON loan_cases(assigned_tl_id);
    CREATE INDEX IF NOT EXISTS idx_cases_agent ON loan_cases(assigned_agent_id);
    CREATE INDEX IF NOT EXISTS idx_cases_bank ON loan_cases(bank_nbfc);
    CREATE INDEX IF NOT EXISTS idx_cases_bucket ON loan_cases(bucket_dpd);
    CREATE INDEX IF NOT EXISTS idx_cases_zone ON loan_cases(area_zone);
    CREATE INDEX IF NOT EXISTS idx_cases_status ON loan_cases(status);
    CREATE INDEX IF NOT EXISTS idx_visits_case ON visits(case_id);
    CREATE INDEX IF NOT EXISTS idx_visits_agent_date ON visits(agent_id, visited_at);
    CREATE INDEX IF NOT EXISTS idx_locations_agent_time ON agent_locations(agent_id, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_attendance_agent_date ON agent_attendance(agent_id, work_date);
  `);
}

async function seedDefaultAdmin() {
  const existingAdmin = await queryGet("SELECT id FROM users WHERE role IN ('admin', 'owner') LIMIT 1");
  if (!existingAdmin) {
    const username = process.env.ADMIN_USERNAME || 'admin';
    const password = process.env.ADMIN_PASSWORD || 'Admin@123';
    const fullName = process.env.ADMIN_NAME || 'Company Owner';
    await queryInsert(
      `INSERT INTO users (agent_code, username, password_hash, full_name, phone, email, role, assigned_zone, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 'admin', 'ALL', 1)`,
      ['OWNER01', username, hashPassword(password), fullName, '', '']
    );
  }
}

async function initDb() {
  if (isPg) {
    const { Pool, types } = require('pg');
    types.setTypeParser(20, (val) => Number(val));
    types.setTypeParser(1700, (val) => Number(val));

    pgPool = new Pool({
      connectionString: DATABASE_URL,
      ssl: DATABASE_URL.includes('localhost') || DATABASE_URL.includes('127.0.0.1')
        ? false
        : { rejectUnauthorized: false },
    });
    await initPgSchema();
    console.log('Connected to PostgreSQL cloud database');
  } else {
    const { DatabaseSync } = require('node:sqlite');
    const dbPath = path.resolve(process.cwd(), process.env.DB_PATH || './data/recovery.db');
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    sqliteDb = new DatabaseSync(dbPath);
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
    await initSqliteSchema();
    console.log(`Connected to local SQLite database (${dbPath})`);
  }

  await seedDefaultAdmin();
}

module.exports = {
  isPg,
  initDb,
  queryAll,
  queryGet,
  queryRun,
  queryInsert,
  sqlDate,
  sqlToday,
};
