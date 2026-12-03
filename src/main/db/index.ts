import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import path from 'node:path';
import fs from 'node:fs';
import { app } from 'electron';

let db: Database;
let dbPath: string;

/**
 * Persist the in-memory database to disk.
 * Call this after every write operation.
 */
export function saveDb(): void {
  if (db && dbPath) {
    const data = db.export();
    fs.writeFileSync(dbPath, Buffer.from(data));
  }
}

/**
 * Returns the initialized sql.js Database instance.
 * Must be called after initializeDb() has been awaited.
 */
export function getDb(): Database {
  if (!db) {
    throw new Error('Database not initialized. Call initializeDb() first.');
  }
  return db;
}

/**
 * Async initialization — must be awaited before the window is created.
 */
export async function initializeDb(): Promise<void> {
  if (db) return; // already initialized

  dbPath = path.join(app.getPath('userData'), 'contractor.db');

  // Resolve WASM path — works in dev (from node_modules) and prod (extraResources)
  let wasmPath: string;
  if (app.isPackaged) {
    wasmPath = path.join(process.resourcesPath, 'sql-wasm.wasm');
  } else {
    wasmPath = path.join(__dirname, '../../public/sql-wasm.wasm');
  }

  // Fallback: try node_modules dist
  if (!fs.existsSync(wasmPath)) {
    wasmPath = path.join(__dirname, '../../node_modules/sql.js/dist/sql-wasm.wasm');
  }

  const SQL: SqlJsStatic = await initSqlJs({
    locateFile: () => wasmPath,
  });

  if (fs.existsSync(dbPath)) {
    const fileBuffer = fs.readFileSync(dbPath);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  // Enable foreign keys
  db.run('PRAGMA foreign_keys = ON');

  initDb();
}

/**
 * Safely reload DB from a new file (used for database restoration).
 * Creates a safety copy of current contractor.db first,
 * closes existing DB connection, replaces file, and re-initializes.
 */
export async function reloadDbFromFile(sourcePath: string): Promise<void> {
  const targetDbPath = dbPath || path.join(app.getPath('userData'), 'contractor.db');

  // 1. Create safety snapshot of current DB before overwriting
  if (fs.existsSync(targetDbPath)) {
    const snapshotPath = path.join(app.getPath('userData'), `contractor_pre_restore_snapshot_${Date.now()}.db`);
    fs.copyFileSync(targetDbPath, snapshotPath);
  }

  // 2. Close existing DB if loaded
  if (db) {
    try {
      db.close();
    } catch {
      /* ignore */
    }
    db = undefined as unknown as Database;
  }

  // 3. Overwrite contractor.db with source file
  fs.copyFileSync(sourcePath, targetDbPath);

  // 4. Re-initialize DB
  await initializeDb();
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Run a SELECT query and return all rows as an array of plain objects.
 */
export function queryAll<T = Record<string, unknown>>(sql: string, params: (string | number | null | Uint8Array)[] = []): T[] {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows: T[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as T);
  }
  stmt.free();
  return rows;
}

/**
 * Run a SELECT query and return the first row, or undefined.
 */
export function queryOne<T = Record<string, unknown>>(sql: string, params: (string | number | null | Uint8Array)[] = []): T | undefined {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  let row: T | undefined;
  if (stmt.step()) {
    row = stmt.getAsObject() as T;
  }
  stmt.free();
  return row;
}

/**
 * Run a write statement and return lastInsertRowid.
 */
export function runWrite(sql: string, params: (string | number | null | Uint8Array)[] = []): number {
  db.run(sql, params);
  const result = queryOne<{ id: number }>('SELECT last_insert_rowid() as id');
  saveDb();
  return result?.id ?? 0;
}

// ─── Schema Init ────────────────────────────────────────────────────────────

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS merchandise (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT,
      address TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT UNIQUE NOT NULL,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      total REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      merchandise_id INTEGER REFERENCES merchandise(id),
      custom_name TEXT,
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      unit TEXT
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT,
      address TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS supply_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT UNIQUE NOT NULL,
      supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      total REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS supply_invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supply_invoice_id INTEGER NOT NULL REFERENCES supply_invoices(id) ON DELETE CASCADE,
      merchandise_id INTEGER REFERENCES merchandise(id),
      custom_name TEXT,
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      unit TEXT
    );

    CREATE TABLE IF NOT EXISTS supplier_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supply_invoice_id INTEGER NOT NULL REFERENCES supply_invoices(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS supplier_advances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
      amount REAL NOT NULL CHECK (amount > 0),
      date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inventory_adjustments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchandise_id INTEGER NOT NULL UNIQUE REFERENCES merchandise(id) ON DELETE CASCADE,
      manual_quantity REAL,
      manual_price REAL,
      notes TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS merchandise_units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchandise_id INTEGER NOT NULL REFERENCES merchandise(id) ON DELETE CASCADE,
      unit TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      conversion_factor REAL NOT NULL DEFAULT 1,
      UNIQUE(merchandise_id, unit)
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS incomes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customer_advances (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      amount      REAL    NOT NULL,
      used_amount REAL    NOT NULL DEFAULT 0,
      date        TEXT    NOT NULL,
      notes       TEXT,
      created_at  TEXT    DEFAULT (datetime('now'))
    );
  `);

  // Migrate existing databases to add the new 'unit' column
  try {
    db.run('ALTER TABLE invoice_items ADD COLUMN unit TEXT');
  } catch (_err) {
    // Column already exists
  }
  try {
    db.run('ALTER TABLE supply_invoice_items ADD COLUMN unit TEXT');
  } catch (_err) {
    // Column already exists
  }

  // Migrate: add unique index on merchandise.name for safe incremental seeding
  try {
    db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_merchandise_name ON merchandise(name)');
  } catch (_err) {
    // Index already exists
  }

  // Migrate: create merchandise_units table if it doesn't exist on older DBs
  try {
    db.run(`CREATE TABLE IF NOT EXISTS merchandise_units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchandise_id INTEGER NOT NULL REFERENCES merchandise(id) ON DELETE CASCADE,
      unit TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      conversion_factor REAL NOT NULL DEFAULT 1,
      UNIQUE(merchandise_id, unit)
    )`);
  } catch (_err) {
    // Already exists
  }

  // Migrate: add conversion_factor column to existing merchandise_units rows
  try {
    db.run('ALTER TABLE merchandise_units ADD COLUMN conversion_factor REAL NOT NULL DEFAULT 1');
  } catch (_err) {
    // Column already exists
  }

  // Migrate: create expenses table if it doesn't exist on older DBs
  try {
    db.run(`CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`);
  } catch (_err) {
    // Already exists
  }

  // Migrate: create incomes table if it doesn't exist on older DBs
  try {
    db.run(`CREATE TABLE IF NOT EXISTS incomes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`);
  } catch (_err) {
    // Already exists
  }

  // Migrate: add description column to expenses for databases created before this field existed
  try {
    db.run("ALTER TABLE expenses ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  } catch (_err) {
    // Column already exists — this is the expected case for new installs
  }

  // Migrate: add description column to incomes for databases created before this field existed
  try {
    db.run("ALTER TABLE incomes ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  } catch (_err) {
    // Column already exists
  }

  // Migrate: add is_advance flag to existing payments rows
  try {
    db.run('ALTER TABLE payments ADD COLUMN is_advance INTEGER NOT NULL DEFAULT 0');
  } catch (_err) {
    // Column already exists
  }

  // Migrate: create customer_advances table if it doesn't exist on older DBs
  try {
    db.run(`CREATE TABLE IF NOT EXISTS customer_advances (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      amount      REAL    NOT NULL,
      used_amount REAL    NOT NULL DEFAULT 0,
      date        TEXT    NOT NULL,
      notes       TEXT,
      created_at  TEXT    DEFAULT (datetime('now'))
    )`);
  } catch (_err) {
    // Already exists
  }

  const supplierPaymentColumns = queryAll<{ name: string }>('PRAGMA table_info(supplier_payments)');
  if (!supplierPaymentColumns.some(column => column.name === 'advance_id')) {
    db.run('ALTER TABLE supplier_payments ADD COLUMN advance_id INTEGER REFERENCES supplier_advances(id)');
  }
  db.run('CREATE INDEX IF NOT EXISTS idx_supplier_payments_advance ON supplier_payments(advance_id)');

  seedSettings();
  // Persist initial schema to disk
  saveDb();
}

function seedSettings() {
  const defaults = [
    { key: 'contractor_name', value: 'نظام المقاول' },
    { key: 'contractor_phone', value: '' },
    { key: 'contractor_address', value: '' },
    { key: 'pdf_header_title', value: 'كشف حساب' },
    { key: 'pdf_footer_note', value: '' },
    { key: 'telegram_chat_id', value: '' },
    { key: 'backup_last_run', value: '' },
    { key: 's3_endpoint', value: '' },
    { key: 's3_bucket', value: '' },
    { key: 's3_access_key', value: '' },
    { key: 's3_secret_key', value: '' },
    { key: 's3_region', value: 'us-east-1' },
    { key: 'r2_account_id', value: '' },
    { key: 'r2_bucket_name', value: '' },
    { key: 'r2_access_key_id', value: '' },
    { key: 'r2_secret_access_key', value: '' },
    { key: 'backup_last_cloud_run', value: '' },
  ];
  for (const { key, value } of defaults) {
    db.run('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', [key, value]);
  }
}

