import { describe, expect, it } from 'vitest';
import {
  buildAudacityLabelsTxt,
  injectWavMetadata,
} from '../../src/lib/wavMetadataWriter';
import { readWavHeaderMetadata } from '../../src/lib/zoomImport';

function createMinimalPcmWav(): Blob {
  const sampleCount = 16;
  const dataSize = sampleCount * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  bytes.set(new TextEncoder().encode('RIFF'), 0);
  view.setUint32(4, 36 + dataSize, true);
  bytes.set(new TextEncoder().encode('WAVE'), 8);

  bytes.set(new TextEncoder().encode('fmt '), 12);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 48000, true);
  view.setUint32(28, 96000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);

  bytes.set(new TextEncoder().encode('data'), 36);
  view.setUint32(40, dataSize, true);

  return new Blob([buffer], { type: 'audio/wav' });
}

describe('Audacity labels & Soundly BWF/iXML WAV writer', () => {
  it('formats cue markers into Audacity tab-separated label track', () => {
    const txt = buildAudacityLabelsTxt([
      { timeSeconds: 42.5, label: 'Petirrojo\nlimpio' },
      { timeSeconds: 12.125, label: 'Brisa' },
    ]);

    expect(txt).toBe('12.125\t12.125\tBrisa\n42.500\t42.500\tPetirrojo limpio\n');
  });

  it('injects BWF bext, iXML, and LIST/INFO into a WAV while preserving PCM audio format', async () => {
    const rawWav = createMinimalPcmWav();
    const taggedWav = await injectWavMetadata(rawWav, {
      title: 'Bosque de Castiñeiros',
      category: 'AMBForst',
      creator: 'FieldAtlas',
      sourceRef: 'ZOOM0005_Tr1',
      description: 'MKE 600 en trípode · brisa suave',
      keywords: ['bosque', 'aves', 'mke600'],
      recordedAtIso: '2026-11-30T10:15:30.000Z',
      project: 'Atlas Galicia',
      scene: 'Bosque',
      take: 'ZOOM0005_Tr1',
      location: 'Vigo',
      gps: '42.24060, -8.72070',
      microphone: 'Sennheiser MKE 600',
    });

    expect(taggedWav.size).toBeGreaterThan(rawWav.size);

    const parsed = await readWavHeaderMetadata(
      Object.assign(taggedWav, { name: 'AMBForst_Bosque_FieldAtlas_ZOOM0005-Tr1.wav' }),
    );
    expect(parsed.sampleRateHz).toBe(48000);
    expect(parsed.bitDepth).toBe(16);
    expect(parsed.channels).toBe(1);
    expect(parsed.ixml).toEqual({
      project: 'Atlas Galicia',
      scene: 'Bosque',
      take: 'ZOOM0005_Tr1',
      note: 'MKE 600 en trípode · brisa suave',
      trackNames: [],
    });

    const fullText = new TextDecoder('utf-8', { fatal: false }).decode(
      new Uint8Array(await taggedWav.arrayBuffer()),
    );
    expect(fullText).toContain('<CATEGORY>AMBForst</CATEGORY>');
    expect(fullText).toContain('<KEYWORDS>bosque, aves, mke600</KEYWORDS>');
    expect(fullText).toContain('LIST');
    expect(fullText).toContain('INFO');
  });
});
