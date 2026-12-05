export interface GpsCoordinates {
  lat: number;
  lon: number;
  accuracy: number | null;
}

export interface AutomaticWeatherSummary {
  summary: string;
  details: string;
  fetchedAt: string;
}

export interface DetectedPlaceSummary {
  placeName: string;
  context: string;
  displayName: string;
  fetchedAt: string;
}

export interface SoundscapeClassification {
  summary: string;
  details: string;
  tags: string[];
  detectedAt: string;
  durationSeconds: number;
  engine: 'local-passive-v1' | 'local-passive-v2' | 'yamnet-mediapipe-v1';
}

export type SoundscapeTakeSource = 'zoom-h6' | 'in-app';
export type SoundscapeTakeSyncStatus = 'local-only' | 'pending' | 'syncing' | 'synced' | 'error';

/**
 * Shared metadata for both imported Zoom H6 takes and in-app captures.
 * The property types deliberately point at the existing session models so
 * catalog/offline representations do not acquire a second weather or
 * classification model.
 */
export interface SoundscapeTakeAcoustics {
  durationSeconds: SessionAudioTake['durationSeconds'];
  sampleRateHz: SessionAudioTake['sampleRateHz'];
  bitDepth: SessionAudioTake['bitDepth'];
  channels: SessionAudioTake['channels'];
  classification: SoundscapeClassification | null;
}

export interface SoundscapeTakeWeather {
  observed: SessionPoint['observedWeather'];
  automatic: AutomaticWeatherSummary | null;
}

export interface SoundscapeTake {
  id: string;
  source: SoundscapeTakeSource;
  sessionId: string | null;
  syncStatus: SoundscapeTakeSyncStatus;
  acoustics: SoundscapeTakeAcoustics;
  weather: SoundscapeTakeWeather;
}

export interface SessionPhoto {
  id: string;
  fileName: string;
  mimeType: string;
  blob: Blob;
  cloudPath?: string | null;
  cloudUrl?: string | null;
  cloudSyncedAt?: string | null;
}

export type AudioTakeMatchMethod = 'reference' | 'time' | 'sequence' | 'manual' | 'unmatched';
export type AudioTakeMatchConfidence = 'high' | 'medium' | 'low';

export interface SessionAudioTake {
  id: string;
  source: 'zoom-h6';
  fileName: string;
  relativePath: string;
  mimeType: string;
  blob: Blob;
  sizeBytes: number;
  importedAt: string;
  lastModified: string;
  inferredRecordedAt: string;
  associatedPointId: string | null;
  matchedBy: AudioTakeMatchMethod;
  confidence: AudioTakeMatchConfidence;
  matchedPointDeltaMinutes: number | null;
  detectedReference: string;
  durationSeconds: number | null;
  sampleRateHz: number | null;
  bitDepth: number | null;
  channels: number | null;
  inputSetup: string;
  lowCutEnabled: boolean | null;
  limiterEnabled: boolean | null;
  phantomPowerEnabled: boolean | null;
  takeNotes: string;
  ucsCatId?: string;
  ucsFxName?: string;
  ucsCreatorId?: string;
  ucsKeywords?: string[];
  editedInAudacityAt?: string | null;
  cloudPath?: string | null;
  cloudUrl?: string | null;
  cloudSyncedAt?: string | null;
}

export interface SessionRoutePlan {
  navigationUrl: string;
  destinationLabel: string;
  destinationLat: number | null;
  destinationLon: number | null;
  arrivalRadiusMeters: number;
  activateCaptureOnArrival: boolean;
  arrivalDetectedAt?: string | null;
}

export interface SessionPoint {
  id: string;
  createdAt: string;
  gps: GpsCoordinates;
  placeName: string;
  habitat: string;
  characteristics: string;
  observedWeather: string;
  automaticWeather?: AutomaticWeatherSummary | null;
  detectedPlace?: DetectedPlaceSummary | null;
  soundscapeClassification?: SoundscapeClassification | null;
  tags: string[];
  notes: string;
  zoomTakeReference: string;
  microphoneSetup: string;
  photos: SessionPhoto[];
}

export interface FieldSession {
  id: string;
  name: string;
  projectName: string;
  region: string;
  notes: string;
  createdAt: string;
  startedAt: string;
  endedAt?: string;
  status: 'active' | 'closed';
  equipmentPreset: string;
  points: SessionPoint[];
  audioTakes: SessionAudioTake[];
  routePlan?: SessionRoutePlan | null;
  cloudSyncStatus?: SoundscapeTakeSyncStatus;
  cloudSyncedAt?: string | null;
  cloudError?: string | null;
  cloudManifestPath?: string | null;
  cloudManifestUrl?: string | null;
  catalogSyncStatus?: SoundscapeTakeSyncStatus;
  catalogSyncedAt?: string | null;
  catalogError?: string | null;
}
