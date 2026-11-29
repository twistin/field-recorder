import type { CatalogSessionPayload, CatalogSessionSummary } from './catalogPayload';
import type { FieldSession, SessionAudioTake, SessionPhoto, SessionPoint } from '../types/fieldSessions';

export function resolveRemoteAssetUrl(asset: {
  cloudPath?: string | null;
  cloudUrl?: string | null;
}): string | null {
  if (asset.cloudUrl && /^https?:\/\//i.test(asset.cloudUrl) && !asset.cloudPath) {
    return asset.cloudUrl;
  }
  const ref = asset.cloudPath || asset.cloudUrl;
  if (!ref) return null;
  if (ref.startsWith('/api/')) return ref;
  return `/api/storage/blob?blob=${encodeURIComponent(ref)}`;
}

/**
 * Merges a remote CatalogSessionPayload into an optional local FieldSession
 * using an ID-keyed union of points, photos, and audioTakes, while NEVER
 * overwriting or emptying any non-empty local Blob (per AGENTS.md).
 */
export function mergeCatalogIntoLocalSession(
  remote: CatalogSessionPayload,
  local?: FieldSession | null,
): FieldSession {
  const localPointsById = new Map<string, SessionPoint>(
    (local?.points ?? []).map((pt) => [pt.id, pt]),
  );
  const localPhotosById = new Map<string, SessionPhoto>();
  for (const pt of local?.points ?? []) {
    for (const ph of pt.photos) {
      localPhotosById.set(ph.id, ph);
    }
  }
  const localTakesById = new Map<string, SessionAudioTake>(
    (local?.audioTakes ?? []).map((t) => [t.id, t]),
  );

  const mergedPointsMap = new Map<string, SessionPoint>();

  // 1. Hydrate all remote points, preserving local photo Blobs where present
  for (const remotePt of remote.points) {
    const existingPt = localPointsById.get(remotePt.id);
    const remotePhotos: SessionPhoto[] = remotePt.photos.map((rPh) => {
      const existingPh = localPhotosById.get(rPh.id);
      return {
        id: rPh.id,
        fileName: rPh.fileName,
        mimeType: rPh.mimeType,
        blob:
          existingPh && existingPh.blob.size > 0
            ? existingPh.blob
            : new Blob([], { type: rPh.mimeType || 'image/jpeg' }),
        cloudPath: rPh.cloudPath ?? existingPh?.cloudPath ?? null,
        cloudUrl: rPh.cloudUrl ?? existingPh?.cloudUrl ?? null,
        cloudSyncedAt: rPh.cloudSyncedAt ?? existingPh?.cloudSyncedAt ?? null,
      };
    });

    // Keep any local-only photos on that point not yet in remote
    const remotePhotoIds = new Set(remotePhotos.map((p) => p.id));
    const localExtraPhotos = (existingPt?.photos ?? []).filter((p) => !remotePhotoIds.has(p.id));

    mergedPointsMap.set(remotePt.id, {
      ...remotePt,
      placeName: remotePt.placeName || existingPt?.placeName || '',
      automaticWeather: remotePt.automaticWeather ?? existingPt?.automaticWeather ?? null,
      detectedPlace: remotePt.detectedPlace ?? existingPt?.detectedPlace ?? null,
      soundscapeClassification:
        remotePt.soundscapeClassification ?? existingPt?.soundscapeClassification ?? null,
      photos: [...remotePhotos, ...localExtraPhotos],
    });
  }

  // 2. Preserve any local-only points not yet pushed to remote
  for (const localPt of local?.points ?? []) {
    if (!mergedPointsMap.has(localPt.id)) {
      mergedPointsMap.set(localPt.id, localPt);
    }
  }

  const mergedPoints = Array.from(mergedPointsMap.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  // 3. Union audioTakes by ID, preserving local audio Blobs
  const mergedTakesMap = new Map<string, SessionAudioTake>();
  for (const rTake of remote.audioTakes) {
    const existingTake = localTakesById.get(rTake.id);
    mergedTakesMap.set(rTake.id, {
      ...rTake,
      blob:
        existingTake && existingTake.blob.size > 0
          ? existingTake.blob
          : new Blob([], { type: rTake.mimeType || 'audio/wav' }),
      cloudPath: rTake.cloudPath ?? existingTake?.cloudPath ?? null,
      cloudUrl: rTake.cloudUrl ?? existingTake?.cloudUrl ?? null,
      cloudSyncedAt: rTake.cloudSyncedAt ?? existingTake?.cloudSyncedAt ?? null,
    });
  }
  for (const localTake of local?.audioTakes ?? []) {
    if (!mergedTakesMap.has(localTake.id)) {
      mergedTakesMap.set(localTake.id, localTake);
    }
  }

  const hasUnsyncedLocalAdditions =
    Boolean(local) &&
    (mergedPoints.length > remote.points.length ||
      mergedTakesMap.size > remote.audioTakes.length);

  const { schemaVersion: _schemaVersion, ...remoteBase } = remote;

  return {
    ...remoteBase,
    status: remote.status === 'closed' || local?.status === 'closed' ? 'closed' : remote.status,
    endedAt: remote.endedAt ?? local?.endedAt,
    points: mergedPoints,
    audioTakes: Array.from(mergedTakesMap.values()),
    cloudSyncStatus: local?.cloudSyncStatus ?? remote.cloudSyncStatus ?? 'synced',
    catalogSyncStatus: hasUnsyncedLocalAdditions ? 'pending' : 'synced',
    catalogSyncedAt: new Date().toISOString(),
    catalogError: null,
  };
}

export function shouldFetchRemoteSession(
  summary: CatalogSessionSummary,
  local?: FieldSession | null,
): boolean {
  if (!local) return true;
  if (summary.pointCount > local.points.length) return true;
  if (summary.audioTakeCount > local.audioTakes.length) return true;
  const localPhotos = local.points.reduce((acc, p) => acc + p.photos.length, 0);
  if (summary.photoCount > localPhotos) return true;
  if (summary.status !== local.status) return true;
  if (!local.catalogSyncedAt) return true;
  const remoteUpdatedMs = new Date(summary.updatedAt).getTime();
  const localSyncedMs = new Date(local.catalogSyncedAt).getTime();
  return Number.isFinite(remoteUpdatedMs) && remoteUpdatedMs > localSyncedMs + 500;
}

/**
 * Fallback media uploader for local `vite dev` Wi-Fi sessions when Vercel Blob
 * is not active. Uploads any unsynced photo/audio blobs to `/api/storage/local-blob`.
 */
export async function uploadSessionBlobsToLocalDev(session: FieldSession): Promise<FieldSession | null> {
  let mutated = false;

  const nextPoints = await Promise.all(
    session.points.map(async (pt) => {
      const nextPhotos = await Promise.all(
        pt.photos.map(async (ph) => {
          if (ph.blob.size === 0 || (ph.cloudPath && ph.cloudUrl)) return ph;
          const key = `sessions/${session.id}/photos/${ph.id}-${encodeURIComponent(ph.fileName)}`;
          const res = await fetch(`/api/storage/local-blob?key=${encodeURIComponent(key)}`, {
            method: 'PUT',
            headers: { 'content-type': ph.mimeType || 'image/jpeg' },
            body: ph.blob,
          });
          if (!res.ok) return ph;
          const contentType = res.headers.get('content-type') ?? '';
          if (!contentType.includes('application/json')) return ph;
          const data = (await res.json()) as { pathname: string; url: string };
          mutated = true;
          return {
            ...ph,
            cloudPath: data.pathname,
            cloudUrl: data.url,
            cloudSyncedAt: new Date().toISOString(),
          };
        }),
      );
      return { ...pt, photos: nextPhotos };
    }),
  );

  const nextTakes = await Promise.all(
    session.audioTakes.map(async (take) => {
      if (take.blob.size === 0 || (take.cloudPath && take.cloudUrl)) return take;
      const key = `sessions/${session.id}/takes/${take.id}-${encodeURIComponent(take.fileName)}`;
      const res = await fetch(`/api/storage/local-blob?key=${encodeURIComponent(key)}`, {
        method: 'PUT',
        headers: { 'content-type': take.mimeType || 'audio/wav' },
        body: take.blob,
      });
      if (!res.ok) return take;
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) return take;
      const data = (await res.json()) as { pathname: string; url: string };
      mutated = true;
      return {
        ...take,
        cloudPath: data.pathname,
        cloudUrl: data.url,
        cloudSyncedAt: new Date().toISOString(),
      };
    }),
  );

  if (!mutated) return null;
  return {
    ...session,
    points: nextPoints,
    audioTakes: nextTakes,
    cloudSyncStatus: 'synced',
    cloudSyncedAt: new Date().toISOString(),
  };
}
