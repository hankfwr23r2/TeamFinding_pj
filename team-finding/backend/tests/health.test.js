import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/index.js';
import { pool } from '../src/db/index.js';

describe('Health Check & Schema Verification', () => {
  after(async () => {
    await pool.end();
  });

  it('GET /api/health returns 200 with { status: "ok", db: "connected" }', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: 'ok', db: 'connected' });
  });

  it('PostgreSQL public schema contains all 5 required tables', async () => {
    const expectedTables = [
      'users',
      'projects',
      'project_roles',
      'applications',
      'project_members',
    ];

    const { rows } = await pool.query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name = ANY($1::text[])
       ORDER BY table_name`,
      [expectedTables]
    );

    const foundTables = rows.map((row) => row.table_name);
    assert.deepEqual(foundTables.sort(), [...expectedTables].sort());
  });
});
