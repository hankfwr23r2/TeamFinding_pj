import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/index.js';
import { pool } from '../src/db/index.js';

describe('Authentication API (/api/auth)', () => {
  const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const testEmail = `test_auth_${uniqueSuffix}@example.com`;
  const testPassword = 'password123';
  const testName = 'Test Auth User';
  const createdEmails = [testEmail];
  let issuedToken = null;
  let createdUserId = null;

  after(async () => {
    await pool.query('DELETE FROM users WHERE email = ANY($1::text[])', [createdEmails]);
    await pool.end();
  });

  it('POST /api/auth/register returns 201 with token and user without password_hash', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        name: testName,
        email: `  ${testEmail.toUpperCase()}  `,
        password: testPassword,
      });

    assert.equal(res.status, 201);
    assert.equal(typeof res.body.token, 'string');
    assert.ok(res.body.token.length > 0);
    assert.ok(res.body.user);
    assert.equal(res.body.user.email, testEmail);
    assert.equal(res.body.user.name, testName);
    assert.equal('password_hash' in res.body.user, false);
    assert.equal(typeof res.body.user.id, 'number');

    issuedToken = res.body.token;
    createdUserId = res.body.user.id;
  });

  it('POST /api/auth/register with duplicate email returns 409', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Duplicate User',
        email: testEmail,
        password: testPassword,
      });

    assert.equal(res.status, 409);
    assert.equal(res.body.message, 'Email already registered');
  });

  it('POST /api/auth/register with short password (< 6) returns 400', async () => {
    const shortEmail = `short_${uniqueSuffix}@example.com`;
    createdEmails.push(shortEmail);

    const res = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Short Pass User',
        email: shortEmail,
        password: '12345',
      });

    assert.equal(res.status, 400);
  });

  it('POST /api/auth/login with valid credentials returns 200 with token and user without password_hash', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: testEmail.toUpperCase(),
        password: testPassword,
      });

    assert.equal(res.status, 200);
    assert.equal(typeof res.body.token, 'string');
    assert.ok(res.body.token.length > 0);
    assert.ok(res.body.user);
    assert.equal(res.body.user.id, createdUserId);
    assert.equal(res.body.user.email, testEmail);
    assert.equal('password_hash' in res.body.user, false);
  });

  it('POST /api/auth/login with wrong password returns 401', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: testEmail,
        password: 'wrong-password',
      });

    assert.equal(res.status, 401);
    assert.equal(res.body.message, 'Invalid email or password');
  });

  it('GET /api/auth/me returns 401 without token and 200 with valid token', async () => {
    const unauthRes = await request(app).get('/api/auth/me');
    assert.equal(unauthRes.status, 401);
    assert.equal(unauthRes.body.message, 'Unauthorized');

    const authRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${issuedToken}`);

    assert.equal(authRes.status, 200);
    assert.ok(authRes.body.user);
    assert.equal(authRes.body.user.id, createdUserId);
    assert.equal(authRes.body.user.email, testEmail);
    assert.equal(authRes.body.user.name, testName);
    assert.equal('password_hash' in authRes.body.user, false);
  });
});
