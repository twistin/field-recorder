import { describe, expect, it } from 'vitest';

import { calculateSessionDurationMinutes } from '../../src/lib/sessionDuration';

describe('calculateSessionDurationMinutes', () => {
  it('uses the closed timestamp when a closed session has no events', () => {
    expect(
      calculateSessionDurationMinutes({
        startedAt: '2026-01-01T10:00:00.000Z',
        endedAt: '2026-01-01T11:30:00.000Z',
        status: 'closed',
        eventTimestamps: [],
      }),
    ).toBe(90);
  });

  it('does not infer an anomalous duration for a closed session without an end', () => {
    expect(
      calculateSessionDurationMinutes({
        startedAt: '2026-01-01T10:00:00.000Z',
        endedAt: null,
        status: 'closed',
        eventTimestamps: [],
      }),
    ).toBeNull();
  });

  it('ignores invalid and pre-start timestamps', () => {
    expect(
      calculateSessionDurationMinutes({
        startedAt: '2026-01-01T10:00:00.000Z',
        endedAt: 'not-a-date',
        status: 'active',
        eventTimestamps: ['not-a-date', '2025-12-31T23:59:00.000Z'],
      }),
    ).toBeNull();
  });
});
