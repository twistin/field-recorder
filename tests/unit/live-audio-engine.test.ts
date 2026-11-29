import { describe, expect, it } from 'vitest';
import {
  amplitudeToDb,
  dbToNormalized,
  pickSupportedRecordingMimeType,
} from '../../src/lib/liveAudioEngine';

describe('liveAudioEngine DSP math', () => {
  it('converts linear amplitudes to dBFS clamped to [-60, 0]', () => {
    expect(amplitudeToDb(0)).toBe(-60);
    expect(amplitudeToDb(1)).toBe(0);
    expect(amplitudeToDb(1.5)).toBe(0);
    expect(amplitudeToDb(0.5)).toBeCloseTo(-6.02, 1);
    expect(amplitudeToDb(0.1)).toBeCloseTo(-20, 1);
  });

  it('normalizes dBFS values onto [0, 1] for meter segments', () => {
    expect(dbToNormalized(-60)).toBe(0);
    expect(dbToNormalized(-30)).toBe(0.5);
    expect(dbToNormalized(0)).toBe(1);
    expect(dbToNormalized(-80)).toBe(0);
  });

  it('returns a safe default MIME type when MediaRecorder is absent', () => {
    expect(typeof pickSupportedRecordingMimeType()).toBe('string');
  });
});
