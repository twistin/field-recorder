import { Mic, Radio, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  dbToNormalized,
  LiveFieldAudioEngine,
  type FinishedRecording,
  type LiveAudioFrame,
} from '../../lib/liveAudioEngine';

export interface LiveLevelMeterProps {
  nextTakeLabel: string;
  onRecordingComplete: (recording: FinishedRecording) => void | Promise<void>;
  onError?: (message: string) => void;
  compact?: boolean;
}

const SEGMENTS = 28;
const EMPTY_WAVE = Array.from({ length: 48 }, () => 0.05);

function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function LiveLevelMeter({
  nextTakeLabel,
  onRecordingComplete,
  onError,
  compact = false,
}: LiveLevelMeterProps) {
  const engineRef = useRef<LiveFieldAudioEngine | null>(null);
  const [mode, setMode] = useState<'standby' | 'monitor' | 'recording'>('standby');
  const [frame, setFrame] = useState<LiveAudioFrame>({
    rmsDb: -60,
    peakDb: -60,
    clipping: false,
    waveform: EMPTY_WAVE,
    elapsedSeconds: 0,
  });
  const [clipLatched, setClipLatched] = useState(false);

  useEffect(() => {
    const engine = new LiveFieldAudioEngine();
    engineRef.current = engine;
    return () => {
      void engine.stopMonitoring();
    };
  }, []);

  function handleFrame(next: LiveAudioFrame) {
    setFrame(next);
    if (next.clipping) setClipLatched(true);
  }

  async function toggleMonitor() {
    const engine = engineRef.current;
    if (!engine || mode === 'recording') return;

    if (mode === 'monitor') {
      await engine.stopMonitoring();
      setMode('standby');
      setFrame({ rmsDb: -60, peakDb: -60, clipping: false, waveform: EMPTY_WAVE, elapsedSeconds: 0 });
      return;
    }

    try {
      setClipLatched(false);
      await engine.startMonitoring(handleFrame);
      setMode('monitor');
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'No se pudo activar el micrófono');
    }
  }

  async function toggleRecord() {
    const engine = engineRef.current;
    if (!engine) return;

    if (mode === 'recording') {
      try {
        const result = await engine.stopRecording(false);
        setMode('standby');
        setFrame({ rmsDb: -60, peakDb: -60, clipping: false, waveform: EMPTY_WAVE, elapsedSeconds: 0 });
        await onRecordingComplete(result);
      } catch (err) {
        setMode('standby');
        onError?.(err instanceof Error ? err.message : 'Error al guardar grabación');
      }
      return;
    }

    try {
      setClipLatched(false);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(25);
      }
      await engine.startRecording(handleFrame);
      setMode('recording');
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'No se pudo iniciar la grabación');
    }
  }

  const activeSegments = Math.round(dbToNormalized(frame.rmsDb) * SEGMENTS);
  const peakSegment = Math.min(SEGMENTS - 1, Math.round(dbToNormalized(frame.peakDb) * SEGMENTS));

  return (
    <div className={`v2-meter-well ${compact ? 'is-compact' : ''} ${mode === 'recording' ? 'is-recording' : ''}`}>
      <div className="v2-meter-well__top">
        <div className="v2-meter-state">
          <span
            className={`v2-led ${
              mode === 'recording' ? 'is-rec' : mode === 'monitor' ? 'is-ok' : ''
            }`}
          />
          <span className="v2-mono-label">
            {mode === 'recording' ? 'REC' : mode === 'monitor' ? 'MON' : 'STBY'}
          </span>
          <span className="v2-mono-dim">{nextTakeLabel}</span>
        </div>

        <div className="v2-timecode" aria-live="off">
          {mode === 'standby' ? '00:00.0' : formatTimecode(frame.elapsedSeconds)}
        </div>

        <div className="v2-meter-db">
          <span>{mode === 'standby' ? '-∞ dB' : `${frame.peakDb.toFixed(1)} dB`}</span>
          {clipLatched ? (
            <button
              type="button"
              className="v2-clip-badge"
              onClick={() => setClipLatched(false)}
              aria-label="Reiniciar indicador de saturación"
            >
              CLIP
            </button>
          ) : null}
        </div>
      </div>

      {/* Segmented Hardware dBFS Bar */}
      <div className="v2-dbfs-bar" aria-hidden="true">
        {Array.from({ length: SEGMENTS }, (_, i) => {
          const lit = mode !== 'standby' && i < activeSegments;
          const isPeakHold = mode !== 'standby' && i === peakSegment && frame.peakDb > -58;
          const zone = i >= SEGMENTS - 3 ? 'red' : i >= SEGMENTS - 8 ? 'amber' : 'green';
          return (
            <span
              key={i}
              className={`v2-dbfs-seg zone-${zone} ${lit ? 'is-lit' : ''} ${isPeakHold ? 'is-peak' : ''}`}
            />
          );
        })}
      </div>

      <div className="v2-dbfs-scale" aria-hidden="true">
        <span>-60</span>
        <span>-36</span>
        <span>-18</span>
        <span>-12</span>
        <span>-6</span>
        <span>0 dB</span>
      </div>

      {/* Rolling Live Waveform */}
      <svg className="v2-live-wave" viewBox="0 0 192 40" preserveAspectRatio="none" aria-hidden="true">
        {frame.waveform.map((val, idx) => {
          const h = Math.max(2, val * 36);
          return (
            <rect
              key={idx}
              x={idx * 4 + 0.8}
              y={(40 - h) / 2}
              width="2.4"
              height={h}
              rx="1"
            />
          );
        })}
      </svg>

      {/* Hardware Transport Row */}
      <div className="v2-transport-row">
        <button
          type="button"
          className={`v2-hw-btn ${mode === 'monitor' ? 'is-armed' : ''}`}
          onClick={() => void toggleMonitor()}
          disabled={mode === 'recording'}
        >
          <Radio className="h-4 w-4" aria-hidden="true" />
          <span>{mode === 'monitor' ? 'MON ON' : 'INPUT MON'}</span>
        </button>

        <button
          type="button"
          className={`v2-hw-btn v2-hw-btn--rec ${mode === 'recording' ? 'is-recording' : ''}`}
          onClick={() => void toggleRecord()}
        >
          {mode === 'recording' ? (
            <>
              <Square className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>STOP · GUARDAR TOMA</span>
            </>
          ) : (
            <>
              <Mic className="h-4 w-4" aria-hidden="true" />
              <span>REC TOMA / SLATE</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
