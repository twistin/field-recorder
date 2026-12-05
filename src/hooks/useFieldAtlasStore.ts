import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';

import {
  fetchCatalogSessionRemote,
  isCatalogApiUnavailableError,
  listCatalogSessionsRemote,
  syncSessionToCatalog,
} from '../lib/catalogSync';
import {
  mergeCatalogIntoLocalSession,
  shouldFetchRemoteSession,
  uploadSessionBlobsToLocalDev,
} from '../lib/catalogMerge';
import { syncSessionToCloud } from '../lib/cloudSync';
import {
  exportFieldSessionPackage,
  exportSessionGeoJson,
  exportSessionGpx,
  exportSessionPointCsv,
  exportSessionPointKml,
  exportTakeForAudacity,
  exportTakeForSoundly,
  resolveStoredBlob,
} from '../lib/exportFieldSession';
import { readWavHeaderMetadata } from '../lib/zoomImport';
import { deleteFieldSession, listFieldSessions, saveFieldSession } from '../lib/fieldSessionsDb';
import { reverseGeocodePlace } from '../lib/locationLookup';
import { listStoredRecordings, saveStoredRecording, type StoredRecording } from '../lib/recordingsDb';
import {
  captureSoundscapeClassification,
  classifySoundscapeBlob,
} from '../lib/soundscapeClassification';
import {
  countReleasableSyncedBlobs,
  formatStorageBytes,
  readStorageQuotaEstimate,
  releaseSyncedSessionBlobs,
  type StorageQuotaEstimate,
} from '../lib/storageQuota';
import { useScreenWakeLock } from '../lib/wakeLock';
import { fetchAutomaticWeather } from '../lib/weather';
import {
  buildImportedAudioTakes,
  estimateClockOffsetMs,
  matchZoomTakesToSessionPoints,
  mergeSessionAudioTakes,
  routeTakesToSessions,
} from '../lib/zoomImport';
import type {
  AutomaticWeatherSummary,
  DetectedPlaceSummary,
  FieldSession,
  GpsCoordinates,
  SessionAudioTake,
  SessionPhoto,
  SessionPoint,
  SoundscapeClassification,
  SoundscapeTake,
} from '../types/fieldSessions';
import type { UnlinkedZoomTake } from '../components/UnlinkedZoomTray';
import type { AcousticInspectorTake } from '../components/AcousticInspectorPlayer';

export type AtlasView = 'home' | 'session' | 'point' | 'export';
export type DisplayMode = 'night' | 'sun';

const DISPLAY_MODE_KEY = 'field-atlas-v2-theme';

export function formatShortDate(iso: string, pattern = 'dd MMM · HH:mm'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return format(date, pattern, { locale: es });
}

export function useFieldAtlasStore() {
  const [view, setView] = useState<AtlasView>('point');
  const [displayMode, setDisplayModeState] = useState<DisplayMode>(() => {
    if (typeof window === 'undefined') return 'night';
    const saved = window.localStorage.getItem(DISPLAY_MODE_KEY);
    return saved === 'sun' || saved === 'night' ? saved : 'night';
  });

  const [sessions, setSessions] = useState<FieldSession[]>([]);
  const [recordings, setRecordings] = useState<StoredRecording[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [inspectedTake, setInspectedTake] = useState<AcousticInspectorTake | null>(null);

  const [currentGps, setCurrentGps] = useState<GpsCoordinates | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'ready' | 'error'>('idle');
  const [detectedPlace, setDetectedPlace] = useState<DetectedPlaceSummary | null>(null);
  const [weather, setWeather] = useState<AutomaticWeatherSummary | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  const [keepScreenAwake, setKeepScreenAwake] = useState(true);
  const [storageQuota, setStorageQuota] = useState<StorageQuotaEstimate | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'warn' | 'err' } | null>(null);

  // Draft fields for next point
  const [placeDraft, setPlaceDraft] = useState('');
  const [zoomRefDraft, setZoomRefDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [stagedPhotos, setStagedPhotos] = useState<SessionPhoto[]>([]);
  const [draftClassification, setDraftClassification] = useState<SoundscapeClassification | null>(null);
  const [listenState, setListenState] = useState<'idle' | 'listening' | 'ready' | 'error'>('idle');

  const sessionsRef = useRef<FieldSession[]>([]);
  sessionsRef.current = sessions;
  const gpsRef = useRef<GpsCoordinates | null>(null);
  gpsRef.current = currentGps;
  const pushTimersRef = useRef<Map<string, number>>(new Map());
  const isPullingRef = useRef(false);
  const autoPushRef = useRef<(sessionId: string) => void>(() => {});

  const notify = useCallback((text: string, tone: 'ok' | 'warn' | 'err' = 'ok') => {
    setToast({ text, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const setDisplayMode = useCallback((next: DisplayMode) => {
    setDisplayModeState(next);
    try {
      window.localStorage.setItem(DISPLAY_MODE_KEY, next);
    } catch {
      // Ignore storage errors.
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = displayMode;
    document.documentElement.style.colorScheme = displayMode === 'sun' ? 'light' : 'dark';
  }, [displayMode]);

  const refreshRemoteCatalog = useCallback(
    async (silent = true) => {
      if (isPullingRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        return;
      }
      isPullingRef.current = true;
      if (!silent) setBusyAction('pull-catalog');
      try {
        const summaries = await listCatalogSessionsRemote();
        let pulledCount = 0;

        for (const summary of summaries) {
          const local = sessionsRef.current.find((s) => s.id === summary.id) ?? null;
          if (!shouldFetchRemoteSession(summary, local)) continue;

          const remotePayload = await fetchCatalogSessionRemote(summary.id);
          const merged = mergeCatalogIntoLocalSession(remotePayload, local);
          await saveFieldSession(merged);
          pulledCount += 1;

          setSessions((prev) => {
            const rest = prev.filter((item) => item.id !== merged.id);
            return [merged, ...rest].sort(
              (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
            );
          });
          setSelectedSessionId((curr) => curr ?? merged.id);
          if (merged.status === 'active') {
            setActiveSessionId((curr) => curr ?? merged.id);
          }
        }

        if (!silent) {
          notify(
            pulledCount > 0
              ? `Catálogo actualizado (${pulledCount} salida${pulledCount > 1 ? 's' : ''})`
              : 'Catálogo al día',
          );
        } else if (pulledCount > 0) {
          notify(`${pulledCount} salida${pulledCount > 1 ? 's' : ''} recibida${pulledCount > 1 ? 's' : ''}`);
        }
      } catch (err) {
        if (!silent) {
          notify(
            isCatalogApiUnavailableError(err)
              ? 'Catálogo remoto no disponible'
              : err instanceof Error
                ? err.message
                : 'Error al consultar catálogo',
            'warn',
          );
        }
      } finally {
        isPullingRef.current = false;
        if (!silent) setBusyAction(null);
      }
    },
    [notify],
  );

  // Load IndexedDB sessions + recordings on boot, then pull remote catalog
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [loadedSessions, loadedRecordings] = await Promise.all([
          listFieldSessions(),
          listStoredRecordings().catch(() => []),
        ]);
        if (cancelled) return;
        const sorted = [...loadedSessions].sort(
          (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
        );
        setSessions(sorted);
        setRecordings(loadedRecordings);
        const active = sorted.find((s) => s.status === 'active') ?? null;
        if (active) {
          setActiveSessionId(active.id);
          setSelectedSessionId(active.id);
        } else if (sorted[0]) {
          setSelectedSessionId(sorted[0].id);
        }
      } catch {
        // Fallback to in-memory empty state if IndexedDB fails.
      }
      if (!cancelled) {
        await refreshRemoteCatalog(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [refreshRemoteCatalog]);

  // Auto-pull remote sessions on focus/visibility & every 10s while visible
  useEffect(() => {
    if (!isOnline) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshRemoteCatalog(true);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshRemoteCatalog(true);
      }
    }, 10_000);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearInterval(intervalId);
    };
  }, [isOnline, refreshRemoteCatalog]);

  // Online / offline listener
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Refresh storage quota whenever sessions or recordings change
  useEffect(() => {
    let cancelled = false;
    void readStorageQuotaEstimate().then((est) => {
      if (!cancelled) setStorageQuota(est);
    });
    return () => {
      cancelled = true;
    };
  }, [sessions, recordings]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId && s.status === 'active') ?? null,
    [sessions, activeSessionId],
  );

  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? activeSession ?? sessions[0] ?? null,
    [sessions, selectedSessionId, activeSession],
  );

  const selectedPoint = useMemo(() => {
    if (!selectedSession) return null;
    return (
      selectedSession.points.find((p) => p.id === selectedPointId) ??
      selectedSession.points[selectedSession.points.length - 1] ??
      null
    );
  }, [selectedSession, selectedPointId]);

  const wakeLock = useScreenWakeLock(keepScreenAwake && Boolean(activeSession));

  // GPS acquisition + automatic place & weather enrichment
  const enrichCoordinates = useCallback(async (coords: GpsCoordinates) => {
    if (!navigator.onLine) return;
    void reverseGeocodePlace(coords.lat, coords.lon)
      .then((place) => setDetectedPlace(place))
      .catch(() => {});
    void fetchAutomaticWeather(coords.lat, coords.lon)
      .then((w) => setWeather(w))
      .catch(() => {});
  }, []);

  const refreshGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('error');
      return;
    }
    setGpsStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: GpsCoordinates = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lon: Number(pos.coords.longitude.toFixed(6)),
          accuracy: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null,
        };
        setCurrentGps(coords);
        setGpsStatus('ready');
        void enrichCoordinates(coords);
      },
      () => {
        setGpsStatus('error');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 },
    );
  }, [enrichCoordinates]);

  useEffect(() => {
    refreshGps();
  }, [refreshGps]);

  const persistSession = useCallback(async (nextSession: FieldSession) => {
    const withPending: FieldSession = {
      ...nextSession,
      cloudSyncStatus: nextSession.cloudSyncStatus === 'synced' ? 'pending' : nextSession.cloudSyncStatus ?? 'pending',
      catalogSyncStatus: nextSession.catalogSyncStatus === 'synced' ? 'pending' : nextSession.catalogSyncStatus ?? 'pending',
    };
    setSessions((prev) => {
      const rest = prev.filter((item) => item.id !== withPending.id);
      return [withPending, ...rest].sort(
        (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
      );
    });
    await saveFieldSession(withPending);
    autoPushRef.current(withPending.id);
    return withPending;
  }, []);

  // Deferred enrichment when coming back online
  useEffect(() => {
    if (!isOnline) return;
    let cancelled = false;
    void (async () => {
      for (const session of sessionsRef.current) {
        let mutated = false;
        const nextPoints = await Promise.all(
          session.points.map(async (pt) => {
            if ((pt.gps.lat === 0 && pt.gps.lon === 0) || (pt.detectedPlace && pt.automaticWeather)) {
              return pt;
            }
            const [place, autoWeather] = await Promise.all([
              pt.detectedPlace ? Promise.resolve(pt.detectedPlace) : reverseGeocodePlace(pt.gps.lat, pt.gps.lon).catch(() => null),
              pt.automaticWeather ? Promise.resolve(pt.automaticWeather) : fetchAutomaticWeather(pt.gps.lat, pt.gps.lon).catch(() => null),
            ]);
            if (place || autoWeather) {
              mutated = true;
              return {
                ...pt,
                placeName: pt.placeName || place?.placeName || '',
                detectedPlace: place ?? pt.detectedPlace ?? null,
                automaticWeather: autoWeather ?? pt.automaticWeather ?? null,
              };
            }
            return pt;
          }),
        );
        if (mutated && !cancelled) {
          await persistSession({ ...session, points: nextPoints });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOnline, persistSession]);

  const startSession = useCallback(
    async (opts?: { name?: string; region?: string; equipmentPreset?: string }) => {
      const nowIso = new Date().toISOString();
      const session: FieldSession = {
        id: uuidv4(),
        name: opts?.name?.trim() || `S-${format(new Date(nowIso), 'ddMM-HHmm')}`,
        projectName: 'Field Atlas',
        region: opts?.region?.trim() || detectedPlace?.placeName || '',
        notes: '',
        createdAt: nowIso,
        startedAt: nowIso,
        status: 'active',
        equipmentPreset: opts?.equipmentPreset?.trim() || 'Zoom H6 · XY',
        points: [],
        audioTakes: [],
        routePlan: null,
        cloudSyncStatus: 'local-only',
        catalogSyncStatus: 'local-only',
      };
      await persistSession(session);
      setActiveSessionId(session.id);
      setSelectedSessionId(session.id);
      setSelectedPointId(null);
      refreshGps();
      setView('point');
      notify(`Salida ${session.name} activa`);
      return session;
    },
    [detectedPlace?.placeName, notify, persistSession, refreshGps],
  );

  const closeSession = useCallback(
    async (sessionId?: string) => {
      const target = sessionsRef.current.find((s) => s.id === (sessionId ?? activeSessionId));
      if (!target) return;
      const closed: FieldSession = {
        ...target,
        status: 'closed',
        endedAt: new Date().toISOString(),
      };
      await persistSession(closed);
      if (activeSessionId === target.id) {
        setActiveSessionId(null);
      }
      setSelectedSessionId(closed.id);
      setView('export');
      notify(`Salida ${closed.name} cerrada`);
    },
    [activeSessionId, notify, persistSession],
  );

  const reopenSession = useCallback(
    async (sessionId: string) => {
      const target = sessionsRef.current.find((s) => s.id === sessionId);
      if (!target) return;
      const reopened: FieldSession = { ...target, status: 'active', endedAt: undefined };
      await persistSession(reopened);
      setActiveSessionId(reopened.id);
      setSelectedSessionId(reopened.id);
      setView('point');
      notify(`Salida ${reopened.name} reabierta`);
    },
    [notify, persistSession],
  );

  const removeSession = useCallback(
    async (sessionId: string) => {
      await deleteFieldSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (activeSessionId === sessionId) setActiveSessionId(null);
      notify('Salida eliminada', 'warn');
    },
    [activeSessionId, notify],
  );

  const nextZoomRef = useMemo(() => {
    const count = (activeSession?.points.length ?? 0) + 1;
    return `ZOOM${String(count).padStart(4, '0')}`;
  }, [activeSession?.points.length]);

  const toggleTag = useCallback((tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  }, []);

  const stagePhotoFiles = useCallback((files: FileList | null) => {
    if (!files || files.length === 0) return;
    const added: SessionPhoto[] = Array.from(files).map((file) => ({
      id: uuidv4(),
      fileName: file.name,
      mimeType: file.type || 'image/jpeg',
      blob: file,
    }));
    setStagedPhotos((prev) => [...prev, ...added]);
    notify(`${added.length} foto${added.length > 1 ? 's' : ''} lista${added.length > 1 ? 's' : ''}`);
  }, [notify]);

  const runAmbientAiListen = useCallback(async () => {
    setListenState('listening');
    try {
      const classification = await captureSoundscapeClassification();
      setDraftClassification(classification);
      if (classification.tags.length > 0) {
        setSelectedTags((prev) => Array.from(new Set([...prev, ...classification.tags.slice(0, 3)])));
      }
      setListenState('ready');
      notify(`IA: ${classification.summary}`);
    } catch (err) {
      setListenState('error');
      notify(err instanceof Error ? err.message : 'Error al analizar ambiente', 'err');
    }
  }, [notify]);

  const logFieldPoint = useCallback(
    async (attachedAudio?: { blob: Blob; mimeType: string; durationMs: number }) => {
      let session = activeSession;
      if (!session) {
        session = await startSession();
      }

      const nowIso = new Date().toISOString();
      const pointIndex = session.points.length + 1;
      const autoRef = zoomRefDraft.trim() || `ZOOM${String(pointIndex).padStart(4, '0')}`;
      const coords: GpsCoordinates = gpsRef.current ?? { lat: 42.2406, lon: -8.7207, accuracy: null };

      let classification = draftClassification;
      if (!classification && attachedAudio && attachedAudio.blob.size > 0) {
        classification = await classifySoundscapeBlob(attachedAudio.blob).catch(() => null);
      }

      const mergedTags = Array.from(
        new Set([...selectedTags, ...(classification?.tags.slice(0, 2) ?? [])]),
      );

      const pointId = uuidv4();
      const newPoint: SessionPoint = {
        id: pointId,
        createdAt: nowIso,
        gps: coords,
        placeName:
          placeDraft.trim() ||
          detectedPlace?.placeName ||
          `Punto ${String(pointIndex).padStart(2, '0')}`,
        habitat: mergedTags[0] ?? '',
        characteristics: '',
        observedWeather: weather?.summary ?? '',
        automaticWeather: weather,
        detectedPlace,
        soundscapeClassification: classification,
        tags: mergedTags,
        notes: notesDraft.trim(),
        zoomTakeReference: autoRef,
        microphoneSetup: attachedAudio ? 'iPhone Mic / Slate' : session.equipmentPreset,
        photos: stagedPhotos,
      };

      let nextAudioTakes = session.audioTakes;

      if (attachedAudio && attachedAudio.blob.size > 0) {
        const ext = attachedAudio.mimeType.includes('webm') ? 'webm' : 'm4a';
        const takeId = uuidv4();
        const fileName = `SLATE_${String(pointIndex).padStart(3, '0')}.${ext}`;

        const storedRec: StoredRecording = {
          id: takeId,
          createdAt: nowIso,
          durationMs: attachedAudio.durationMs,
          mode: 'manual',
          gps: coords,
          mimeType: attachedAudio.mimeType,
          audioBlob: attachedAudio.blob,
          placeName: newPoint.placeName,
          weather: weather?.summary ?? '',
          equipment: 'iPhone Mic',
          tags: mergedTags,
          notes: newPoint.notes,
        };
        await saveStoredRecording(storedRec).catch(() => {});
        setRecordings((prev) => [storedRec, ...prev]);

        const sessionTake: SessionAudioTake = {
          id: takeId,
          source: 'zoom-h6',
          fileName,
          relativePath: fileName,
          mimeType: attachedAudio.mimeType,
          blob: attachedAudio.blob,
          sizeBytes: attachedAudio.blob.size,
          importedAt: nowIso,
          lastModified: nowIso,
          inferredRecordedAt: nowIso,
          associatedPointId: pointId,
          matchedBy: 'manual',
          confidence: 'high',
          matchedPointDeltaMinutes: 0,
          detectedReference: autoRef,
          durationSeconds: Number((attachedAudio.durationMs / 1000).toFixed(1)),
          sampleRateHz: 48000,
          bitDepth: 16,
          channels: 1,
          inputSetup: 'iPhone Mic',
          lowCutEnabled: null,
          limiterEnabled: null,
          phantomPowerEnabled: null,
          takeNotes: newPoint.notes,
        };
        nextAudioTakes = [...session.audioTakes, sessionTake];
      }

      const updated: FieldSession = {
        ...session,
        region: session.region || detectedPlace?.placeName || '',
        points: [...session.points, newPoint],
        audioTakes: nextAudioTakes,
      };

      await persistSession(updated);
      setSelectedSessionId(updated.id);
      setSelectedPointId(pointId);
      setPlaceDraft('');
      setZoomRefDraft('');
      setNotesDraft('');
      setSelectedTags([]);
      setStagedPhotos([]);
      setDraftClassification(null);
      setListenState('idle');

      notify(
        attachedAudio
          ? `Toma #${String(pointIndex).padStart(2, '0')} grabada (${(attachedAudio.durationMs / 1000).toFixed(1)}s)`
          : `Punto #${String(pointIndex).padStart(2, '0')} registrado (${autoRef})`,
      );
      return newPoint;
    },
    [
      activeSession,
      detectedPlace,
      draftClassification,
      notesDraft,
      notify,
      persistSession,
      placeDraft,
      selectedTags,
      stagedPhotos,
      startSession,
      weather,
      zoomRefDraft,
    ],
  );

  const importZoomFiles = useCallback(
    async (sessionId: string, fileList: FileList | null, clockOffsetMinutes = 0) => {
      if (!fileList || fileList.length === 0) return;
      const target = sessionsRef.current.find((s) => s.id === sessionId);
      if (!target) return;

      setBusyAction('import-h6');
      try {
        const files = Array.from(fileList);
        const imported = await buildImportedAudioTakes(
          files,
          target.points,
          new Date().toISOString(),
          clockOffsetMinutes * 60_000,
        );
        const merged = mergeSessionAudioTakes(target.audioTakes, imported);
        await persistSession({ ...target, audioTakes: merged });
        const matched = imported.filter((t) => Boolean(t.associatedPointId)).length;
        notify(`H6: ${imported.length} tomas importadas (${matched} vinculadas)`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error al importar H6', 'err');
      } finally {
        setBusyAction(null);
      }
    },
    [notify, persistSession],
  );

  const autoDistributeZoomFiles = useCallback(
    async (fileList: FileList | null, clockOffsetMinutes = 0, fallbackSessionId?: string) => {
      if (!fileList || fileList.length === 0) return;
      if (sessionsRef.current.length === 0) {
        notify('Crea o carga al menos una salida primero', 'warn');
        return;
      }

      setBusyAction('import-h6');
      try {
        const files = Array.from(fileList);
        const allTakes = await buildImportedAudioTakes(
          files,
          [],
          new Date().toISOString(),
          clockOffsetMinutes * 60_000,
        );
        if (allTakes.length === 0) {
          notify('No se encontraron archivos de audio compatibles', 'warn');
          return;
        }

        const routed = routeTakesToSessions(
          allTakes,
          sessionsRef.current,
          clockOffsetMinutes * 60_000,
          fallbackSessionId,
        );

        let updatedSessionCount = 0;
        let totalRoutedTakes = 0;
        for (const [sid, routedTakes] of Object.entries(routed.bySessionId)) {
          const target = sessionsRef.current.find((s) => s.id === sid);
          if (!target || routedTakes.length === 0) continue;
          const merged = mergeSessionAudioTakes(target.audioTakes, routedTakes);
          await persistSession({ ...target, audioTakes: merged });
          updatedSessionCount += 1;
          totalRoutedTakes += routedTakes.length;
        }

        notify(
          `${totalRoutedTakes} tomas repartidas en ${updatedSessionCount} salida${updatedSessionCount === 1 ? '' : 's'}${
            routed.unmatchedCount > 0 ? ` (${routed.unmatchedCount} sin coincidencia horaria)` : ''
          }`,
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error al repartir tomas H6', 'err');
      } finally {
        setBusyAction(null);
      }
    },
    [notify, persistSession],
  );

  const realignSessionZoomClock = useCallback(
    async (sessionId: string, offsetMinutes?: number) => {
      const target = sessionsRef.current.find((s) => s.id === sessionId);
      if (!target || target.audioTakes.length === 0 || target.points.length === 0) {
        notify('Se requieren puntos y tomas para alinear reloj', 'warn');
        return;
      }
      const autoOffsetMs =
        offsetMinutes !== undefined
          ? offsetMinutes * 60_000
          : (estimateClockOffsetMs(target.audioTakes, target.points) ?? 0);
      const result = matchZoomTakesToSessionPoints(
        target.audioTakes,
        target.points,
        15 * 60_000,
        autoOffsetMs,
      );
      await persistSession({ ...target, audioTakes: result.takes });
      notify(
        `Reloj alineado (${Math.round(autoOffsetMs / 60_000)} min): ${result.matchedCount} vinculadas`,
      );
    },
    [notify, persistSession],
  );

  const removeAudioTake = useCallback(
    async (sessionId: string, takeId: string) => {
      const target = sessionsRef.current.find((s) => s.id === sessionId);
      if (!target) return;
      const nextTakes = target.audioTakes.filter((t) => t.id !== takeId);
      if (nextTakes.length === target.audioTakes.length) return;
      await persistSession({ ...target, audioTakes: nextTakes });
      setInspectedTake((curr) => (curr?.id === takeId ? null : curr));
      notify('Toma eliminada');
    },
    [notify, persistSession],
  );

  const clearSessionZoomTakes = useCallback(
    async (sessionId: string) => {
      const target = sessionsRef.current.find((s) => s.id === sessionId);
      if (!target) return;
      const keptSlates = target.audioTakes.filter((t) => t.inputSetup.includes('iPhone'));
      const removedCount = target.audioTakes.length - keptSlates.length;
      if (removedCount === 0) return;
      await persistSession({ ...target, audioTakes: keptSlates });
      setInspectedTake((curr) =>
        curr && !keptSlates.some((t) => t.id === curr.id) ? null : curr,
      );
      notify(`${removedCount} tomas H6 eliminadas de ${target.name}`, 'warn');
    },
    [notify, persistSession],
  );

  const updateAudioTakeMetadata = useCallback(
    async (
      sessionId: string,
      takeId: string,
      patch: Partial<
        Pick<
          SessionAudioTake,
          'ucsCatId' | 'ucsFxName' | 'ucsCreatorId' | 'ucsKeywords' | 'takeNotes'
        >
      >,
    ) => {
      const target = sessionsRef.current.find((s) => s.id === sessionId);
      if (!target) return;
      let updatedTake: SessionAudioTake | null = null;
      const nextTakes = target.audioTakes.map((t) => {
        if (t.id !== takeId) return t;
        updatedTake = { ...t, ...patch };
        return updatedTake;
      });
      if (!updatedTake) return;
      await persistSession({ ...target, audioTakes: nextTakes });
      setInspectedTake((curr) => (curr?.id === takeId && updatedTake ? updatedTake : curr));
    },
    [persistSession],
  );

  const replaceAudioTakeBlob = useCallback(
    async (sessionId: string, takeId: string, file: File) => {
      const target = sessionsRef.current.find((s) => s.id === sessionId);
      if (!target) return;
      setBusyAction(`replace-${takeId}`);
      try {
        const header = await readWavHeaderMetadata(file);
        const nowIso = new Date().toISOString();
        let replacedTake: SessionAudioTake | null = null;
        const nextTakes = target.audioTakes.map((t) => {
          if (t.id !== takeId) return t;
          replacedTake = {
            ...t,
            blob: file,
            sizeBytes: file.size,
            mimeType: file.type || t.mimeType || 'audio/wav',
            durationSeconds: header.durationSeconds ?? t.durationSeconds,
            sampleRateHz: header.sampleRateHz ?? t.sampleRateHz,
            bitDepth: header.bitDepth ?? t.bitDepth,
            channels: header.channels ?? t.channels,
            editedInAudacityAt: nowIso,
            cloudPath: null,
            cloudUrl: null,
            cloudSyncedAt: null,
          };
          return replacedTake;
        });
        if (!replacedTake) return;
        await persistSession({ ...target, audioTakes: nextTakes });
        setInspectedTake((curr) => (curr?.id === takeId && replacedTake ? replacedTake : curr));
        notify(`WAV editado cargado (${(replacedTake as SessionAudioTake).durationSeconds ?? '—'}s)`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'No se pudo cargar el WAV editado', 'err');
      } finally {
        setBusyAction(null);
      }
    },
    [notify, persistSession],
  );

  const downloadForAudacity = useCallback(
    async (take: SessionAudioTake) => {
      try {
        let markers: Array<{ timeSeconds: number; label: string }> = [];
        try {
          const raw = window.localStorage.getItem(`field-recorder-cue-markers:${take.id}`);
          if (raw) markers = JSON.parse(raw) as Array<{ timeSeconds: number; label: string }>;
        } catch {
          // No saved markers
        }
        const result = await exportTakeForAudacity(take, markers);
        if (result.mode === 'audacity-app') {
          notify(
            markers.length > 0
              ? `Abierto en Audacity: ${take.fileName} (+ ${markers.length} marcas .txt en Descargas/FieldAtlas-Audacity)`
              : `Abierto en Audacity: ${take.fileName}`,
          );
        } else {
          notify(
            markers.length > 0
              ? `Audacity: ${take.fileName} + ${markers.length} marcas (.txt)`
              : `Audacity: ${take.fileName}`,
          );
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error al exportar para Audacity', 'err');
      }
    },
    [notify],
  );

  const downloadForSoundly = useCallback(
    async (session: FieldSession, take: SessionAudioTake) => {
      setBusyAction(`soundly-${take.id}`);
      try {
        const point = session.points.find((p) => p.id === take.associatedPointId) ?? null;
        const ucsName = await exportTakeForSoundly(session, take, point);
        notify(`Soundly: ${ucsName}`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error al exportar para Soundly', 'err');
      } finally {
        setBusyAction(null);
      }
    },
    [notify],
  );

  const syncSessionRemote = useCallback(
    async (sessionId: string, silent = false) => {
      const target = sessionsRef.current.find((s) => s.id === sessionId);
      if (!target || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
      if (!silent) setBusyAction(`sync-${sessionId}`);
      try {
        let sessionForCatalog: FieldSession = target;
        let cloudStatus: FieldSession['cloudSyncStatus'] = target.cloudSyncStatus ?? 'local-only';

        try {
          sessionForCatalog = await syncSessionToCloud({
            ...target,
            cloudSyncStatus: 'syncing',
            catalogSyncStatus: 'syncing',
          });
          cloudStatus = 'synced';
        } catch {
          // If Vercel Blob isn't configured (e.g. local vite dev), try local Wi-Fi blob endpoint
          // and still proceed to catalog sync so session & points sync immediately!
          const localUploaded = await uploadSessionBlobsToLocalDev(target).catch(() => null);
          if (localUploaded) {
            sessionForCatalog = localUploaded;
            cloudStatus = 'synced';
          }
        }

        await syncSessionToCatalog(sessionForCatalog);
        const syncedNow = new Date().toISOString();
        const finalSession: FieldSession = {
          ...sessionForCatalog,
          cloudSyncStatus: cloudStatus,
          catalogSyncStatus: 'synced',
          catalogSyncedAt: syncedNow,
          cloudError: null,
          catalogError: null,
        };
        await saveFieldSession(finalSession);
        setSessions((prev) => prev.map((s) => (s.id === finalSession.id ? finalSession : s)));
        if (!silent) notify(`Salida ${target.name} sincronizada`);
      } catch (err) {
        const message = isCatalogApiUnavailableError(err)
          ? 'Catálogo remoto no disponible'
          : err instanceof Error
            ? err.message
            : 'Error de sincronización';
        const errored: FieldSession = {
          ...target,
          catalogSyncStatus: 'error',
          catalogError: message,
        };
        await saveFieldSession(errored);
        setSessions((prev) => prev.map((s) => (s.id === errored.id ? errored : s)));
        if (!silent) notify(message, 'warn');
      } finally {
        if (!silent) setBusyAction(null);
      }
    },
    [notify],
  );

  const scheduleAutoPush = useCallback(
    (sessionId: string) => {
      if (typeof window === 'undefined' || !navigator.onLine) return;
      const existing = pushTimersRef.current.get(sessionId);
      if (existing) window.clearTimeout(existing);
      const timer = window.setTimeout(() => {
        pushTimersRef.current.delete(sessionId);
        void syncSessionRemote(sessionId, true);
      }, 700);
      pushTimersRef.current.set(sessionId, timer);
    },
    [syncSessionRemote],
  );
  autoPushRef.current = scheduleAutoPush;

  const analyzeTakeWithYamNet = useCallback(
    async (take: AcousticInspectorTake) => {
      setBusyAction(`yamnet-${take.id}`);
      try {
        let blob: Blob | null = 'fileName' in take ? take.blob : null;
        if (!blob || blob.size === 0) {
          for (const s of sessionsRef.current) {
            const found = s.audioTakes.find((t) => t.id === take.id);
            if (found?.blob.size) {
              blob = found.blob;
              break;
            }
          }
        }
        if (!blob || blob.size === 0) {
          const rec = recordings.find((r) => r.id === take.id);
          if (rec?.audioBlob.size) blob = rec.audioBlob;
        }
        if ((!blob || blob.size === 0) && 'fileName' in take) {
          blob = await resolveStoredBlob(take);
        }
        if (!blob || blob.size === 0) {
          notify('Audio local no disponible para analizar', 'warn');
          return;
        }

        const classification = await classifySoundscapeBlob(blob);
        for (const s of sessionsRef.current) {
          const matchingTake = s.audioTakes.find((t) => t.id === take.id);
          if (matchingTake && matchingTake.associatedPointId) {
            const nextPoints = s.points.map((pt) =>
              pt.id === matchingTake.associatedPointId
                ? {
                    ...pt,
                    soundscapeClassification: classification,
                    tags: Array.from(new Set([...pt.tags, ...classification.tags.slice(0, 3)])),
                  }
                : pt,
            );
            await persistSession({ ...s, points: nextPoints });
          }
        }
        notify(`YAMNet: ${classification.summary}`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error YAMNet', 'err');
      } finally {
        setBusyAction(null);
      }
    },
    [notify, persistSession, recordings],
  );

  const removeClassificationTag = useCallback(
    async (take: AcousticInspectorTake, tagToRemove: string) => {
      for (const s of sessionsRef.current) {
        const matchingTake = s.audioTakes.find((t) => t.id === take.id);
        if (!matchingTake) continue;

        const nextTakes = s.audioTakes.map((t) =>
          t.id === take.id && t.ucsKeywords?.length
            ? { ...t, ucsKeywords: t.ucsKeywords.filter((k) => k !== tagToRemove) }
            : t,
        );

        const nextPoints = matchingTake.associatedPointId
          ? s.points.map((pt) => {
              if (pt.id !== matchingTake.associatedPointId) return pt;
              const nextClassification = pt.soundscapeClassification
                ? (() => {
                    const remaining = pt.soundscapeClassification.tags.filter(
                      (t) => t !== tagToRemove,
                    );
                    return {
                      ...pt.soundscapeClassification,
                      tags: remaining,
                      summary: remaining.length
                        ? remaining.join(' · ')
                        : 'Sin etiquetas seleccionadas',
                    };
                  })()
                : null;
              return {
                ...pt,
                soundscapeClassification: nextClassification,
                tags: pt.tags.filter((t) => t !== tagToRemove),
              };
            })
          : s.points;

        await persistSession({ ...s, points: nextPoints, audioTakes: nextTakes });
        notify(`Etiqueta eliminada: ${tagToRemove}`);
        return;
      }
    },
    [notify, persistSession],
  );

  // Flush pending local sessions & pull catalog when coming back online
  useEffect(() => {
    if (!isOnline) return;
    for (const s of sessionsRef.current) {
      if (s.catalogSyncStatus === 'pending' || s.catalogSyncStatus === 'local-only' || s.catalogSyncStatus === 'error') {
        scheduleAutoPush(s.id);
      }
    }
    void refreshRemoteCatalog(true);
  }, [isOnline, refreshRemoteCatalog, scheduleAutoPush]);

  const syncAllNow = useCallback(async () => {
    setBusyAction('sync-all');
    try {
      for (const s of sessionsRef.current) {
        if (s.catalogSyncStatus !== 'synced') {
          await syncSessionRemote(s.id, true);
        }
      }
      await refreshRemoteCatalog(false);
    } finally {
      setBusyAction(null);
    }
  }, [refreshRemoteCatalog, syncSessionRemote]);
  const soundscapeTakes = useMemo<SoundscapeTake[]>(() => {
    const rows: SoundscapeTake[] = [];
    for (const s of sessions) {
      for (const take of s.audioTakes) {
        const pt = s.points.find((p) => p.id === take.associatedPointId) ?? null;
        rows.push({
          id: take.id,
          source: take.inputSetup.includes('iPhone') ? 'in-app' : 'zoom-h6',
          sessionId: s.id,
          syncStatus: take.cloudPath || take.cloudUrl ? 'synced' : (s.cloudSyncStatus ?? 'local-only'),
          acoustics: {
            durationSeconds: take.durationSeconds,
            sampleRateHz: take.sampleRateHz,
            bitDepth: take.bitDepth,
            channels: take.channels,
            classification: pt?.soundscapeClassification ?? null,
          },
          weather: {
            observed: pt?.observedWeather ?? '',
            automatic: pt?.automaticWeather ?? null,
          },
        });
      }
    }
    return rows;
  }, [sessions]);

  const unlinkedZoomTakes = useMemo<UnlinkedZoomTake[]>(
    () =>
      sessions.flatMap((s) =>
        s.audioTakes
          .filter((t) => !t.associatedPointId)
          .map((t) => ({ ...t, sessionId: s.id })),
      ),
    [sessions],
  );

  const linkOrphanTakeToSession = useCallback(
    async (take: UnlinkedZoomTake, targetSessionId: string) => {
      const source = sessionsRef.current.find((s) => s.id === take.sessionId);
      const target = sessionsRef.current.find((s) => s.id === targetSessionId);
      if (!source || !target) return;
      const { sessionId: _sid, ...clean } = take;
      if (source.id !== target.id) {
        await persistSession({
          ...source,
          audioTakes: source.audioTakes.filter((t) => t.id !== take.id),
        });
      }
      const matched = matchZoomTakesToSessionPoints([clean], target.points);
      await persistSession({
        ...target,
        audioTakes: mergeSessionAudioTakes(target.audioTakes, matched.takes),
      });
      notify(`${take.fileName} vinculada a ${target.name}`);
    },
    [notify, persistSession],
  );

  const associateOrphanTakeCoords = useCallback(
    async (take: UnlinkedZoomTake, coords: { lat: number; lon: number }) => {
      const source = sessionsRef.current.find((s) => s.id === take.sessionId);
      if (!source) return;
      const pointId = uuidv4();
      const newPoint: SessionPoint = {
        id: pointId,
        createdAt: take.inferredRecordedAt || new Date().toISOString(),
        gps: { lat: coords.lat, lon: coords.lon, accuracy: null },
        placeName: take.detectedReference || take.fileName,
        habitat: '',
        characteristics: '',
        observedWeather: '',
        tags: [],
        notes: take.takeNotes || '',
        zoomTakeReference: take.detectedReference || take.fileName,
        microphoneSetup: take.inputSetup || source.equipmentPreset,
        photos: [],
      };
      await persistSession({
        ...source,
        points: [...source.points, newPoint],
        audioTakes: source.audioTakes.map((t) =>
          t.id === take.id
            ? { ...t, associatedPointId: pointId, matchedBy: 'manual', confidence: 'high', matchedPointDeltaMinutes: 0 }
            : t,
        ),
      });
      notify(`Coordenadas asignadas a ${take.fileName}`);
    },
    [notify, persistSession],
  );

  const releasableBlobs = useMemo(() => countReleasableSyncedBlobs(sessions), [sessions]);

  const releaseSyncedBlobs = useCallback(async () => {
    let freedBytes = 0;
    let freedCount = 0;
    for (const s of sessionsRef.current) {
      const res = releaseSyncedSessionBlobs(s);
      if (res.releasedCount > 0) {
        await saveFieldSession(res.session);
        freedBytes += res.releasedBytes;
        freedCount += res.releasedCount;
      }
    }
    if (freedCount > 0) {
      const refreshed = await listFieldSessions();
      setSessions(refreshed);
      notify(`Liberados ${formatStorageBytes(freedBytes)} (${freedCount} archivos)`);
    }
  }, [notify]);

  const exportZip = useCallback(
    async (session: FieldSession) => {
      setBusyAction(`zip-${session.id}`);
      try {
        const res = await exportFieldSessionPackage(session);
        notify(`ZIP exportado (${res.exportedAudioCount} audios UCS)`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error al exportar ZIP', 'err');
      } finally {
        setBusyAction(null);
      }
    },
    [notify],
  );

  return {
    view,
    setView,
    displayMode,
    setDisplayMode,
    sessions,
    recordings,
    activeSession,
    selectedSession,
    setSelectedSessionId,
    selectedPoint,
    setSelectedPointId,
    inspectedTake,
    setInspectedTake,
    currentGps,
    gpsStatus,
    refreshGps,
    detectedPlace,
    weather,
    isOnline,
    keepScreenAwake,
    setKeepScreenAwake,
    wakeLock,
    storageQuota,
    releasableBlobs,
    releaseSyncedBlobs,
    busyAction,
    toast,
    notify,
    // Point draft
    nextZoomRef,
    placeDraft,
    setPlaceDraft,
    zoomRefDraft,
    setZoomRefDraft,
    notesDraft,
    setNotesDraft,
    selectedTags,
    toggleTag,
    stagedPhotos,
    stagePhotoFiles,
    draftClassification,
    listenState,
    runAmbientAiListen,
    // Actions
    startSession,
    closeSession,
    reopenSession,
    removeSession,
    logFieldPoint,
    importZoomFiles,
    autoDistributeZoomFiles,
    realignSessionZoomClock,
    removeAudioTake,
    clearSessionZoomTakes,
    updateAudioTakeMetadata,
    replaceAudioTakeBlob,
    downloadForAudacity,
    downloadForSoundly,
    syncSessionRemote,
    refreshRemoteCatalog,
    syncAllNow,
    analyzeTakeWithYamNet,
    removeClassificationTag,
    soundscapeTakes,
    unlinkedZoomTakes,
    linkOrphanTakeToSession,
    associateOrphanTakeCoords,
    exportZip,
    exportGeoJson: (s: FieldSession) => {
      exportSessionGeoJson(s);
      notify(`GeoJSON: ${s.name}`);
    },
    exportGpx: (s: FieldSession) => {
      exportSessionGpx(s);
      notify(`GPX: ${s.name}`);
    },
    exportPointCsv: (s: FieldSession, p: SessionPoint) => {
      exportSessionPointCsv(s, p);
      notify(`CSV: ${p.placeName}`);
    },
    exportPointKml: (s: FieldSession, p: SessionPoint) => {
      exportSessionPointKml(s, p);
      notify(`KML: ${p.placeName}`);
    },
  };
}

export type FieldAtlasStore = ReturnType<typeof useFieldAtlasStore>;
