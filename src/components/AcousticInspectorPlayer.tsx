import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';

import { resolveRemoteAssetUrl } from '../lib/catalogMerge';
import { listFieldSessions } from '../lib/fieldSessionsDb';
import { listStoredRecordings } from '../lib/recordingsDb';
import type {
  SessionAudioTake,
  SoundscapeClassification,
  SoundscapeTake,
} from '../types/fieldSessions';

export interface AcousticInspectorYamnetClass {
  label: string;
  score: number;
}

export type AcousticInspectorTake = SoundscapeTake | SessionAudioTake;

export interface AcousticInspectorPlayerProps {
  selectedTake: AcousticInspectorTake;
  /** Classification stored on the linked point (for SessionAudioTake). */
  classification?: SoundscapeClassification | null;
  /** A remote or already-created URL can be supplied by a catalog/media layer. */
  blobUrl?: string | null;
  /** Optional adapter for a later YAMNet connection. */
  onAnalyzeWithYamNet?: (take: AcousticInspectorTake) => void | Promise<void>;
  /** Optional handler to remove an unwanted classification tag. */
  onRemoveClassificationTag?: (take: AcousticInspectorTake, tag: string) => void | Promise<void>;
  isAnalyzing?: boolean;
  yamnetClasses?: AcousticInspectorYamnetClass[];
  className?: string;
}

interface ResolvedAudio {
  blob: Blob;
  url: string;
}

interface CueMarker {
  id: string;
  timeSeconds: number;
  label: string;
}

interface DecodedVisuals {
  peaks: number[];
  spectrogram: number[][];
}

const PEAK_COUNT = 64;
const SPECTROGRAM_FRAMES = 64;
const SPECTROGRAM_BANDS = 20;
const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

type AudioContextWindow = Window & typeof globalThis & {
  webkitAudioContext?: typeof AudioContext;
};

function isSessionAudioTake(take: AcousticInspectorTake): take is SessionAudioTake {
  return 'fileName' in take;
}

function classificationFor(take: AcousticInspectorTake): SoundscapeClassification | null {
  return isSessionAudioTake(take) ? null : take.acoustics.classification;
}

function durationFor(take: AcousticInspectorTake): number {
  return isSessionAudioTake(take) ? (take.durationSeconds ?? 0) : (take.acoustics.durationSeconds ?? 0);
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

function markerStorageKey(takeId: string): string {
  return `field-recorder-cue-markers:${takeId}`;
}

function loadCueMarkers(takeId: string): CueMarker[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(markerStorageKey(takeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CueMarker[];
    return Array.isArray(parsed)
      ? parsed.filter((item) => typeof item?.id === 'string' && Number.isFinite(item?.timeSeconds))
      : [];
  } catch {
    return [];
  }
}

function saveCueMarkers(takeId: string, markers: CueMarker[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(markerStorageKey(takeId), JSON.stringify(markers));
  } catch {
    // Ignore quota errors on local marker cache.
  }
}

async function findLocalBlob(id: string): Promise<Blob | null> {
  const [storedRecordings, sessions] = await Promise.all([
    listStoredRecordings(),
    listFieldSessions(),
  ]);
  const recording = storedRecordings.find((item) => item.id === id);
  if (recording?.audioBlob instanceof Blob && recording.audioBlob.size > 0) {
    return recording.audioBlob;
  }

  for (const session of sessions) {
    const take = session.audioTakes.find((item) => item.id === id);
    if (take?.blob instanceof Blob && take.blob.size > 0) return take.blob;
  }
  return null;
}

function goertzelMagnitude(samples: Float32Array, start: number, windowSize: number, targetFreq: number, sampleRate: number): number {
  const k = Math.max(1, Math.round((windowSize * targetFreq) / sampleRate));
  const omega = (2 * Math.PI * k) / windowSize;
  const coeff = 2 * Math.cos(omega);
  let q0 = 0;
  let q1 = 0;
  let q2 = 0;
  for (let i = 0; i < windowSize; i += 1) {
    const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (windowSize - 1)));
    const sample = (samples[start + i] ?? 0) * hann;
    q0 = coeff * q1 - q2 + sample;
    q2 = q1;
    q1 = q0;
  }
  const power = Math.max(0, q1 * q1 + q2 * q2 - q1 * q2 * coeff);
  return Math.sqrt(power) / windowSize;
}

async function buildDecodedVisuals(blob: Blob): Promise<DecodedVisuals> {
  const AudioContextConstructor = window.AudioContext ?? (window as AudioContextWindow).webkitAudioContext;
  if (!AudioContextConstructor) return { peaks: [], spectrogram: [] };
  const context = new AudioContextConstructor();
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    const peaks = Array.from({ length: PEAK_COUNT }, (_, index) => {
      const start = Math.floor((index / PEAK_COUNT) * buffer.length);
      const end = Math.max(start + 1, Math.floor(((index + 1) / PEAK_COUNT) * buffer.length));
      let sum = 0;
      let count = 0;
      for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
        const samples = buffer.getChannelData(channel);
        for (let sample = start; sample < end; sample += 1) {
          sum += samples[sample] ** 2;
          count += 1;
        }
      }
      return count ? Math.sqrt(sum / count) : 0;
    });
    const maxPeak = Math.max(...peaks, 0.001);
    const normalizedPeaks = peaks.map((peak) => Math.max(0.08, peak / maxPeak));

    // Compute a compact log-spaced 64x20 spectrogram on channel 0.
    const mono = buffer.getChannelData(0);
    const sampleRate = buffer.sampleRate || 44100;
    const windowSize = Math.min(512, Math.max(64, mono.length));
    const minFreq = 80;
    const maxFreq = Math.min(12000, sampleRate / 2.2);
    const bandFreqs = Array.from({ length: SPECTROGRAM_BANDS }, (_, band) =>
      minFreq * Math.pow(maxFreq / minFreq, band / (SPECTROGRAM_BANDS - 1)),
    );

    let maxEnergy = 0.0001;
    const rawGrid: number[][] = Array.from({ length: SPECTROGRAM_FRAMES }, (_, frame) => {
      const maxStart = Math.max(0, mono.length - windowSize);
      const start = Math.floor((frame / Math.max(1, SPECTROGRAM_FRAMES - 1)) * maxStart);
      return bandFreqs.map((freq) => {
        const energy = goertzelMagnitude(mono, start, windowSize, freq, sampleRate);
        if (energy > maxEnergy) maxEnergy = energy;
        return energy;
      });
    });

    const spectrogram = rawGrid.map((frame) =>
      frame.map((value) => Math.min(1, Math.log1p((value / maxEnergy) * 18) / Math.log1p(18))),
    );

    return { peaks: normalizedPeaks, spectrogram };
  } finally {
    await context.close();
  }
}

export function AcousticInspectorPlayer({
  selectedTake,
  classification: externalClassification = null,
  blobUrl,
  onAnalyzeWithYamNet,
  onRemoveClassificationTag,
  isAnalyzing = false,
  yamnetClasses = [],
  className = '',
}: AcousticInspectorPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [resolvedAudio, setResolvedAudio] = useState<ResolvedAudio | null>(null);
  const [isLoadingAudio, setIsLoadingAudio] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationFor(selectedTake));
  const [peaks, setPeaks] = useState<number[]>([]);
  const [spectrogram, setSpectrogram] = useState<number[][]>([]);
  const [visualMode, setVisualMode] = useState<'waveform' | 'spectrogram'>('waveform');
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [markers, setMarkers] = useState<CueMarker[]>(() => loadCueMarkers(selectedTake.id));
  const [markerDraft, setMarkerDraft] = useState('');

  useEffect(() => {
    let disposed = false;
    let ownedUrl: string | null = null;
    setIsLoadingAudio(true);
    setResolvedAudio(null);
    setPeaks([]);
    setSpectrogram([]);
    setCurrentTime(0);
    setDuration(durationFor(selectedTake));
    setLoopA(null);
    setLoopB(null);
    setLoopEnabled(false);
    setMarkers(loadCueMarkers(selectedTake.id));
    setMarkerDraft('');

    async function resolve() {
      const directBlob =
        isSessionAudioTake(selectedTake) && selectedTake.blob.size > 0
          ? selectedTake.blob
          : null;
      const localBlob = directBlob ?? (await findLocalBlob(selectedTake.id).catch(() => null));
      if (disposed) return;

      if (localBlob instanceof Blob && localBlob.size > 0) {
        ownedUrl = URL.createObjectURL(localBlob);
        setResolvedAudio({ blob: localBlob, url: ownedUrl });
        setIsLoadingAudio(false);
        return;
      }

      const remoteUrl =
        blobUrl || (isSessionAudioTake(selectedTake) ? resolveRemoteAssetUrl(selectedTake) : null);
      if (remoteUrl) {
        try {
          const res = await fetch(remoteUrl);
          if (res.ok && !disposed) {
            const fetchedBlob = await res.blob();
            if (fetchedBlob.size > 0) {
              ownedUrl = URL.createObjectURL(fetchedBlob);
              setResolvedAudio({ blob: fetchedBlob, url: ownedUrl });
              setIsLoadingAudio(false);
              return;
            }
          }
        } catch {
          // Fallback to direct media URL streaming below.
        }
        if (!disposed) {
          setResolvedAudio({ blob: new Blob(), url: remoteUrl });
        }
      }
      if (!disposed) setIsLoadingAudio(false);
    }

    void resolve();
    return () => {
      disposed = true;
      if (ownedUrl) URL.revokeObjectURL(ownedUrl);
    };
  }, [blobUrl, selectedTake]);

  useEffect(() => {
    if (!resolvedAudio?.blob.size) return;
    let disposed = false;
    void buildDecodedVisuals(resolvedAudio.blob)
      .then((visuals) => {
        if (!disposed) {
          setPeaks(visuals.peaks);
          setSpectrogram(visuals.spectrogram);
        }
      })
      .catch(() => {
        if (!disposed) {
          setPeaks([]);
          setSpectrogram([]);
        }
      });
    return () => {
      disposed = true;
    };
  }, [resolvedAudio]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, resolvedAudio]);

  useEffect(() => {
    if (visualMode !== 'spectrogram' || !canvasRef.current || spectrogram.length === 0) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const colWidth = width / spectrogram.length;
    const rowHeight = height / SPECTROGRAM_BANDS;

    for (let x = 0; x < spectrogram.length; x += 1) {
      const frame = spectrogram[x];
      for (let y = 0; y < frame.length; y += 1) {
        const intensity = frame[y];
        const hue = 215 - intensity * 185;
        const lightness = 12 + intensity * 56;
        ctx.fillStyle = `hsl(${hue.toFixed(0)}, 82%, ${lightness.toFixed(0)}%)`;
        ctx.fillRect(
          x * colWidth,
          height - (y + 1) * rowHeight,
          Math.ceil(colWidth + 0.5),
          Math.ceil(rowHeight + 0.5),
        );
      }
    }

    if (duration > 0) {
      const playheadX = Math.min(1, currentTime / duration) * width;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(playheadX - 1, 0, 2, height);
    }
  }, [currentTime, duration, spectrogram, visualMode]);

  const classification = externalClassification ?? classificationFor(selectedTake);
  const topClasses = useMemo(() => {
    if (yamnetClasses.length) return yamnetClasses.slice(0, 5);
    return (classification?.tags ?? []).slice(0, 5).map((label, index, tags) => ({
      label,
      score: Math.max(0.12, 1 - index * 0.16) / Math.max(1, Math.min(tags.length, 3)),
    }));
  }, [classification?.tags, yamnetClasses]);
  const hasLocalAudio = Boolean(resolvedAudio);
  const unavailable = !isLoadingAudio && !hasLocalAudio;
  const displayPeaks = peaks.length ? peaks : Array.from({ length: PEAK_COUNT }, () => 0.08);
  const progressRatio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

  function seek(nextTime: number) {
    const audio = audioRef.current;
    if (!audio) return;
    const clamped = Math.max(0, Math.min(duration || 0, nextTime));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  }

  function handleVisualClick(event: MouseEvent<HTMLElement>) {
    if (!duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    seek(ratio * duration);
  }

  function addCueMarker() {
    const nextMarker: CueMarker = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timeSeconds: Number(currentTime.toFixed(2)),
      label: markerDraft.trim() || `Marca ${formatTime(currentTime)}`,
    };
    const nextMarkers = [...markers, nextMarker].sort((a, b) => a.timeSeconds - b.timeSeconds);
    setMarkers(nextMarkers);
    saveCueMarkers(selectedTake.id, nextMarkers);
    setMarkerDraft('');
  }

  function removeCueMarker(markerId: string) {
    const nextMarkers = markers.filter((item) => item.id !== markerId);
    setMarkers(nextMarkers);
    saveCueMarkers(selectedTake.id, nextMarkers);
  }

  const loopStart = loopA !== null && loopB !== null ? Math.min(loopA, loopB) : loopA;
  const loopEnd = loopA !== null && loopB !== null ? Math.max(loopA, loopB) : loopB;

  return (
    <section className={`acoustic-inspector ${className}`} aria-labelledby={`acoustic-title-${selectedTake.id}`}>
      <header className="acoustic-inspector__header">
        <div>
          <p className="acoustic-inspector__eyebrow">Inspector acústico</p>
          <h2 id={`acoustic-title-${selectedTake.id}`}>
            {isSessionAudioTake(selectedTake) ? selectedTake.fileName : `Toma ${selectedTake.id}`}
          </h2>
        </div>
        {classification?.tags[0] ? (
          <span className="acoustic-inspector__badge">{classification.tags[0]}</span>
        ) : null}
      </header>

      {unavailable ? (
        <div className="acoustic-inspector__unavailable" role="status">
          <strong>Audio no disponible aquí</strong>
          <span>Esta toma solo conserva metadatos remotos o todavía no está en este dispositivo.</span>
        </div>
      ) : (
        <>
          <div className="acoustic-inspector__view-bar">
            <div className="acoustic-inspector__mode-tabs" role="tablist" aria-label="Modo de visualización acústica">
              <button
                type="button"
                role="tab"
                aria-selected={visualMode === 'waveform'}
                className={`acoustic-inspector__chip ${visualMode === 'waveform' ? 'is-active' : ''}`}
                onClick={() => setVisualMode('waveform')}
              >
                Onda
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={visualMode === 'spectrogram'}
                className={`acoustic-inspector__chip ${visualMode === 'spectrogram' ? 'is-active' : ''}`}
                onClick={() => setVisualMode('spectrogram')}
                disabled={spectrogram.length === 0}
              >
                Espectrograma
              </button>
            </div>
            <label className="acoustic-inspector__rate">
              <span className="sr-only">Velocidad de reproducción</span>
              <select
                value={playbackRate}
                onChange={(event) => setPlaybackRate(Number(event.target.value))}
                aria-label="Velocidad de reproducción"
              >
                {PLAYBACK_RATES.map((rate) => (
                  <option key={rate} value={rate}>
                    {rate}×
                  </option>
                ))}
              </select>
            </label>
          </div>

          {visualMode === 'spectrogram' && spectrogram.length > 0 ? (
            <div
              className="acoustic-inspector__waveform acoustic-inspector__spectrogram"
              onClick={handleVisualClick}
              title="Haz clic para saltar en la toma"
            >
              <canvas ref={canvasRef} width={256} height={84} aria-label="Espectrograma de la toma" />
            </div>
          ) : (
            <div
              className="acoustic-inspector__waveform"
              onClick={handleVisualClick}
              title="Haz clic para saltar en la toma"
            >
              <svg viewBox={`0 0 ${PEAK_COUNT * 4} 64`} preserveAspectRatio="none">
                {loopStart !== null && loopEnd !== null && duration > 0 ? (
                  <rect
                    className="acoustic-inspector__loop-band"
                    x={(loopStart / duration) * (PEAK_COUNT * 4)}
                    y="0"
                    width={Math.max(2, ((loopEnd - loopStart) / duration) * (PEAK_COUNT * 4))}
                    height="64"
                  />
                ) : null}
                {displayPeaks.map((peak, index) => (
                  <rect
                    key={index}
                    x={index * 4 + 0.7}
                    y={(64 - peak * 56) / 2}
                    width="2.6"
                    height={peak * 56}
                    rx="1.3"
                  />
                ))}
                {duration > 0 ? (
                  <line
                    className="acoustic-inspector__playhead"
                    x1={progressRatio * (PEAK_COUNT * 4)}
                    y1="0"
                    x2={progressRatio * (PEAK_COUNT * 4)}
                    y2="64"
                  />
                ) : null}
              </svg>
            </div>
          )}

          <audio
            ref={audioRef}
            className="acoustic-inspector__audio"
            src={resolvedAudio?.url}
            controls
            preload="metadata"
            onLoadedMetadata={(event) => {
              event.currentTarget.playbackRate = playbackRate;
              setDuration(event.currentTarget.duration || duration);
            }}
            onTimeUpdate={(event) => {
              const next = event.currentTarget.currentTime;
              if (loopEnabled && loopStart !== null && loopEnd !== null && loopEnd > loopStart && next >= loopEnd) {
                event.currentTarget.currentTime = loopStart;
                setCurrentTime(loopStart);
                return;
              }
              setCurrentTime(next);
            }}
          >
            Tu navegador no puede reproducir este audio.
          </audio>

          <label className="acoustic-inspector__seek">
            <span className="sr-only">Posición de reproducción</span>
            <input
              type="range"
              min="0"
              max={duration || 0}
              step="0.01"
              value={Math.min(currentTime, duration || 0)}
              disabled={!resolvedAudio}
              aria-label="Buscar en la toma"
              onChange={(event) => seek(Number(event.target.value))}
            />
            <span>{formatTime(currentTime)} / {formatTime(duration)}</span>
          </label>

          <div className="acoustic-inspector__loop-controls" role="group" aria-label="Bucle A-B">
            <button type="button" className="acoustic-inspector__chip" onClick={() => setLoopA(currentTime)}>
              A {loopA !== null ? formatTime(loopA) : '—'}
            </button>
            <button type="button" className="acoustic-inspector__chip" onClick={() => setLoopB(currentTime)}>
              B {loopB !== null ? formatTime(loopB) : '—'}
            </button>
            <button
              type="button"
              className={`acoustic-inspector__chip ${loopEnabled ? 'is-active' : ''}`}
              disabled={loopStart === null || loopEnd === null || loopEnd <= loopStart}
              aria-pressed={loopEnabled}
              onClick={() => setLoopEnabled((current) => !current)}
            >
              Bucle A–B
            </button>
            {loopA !== null || loopB !== null ? (
              <button
                type="button"
                className="acoustic-inspector__chip"
                onClick={() => {
                  setLoopA(null);
                  setLoopB(null);
                  setLoopEnabled(false);
                }}
              >
                Limpiar
              </button>
            ) : null}
          </div>

          <div className="acoustic-inspector__markers">
            <div className="acoustic-inspector__section-label">Marcadores temporales</div>
            <div className="acoustic-inspector__marker-form">
              <input
                type="text"
                value={markerDraft}
                onChange={(event) => setMarkerDraft(event.target.value)}
                placeholder={`Nota en ${formatTime(currentTime)} (ej. petirrojo, viento)`}
                aria-label="Etiqueta del marcador temporal"
              />
              <button type="button" className="acoustic-inspector__chip is-active" onClick={addCueMarker}>
                + Marcar {formatTime(currentTime)}
              </button>
            </div>
            {markers.length > 0 ? (
              <ul className="acoustic-inspector__marker-list">
                {markers.map((marker) => (
                  <li key={marker.id}>
                    <button
                      type="button"
                      className="acoustic-inspector__marker-jump"
                      onClick={() => seek(marker.timeSeconds)}
                    >
                      <span>{formatTime(marker.timeSeconds)}</span>
                      <strong>{marker.label}</strong>
                    </button>
                    <button
                      type="button"
                      className="acoustic-inspector__marker-remove"
                      aria-label={`Eliminar marcador ${marker.label}`}
                      onClick={() => removeCueMarker(marker.id)}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </>
      )}

      <div className="acoustic-inspector__classification">
        <div className="acoustic-inspector__section-label">Clases acústicas</div>
        {classification ? (
          <p className="acoustic-inspector__summary">{classification.summary}</p>
        ) : (
          <p className="acoustic-inspector__muted">Sin etiquetas automáticas todavía.</p>
        )}
        {topClasses.length ? (
          <ul className="acoustic-inspector__classes">
            {topClasses.map((item) => (
              <li key={item.label}>
                <div>
                  <span>{item.label}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <b>{Math.round(item.score * 100)}%</b>
                    {onRemoveClassificationTag ? (
                      <button
                        type="button"
                        aria-label={`Eliminar etiqueta ${item.label}`}
                        title={`Eliminar ${item.label}`}
                        onClick={() => void onRemoveClassificationTag(selectedTake, item.label)}
                        style={{
                          all: 'unset',
                          cursor: 'pointer',
                          color: 'var(--ink-dim)',
                          fontSize: '0.85rem',
                          lineHeight: 1,
                          padding: '0 0.2rem',
                        }}
                      >
                        ×
                      </button>
                    ) : null}
                  </span>
                </div>
                <span className="acoustic-inspector__bar"><i style={{ width: `${Math.min(100, item.score * 100)}%` }} /></span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {hasLocalAudio && onAnalyzeWithYamNet ? (
        <button
          type="button"
          className="acoustic-inspector__analyze"
          disabled={isAnalyzing}
          aria-busy={isAnalyzing}
          onClick={() => void onAnalyzeWithYamNet(selectedTake)}
        >
          {isAnalyzing
            ? 'Analizando con YAMNet…'
            : classification || yamnetClasses.length > 0
              ? 'Reanalizar con YAMNet'
              : 'Analizar con YAMNet'}
        </button>
      ) : null}
    </section>
  );
}
