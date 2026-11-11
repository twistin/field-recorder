import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { uploadMock } = vi.hoisted(() => ({ uploadMock: vi.fn() }));

vi.mock('@vercel/blob/client', () => ({
  upload: uploadMock,
}));

import { syncSessionToCatalog } from '../../src/lib/catalogSync';
import { syncSessionToCloud } from '../../src/lib/cloudSync';
import { listFieldSessions, saveFieldSession } from '../../src/lib/fieldSessionsDb';
import type { FieldSession } from '../../src/types/fieldSessions';

const sessionFixture = (): FieldSession => ({
  id: 'session-offline-1',
  name: 'Offline session',
  projectName: 'Atlas',
  region: 'North',
  notes: '',
  createdAt: '2026-01-01T10:00:00.000Z',
  startedAt: '2026-01-01T10:00:00.000Z',
  endedAt: '2026-01-01T11:00:00.000Z',
  status: 'closed',
  equipmentPreset: 'Zoom H6',
  cloudSyncStatus: 'pending',
  catalogSyncStatus: 'pending',
  points: [
    {
      id: 'point-1',
      createdAt: '2026-01-01T10:10:00.000Z',
      gps: { lat: 40, lon: -3, accuracy: 5 },
      placeName: 'Pine grove',
      habitat: 'Forest',
      characteristics: '',
      observedWeather: 'Clear',
      tags: [],
      notes: '',
      zoomTakeReference: '',
      microphoneSetup: 'XY',
      photos: [
        {
          id: 'photo-1',
          fileName: 'bird.jpg',
          mimeType: 'image/jpeg',
          blob: new Blob(['photo'], { type: 'image/jpeg' }),
        },
      ],
    },
  ],
  audioTakes: [
    {
      id: 'audio-1',
      source: 'zoom-h6',
      fileName: 'take.wav',
      relativePath: 'take.wav',
      mimeType: 'audio/wav',
      blob: new Blob(['audio'], { type: 'audio/wav' }),
      sizeBytes: 5,
      importedAt: '2026-01-01T10:11:00.000Z',
      lastModified: '2026-01-01T10:11:00.000Z',
      inferredRecordedAt: '2026-01-01T10:11:00.000Z',
      associatedPointId: 'point-1',
      matchedBy: 'manual',
      confidence: 'high',
      matchedPointDeltaMinutes: 0,
      detectedReference: '',
      durationSeconds: 1,
      sampleRateHz: 48000,
      bitDepth: 24,
      channels: 2,
      inputSetup: 'XY',
      lowCutEnabled: false,
      limiterEnabled: false,
      phantomPowerEnabled: false,
      takeNotes: '',
    },
  ],
});

beforeEach(async () => {
  vi.restoreAllMocks();
  uploadMock.mockReset();
  uploadMock
    .mockResolvedValueOnce({ pathname: 'field-sessions/session-offline-1/points/point-1/photos/photo-1-bird.jpg', url: 'https://blob/photo' })
    .mockResolvedValueOnce({ pathname: 'field-sessions/session-offline-1/audio/audio-1-take.wav', url: 'https://blob/audio' });
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('field-session-atlas');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('IndexedDB cleanup was blocked.'));
  });
});

describe('offline sync invariants', () => {
  it('persists pending state locally, uploads media, then persists synced catalog state', async () => {
    const pending = sessionFixture();
    await saveFieldSession(pending);
    expect((await listFieldSessions())[0].cloudSyncStatus).toBe('pending');

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        pathname: 'field-sessions/session-offline-1/session.json',
        url: 'https://blob/manifest',
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        sessionId: pending.id,
        syncedAt: '2026-01-01T12:00:00.000Z',
        pointCount: 1,
        photoCount: 1,
        audioTakeCount: 1,
      }), { status: 200 }));

    const cloudSession = await syncSessionToCloud(pending);
    expect(uploadMock).toHaveBeenCalledTimes(2);
    expect(cloudSession.points[0].photos[0].cloudPath).toContain('photo-1');
    expect(cloudSession.audioTakes[0].cloudUrl).toBe('https://blob/audio');

    await saveFieldSession(cloudSession);
    const catalogResult = await syncSessionToCatalog(cloudSession);
    expect(catalogResult.sessionId).toBe(pending.id);

    await saveFieldSession({
      ...cloudSession,
      catalogSyncStatus: 'synced',
      catalogSyncedAt: catalogResult.syncedAt,
      catalogError: null,
    });
    const stored = (await listFieldSessions())[0];
    expect(stored.cloudSyncStatus).toBe('synced');
    expect(stored.catalogSyncStatus).toBe('synced');
    expect(stored.audioTakes[0].blob).toBeInstanceOf(Blob);
  });

  it('does not claim catalog success when Neon API returns an error', async () => {
    const pending = sessionFixture();
    await saveFieldSession(pending);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'Neon unavailable' }), { status: 503 }),
    );

    await expect(syncSessionToCatalog(pending)).rejects.toThrow('Neon unavailable');
    await saveFieldSession({ ...pending, catalogSyncStatus: 'error', catalogError: 'Neon unavailable' });
    const stored = (await listFieldSessions())[0];
    expect(stored.catalogSyncStatus).toBe('error');
    expect(stored.catalogError).toBe('Neon unavailable');
  });

  it('surfaces Blob manifest errors and leaves local media pending for retry', async () => {
    const pending = sessionFixture();
    await saveFieldSession(pending);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'Blob unavailable' }), { status: 503 }),
    );

    await expect(syncSessionToCloud(pending)).rejects.toThrow('Blob unavailable');
    await saveFieldSession({ ...pending, cloudSyncStatus: 'error', cloudError: 'Blob unavailable' });
    const stored = (await listFieldSessions())[0];
    expect(stored.cloudSyncStatus).toBe('error');
    expect(stored.cloudError).toBe('Blob unavailable');
  });
});
