import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/index.js';
import { pool } from '../src/db/index.js';

describe('Profiles API (/api/profiles)', () => {
  const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const testEmail = `test_profile_${uniqueSuffix}@example.com`;
  const testPassword = 'password123';
  const testName = 'Profile Test User';
  let token = null;
  let userId = null;

  before(async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        name: testName,
        email: testEmail,
        password: testPassword,
      });

    assert.equal(res.status, 201);
    token = res.body.token;
    userId = res.body.user.id;
  });

  after(async () => {
    await pool.query('DELETE FROM users WHERE email = $1', [testEmail]);
    await pool.end();
  });

  it('GET /api/profiles/me returns 401 without token and 200 with valid token', async () => {
    const unauthRes = await request(app).get('/api/profiles/me');
    assert.equal(unauthRes.status, 401);
    assert.equal(unauthRes.body.message, 'Unauthorized');

    const authRes = await request(app)
      .get('/api/profiles/me')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(authRes.status, 200);
    assert.ok(authRes.body.user);
    assert.equal(authRes.body.user.id, userId);
    assert.equal(authRes.body.user.email, testEmail);
    assert.equal(authRes.body.user.name, testName);
    assert.equal('password_hash' in authRes.body.user, false);
  });

  it('PUT /api/profiles/me updates profile fields and persists them in PostgreSQL', async () => {
    const payload = {
      major: 'Computer Science',
      academic_year: 'Junior',
      bio: 'Building fullstack web apps and ML tools.',
      skills: ['  React  ', 'Node.js', 'React', ''],
      goals: ['Đồ án môn học', 'Hackathon / Cuộc thi', '  Hackathon / Cuộc thi '],
      hours_per_week: 15,
      availability_slots: ['mon_evening', 'wed_afternoon', 'sat_morning'],
    };

    const putRes = await request(app)
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${token}`)
      .send(payload);

    assert.equal(putRes.status, 200);
    assert.ok(putRes.body.user);
    assert.equal(putRes.body.user.name, testName);
    assert.equal(putRes.body.user.major, 'Computer Science');
    assert.equal(putRes.body.user.academic_year, 'Junior');
    assert.equal(putRes.body.user.bio, 'Building fullstack web apps and ML tools.');
    assert.deepEqual(putRes.body.user.skills, ['React', 'Node.js']);
    assert.deepEqual(putRes.body.user.goals, ['Đồ án môn học', 'Hackathon / Cuộc thi']);
    assert.equal(putRes.body.user.hours_per_week, 15);
    assert.deepEqual(putRes.body.user.availability_slots, [
      'mon_evening',
      'wed_afternoon',
      'sat_morning',
    ]);
    assert.equal('password_hash' in putRes.body.user, false);

    const getRes = await request(app)
      .get('/api/profiles/me')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(getRes.status, 200);
    assert.deepEqual(getRes.body.user, putRes.body.user);
  });

  it('PUT /api/profiles/me partial update preserves omitted profile fields', async () => {
    const partialRes = await request(app)
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ hours_per_week: 12 });

    assert.equal(partialRes.status, 200);
    assert.ok(partialRes.body.user);
    assert.equal(partialRes.body.user.hours_per_week, 12);
    assert.equal(partialRes.body.user.name, testName);
    assert.equal(partialRes.body.user.major, 'Computer Science');
    assert.equal(partialRes.body.user.academic_year, 'Junior');
    assert.equal(partialRes.body.user.bio, 'Building fullstack web apps and ML tools.');
    assert.deepEqual(partialRes.body.user.skills, ['React', 'Node.js']);
    assert.deepEqual(partialRes.body.user.goals, ['Đồ án môn học', 'Hackathon / Cuộc thi']);
    assert.deepEqual(partialRes.body.user.availability_slots, [
      'mon_evening',
      'wed_afternoon',
      'sat_morning',
    ]);
  });

  it('PUT /api/profiles/me returns 400 when hours_per_week is negative (-5) or > 168', async () => {
    const negRes = await request(app)
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ hours_per_week: -5 });

    assert.equal(negRes.status, 400);

    const overRes = await request(app)
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ hours_per_week: 169 });

    assert.equal(overRes.status, 400);
  });

  it('PUT /api/profiles/me returns 400 when availability_slots contains an invalid slot', async () => {
    const res = await request(app)
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ availability_slots: ['invalid_slot'] });

    assert.equal(res.status, 400);
  });

  it('PUT /api/profiles/me returns 400 for invalid skills or empty name', async () => {
    const badSkillsRes = await request(app)
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ skills: [123] });
    assert.equal(badSkillsRes.status, 400);

    const emptyNameRes = await request(app)
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: '   ' });
    assert.equal(emptyNameRes.status, 400);
  });

  it('GET /api/profiles/:id returns public profile without password_hash or email, and 404/400 for missing/invalid id', async () => {
    const res = await request(app).get(`/api/profiles/${userId}`);

    assert.equal(res.status, 200);
    assert.ok(res.body.user);
    assert.equal(res.body.user.id, userId);
    assert.equal(res.body.user.name, testName);
    assert.equal(res.body.user.major, 'Computer Science');
    assert.equal('password_hash' in res.body.user, false);
    assert.equal('email' in res.body.user, false);

    const notFoundRes = await request(app).get('/api/profiles/999999999');
    assert.equal(notFoundRes.status, 404);

    const invalidIdRes = await request(app).get('/api/profiles/abc');
    assert.equal(invalidIdRes.status, 400);
  });
});
