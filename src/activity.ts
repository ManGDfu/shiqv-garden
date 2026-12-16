/** Current activity clock. Old 180-second records are retained as history. */
export const ACTIVITY_DURATION_MS = 20_000;
export const LEGACY_ACTIVITY_DURATION_MS = 180_000;

export const ACTIVITY_TIMELINE = Object.freeze({
  arrivalStartMs: 100,
  arrivalGapMs: 300,
  arrivalWalkMs: 500,
  showStartMs: 2_000,
  showEndMs: 6_000,
  workshopStartMs: 6_000,
  experienceDurationMs: 1_500,
  workshopWalkMs: 400,
  exitStartMs: 16_000,
  exitWalkMs: 3_000,
  hideAtMs: 19_600,
});

/** Preserve old event boundaries; the final farewell gets four real seconds. */
export function legacyToActivityTime(elapsedMs: number): number {
  const elapsed = Math.max(0, Math.min(LEGACY_ACTIVITY_DURATION_MS, elapsedMs));
  return Math.floor(elapsed <= 160_000 ? elapsed / 10 : 16_000 + (elapsed - 160_000) / 5);
}

/** Useful for existing animation sequences expressed on the original clock. */
export function toLegacyActivityTime(elapsedMs: number): number {
  const elapsed = Math.max(0, Math.min(ACTIVITY_DURATION_MS, elapsedMs));
  return elapsed <= 16_000 ? elapsed * 10 : 160_000 + (elapsed - 16_000) * 5;
}
