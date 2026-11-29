import { describe, expect, it } from 'vitest';
import {
  mergeCatalogIntoLocalSession,
  resolveRemoteAssetUrl,
  shouldFetchRemoteSession,
} from '../../src/lib/catalogMerge';
import type { CatalogSessionPayload, CatalogSessionSummary } from '../../src/lib/catalogPayload';
import type { FieldSession } from '../../src/types/fieldSessions';

function makeRemotePayload(): CatalogSessionPayload {
  return {
    schemaVersion: 1,
    id: 'session-1',
    name: 'S-2911-1015',
    projectName: 'Field Atlas',
    region: 'Vigo',
    notes: '',
    createdAt: '2026-11-29T10:15:00.000Z',
    startedAt: '2026-11-29T10:15:00.000Z',
    status: 'active',
    equipmentPreset: 'Zoom H6 · XY',
    points: [
      {
        id: 'pt-iphone',
        createdAt: '2026-11-29T10:16:00.000Z',
        gps: { lat: 42.24, lon: -8.72, accuracy: 6 },
        placeName: 'Bosque Norte',
        habitat: 'BOSQUE',
        characteristics: '',
        observedWeather: '15°C',
        tags: ['BOSQUE', 'AVES'],
        notes: 'XY90 + MKE600',
        zoomTakeReference: 'ZOOM0001',
        microphoneSetup: 'Zoom H6 · XY',
        photos: [
          {
            id: 'ph-1',
            fileName: 'img1.jpg',
            mimeType: 'image/jpeg',
            cloudPath: 'sessions/session-1/photos/ph-1.jpg',
            cloudUrl: '/api/storage/blob?blob=sessions%2Fsession-1%2Fphotos%2Fph-1.jpg',
          },
        ],
      },
    ],
    audioTakes: [],
  };
}

describe('catalogMerge bi-directional hydration', () => {
  it('hydrates a brand-new iPhone session onto the Mac with placeholder blobs and cloud URLs', () => {
    const merged = mergeCatalogIntoLocalSession(makeRemotePayload(), null);
    expect(merged.id).toBe('session-1');
    expect(merged.points).toHaveLength(1);
    expect(merged.points[0].placeName).toBe('Bosque Norte');
    expect(merged.points[0].photos[0].blob.size).toBe(0);
    expect(merged.points[0].photos[0].cloudPath).toBe('sessions/session-1/photos/ph-1.jpg');
    expect(merged.catalogSyncStatus).toBe('synced');
  });

  it('preserves non-empty local photo Blobs and local-only points during merge', () => {
    const remote = makeRemotePayload();
    const localPhotoBlob = new Blob(['real-jpeg-bytes'], { type: 'image/jpeg' });
    const localSession: FieldSession = {
      ...mergeCatalogIntoLocalSession(remote, null),
      points: [
        {
          ...remote.points[0],
          photos: [
            {
              ...remote.points[0].photos[0],
              blob: localPhotoBlob,
            },
          ],
        },
        {
          ...remote.points[0],
          id: 'pt-local-unsynced',
          createdAt: '2026-11-29T10:20:00.000Z',
          placeName: 'Arroyo Sur',
          photos: [],
        },
      ],
    };

    const merged = mergeCatalogIntoLocalSession(remote, localSession);
    expect(merged.points).toHaveLength(2);
    expect(merged.points[0].photos[0].blob.size).toBe(localPhotoBlob.size);
    expect(merged.catalogSyncStatus).toBe('pending');
  });

  it('detects when a remote session summary has new points or newer updatedAt', () => {
    const summary: CatalogSessionSummary = {
      id: 'session-1',
      name: 'S-2911-1015',
      projectName: 'Field Atlas',
      region: 'Vigo',
      status: 'active',
      startedAt: '2026-11-29T10:15:00.000Z',
      endedAt: null,
      pointCount: 2,
      photoCount: 1,
      audioTakeCount: 0,
      cloudSyncStatus: 'synced',
      cloudSyncedAt: null,
      createdInCatalogAt: '2026-11-29T10:15:00.000Z',
      updatedAt: '2026-11-29T10:18:00.000Z',
    };

    expect(shouldFetchRemoteSession(summary, null)).toBe(true);
    const localWithOnePoint = mergeCatalogIntoLocalSession(makeRemotePayload(), null);
    expect(shouldFetchRemoteSession(summary, localWithOnePoint)).toBe(true);
  });

  it('builds a clean blob proxy URL from cloudPath', () => {
    expect(resolveRemoteAssetUrl({ cloudPath: 'a/b.wav' })).toBe(
      '/api/storage/blob?blob=a%2Fb.wav',
    );
  });
});
