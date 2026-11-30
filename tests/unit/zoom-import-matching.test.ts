import { describe, expect, it } from 'vitest';
import { parseIxmlChunk, readWavHeaderMetadata } from '../../src/lib/zoomImport';
import {
  estimateClockOffsetMs,
  matchZoomTakesToSessionPoints,
  routeTakesToSessions,
} from '../../src/lib/zoomImportShared';
import type { FieldSession, SessionAudioTake, SessionPoint } from '../../src/types/fieldSessions';

const point = (id: string, createdAt: string): SessionPoint => ({
  id,
  createdAt,
  gps: { lat: 0, lon: 0, accuracy: null },
  placeName: '',
  habitat: '',
  characteristics: '',
  observedWeather: '',
  tags: [],
  notes: '',
  zoomTakeReference: '',
  microphoneSetup: '',
  photos: [],
});

const take = (id: string, inferredRecordedAt: string): SessionAudioTake =>
  ({
    id,
    fileName: `${id}.wav`,
    inferredRecordedAt,
    associatedPointId: null,
  }) as SessionAudioTake;

describe('matchZoomTakesToSessionPoints', () => {
  const pointAt = '2026-01-01T10:00:00.000Z';

  it('matches a take at the exact point time', () => {
    const result = matchZoomTakesToSessionPoints(
      [take('take-1', pointAt)],
      [point('point-1', pointAt)],
    );

    expect(result).toMatchObject({
      matchedCount: 1,
      unlinkedCount: 0,
      takes: [{ id: 'take-1', associatedPointId: 'point-1' }],
    });
  });

  it('matches takes inside the ±10 minute tolerance', () => {
    const result = matchZoomTakesToSessionPoints(
      [
        take('take-before', '2026-01-01T09:50:00.000Z'),
        take('take-after', '2026-01-01T10:10:00.000Z'),
      ],
      [point('point-1', pointAt)],
    );

    expect(result.matchedCount).toBe(2);
    expect(result.takes.map((item) => item.associatedPointId)).toEqual(['point-1', 'point-1']);
  });

  it('leaves a take outside the tolerance unlinked', () => {
    const result = matchZoomTakesToSessionPoints(
      [take('take-1', '2026-01-01T10:10:00.001Z')],
      [point('point-1', pointAt)],
    );

    expect(result).toMatchObject({
      matchedCount: 0,
      unlinkedCount: 1,
      takes: [{ associatedPointId: null }],
    });
  });

  it('leaves takes unlinked when the session has no points', () => {
    const result = matchZoomTakesToSessionPoints([take('take-1', pointAt)], []);

    expect(result).toMatchObject({
      matchedCount: 0,
      unlinkedCount: 1,
      takes: [{ associatedPointId: null }],
    });
  });

  it('estimates and applies a clock offset when the Zoom H6 clock is shifted', () => {
    const shiftedTake = take('take-shifted', '2026-01-01T09:00:00.000Z');
    const sessionPoint = point('point-1', pointAt);

    const estimatedOffsetMs = estimateClockOffsetMs([shiftedTake], [sessionPoint]);
    expect(estimatedOffsetMs).toBe(60 * 60 * 1000);

    const result = matchZoomTakesToSessionPoints(
      [shiftedTake],
      [sessionPoint],
      10 * 60 * 1000,
      estimatedOffsetMs ?? 0,
    );
    expect(result.matchedCount).toBe(1);
    expect(result.takes[0].associatedPointId).toBe('point-1');
  });
});

describe('iXML metadata parsing', () => {
  it('extracts project, scene, take, note, and track names from an iXML chunk', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <BWFXML>
        <PROJECT>Ria de Vigo</PROJECT>
        <SCENE>Bosque</SCENE>
        <TAKE>04</TAKE>
        <NOTE>Brisa suave y mirlo</NOTE>
        <TRACK_LIST>
          <TRACK><NAME>XY-L</NAME></TRACK>
          <TRACK><NAME>XY-R</NAME></TRACK>
        </TRACK_LIST>
      </BWFXML>`;

    expect(parseIxmlChunk(xml)).toEqual({
      project: 'Ria de Vigo',
      scene: 'Bosque',
      take: '04',
      note: 'Brisa suave y mirlo',
      trackNames: ['XY-L', 'XY-R'],
    });
  });

  it('reads an iXML chunk embedded in a WAV header', async () => {
    const xmlBytes = new TextEncoder().encode(
      '<BWFXML><SCENE>Costa</SCENE><TAKE>02</TAKE><TRACK><NAME>MSH6</NAME></TRACK></BWFXML>',
    );
    const paddedSize = xmlBytes.byteLength + (xmlBytes.byteLength % 2);
    const totalLength = 12 + 8 + paddedSize;
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);

    bytes.set(new TextEncoder().encode('RIFF'), 0);
    view.setUint32(4, totalLength - 8, true);
    bytes.set(new TextEncoder().encode('WAVE'), 8);
    bytes.set(new TextEncoder().encode('iXML'), 12);
    view.setUint32(16, xmlBytes.byteLength, true);
    bytes.set(xmlBytes, 20);

    const wavBlob = Object.assign(new Blob([buffer], { type: 'audio/wav' }), {
      name: 'ZOOM0002.WAV',
      lastModified: Date.parse('2026-01-01T10:00:00.000Z'),
    });

    const metadata = await readWavHeaderMetadata(wavBlob);
    expect(metadata.ixml).toEqual({
      project: '',
      scene: 'Costa',
      take: '02',
      note: '',
      trackNames: ['MSH6'],
    });
  });
});

describe('routeTakesToSessions', () => {
  it('routes mixed takes from multiple days into their matching sessions and points', () => {
    const day1Session: Pick<FieldSession, 'id' | 'startedAt' | 'endedAt' | 'points'> = {
      id: 's-day1',
      startedAt: '2026-11-29T12:00:00.000Z',
      endedAt: '2026-11-29T13:30:00.000Z',
      points: [point('p-day1', '2026-11-29T12:15:00.000Z')],
    };
    const day2Session: Pick<FieldSession, 'id' | 'startedAt' | 'endedAt' | 'points'> = {
      id: 's-day2',
      startedAt: '2026-11-30T10:00:00.000Z',
      endedAt: '2026-11-30T11:30:00.000Z',
      points: [point('p-day2', '2026-11-30T10:20:00.000Z')],
    };

    const takeDay1 = take('t1', '2026-11-29T12:16:00.000Z');
    const takeDay2 = take('t2', '2026-11-30T10:22:00.000Z');

    const routed = routeTakesToSessions([takeDay1, takeDay2], [day1Session, day2Session]);
    expect(routed.unmatchedCount).toBe(0);
    expect(routed.bySessionId['s-day1']).toHaveLength(1);
    expect(routed.bySessionId['s-day1'][0].associatedPointId).toBe('p-day1');
    expect(routed.bySessionId['s-day2']).toHaveLength(1);
    expect(routed.bySessionId['s-day2'][0].associatedPointId).toBe('p-day2');
  });

  it('routes takes to the closest point session even when an earlier session was closed the next day', () => {
    const lateClosedSession: Pick<FieldSession, 'id' | 'startedAt' | 'endedAt' | 'points'> = {
      id: 's-1209',
      startedAt: '2026-11-29T11:09:51.000Z',
      endedAt: '2026-11-30T09:02:37.000Z',
      points: [point('p-1209', '2026-11-29T11:10:00.000Z')],
    };
    const nextSession: Pick<FieldSession, 'id' | 'startedAt' | 'endedAt' | 'points'> = {
      id: 's-1226',
      startedAt: '2026-11-29T11:26:25.000Z',
      endedAt: '2026-11-29T11:50:18.000Z',
      points: [point('p-1226', '2026-11-29T11:48:59.000Z')],
    };

    const takeFor1226 = take('ZOOM0002_LR', '2026-11-29T11:49:10.000Z');
    const routed = routeTakesToSessions([takeFor1226], [lateClosedSession, nextSession]);
    expect(routed.unmatchedCount).toBe(0);
    expect(routed.bySessionId['s-1226']).toHaveLength(1);
    expect(routed.bySessionId['s-1226'][0].associatedPointId).toBe('p-1226');
  });
});
