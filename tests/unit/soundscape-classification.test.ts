import type { AudioClassifierResult } from '@mediapipe/tasks-audio';
import { describe, expect, it } from 'vitest';

import {
  buildModelClassification,
  mapYamnetCategory,
  sampleDistributedAudioSlice,
} from '../../src/lib/soundscapeClassification';

function makeWindow(categories: Array<{ name: string; score: number }>): AudioClassifierResult {
  return {
    classifications: [
      {
        headIndex: 0,
        headName: 'scores',
        categories: categories.map((c, idx) => ({
          index: idx,
          categoryName: c.name,
          displayName: c.name,
          score: c.score,
        })),
      },
    ],
    timestampMs: 0,
  };
}

describe('soundscapeClassification YAMNet calibration', () => {
  it('maps extended field-recording AudioSet classes without dropping fauna or transport', () => {
    expect(mapYamnetCategory('Cricket')).toBe('Insectos / grillos');
    expect(mapYamnetCategory('Church bell')).toBe('Campanas');
    expect(mapYamnetCategory('Train')).toBe('Tren / ferrocarril');
    expect(mapYamnetCategory('Dog')).toBe('Perros');
    expect(mapYamnetCategory('Animal')).toBeNull();
    expect(mapYamnetCategory('Cattle')).toBe('Fauna / ganado');
  });

  it('samples 5 distributed windows across long takes instead of only the first 45s', () => {
    const sr = 1000;
    const totalSeconds = 200;
    const channel = new Float32Array(sr * totalSeconds);
    channel.fill(0.25, sr * 190);
    const slice = sampleDistributedAudioSlice(channel, sr, 45);
    expect(slice.length).toBe(sr * 45);
    expect(slice[slice.length - 1]).toBeCloseTo(0.25, 5);
  });

  it('retains intermittent and background tags alongside a dominant source across windows', () => {
    const windows: AudioClassifierResult[] = [
      makeWindow([
        { name: 'Speech', score: 0.85 },
        { name: 'Conversation', score: 0.42 },
        { name: 'Wind', score: 0.09 },
      ]),
      makeWindow([
        { name: 'Speech', score: 0.8 },
        { name: 'Bird vocalization, bird call, bird song', score: 0.45 },
        { name: 'Wind', score: 0.08 },
      ]),
      makeWindow([
        { name: 'Speech', score: 0.78 },
        { name: 'Cricket', score: 0.31 },
        { name: 'Wind', score: 0.07 },
      ]),
      makeWindow([
        { name: 'Speech', score: 0.82 },
        { name: 'Wind', score: 0.09 },
      ]),
      makeWindow([
        { name: 'Speech', score: 0.76 },
        { name: 'Wind', score: 0.08 },
      ]),
    ];

    const result = buildModelClassification(windows, 15);
    expect(result).not.toBeNull();
    expect(result?.tags).toContain('Personas hablando');
    expect(result?.tags).toContain('Pájaros');
    expect(result?.tags).toContain('Insectos / grillos');
    expect(result?.tags).toContain('Viento');
    expect(result?.tags.length).toBeGreaterThanOrEqual(4);
  });
});
