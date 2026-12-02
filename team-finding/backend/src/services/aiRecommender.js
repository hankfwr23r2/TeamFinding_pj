const GEMINI_TIMEOUT_MS = 8000;
const MAX_RECOMMENDATIONS = 15;

const PUBLIC_CANDIDATE_KEYS = [
  'user_id',
  'name',
  'major',
  'academic_year',
  'skills',
  'goals',
  'hours_per_week',
  'availability_slots',
];

function toPublicCandidate(candidate) {
  return {
    user_id: candidate.user_id ?? candidate.id,
    name: candidate.name ?? '',
    major: candidate.major ?? '',
    academic_year: candidate.academic_year ?? '',
    skills: Array.isArray(candidate.skills) ? candidate.skills : [],
    goals: Array.isArray(candidate.goals) ? candidate.goals : [],
    hours_per_week: Number.isFinite(candidate.hours_per_week) ? candidate.hours_per_week : 0,
    availability_slots: Array.isArray(candidate.availability_slots)
      ? candidate.availability_slots
      : [],
  };
}

function buildFallbackReason({ matchedSkills, goalMatched, projectGoal, hours, requiredHours, slotCount }) {
  const parts = [];

  if (matchedSkills.length > 0) {
    parts.push(`Trùng ${matchedSkills.length} kỹ năng (${matchedSkills.join(', ')})`);
  } else {
    parts.push('Chưa trùng kỹ năng bắt buộc');
  }

  if (goalMatched && projectGoal) {
    parts.push(`phù hợp mục tiêu "${projectGoal}"`);
  }

  if (requiredHours > 0) {
    parts.push(`cam kết ${hours}/${requiredHours} giờ/tuần (${slotCount} khung giờ rảnh)`);
  } else {
    parts.push(`cam kết ${hours} giờ/tuần (${slotCount} khung giờ rảnh)`);
  }

  return `${parts.join('; ')}.`;
}

/**
 * Deterministically scores and ranks candidates (0..100) for a project role.
 */
export function scoreCandidates(role, project, candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return [];
  }

  const requiredSkills = Array.isArray(role?.required_skills)
    ? role.required_skills.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const requiredSkillMap = new Map(requiredSkills.map((s) => [s.toLowerCase(), s]));

  const projectGoal = typeof project?.goal === 'string' ? project.goal.trim() : '';
  const projectGoalLower = projectGoal.toLowerCase();
  const requiredHours = Number(project?.weekly_hours_required) || 0;

  const scored = candidates.map((rawCandidate) => {
    const candidate = toPublicCandidate(rawCandidate);
    const candidateSkillsLower = new Set(
      candidate.skills.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
    );

    const matchedSkills = [];
    for (const [lower, original] of requiredSkillMap.entries()) {
      if (candidateSkillsLower.has(lower)) {
        matchedSkills.push(original);
      }
    }

    let skillScore = 0;
    if (requiredSkillMap.size > 0) {
      skillScore = Math.round((matchedSkills.length / requiredSkillMap.size) * 50);
    } else if (candidate.skills.length > 0) {
      skillScore = 25;
    }

    const goalMatched =
      projectGoalLower.length > 0 &&
      candidate.goals.some((goal) => {
        const gLower = String(goal).trim().toLowerCase();
        return gLower.length > 0 && (gLower.includes(projectGoalLower) || projectGoalLower.includes(gLower));
      });
    const goalScore = goalMatched ? 25 : 0;

    let hoursScore = 0;
    if (requiredHours > 0) {
      if (candidate.hours_per_week >= requiredHours) {
        hoursScore = 15;
      } else if (candidate.hours_per_week > 0) {
        hoursScore = Math.round((candidate.hours_per_week / requiredHours) * 15);
      }
    } else if (candidate.hours_per_week > 0) {
      hoursScore = 15;
    }

    const slotsScore = candidate.availability_slots.length > 0 ? 10 : 0;
    const totalScore = Math.max(0, Math.min(100, skillScore + goalScore + hoursScore + slotsScore));

    return {
      ...candidate,
      score: totalScore,
      fallbackReason: buildFallbackReason({
        matchedSkills,
        goalMatched,
        projectGoal,
        hours: candidate.hours_per_week,
        requiredHours,
        slotCount: candidate.availability_slots.length,
      }),
    };
  });

  scored.sort((a, b) => b.score - a.score || a.user_id - b.user_id);
  return scored.slice(0, MAX_RECOMMENDATIONS);
}

function extractJsonText(rawText) {
  const trimmed = String(rawText ?? '').trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fencedMatch ? fencedMatch[1].trim() : trimmed;
}

/**
 * Calls Gemini REST API to re-rank top candidates and generate Vietnamese fit reasons.
 * Returns null if API key is missing or on any network/timeout/parse failure.
 */
export async function recommendWithGemini(role, project, topCandidates, options = {}) {
  const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey || String(apiKey).trim().length === 0) {
    return null;
  }

  const model = options.model ?? process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite';
  const fetchImpl = options.fetchImpl ?? fetch;

  const promptPayload = {
    project: {
      title: project?.title ?? '',
      goal: project?.goal ?? '',
      weekly_hours_required: Number(project?.weekly_hours_required) || 0,
    },
    role: {
      role_name: role?.role_name ?? '',
      required_skills: role?.required_skills ?? [],
    },
    candidates: topCandidates.map((c) => ({
      user_id: c.user_id ?? c.id,
      name: c.name,
      major: c.major,
      academic_year: c.academic_year,
      skills: c.skills,
      goals: c.goals,
      hours_per_week: c.hours_per_week,
      availability_slots: c.availability_slots,
      heuristic_score: c.score,
    })),
    instructions:
      'Rank the best matching candidates for this role. Return JSON strictly matching {"recommendations":[{"user_id":number,"score":number,"reason":string}]}. Score must be 0..100 and reason must be concise Vietnamese.',
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': String(apiKey).trim(),
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: JSON.stringify(promptPayload) }],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
        },
      }),
      signal: controller.signal,
    });

    if (!response || !response.ok) {
      return null;
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof rawText !== 'string' || rawText.trim().length === 0) {
      return null;
    }

    const parsed = JSON.parse(extractJsonText(rawText));
    if (!Array.isArray(parsed?.recommendations)) {
      return null;
    }

    return parsed.recommendations;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

function pickPublicFields(candidate) {
  const result = {};
  for (const key of PUBLIC_CANDIDATE_KEYS) {
    result[key] = candidate[key];
  }
  return result;
}

/**
 * Hybrid recommendation pipeline: deterministic scoring + Gemini re-ranking with graceful fallback.
 */
export async function getRecommendationsForRole(role, project, candidates, options = {}) {
  const ranked = scoreCandidates(role, project, candidates);
  if (ranked.length === 0) {
    return { source: 'fallback', recommendations: [] };
  }

  const candidateById = new Map(ranked.map((item) => [item.user_id, item]));
  const aiRecs = await recommendWithGemini(role, project, ranked, options);

  if (Array.isArray(aiRecs) && aiRecs.length > 0) {
    const merged = [];
    const seenIds = new Set();

    for (const rec of aiRecs) {
      const userId = Number(rec?.user_id);
      const candidate = candidateById.get(userId);
      const reason = typeof rec?.reason === 'string' ? rec.reason.trim() : '';
      const rawScore = Number(rec?.score);

      if (!candidate || seenIds.has(userId) || !Number.isFinite(rawScore) || reason.length === 0) {
        continue;
      }

      seenIds.add(userId);
      merged.push({
        ...pickPublicFields(candidate),
        score: Math.max(0, Math.min(100, Math.round(rawScore))),
        reason,
      });
    }

    if (merged.length > 0) {
      merged.sort((a, b) => b.score - a.score || a.user_id - b.user_id);
      return { source: 'gemini', recommendations: merged };
    }
  }

  return {
    source: 'fallback',
    recommendations: ranked.map((item) => ({
      ...pickPublicFields(item),
      score: item.score,
      reason: item.fallbackReason,
    })),
  };
}
