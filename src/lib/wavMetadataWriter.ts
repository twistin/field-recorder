export interface UcsCategoryOption {
  catId: string;
  label: string;
}

export const UCS_FIELD_CATEGORIES: readonly UcsCategoryOption[] = [
  { catId: 'AMBGen', label: 'AMBGen · Ambiente general' },
  { catId: 'AMBForst', label: 'AMBForst · Bosque' },
  { catId: 'AMBRur', label: 'AMBRur · Rural / Campo' },
  { catId: 'AMBCity', label: 'AMBCity · Urbano / Ciudad' },
  { catId: 'AMBNat', label: 'AMBNat · Naturaleza' },
  { catId: 'WATROcn', label: 'WATROcn · Mar / Costa' },
  { catId: 'WATRRivr', label: 'WATRRivr · Río / Arroyo' },
  { catId: 'WATRRain', label: 'WATRRain · Lluvia' },
  { catId: 'WINDGen', label: 'WINDGen · Viento' },
  { catId: 'BIRDSong', label: 'BIRDSong · Aves' },
  { catId: 'ANMLWild', label: 'ANMLWild · Fauna silvestre' },
  { catId: 'VEHTraf', label: 'VEHTraf · Tráfico' },
  { catId: 'FOLEYFoot', label: 'FOLEYFoot · Pasos / Foley' },
  { catId: 'VOXCrowd', label: 'VOXCrowd · Voces / Gente' },
] as const;

export interface AudacityLabelMarker {
  timeSeconds: number;
  endSeconds?: number;
  label: string;
}

/**
 * Formats cue markers into Audacity's tab-separated Label Track (.txt) format.
 */
export function buildAudacityLabelsTxt(markers: readonly AudacityLabelMarker[]): string {
  return markers
    .slice()
    .sort((a, b) => a.timeSeconds - b.timeSeconds)
    .map((m) => {
      const start = Math.max(0, m.timeSeconds).toFixed(3);
      const end = Math.max(m.timeSeconds, m.endSeconds ?? m.timeSeconds).toFixed(3);
      const cleanLabel = m.label.replace(/[\r\n\t]+/g, ' ').trim() || 'Marca';
      return `${start}\t${end}\t${cleanLabel}`;
    })
    .join('\n')
    .concat(markers.length > 0 ? '\n' : '');
}

export interface WavSoundlyMetadata {
  title: string;
  category: string;
  creator: string;
  sourceRef: string;
  description: string;
  keywords: string[];
  recordedAtIso: string;
  project?: string;
  scene?: string;
  take?: string;
  location?: string;
  gps?: string;
  microphone?: string;
}

function writeAsciiFixed(target: Uint8Array, offset: number, length: number, value: string) {
  const bytes = new TextEncoder().encode(value);
  const count = Math.min(length, bytes.length);
  target.set(bytes.subarray(0, count), offset);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function padChunkEven(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength % 2 === 0) return bytes;
  const padded = new Uint8Array(bytes.byteLength + 1);
  padded.set(bytes);
  return padded;
}

function makeChunk(id: string, payload: Uint8Array): Uint8Array {
  const padded = padChunkEven(payload);
  const out = new Uint8Array(8 + padded.byteLength);
  writeAsciiFixed(out, 0, 4, id);
  const view = new DataView(out.buffer);
  view.setUint32(4, payload.byteLength, true);
  out.set(padded, 8);
  return out;
}

function buildBextChunk(meta: WavSoundlyMetadata): Uint8Array {
  const bext = new Uint8Array(602);
  const dateObj = new Date(meta.recordedAtIso);
  const validDate = !Number.isNaN(dateObj.getTime());
  const ymd = validDate
    ? `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`
    : '2026-01-01';
  const hms = validDate
    ? `${String(dateObj.getHours()).padStart(2, '0')}:${String(dateObj.getMinutes()).padStart(2, '0')}:${String(dateObj.getSeconds()).padStart(2, '0')}`
    : '00:00:00';

  writeAsciiFixed(bext, 0, 256, meta.description);
  writeAsciiFixed(bext, 256, 32, meta.creator);
  writeAsciiFixed(bext, 288, 32, meta.sourceRef);
  writeAsciiFixed(bext, 320, 10, ymd);
  writeAsciiFixed(bext, 330, 8, hms);
  const view = new DataView(bext.buffer);
  view.setUint16(346, 1, true); // BWF Version 1

  return makeChunk('bext', bext);
}

function buildIxmlChunk(meta: WavSoundlyMetadata): Uint8Array {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<BWFXML>
  <IXML_VERSION>1.5</IXML_VERSION>
  <PROJECT>${escapeXml(meta.project || 'Field Atlas')}</PROJECT>
  <SCENE>${escapeXml(meta.scene || meta.location || meta.title)}</SCENE>
  <TAKE>${escapeXml(meta.take || meta.sourceRef)}</TAKE>
  <NOTE>${escapeXml(meta.description)}</NOTE>
  <USER>
    <CATEGORY>${escapeXml(meta.category)}</CATEGORY>
    <FXNAME>${escapeXml(meta.title)}</FXNAME>
    <CREATOR>${escapeXml(meta.creator)}</CREATOR>
    <KEYWORDS>${escapeXml(meta.keywords.join(', '))}</KEYWORDS>
    <LOCATION>${escapeXml(meta.location || '')}</LOCATION>
    <GPS>${escapeXml(meta.gps || '')}</GPS>
    <MICROPHONE>${escapeXml(meta.microphone || '')}</MICROPHONE>
  </USER>
</BWFXML>`;

  return makeChunk('iXML', new TextEncoder().encode(xml));
}

function buildListInfoChunk(meta: WavSoundlyMetadata): Uint8Array {
  const fields: Array<[string, string]> = [
    ['INAM', meta.title],
    ['IART', meta.creator],
    ['ICMT', meta.description],
    ['ICRD', meta.recordedAtIso.slice(0, 10)],
    ['IGNR', meta.category],
    ['IKEY', meta.keywords.join('; ')],
  ].filter(([, val]) => Boolean(val.trim())) as Array<[string, string]>;

  const encoder = new TextEncoder();
  const subchunks = fields.map(([id, val]) => {
    const raw = encoder.encode(`${val}\0`);
    return makeChunk(id, raw);
  });

  const totalSub = subchunks.reduce((sum, c) => sum + c.byteLength, 0);
  const payload = new Uint8Array(4 + totalSub);
  writeAsciiFixed(payload, 0, 4, 'INFO');
  let cursor = 4;
  for (const sub of subchunks) {
    payload.set(sub, cursor);
    cursor += sub.byteLength;
  }

  return makeChunk('LIST', payload);
}

/**
 * Injects BWF (`bext`), `iXML`, and `LIST/INFO` metadata chunks into a PCM WAV
 * Blob without re-encoding or altering the audio `fmt ` / `data` bytes.
 * Returns the original Blob unchanged if it is not a valid RIFF/WAVE file.
 */
export async function injectWavMetadata(
  wavBlob: Blob,
  metadata: WavSoundlyMetadata,
): Promise<Blob> {
  const buffer = await wavBlob.arrayBuffer();
  if (buffer.byteLength < 12) return wavBlob;

  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    return wavBlob;
  }

  const preservedChunks: Uint8Array[] = [];
  let offset = 12;

  while (offset + 8 <= buffer.byteLength) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3],
    );
    const chunkSize = view.getUint32(offset + 4, true);
    const totalSpan = Math.min(buffer.byteLength - offset, 8 + chunkSize + (chunkSize % 2));

    const upper = chunkId.toUpperCase();
    if (upper !== 'BEXT' && upper !== 'IXML' && upper !== 'LIST') {
      preservedChunks.push(bytes.subarray(offset, offset + totalSpan));
    }

    if (totalSpan <= 8) break;
    offset += totalSpan;
  }

  const bextChunk = buildBextChunk(metadata);
  const ixmlChunk = buildIxmlChunk(metadata);
  const listChunk = buildListInfoChunk(metadata);

  const bodyChunks = [bextChunk, ...preservedChunks, ixmlChunk, listChunk];
  const bodySize = bodyChunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(12 + bodySize);

  writeAsciiFixed(out, 0, 4, 'RIFF');
  new DataView(out.buffer).setUint32(4, 4 + bodySize, true);
  writeAsciiFixed(out, 8, 4, 'WAVE');

  let writeOffset = 12;
  for (const chunk of bodyChunks) {
    out.set(chunk, writeOffset);
    writeOffset += chunk.byteLength;
  }

  return new Blob([out], { type: 'audio/wav' });
}
