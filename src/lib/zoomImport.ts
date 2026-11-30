import { v4 as uuidv4 } from 'uuid';
import type { SessionAudioTake, SessionPoint } from '../types/fieldSessions';
import {
  applySequenceFallback,
  getFileStem,
  isSupportedImportedAudioFileName,
  matchTakeToPoint,
} from './zoomImportShared';

const WAV_HEADER_SLICE_BYTES = 64 * 1024;

export interface IxmlMetadata {
  project: string;
  scene: string;
  take: string;
  note: string;
  trackNames: string[];
}

export interface WavHeaderMetadata {
  durationSeconds: number | null;
  sampleRateHz: number | null;
  bitDepth: number | null;
  channels: number | null;
  recordedAt: string | null;
  ixml?: IxmlMetadata | null;
}

type WavFileLike = Blob & { name?: string; lastModified?: number };

function emptyWavHeaderMetadata(): WavHeaderMetadata {
  return {
    durationSeconds: null,
    sampleRateHz: null,
    bitDepth: null,
    channels: null,
    recordedAt: null,
    ixml: null,
  };
}

function extractXmlTag(xml: string, tagName: string): string {
  const match = xml.match(new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)</${tagName}>`, 'i'));
  return match?.[1]?.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() ?? '';
}

export function parseIxmlChunk(xmlText: string): IxmlMetadata | null {
  if (!xmlText || !xmlText.includes('<')) {
    return null;
  }

  const project = extractXmlTag(xmlText, 'PROJECT');
  const scene = extractXmlTag(xmlText, 'SCENE');
  const take = extractXmlTag(xmlText, 'TAKE');
  const note = extractXmlTag(xmlText, 'NOTE');

  const trackNames: string[] = [];
  const trackRegex = /<TRACK\b[^>]*>([\s\S]*?)<\/TRACK>/gi;
  let trackMatch = trackRegex.exec(xmlText);
  while (trackMatch) {
    const name = extractXmlTag(trackMatch[1], 'NAME') || extractXmlTag(trackMatch[1], 'FUNCTION');
    if (name) {
      trackNames.push(name);
    }
    trackMatch = trackRegex.exec(xmlText);
  }

  if (!project && !scene && !take && !note && trackNames.length === 0) {
    return null;
  }

  return { project, scene, take, note, trackNames };
}

function fallbackRecordedAt(file: WavFileLike): string | null {
  if (typeof file.lastModified !== 'number' || !Number.isFinite(file.lastModified)) {
    return null;
  }

  const fallback = new Date(file.lastModified);
  return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
}

function readAscii(view: DataView, offset: number, length: number): string {
  return String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + offset, length))
    .replace(/\0/g, '')
    .trim();
}

function readBwfRecordedAt(view: DataView, offset: number, size: number): string | null {
  // BWF bext: description (256), originator (32), reference (32), then
  // OriginationDate (10) and OriginationTime (8).
  if (size < 338 || offset + 338 > view.byteLength) {
    return null;
  }

  const date = readAscii(view, offset + 320, 10);
  const time = readAscii(view, offset + 330, 8);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(time)) {
    return null;
  }

  // BWF bext stores OriginationDate/Time as the recorder's local wall-clock time
  // (no timezone). Parse as local time so it matches device UTC timestamps.
  const parsed = new Date(`${date}T${time}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * Reads only the first 64 KiB of a WAV/BWF Blob. This intentionally does not
 * decode audio and therefore remains usable offline and in workers.
 */
export async function readWavHeaderMetadata(
  file: WavFileLike,
): Promise<WavHeaderMetadata> {
  const lowerName = (file.name ?? '').toLowerCase();
  if (!lowerName.endsWith('.wav') && !lowerName.endsWith('.bwf')) {
    return emptyWavHeaderMetadata();
  }

  const headerBuffer = await file.slice(0, WAV_HEADER_SLICE_BYTES).arrayBuffer();
  const view = new DataView(headerBuffer);

  if (view.byteLength < 12) {
    return { ...emptyWavHeaderMetadata(), recordedAt: fallbackRecordedAt(file) };
  }

  const chunkId = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3),
  );
  const waveId = String.fromCharCode(
    view.getUint8(8),
    view.getUint8(9),
    view.getUint8(10),
    view.getUint8(11),
  );

  if (chunkId !== 'RIFF' || waveId !== 'WAVE') {
    return { ...emptyWavHeaderMetadata(), recordedAt: fallbackRecordedAt(file) };
  }

  let offset = 12;
  let channels: number | null = null;
  let sampleRateHz: number | null = null;
  let bitDepth: number | null = null;
  let byteRate: number | null = null;
  let dataChunkSize: number | null = null;
  let recordedAt: string | null = null;
  let ixml: IxmlMetadata | null = null;

  while (offset + 8 <= view.byteLength) {
    const id = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3),
    );
    const size = view.getUint32(offset + 4, true);
    const dataOffset = offset + 8;

    if (id === 'fmt ' && dataOffset + 16 <= view.byteLength) {
      channels = view.getUint16(dataOffset + 2, true);
      sampleRateHz = view.getUint32(dataOffset + 4, true);
      byteRate = view.getUint32(dataOffset + 8, true);
      bitDepth = view.getUint16(dataOffset + 14, true);
    } else if (id === 'bext') {
      recordedAt = readBwfRecordedAt(view, dataOffset, size);
    } else if (id.toUpperCase() === 'IXML') {
      const readableSize = Math.min(size, Math.max(0, view.byteLength - dataOffset));
      if (readableSize > 0) {
        const xmlText = new TextDecoder('utf-8', { fatal: false }).decode(
          new Uint8Array(view.buffer, view.byteOffset + dataOffset, readableSize),
        );
        ixml = parseIxmlChunk(xmlText);
      }
    } else if (id === 'data') {
      dataChunkSize = size;
    }

    const nextOffset = dataOffset + size + (size % 2);
    if (nextOffset <= offset) {
      break;
    }
    offset = nextOffset;
  }

  const durationSeconds =
    byteRate && byteRate > 0 && dataChunkSize !== null
      ? Number((dataChunkSize / byteRate).toFixed(2))
      : null;

  return {
    durationSeconds,
    sampleRateHz,
    bitDepth,
    channels,
    recordedAt: recordedAt || fallbackRecordedAt(file),
    ixml,
  };
}

async function readAudioFileMetadata(file: File): Promise<WavHeaderMetadata> {
  const metadata = await readWavHeaderMetadata(file);
  return metadata;
}

export async function buildImportedAudioTakes(
  files: File[],
  points: SessionPoint[],
  importedAt = new Date().toISOString(),
  clockOffsetMs = 0,
): Promise<SessionAudioTake[]> {
  const importedTakes: SessionAudioTake[] = await Promise.all(
    files
      .filter((file) => file.size > 0 && isSupportedImportedAudioFileName(file.name))
      .map(async (file): Promise<SessionAudioTake> => {
        const { recordedAt, ixml, ...technicalMetadata } = await readAudioFileMetadata(file);
        const inferredRecordedAt =
          recordedAt || new Date(file.lastModified || Date.now()).toISOString();
        const detectedReference = getFileStem(file.name);
        const match = matchTakeToPoint(
          {
            fileName: file.name,
            inferredRecordedAt,
            detectedReference,
          },
          points,
          clockOffsetMs,
        );

        const ixmlNoteParts = [
          ixml?.scene ? `Escena: ${ixml.scene}` : '',
          ixml?.take ? `Toma: ${ixml.take}` : '',
          ixml?.note ?? '',
        ].filter(Boolean);

        return {
          id: uuidv4(),
          source: 'zoom-h6',
          fileName: file.name,
          relativePath:
            (file as File & { webkitRelativePath?: string }).webkitRelativePath?.trim() || file.name,
          mimeType: file.type || 'audio/wav',
          blob: file,
          sizeBytes: file.size,
          importedAt,
          lastModified: new Date(file.lastModified || Date.now()).toISOString(),
          inferredRecordedAt,
          detectedReference,
          ...technicalMetadata,
          inputSetup: ixml?.trackNames.length ? ixml.trackNames.join(' / ') : '',
          lowCutEnabled: null,
          limiterEnabled: null,
          phantomPowerEnabled: null,
          takeNotes: ixmlNoteParts.join(' · '),
          cloudPath: null,
          cloudUrl: null,
          cloudSyncedAt: null,
          ...match,
        };
      }),
  );

  return applySequenceFallback(importedTakes, points);
}

export {
  autoMatchAudioTake,
  estimateClockOffsetMs,
  getZoomH6Channel,
  isSupportedImportedAudioFileName,
  matchZoomTakesToSessionPoints,
  mergeSessionAudioTakes,
  reconcileSessionAudioTakes,
  routeTakesToSessions,
  shiftIsoTimestamp,
} from './zoomImportShared';
