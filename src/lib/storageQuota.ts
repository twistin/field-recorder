import type { FieldSession } from '../types/fieldSessions';

export interface StorageQuotaEstimate {
  usageBytes: number;
  quotaBytes: number;
  percentUsed: number;
}

export interface ReleasableBlobSummary {
  sessionCount: number;
  photoCount: number;
  audioTakeCount: number;
  totalBytes: number;
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, exponent);
  return `${value >= 10 || exponent === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exponent]}`;
}

export async function readStorageQuotaEstimate(): Promise<StorageQuotaEstimate | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return null;
  }

  try {
    const estimate = await navigator.storage.estimate();
    const usageBytes = estimate.usage ?? 0;
    const quotaBytes = estimate.quota ?? 0;
    const percentUsed = quotaBytes > 0 ? Math.min(100, Math.round((usageBytes / quotaBytes) * 100)) : 0;
    return { usageBytes, quotaBytes, percentUsed };
  } catch {
    return null;
  }
}

function hasRemoteCopy(asset: { cloudPath?: string | null; cloudUrl?: string | null }): boolean {
  return Boolean(asset.cloudPath || asset.cloudUrl);
}

export function countReleasableSyncedBlobs(sessions: readonly FieldSession[]): ReleasableBlobSummary {
  let sessionCount = 0;
  let photoCount = 0;
  let audioTakeCount = 0;
  let totalBytes = 0;

  for (const session of sessions) {
    let sessionHasReleasable = false;

    for (const point of session.points) {
      for (const photo of point.photos) {
        if (photo.blob.size > 0 && hasRemoteCopy(photo)) {
          photoCount += 1;
          totalBytes += photo.blob.size;
          sessionHasReleasable = true;
        }
      }
    }

    for (const take of session.audioTakes) {
      if (take.blob.size > 0 && hasRemoteCopy(take)) {
        audioTakeCount += 1;
        totalBytes += take.blob.size;
        sessionHasReleasable = true;
      }
    }

    if (sessionHasReleasable) {
      sessionCount += 1;
    }
  }

  return { sessionCount, photoCount, audioTakeCount, totalBytes };
}

/**
 * Empties local Blob payloads ONLY for photos and Zoom H6 takes that already
 * have a verified remote cloudPath/cloudUrl, keeping all metadata and remote
 * references intact so the app can still stream or re-download them later.
 */
export function releaseSyncedSessionBlobs(session: FieldSession): {
  session: FieldSession;
  releasedBytes: number;
  releasedCount: number;
} {
  let releasedBytes = 0;
  let releasedCount = 0;

  const points = session.points.map((point) => ({
    ...point,
    photos: point.photos.map((photo) => {
      if (photo.blob.size > 0 && hasRemoteCopy(photo)) {
        releasedBytes += photo.blob.size;
        releasedCount += 1;
        return { ...photo, blob: new Blob([], { type: photo.mimeType }) };
      }
      return photo;
    }),
  }));

  const audioTakes = session.audioTakes.map((take) => {
    if (take.blob.size > 0 && hasRemoteCopy(take)) {
      releasedBytes += take.blob.size;
      releasedCount += 1;
      return { ...take, blob: new Blob([], { type: take.mimeType }) };
    }
    return take;
  });

  if (releasedCount === 0) {
    return { session, releasedBytes: 0, releasedCount: 0 };
  }

  return {
    session: {
      ...session,
      points,
      audioTakes,
    },
    releasedBytes,
    releasedCount,
  };
}
