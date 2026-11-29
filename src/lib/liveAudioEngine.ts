export interface LiveAudioFrame {
  rmsDb: number;
  peakDb: number;
  clipping: boolean;
  waveform: number[];
  elapsedSeconds: number;
}

export interface FinishedRecording {
  blob: Blob;
  mimeType: string;
  durationMs: number;
}

type AudioContextWindow = Window & typeof globalThis & {
  webkitAudioContext?: typeof AudioContext;
};

const MIN_DB = -60;
const WAVE_BINS = 48;

export function amplitudeToDb(amplitude: number): number {
  if (!Number.isFinite(amplitude) || amplitude <= 0.00001) {
    return MIN_DB;
  }
  const db = 20 * Math.log10(amplitude);
  return Math.max(MIN_DB, Math.min(0, db));
}

export function dbToNormalized(db: number): number {
  const clamped = Math.max(MIN_DB, Math.min(0, db));
  return (clamped - MIN_DB) / (0 - MIN_DB);
}

export function pickSupportedRecordingMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/mp4';
  }
  const candidates = [
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

export class LiveFieldAudioEngine {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private rafId: number | null = null;
  private startedAtMs = 0;
  private recordingStartedAtMs = 0;
  private onFrame: ((frame: LiveAudioFrame) => void) | null = null;

  isMonitoring(): boolean {
    return Boolean(this.stream && this.context);
  }

  isRecording(): boolean {
    return this.recorder?.state === 'recording';
  }

  async startMonitoring(onFrame: (frame: LiveAudioFrame) => void): Promise<void> {
    this.onFrame = onFrame;
    if (this.stream && this.context) {
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Micrófono no disponible (requiere HTTPS o localhost).');
    }

    const AudioContextCtor =
      window.AudioContext ?? (window as AudioContextWindow).webkitAudioContext;
    if (!AudioContextCtor) {
      throw new Error('WebAudio no soportado en este navegador.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    const context = new AudioContextCtor();
    if (context.state === 'suspended') {
      await context.resume();
    }

    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.55;
    source.connect(analyser);

    this.stream = stream;
    this.context = context;
    this.analyser = analyser;
    this.startedAtMs = performance.now();
    this.loop();
  }

  private loop = () => {
    if (!this.analyser || !this.onFrame) return;

    const buffer = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(buffer);

    let sumSquares = 0;
    let peak = 0;
    for (let i = 0; i < buffer.length; i += 1) {
      const abs = Math.abs(buffer[i]);
      sumSquares += buffer[i] * buffer[i];
      if (abs > peak) peak = abs;
    }
    const rms = Math.sqrt(sumSquares / buffer.length);

    const step = Math.max(1, Math.floor(buffer.length / WAVE_BINS));
    const waveform = Array.from({ length: WAVE_BINS }, (_, idx) => {
      let binMax = 0;
      const start = idx * step;
      for (let j = start; j < Math.min(buffer.length, start + step); j += 1) {
        const val = Math.abs(buffer[j]);
        if (val > binMax) binMax = val;
      }
      return Math.min(1, Math.max(0.04, binMax * 1.8));
    });

    const elapsedSeconds = this.isRecording()
      ? (performance.now() - this.recordingStartedAtMs) / 1000
      : (performance.now() - this.startedAtMs) / 1000;

    this.onFrame({
      rmsDb: amplitudeToDb(rms),
      peakDb: amplitudeToDb(peak),
      clipping: peak >= 0.96,
      waveform,
      elapsedSeconds,
    });

    this.rafId = window.requestAnimationFrame(this.loop);
  };

  async startRecording(onFrame: (frame: LiveAudioFrame) => void): Promise<void> {
    await this.startMonitoring(onFrame);
    if (!this.stream) {
      throw new Error('No hay flujo de audio activo.');
    }
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('Grabación de audio no disponible en este navegador.');
    }

    this.chunks = [];
    const preferredMime = pickSupportedRecordingMimeType();
    const recorder = preferredMime
      ? new MediaRecorder(this.stream, { mimeType: preferredMime })
      : new MediaRecorder(this.stream);

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    recorder.start(200);
    this.recorder = recorder;
    this.recordingStartedAtMs = performance.now();
  }

  async stopRecording(keepMonitoring = false): Promise<FinishedRecording> {
    const recorder = this.recorder;
    if (!recorder || recorder.state === 'inactive') {
      throw new Error('No hay grabación en curso.');
    }

    const durationMs = Math.max(200, Math.round(performance.now() - this.recordingStartedAtMs));
    const mimeType = recorder.mimeType || 'audio/mp4';

    const blob = await new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        resolve(new Blob(this.chunks, { type: mimeType }));
      };
      recorder.onerror = () => {
        reject(new Error('Error al cerrar la grabación de audio.'));
      };
      recorder.stop();
    });

    this.recorder = null;
    this.chunks = [];

    if (!keepMonitoring) {
      await this.stopMonitoring();
    }

    return { blob, mimeType, durationMs };
  }

  async stopMonitoring(): Promise<void> {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // Ignore stop errors during teardown.
      }
    }
    this.recorder = null;
    this.chunks = [];

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }

    if (this.context) {
      try {
        await this.context.close();
      } catch {
        // Ignore close errors.
      }
      this.context = null;
    }
    this.analyser = null;
  }
}
