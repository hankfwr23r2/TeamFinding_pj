import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/index.js';
import { pool } from '../src/db/index.js';
import { getRecommendationsForRole } from '../src/services/aiRecommender.js';

describe('AI Recommendations & Two-Way Invites API', () => {
  const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const ownerEmail = `test_rec_owner_${uniqueSuffix}@example.com`;
  const memberEmail = `test_rec_member_${uniqueSuffix}@example.com`;
  const cand1Email = `test_rec_cand1_${uniqueSuffix}@example.com`;
  const cand2Email = `test_rec_cand2_${uniqueSuffix}@example.com`;
  const password = 'password123';

  let ownerToken = null;
  let ownerId = null;
  let memberToken = null;
  let memberId = null;
  let cand1Token = null;
  let cand1Id = null;
  let cand2Token = null;
  let cand2Id = null;
  let projectId = null;
  let filledRoleId = null;
  let openRoleId = null;
  let inviteAppId = null;

  before(async () => {
    const ownerRes = await request(app).post('/api/auth/register').send({
      name: 'Rec Owner',
      email: ownerEmail,
      password,
    });
    assert.equal(ownerRes.status, 201);
    ownerToken = ownerRes.body.token;
    ownerId = ownerRes.body.user.id;

    const memberRes = await request(app).post('/api/auth/register').send({
      name: 'Existing Member',
      email: memberEmail,
      password,
    });
    assert.equal(memberRes.status, 201);
    memberToken = memberRes.body.token;
    memberId = memberRes.body.user.id;

    const cand1Res = await request(app).post('/api/auth/register').send({
      name: 'Candidate One',
      email: cand1Email,
      password,
    });
    assert.equal(cand1Res.status, 201);
    cand1Token = cand1Res.body.token;
    cand1Id = cand1Res.body.user.id;

    const cand2Res = await request(app).post('/api/auth/register').send({
      name: 'Candidate Two',
      email: cand2Email,
      password,
    });
    assert.equal(cand2Res.status, 201);
    cand2Token = cand2Res.body.token;
    cand2Id = cand2Res.body.user.id;

    await request(app)
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${cand1Token}`)
      .send({
        major: 'Computer Science',
        academic_year: 'Year 3',
        skills: ['Node.js', 'PostgreSQL', 'Docker'],
        goals: ['Hackathon', 'Startup'],
        hours_per_week: 12,
        availability_slots: ['mon_evening', 'wed_evening'],
      });

    await request(app)
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${cand2Token}`)
      .send({
        major: 'Design',
        academic_year: 'Year 2',
        skills: ['Figma'],
        goals: ['Portfolio'],
        hours_per_week: 4,
        availability_slots: ['sun_morning'],
      });

    const projRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: `Rec Test Project ${uniqueSuffix}`,
        description: 'Testing AI recommendations and two-way invites',
        goal: 'Hackathon',
        weekly_hours_required: 10,
        roles: [
          {
            role_name: 'Frontend',
            required_skills: ['React'],
            slots_needed: 1,
          },
          {
            role_name: 'Backend',
            required_skills: ['Node.js', 'PostgreSQL'],
            slots_needed: 1,
          },
        ],
      });
    assert.equal(projRes.status, 201);
    projectId = projRes.body.project.id;
    filledRoleId = projRes.body.project.roles[0].id;
    openRoleId = projRes.body.project.roles[1].id;

    // Make memberEmail an existing member on filledRoleId so they are excluded from recommendations
    const applyRes = await request(app)
      .post(`/api/projects/${projectId}/roles/${filledRoleId}/apply`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ message: 'Joining frontend' });
    assert.equal(applyRes.status, 201);

    const reviewRes = await request(app)
      .patch(`/api/applications/${applyRes.body.application.id}/review`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'accepted' });
    assert.equal(reviewRes.status, 200);
  });

  after(async () => {
    await pool.query('DELETE FROM users WHERE email IN ($1, $2, $3, $4)', [
      ownerEmail,
      memberEmail,
      cand1Email,
      cand2Email,
    ]);
    await pool.end();
  });

  it('1. Non-owner calling GET /api/projects/:id/roles/:roleId/recommendations -> 403', async () => {
    const res = await request(app)
      .get(`/api/projects/${projectId}/roles/${openRoleId}/recommendations`)
      .set('Authorization', `Bearer ${cand1Token}`);

    assert.equal(res.status, 403);
    assert.ok(res.body.message);
  });

  it('2. Owner calling recommendations (fallback when no key) -> 200, excludes owner & existing members', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      const res = await request(app)
        .get(`/api/projects/${projectId}/roles/${openRoleId}/recommendations`)
        .set('Authorization', `Bearer ${ownerToken}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.source, 'fallback');
      assert.ok(Array.isArray(res.body.recommendations));
      assert.ok(res.body.recommendations.length >= 2);

      const ids = res.body.recommendations.map((r) => r.user_id);
      assert.equal(ids.includes(ownerId), false);
      assert.equal(ids.includes(memberId), false);
      assert.equal(ids.includes(cand1Id), true);

      const cand1Rec = res.body.recommendations.find((r) => r.user_id === cand1Id);
      assert.ok(cand1Rec);
      assert.equal(typeof cand1Rec.score, 'number');
      assert.ok(cand1Rec.score > 0);
      assert.equal(typeof cand1Rec.reason, 'string');
      assert.ok(cand1Rec.reason.trim().length > 0);
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      }
    }
  });

  it('3. Unit tests for getRecommendationsForRole: Gemini success & fallback on failure', async () => {
    const role = {
      id: 10,
      role_name: 'Backend',
      required_skills: ['Node.js', 'PostgreSQL'],
    };
    const project = {
      id: 20,
      title: 'Team Finder',
      goal: 'Hackathon',
      weekly_hours_required: 10,
    };
    const candidates = [
      {
        id: 101,
        name: 'Alice',
        major: 'CS',
        academic_year: 'Year 3',
        skills: ['Node.js', 'PostgreSQL'],
        goals: ['Hackathon'],
        hours_per_week: 12,
        availability_slots: ['mon_evening'],
      },
      {
        id: 102,
        name: 'Bob',
        major: 'Math',
        academic_year: 'Year 2',
        skills: ['Python'],
        goals: ['Research'],
        hours_per_week: 5,
        availability_slots: [],
      },
    ];

    const geminiResult = await getRecommendationsForRole(role, project, candidates, {
      apiKey: 'fake-key',
      model: 'gemini-2.5-flash',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      recommendations: [
                        {
                          user_id: 101,
                          score: 96,
                          reason: 'Strong Node.js + PostgreSQL fit for Hackathon.',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      }),
    });

    assert.equal(geminiResult.source, 'gemini');
    assert.equal(geminiResult.recommendations.length, 1);
    assert.equal(geminiResult.recommendations[0].user_id, 101);
    assert.equal(geminiResult.recommendations[0].name, 'Alice');
    assert.equal(geminiResult.recommendations[0].score, 96);
    assert.equal(
      geminiResult.recommendations[0].reason,
      'Strong Node.js + PostgreSQL fit for Hackathon.'
    );

    const malformedResult = await getRecommendationsForRole(role, project, candidates, {
      apiKey: 'fake-key',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'not-valid-json' }] } }],
        }),
      }),
    });

    assert.equal(malformedResult.source, 'fallback');
    assert.equal(malformedResult.recommendations.length, 2);
    assert.equal(malformedResult.recommendations[0].user_id, 101);
    assert.ok(malformedResult.recommendations[0].reason.length > 0);

    const failedNetworkResult = await getRecommendationsForRole(role, project, candidates, {
      apiKey: 'fake-key',
      fetchImpl: async () => {
        throw new Error('Network timeout');
      },
    });

    assert.equal(failedNetworkResult.source, 'fallback');
    assert.equal(failedNetworkResult.recommendations.length, 2);
  });

  it('4. Owner sends POST /api/projects/:id/roles/:roleId/invite -> 201 (type: invite, ai_reason saved)', async () => {
    const res = await request(app)
      .post(`/api/projects/${projectId}/roles/${openRoleId}/invite`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        userId: cand1Id,
        aiReason: 'Matched Node.js, PostgreSQL, and Hackathon goal.',
        message: 'Would love to have you on our backend!',
      });

    assert.equal(res.status, 201);
    assert.ok(res.body.application);
    assert.equal(res.body.application.project_id, projectId);
    assert.equal(res.body.application.role_id, openRoleId);
    assert.equal(res.body.application.user_id, cand1Id);
    assert.equal(res.body.application.type, 'invite');
    assert.equal(res.body.application.status, 'pending');
    assert.equal(
      res.body.application.ai_reason,
      'Matched Node.js, PostgreSQL, and Hackathon goal.'
    );
    inviteAppId = res.body.application.id;
  });

  it('5. Candidate sees invite in GET /api/applications/me; non-recipient PATCH /respond -> 403; recipient accepts -> 200 & member created', async () => {
    const meRes = await request(app)
      .get('/api/applications/me')
      .set('Authorization', `Bearer ${cand1Token}`);

    assert.equal(meRes.status, 200);
    assert.ok(Array.isArray(meRes.body.applications));
    const found = meRes.body.applications.find((a) => a.id === inviteAppId);
    assert.ok(found);
    assert.equal(found.type, 'invite');
    assert.equal(found.status, 'pending');
    assert.equal(found.role_name, 'Backend');
    assert.equal(found.owner_name, 'Rec Owner');
    assert.equal(found.ai_reason, 'Matched Node.js, PostgreSQL, and Hackathon goal.');

    const nonRecipientRes = await request(app)
      .patch(`/api/applications/${inviteAppId}/respond`)
      .set('Authorization', `Bearer ${cand2Token}`)
      .send({ status: 'accepted' });
    assert.equal(nonRecipientRes.status, 403);

    const acceptRes = await request(app)
      .patch(`/api/applications/${inviteAppId}/respond`)
      .set('Authorization', `Bearer ${cand1Token}`)
      .send({ status: 'accepted' });

    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.body.application.status, 'accepted');

    const roleCheck = await pool.query(
      'SELECT slots_filled FROM project_roles WHERE id = $1',
      [openRoleId]
    );
    assert.equal(roleCheck.rows[0].slots_filled, 1);

    const memberCheck = await pool.query(
      'SELECT id FROM project_members WHERE project_id = $1 AND role_id = $2 AND user_id = $3',
      [projectId, openRoleId, cand1Id]
    );
    assert.equal(memberCheck.rows.length, 1);
  });
});
