import type { FieldSession, SessionAudioTake, SessionPoint } from '../types/fieldSessions';

const SUPPORTED_AUDIO_EXTENSIONS = ['.wav', '.bwf', '.mp3', '.m4a', '.flac'];

export function isSupportedImportedAudioFileName(fileName: string): boolean {
  const lowerName = fileName.toLowerCase();
  return SUPPORTED_AUDIO_EXTENSIONS.some((extension) => lowerName.endsWith(extension));
}

function normalizeReference(value?: string | null): string {
  return (value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function getTakeIdentity(
  take: Pick<SessionAudioTake, 'relativePath' | 'fileName' | 'sizeBytes' | 'lastModified'>,
): string {
  return [take.relativePath || take.fileName, take.sizeBytes, take.lastModified].join('::');
}

function compareIsoDateStrings(left: string, right: string): number {
  return new Date(left).getTime() - new Date(right).getTime();
}

function compareTakesChronologically(
  left: Pick<SessionAudioTake, 'inferredRecordedAt' | 'fileName'>,
  right: Pick<SessionAudioTake, 'inferredRecordedAt' | 'fileName'>,
): number {
  const timeDelta = compareIsoDateStrings(left.inferredRecordedAt, right.inferredRecordedAt);
  if (timeDelta !== 0) {
    return timeDelta;
  }

  return left.fileName.localeCompare(right.fileName, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

export function getFileStem(fileName: string): string {
  return fileName.replace(/\.[^/.]+$/, '');
}

/**
 * Returns the channel suffix used by Zoom H6 multi-track exports.
 * The suffix is deliberately kept separate from the persisted take model:
 * existing catalog/offline payloads do not need a new field for it.
 */
export function getZoomH6Channel(fileName: string): 'LR' | 'Tr1' | 'Tr2' | 'Tr3' | 'Tr4' | 'MS' | null {
  const stem = getFileStem(fileName);
  const match = stem.match(/_(LR|Tr[1-4]|MS)$/i);
  if (!match) {
    return null;
  }

  return match[1].toUpperCase() === 'LR'
    ? 'LR'
    : match[1].toUpperCase() === 'MS'
      ? 'MS'
      : `Tr${match[1].slice(2)}` as 'Tr1' | 'Tr2' | 'Tr3' | 'Tr4';
}

export interface ZoomTakePointMatchResult {
  matchedCount: number;
  unlinkedCount: number;
  takes: SessionAudioTake[];
}

export function shiftIsoTimestamp(iso: string, offsetMs: number): string {
  const parsed = new Date(iso).getTime();
  if (!Number.isFinite(parsed) || offsetMs === 0) {
    return iso;
  }
  return new Date(parsed + offsetMs).toISOString();
}

/**
 * Estimates a clock offset (pointTime - takeTime) in milliseconds by aligning
 * the earliest take to the earliest session point. Useful when the Zoom H6
 * internal clock drifts or is off by a timezone/DST hour.
 */
export function estimateClockOffsetMs(
  takes: Pick<SessionAudioTake, 'inferredRecordedAt' | 'fileName'>[],
  points: Pick<SessionPoint, 'createdAt'>[],
): number | null {
  if (takes.length === 0 || points.length === 0) {
    return null;
  }

  const earliestTake = [...takes].sort(compareTakesChronologically)[0];
  const earliestPoint = [...points].sort((left, right) =>
    compareIsoDateStrings(left.createdAt, right.createdAt),
  )[0];

  const takeMs = new Date(earliestTake.inferredRecordedAt).getTime();
  const pointMs = new Date(earliestPoint.createdAt).getTime();
  if (!Number.isFinite(takeMs) || !Number.isFinite(pointMs)) {
    return null;
  }

  return pointMs - takeMs;
}

/**
 * Matches each take to the closest point by recording time. A point may be
 * selected by more than one take; this is intentional because a point can
 * have multiple Zoom channels/takes.
 */
export function matchZoomTakesToSessionPoints(
  takes: SessionAudioTake[],
  points: SessionPoint[],
  toleranceMs = 10 * 60 * 1000,
  clockOffsetMs = 0,
): ZoomTakePointMatchResult {
  const matchedTakes = takes.map((take) => {
    if (points.length === 0) {
      return { ...take, associatedPointId: null };
    }

    const rawRecordedAtMs = new Date(take.inferredRecordedAt).getTime();
    const recordedAtMs = rawRecordedAtMs + clockOffsetMs;
    const nearestPoint = points.reduce<{ point: SessionPoint | null; deltaMs: number }>(
      (closest, point) => {
        const pointTimeMs = new Date(point.createdAt).getTime();
        const deltaMs = Math.abs(recordedAtMs - pointTimeMs);
        return deltaMs < closest.deltaMs ? { point, deltaMs } : closest;
      },
      { point: null, deltaMs: Number.POSITIVE_INFINITY },
    );

    if (!nearestPoint.point || !Number.isFinite(rawRecordedAtMs) || nearestPoint.deltaMs > toleranceMs) {
      return { ...take, associatedPointId: null };
    }

    return { ...take, associatedPointId: nearestPoint.point.id };
  });

  const matchedCount = matchedTakes.filter((take) => Boolean(take.associatedPointId)).length;
  return {
    matchedCount,
    unlinkedCount: matchedTakes.length - matchedCount,
    takes: matchedTakes,
  };
}

export function matchTakeToPoint(
  take: Pick<SessionAudioTake, 'fileName' | 'inferredRecordedAt' | 'detectedReference'>,
  points: SessionPoint[],
  clockOffsetMs = 0,
): Pick<SessionAudioTake, 'associatedPointId' | 'matchedBy' | 'confidence' | 'matchedPointDeltaMinutes'> {
  const normalizedDetectedReference = normalizeReference(take.detectedReference);
  const adjustedRecordedAtMs = new Date(take.inferredRecordedAt).getTime() + clockOffsetMs;

  if (normalizedDetectedReference) {
    const matchedByReference = points.find((point) => {
      const normalizedPointReference = normalizeReference(point.zoomTakeReference);
      return (
        normalizedPointReference &&
        (normalizedDetectedReference.includes(normalizedPointReference) ||
          normalizedPointReference.includes(normalizedDetectedReference))
      );
    });

    if (matchedByReference) {
      const deltaMinutes = Math.round(
        Math.abs(adjustedRecordedAtMs - new Date(matchedByReference.createdAt).getTime()) / 60_000,
      );

      return {
        associatedPointId: matchedByReference.id,
        matchedBy: 'reference',
        confidence: 'high',
        matchedPointDeltaMinutes: deltaMinutes,
      };
    }
  }

  if (points.length === 0) {
    return {
      associatedPointId: null,
      matchedBy: 'unmatched',
      confidence: 'low',
      matchedPointDeltaMinutes: null,
    };
  }

  const nearestPoint = points.reduce<{ point: SessionPoint | null; deltaMs: number }>(
    (closest, point) => {
      const deltaMs = Math.abs(adjustedRecordedAtMs - new Date(point.createdAt).getTime());
      if (!closest.point || deltaMs < closest.deltaMs) {
        return { point, deltaMs };
      }

      return closest;
    },
    { point: null, deltaMs: Number.POSITIVE_INFINITY },
  );

  if (!nearestPoint.point) {
    return {
      associatedPointId: null,
      matchedBy: 'unmatched',
      confidence: 'low',
      matchedPointDeltaMinutes: null,
    };
  }

  const deltaMinutes = Math.round(nearestPoint.deltaMs / 60_000);
  if (deltaMinutes <= 15) {
    return {
      associatedPointId: nearestPoint.point.id,
      matchedBy: 'time',
      confidence: deltaMinutes <= 5 ? 'medium' : 'low',
      matchedPointDeltaMinutes: deltaMinutes,
    };
  }

  return {
    associatedPointId: null,
    matchedBy: 'unmatched',
    confidence: 'low',
    matchedPointDeltaMinutes: deltaMinutes,
  };
}

export function applySequenceFallback(
  takes: SessionAudioTake[],
  points: SessionPoint[],
): SessionAudioTake[] {
  const unmatchedTakes = [...takes]
    .filter((take) => !take.associatedPointId || take.matchedBy === 'unmatched')
    .sort(compareTakesChronologically);

  if (unmatchedTakes.length === 0) {
    return takes;
  }

  const usedPointIds = new Set(
    takes
      .filter((take) => take.associatedPointId)
      .map((take) => take.associatedPointId)
      .filter((pointId): pointId is string => Boolean(pointId)),
  );
  const availablePoints = [...points]
    .filter((point) => !usedPointIds.has(point.id))
    .sort((left, right) => compareIsoDateStrings(left.createdAt, right.createdAt));

  if (availablePoints.length === 0 || availablePoints.length !== unmatchedTakes.length) {
    return takes;
  }

  const sequenceMatches = new Map<
    string,
    Pick<SessionAudioTake, 'associatedPointId' | 'matchedBy' | 'confidence' | 'matchedPointDeltaMinutes'>
  >();

  unmatchedTakes.forEach((take, index) => {
    const point = availablePoints[index];
    const deltaMinutes = Math.round(
      Math.abs(new Date(take.inferredRecordedAt).getTime() - new Date(point.createdAt).getTime()) / 60_000,
    );

    sequenceMatches.set(take.id, {
      associatedPointId: point.id,
      matchedBy: 'sequence',
      confidence: deltaMinutes <= 15 ? 'medium' : 'low',
      matchedPointDeltaMinutes: deltaMinutes,
    });
  });

  return takes.map((take) => {
    const sequenceMatch = sequenceMatches.get(take.id);
    return sequenceMatch ? { ...take, ...sequenceMatch } : take;
  });
}

export function autoMatchAudioTake(
  take: SessionAudioTake,
  points: SessionPoint[],
): SessionAudioTake {
  return {
    ...take,
    ...matchTakeToPoint(take, points),
  };
}

export function reconcileSessionAudioTakes(
  points: SessionPoint[],
  takes: SessionAudioTake[],
): SessionAudioTake[] {
  const reconciledTakes: SessionAudioTake[] = takes.map((take): SessionAudioTake => {
    if (take.matchedBy === 'manual' && take.associatedPointId) {
      const linkedPoint = points.find((point) => point.id === take.associatedPointId);
      if (linkedPoint) {
        return {
          ...take,
          confidence: 'high',
          matchedPointDeltaMinutes: Math.round(
            Math.abs(new Date(take.inferredRecordedAt).getTime() - new Date(linkedPoint.createdAt).getTime()) /
              60_000,
          ),
        };
      }
    }

    return autoMatchAudioTake(take, points);
  });

  return applySequenceFallback(reconciledTakes, points);
}

export function mergeSessionAudioTakes(
  existing: SessionAudioTake[],
  imported: SessionAudioTake[],
): SessionAudioTake[] {
  const merged = new Map<string, SessionAudioTake>();

  for (const take of existing) {
    merged.set(getTakeIdentity(take), take);
  }

  for (const take of imported) {
    merged.set(getTakeIdentity(take), take);
  }

  return [...merged.values()].sort(
    (left, right) =>
      new Date(left.inferredRecordedAt).getTime() - new Date(right.inferredRecordedAt).getTime(),
  );
}

export interface RoutedSessionTakes {
  bySessionId: Record<string, SessionAudioTake[]>;
  unmatchedCount: number;
}

/**
 * Routes a mixed batch of Zoom H6 takes (from a single folder containing
 * multiple outings) to the matching FieldSession based on recording timestamp
 * vs. session [startedAt, endedAt] window and point timestamps.
 */
export function routeTakesToSessions(
  takes: SessionAudioTake[],
  sessions: Pick<FieldSession, 'id' | 'startedAt' | 'endedAt' | 'points'>[],
  clockOffsetMs = 0,
  fallbackSessionId?: string,
  maxDistanceMs = 4 * 60 * 60 * 1000,
): RoutedSessionTakes {
  const bySessionId: Record<string, SessionAudioTake[]> = {};
  let unmatchedCount = 0;

  if (sessions.length === 0) {
    return { bySessionId, unmatchedCount: takes.length };
  }

  for (const take of takes) {
    const rawMs = new Date(take.inferredRecordedAt).getTime();
    const takeMs = rawMs + clockOffsetMs;

    let bestSession: (typeof sessions)[number] | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    if (Number.isFinite(rawMs)) {
      for (const session of sessions) {
        const anchorTimestamps =
          session.points.length > 0
            ? session.points.map((pt) => new Date(pt.createdAt).getTime())
            : [new Date(session.startedAt).getTime()];

        const minDeltaMs = anchorTimestamps.reduce(
          (min, ts) => (Number.isFinite(ts) ? Math.min(min, Math.abs(takeMs - ts)) : min),
          Number.POSITIVE_INFINITY,
        );

        // Prefer sessions that actually have points if deltas are equal,
        // and prefer a matching ZOOM reference when within 20 minutes.
        const pointPenalty = session.points.length > 0 ? 0 : 15 * 60 * 1000;
        const refMatch =
          minDeltaMs <= 20 * 60 * 1000 &&
          session.points.some((pt) => {
            const ptRef = normalizeReference(pt.zoomTakeReference);
            const takeRef = normalizeReference(take.detectedReference || take.fileName);
            return ptRef && takeRef && (takeRef.includes(ptRef) || ptRef.includes(takeRef));
          });
        const refBonus = refMatch ? -5 * 60 * 1000 : 0;
        const score = minDeltaMs + pointPenalty + refBonus;

        if (minDeltaMs <= maxDistanceMs && score < bestScore) {
          bestScore = score;
          bestSession = session;
        }
      }
    }

    const targetSession =
      bestSession ??
      (fallbackSessionId ? sessions.find((s) => s.id === fallbackSessionId) ?? null : null);

    if (!targetSession) {
      unmatchedCount += 1;
      continue;
    }

    if (!bestSession) {
      unmatchedCount += 1;
    }

    const pointMatch = matchTakeToPoint(take, targetSession.points, clockOffsetMs);
    const routedTake: SessionAudioTake = {
      ...take,
      ...pointMatch,
    };

    if (!bySessionId[targetSession.id]) {
      bySessionId[targetSession.id] = [];
    }
    bySessionId[targetSession.id].push(routedTake);
  }

  return { bySessionId, unmatchedCount };
}
