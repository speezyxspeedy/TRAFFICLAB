import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { ENGINE_LIMITS } from '../core/config.js';

let dbInstance: DatabaseSync | null = null;

export function createDatabase(dbPath?: string): DatabaseSync {
  const resolvedPath = dbPath ?? path.resolve(process.cwd(), 'data', 'trafficlab.db');
  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }
  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initializeSchema(db);
  return db;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = createDatabase();
  }
  return dbInstance;
}

export function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS environments (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      name TEXT NOT NULL,
      base_url TEXT NOT NULL DEFAULT '',
      variables_json TEXT NOT NULL DEFAULT '{}',
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS collections (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'manual',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      collection_id TEXT NOT NULL,
      name TEXT NOT NULL,
      method TEXT NOT NULL,
      url TEXT NOT NULL,
      headers_json TEXT NOT NULL DEFAULT '[]',
      query_params_json TEXT NOT NULL DEFAULT '[]',
      body TEXT NOT NULL DEFAULT '',
      timeout_ms INTEGER NOT NULL DEFAULT 10000,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS imports (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      collection_id TEXT,
      filename TEXT NOT NULL,
      format TEXT NOT NULL,
      total_parsed INTEGER NOT NULL DEFAULT 0,
      imported_count INTEGER NOT NULL DEFAULT 0,
      duplicates_skipped INTEGER NOT NULL DEFAULT 0,
      secrets_stripped INTEGER NOT NULL DEFAULT 0,
      warnings_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS test_runs (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      name TEXT NOT NULL,
      run_type TEXT NOT NULL,
      target_endpoint TEXT NOT NULL,
      status TEXT NOT NULL,
      config_json TEXT NOT NULL DEFAULT '{}',
      total_requests INTEGER NOT NULL DEFAULT 0,
      completed_requests INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      failure_count INTEGER NOT NULL DEFAULT 0,
      avg_latency_ms REAL NOT NULL DEFAULT 0,
      p50_latency_ms REAL NOT NULL DEFAULT 0,
      p95_latency_ms REAL NOT NULL DEFAULT 0,
      p99_latency_ms REAL NOT NULL DEFAULT 0,
      rps REAL NOT NULL DEFAULT 0,
      throughput_bps REAL NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      ended_at TEXT
    );

    CREATE TABLE IF NOT EXISTS executions (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      test_run_id TEXT,
      request_id TEXT,
      request_name TEXT NOT NULL,
      method TEXT NOT NULL,
      url TEXT NOT NULL,
      status_code INTEGER,
      latency_ms REAL NOT NULL DEFAULT 0,
      response_size_bytes INTEGER NOT NULL DEFAULT 0,
      response_headers_json TEXT NOT NULL DEFAULT '{}',
      response_body TEXT NOT NULL DEFAULT '',
      error_message TEXT,
      success INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      executed_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (test_run_id) REFERENCES test_runs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS security_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      block_private_networks INTEGER NOT NULL DEFAULT 1,
      default_timeout_ms INTEGER NOT NULL DEFAULT ${ENGINE_LIMITS.DEFAULT_TIMEOUT_MS},
      max_response_bytes INTEGER NOT NULL DEFAULT ${ENGINE_LIMITS.DEFAULT_RESPONSE_BYTES},
      redact_secrets INTEGER NOT NULL DEFAULT 1,
      approved_hosts_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_requests_collection ON requests(collection_id);
    CREATE INDEX IF NOT EXISTS idx_executions_run ON executions(test_run_id);
    CREATE INDEX IF NOT EXISTS idx_executions_url ON executions(url);
    CREATE INDEX IF NOT EXISTS idx_executions_time ON executions(executed_at);
    CREATE INDEX IF NOT EXISTS idx_test_runs_workspace ON test_runs(workspace_id, started_at);
  `);

  const now = new Date().toISOString();

  // Ensure default security settings row exists
  db.prepare(`
    INSERT OR IGNORE INTO security_settings (
      id, block_private_networks, default_timeout_ms, max_response_bytes, redact_secrets, approved_hosts_json, updated_at
    ) VALUES (1, 1, ?, ?, 1, '[]', ?)
  `).run(ENGINE_LIMITS.DEFAULT_TIMEOUT_MS, ENGINE_LIMITS.DEFAULT_RESPONSE_BYTES, now);

  // Ensure at least one default workspace + environment exists
  const wsCount = db.prepare('SELECT COUNT(*) as cnt FROM workspaces').get() as { cnt: number };
  if (wsCount.cnt === 0) {
    const defaultWsId = 'ws-default';
    db.prepare(`
      INSERT INTO workspaces (id, name, description, created_at)
      VALUES (?, ?, ?, ?)
    `).run(defaultWsId, 'Core Platform', 'Primary API traffic replay and benchmarking workspace', now);

    db.prepare(`
      INSERT INTO environments (id, workspace_id, name, base_url, variables_json, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `).run(
      'env-public-sandbox',
      defaultWsId,
      'Public Sandbox',
      'https://httpbin.org',
      JSON.stringify({ API_VERSION: 'v1' }),
      now
    );

    db.prepare(`
      INSERT INTO environments (id, workspace_id, name, base_url, variables_json, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)
    `).run(
      'env-jsonplaceholder',
      defaultWsId,
      'JSONPlaceholder Reference',
      'https://jsonplaceholder.typicode.com',
      JSON.stringify({}),
      now
    );

    const starterColId = 'col-starter';
    db.prepare(`
      INSERT INTO collections (id, workspace_id, name, description, source, is_demo, created_at)
      VALUES (?, ?, ?, ?, 'manual', 0, ?)
    `).run(starterColId, defaultWsId, 'Public Test Endpoints', 'Ready-to-run public test endpoints for verifying live HTTP execution', now);

    const insertReq = db.prepare(`
      INSERT INTO requests (id, workspace_id, collection_id, name, method, url, headers_json, query_params_json, body, timeout_ms, is_demo, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `);

    insertReq.run(
      crypto.randomUUID(),
      defaultWsId,
      starterColId,
      'Get JSONPlaceholder Posts',
      'GET',
      'https://jsonplaceholder.typicode.com/posts/1',
      JSON.stringify([{ key: 'Accept', value: 'application/json', enabled: true }]),
      JSON.stringify([]),
      '',
      10000,
      now,
      now
    );

    insertReq.run(
      crypto.randomUUID(),
      defaultWsId,
      starterColId,
      'HTTPBin Echo POST',
      'POST',
      'https://httpbin.org/post',
      JSON.stringify([{ key: 'Content-Type', value: 'application/json', enabled: true }]),
      JSON.stringify([{ key: 'source', value: 'trafficlab', enabled: true }]),
      JSON.stringify({ service: 'trafficlab', check: 'echo', timestamp: '2026-12-18' }, null, 2),
      10000,
      now,
      now
    );
  }
}
