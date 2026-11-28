import { describe, expect, it } from 'vitest';
import {
  buildSessionGeoJson,
  buildSessionGpx,
  buildUcsAudioFileName,
} from '../../src/lib/exportFieldSession';
import {
  countReleasableSyncedBlobs,
  formatStorageBytes,
  releaseSyncedSessionBlobs,
} from '../../src/lib/storageQuota';
import type { FieldSession, SessionAudioTake, SessionPoint } from '../../src/types/fieldSessions';

function createFixtureSession(): FieldSession {
  const point1: SessionPoint = {
    id: 'p-1',
    createdAt: '2026-11-28T09:00:00.000Z',
    gps: { lat: 42.2406, lon: -8.7207, accuracy: 8 },
    placeName: 'Bosque de Castiñeiros',
    habitat: 'Bosque húmedo',
    characteristics: 'Brisa suave',
    observedWeather: 'Despejado',
    tags: ['aves', 'bosque'],
    notes: 'Canto de mirlo al amanecer',
    zoomTakeReference: 'ZOOM0001',
    microphoneSetup: 'Zoom H6 · XY',
    photos: [
      {
        id: 'ph-synced',
        fileName: 'synced.jpg',
        mimeType: 'image/jpeg',
        blob: new Blob(['1234567890'], { type: 'image/jpeg' }),
        cloudPath: 'field-sessions/s-1/synced.jpg',
        cloudUrl: 'https://blob.example/synced.jpg',
      },
      {
        id: 'ph-local',
        fileName: 'local-only.jpg',
        mimeType: 'image/jpeg',
        blob: new Blob(['abcdef'], { type: 'image/jpeg' }),
        cloudPath: null,
        cloudUrl: null,
      },
    ],
  };

  const point2: SessionPoint = {
    ...point1,
    id: 'p-2',
    createdAt: '2026-11-28T09:15:00.000Z',
    gps: { lat: 42.245, lon: -8.715, accuracy: 12 },
    placeName: 'Mirador Ría',
    photos: [],
  };

  const syncedTake: SessionAudioTake = {
    id: 't-synced',
    source: 'zoom-h6',
    fileName: 'ZOOM0001_LR.WAV',
    relativePath: 'ZOOM0001/ZOOM0001_LR.WAV',
    mimeType: 'audio/wav',
    blob: new Blob(['0'.repeat(1024)], { type: 'audio/wav' }),
    sizeBytes: 1024,
    importedAt: '2026-11-28T10:00:00.000Z',
    lastModified: '2026-11-28T09:01:00.000Z',
    inferredRecordedAt: '2026-11-28T09:01:00.000Z',
    associatedPointId: 'p-1',
    matchedBy: 'reference',
    confidence: 'high',
    matchedPointDeltaMinutes: 1,
    detectedReference: 'ZOOM0001_LR',
    durationSeconds: 32,
    sampleRateHz: 48000,
    bitDepth: 24,
    channels: 2,
    inputSetup: 'XY',
    lowCutEnabled: null,
    limiterEnabled: null,
    phantomPowerEnabled: null,
    takeNotes: '',
    cloudPath: 'field-sessions/s-1/ZOOM0001_LR.WAV',
    cloudUrl: 'https://blob.example/ZOOM0001_LR.WAV',
  };

  return {
    id: 's-1',
    name: 'Salida Ría de Vigo',
    projectName: 'Atlas Galicia',
    region: 'Vigo, Galicia',
    notes: 'Grabación matinal',
    createdAt: '2026-11-28T08:50:00.000Z',
    startedAt: '2026-11-28T09:00:00.000Z',
    status: 'closed',
    equipmentPreset: 'Zoom H6 · XY',
    points: [point1, point2],
    audioTakes: [syncedTake],
  };
}

describe('Phase D exports (UCS, GeoJSON, GPX)', () => {
  it('generates a UCS-compliant filename using point/take metadata', () => {
    const session = createFixtureSession();
    const ucsName = buildUcsAudioFileName(session, session.audioTakes[0], session.points[0]);
    expect(ucsName).toBe('BIRDSong_Bosque-de-Castineiros_Atlas-Galicia_ZOOM0001-LR.wav');
  });

  it('builds a valid GeoJSON FeatureCollection with LineString track and Point features', () => {
    const session = createFixtureSession();
    const parsed = JSON.parse(buildSessionGeoJson(session)) as {
      type: string;
      features: Array<{ geometry: { type: string } }>;
    };
    expect(parsed.type).toBe('FeatureCollection');
    expect(parsed.features).toHaveLength(3);
    expect(parsed.features[0].geometry.type).toBe('LineString');
    expect(parsed.features[1].geometry.type).toBe('Point');
  });

  it('builds a valid GPX 1.1 XML document with waypoints and trackpoints', () => {
    const session = createFixtureSession();
    const gpx = buildSessionGpx(session);
    expect(gpx).toContain('<gpx version="1.1"');
    expect(gpx).toContain('<wpt lat="42.2406" lon="-8.7207">');
    expect(gpx).toContain('<trkpt lat="42.245" lon="-8.715">');
    expect(gpx).toContain('Bosque de Castiñeiros');
  });
});

describe('Phase D local storage quota & synced blob cleanup', () => {
  it('formats byte counts cleanly', () => {
    expect(formatStorageBytes(0)).toBe('0 B');
    expect(formatStorageBytes(1536)).toBe('1.5 KB');
    expect(formatStorageBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('counts and releases ONLY synced local blobs while preserving unsynced blobs', () => {
    const session = createFixtureSession();
    const summary = countReleasableSyncedBlobs([session]);
    expect(summary).toEqual({
      sessionCount: 1,
      photoCount: 1,
      audioTakeCount: 1,
      totalBytes: 10 + 1024,
    });

    const released = releaseSyncedSessionBlobs(session);
    expect(released.releasedCount).toBe(2);
    expect(released.releasedBytes).toBe(1034);
    // Synced photo & audio take blobs are emptied, cloudPath preserved:
    expect(released.session.points[0].photos[0].blob.size).toBe(0);
    expect(released.session.points[0].photos[0].cloudPath).toBe('field-sessions/s-1/synced.jpg');
    expect(released.session.audioTakes[0].blob.size).toBe(0);
    // Unsynced local photo blob is untouched:
    expect(released.session.points[0].photos[1].blob.size).toBe(6);
  });
});
