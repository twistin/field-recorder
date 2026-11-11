import type { FieldSession } from '../types/fieldSessions';

export interface SessionDurationInput {
  startedAt: string;
  endedAt?: string | null;
  status?: FieldSession['status'];
  eventTimestamps?: readonly string[];
  eventCount?: number;
  pointCount?: number;
  audioTakeCount?: number;
  photoCount?: number;
}

/**
 * Returns a finite, non-negative duration in whole minutes.
 *
 * A closed session without a valid end timestamp is intentionally not
 * inferred from its last event: old/offline records may have no events at
 * all, and using invalid Date values here previously produced NaN labels.
 */
export function calculateSessionDurationMinutes(input: SessionDurationInput): number | null {
  const startedAt = Date.parse(input.startedAt);
  if (!Number.isFinite(startedAt)) {
    return null;
  }

  const explicitEnd = input.endedAt ? Date.parse(input.endedAt) : Number.NaN;
  let end = explicitEnd;

  if (!Number.isFinite(end) && input.status !== 'closed') {
    const eventTimes = (input.eventTimestamps ?? [])
      .map((timestamp) => Date.parse(timestamp))
      .filter((timestamp) => Number.isFinite(timestamp));
    end = eventTimes.length > 0 ? Math.max(...eventTimes) : Number.NaN;
  }

  if (!Number.isFinite(end) || end < startedAt) {
    return null;
  }

  const durationMinutes = Math.max(0, Math.round((end - startedAt) / 60_000));
  const hasExplicitEnd = Boolean(input.endedAt);
  const eventCount = input.eventCount ?? input.eventTimestamps?.length ?? 0;
  const pointCount = input.pointCount ?? eventCount;
  const hasNoRecordedMaterial =
    input.pointCount === 0 &&
    input.audioTakeCount === 0 &&
    eventCount === 0 &&
    input.photoCount === 0;

  if ((input.status === 'closed' || hasExplicitEnd) && hasNoRecordedMaterial) {
    return 0;
  }

  if (pointCount === 0 && durationMinutes > 24 * 60) {
    return 0;
  }

  return durationMinutes;
}
