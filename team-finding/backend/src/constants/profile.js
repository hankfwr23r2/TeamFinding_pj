const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const PERIODS = ['morning', 'afternoon', 'evening'];

export const AVAILABILITY_SLOTS = DAYS.flatMap((day) =>
  PERIODS.map((period) => `${day}_${period}`)
);

export const VALID_SLOT_SET = new Set(AVAILABILITY_SLOTS);

/**
 * Trims strings, drops empty entries, and deduplicates while preserving order.
 */
export function normalizeStringArray(input) {
  if (!Array.isArray(input)) {
    return [];
  }

  const seen = new Set();
  const normalized = [];

  for (const item of input) {
    if (typeof item !== 'string') {
      continue;
    }
    const trimmed = item.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      normalized.push(trimmed);
    }
  }

  return normalized;
}
