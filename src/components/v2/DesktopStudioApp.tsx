import {
  Clock,
  CloudUpload,
  Compass,
  Disc,
  Download,
  FolderOpen,
  FolderUp,
  HardDrive,
  Layers,
  LocateFixed,
  MoonStar,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  SunMedium,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { AcousticInspectorPlayer } from '../AcousticInspectorPlayer';
import { FieldActivityMap } from '../FieldActivityMap';
import { SessionMap } from '../SessionMap';
import { SoundscapeDataTable } from '../SoundscapeDataTable';
import {
  filterSoundscapeTakes,
  SoundscapeFilterToolbar,
  type SoundscapeFilterState,
} from '../SoundscapeFilterToolbar';
import { UnlinkedZoomTray } from '../UnlinkedZoomTray';
import { formatShortDate, type FieldAtlasStore } from '../../hooks/useFieldAtlasStore';
import { resolveRemoteAssetUrl } from '../../lib/catalogMerge';
import { formatStorageBytes } from '../../lib/storageQuota';
import { getZoomH6Channel } from '../../lib/zoomImportShared';
import type { SessionAudioTake, SessionPhoto } from '../../types/fieldSessions';
import { AudacitySoundlyPanel } from './AudacitySoundlyPanel';
import { LiveLevelMeter } from './LiveLevelMeter';

function formatTakeMicBadge(take: SessionAudioTake): string {
  if (take.inputSetup.includes('iPhone')) return 'SLATE';
  const ch = getZoomH6Channel(take.fileName);
  if (ch === 'LR') return 'XY · ST';
  if (ch === 'Tr1') return 'MKE600 · IN1';
  if (ch) return ch.toUpperCase();
  return take.channels === 2 ? 'ST' : 'MONO';
}

function PointPhotoThumb({ photo }: { photo: SessionPhoto; key?: string }) {
  const [src, setSrc] = useState<string | null>(() => resolveRemoteAssetUrl(photo));

  useEffect(() => {
    if (photo.blob.size > 0) {
      const objectUrl = URL.createObjectURL(photo.blob);
      setSrc(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }
    setSrc(resolveRemoteAssetUrl(photo));
    return undefined;
  }, [photo]);

  if (!src) return null;
  return (
    <a
      href={src}
      target="_blank"
      rel="noreferrer"
      style={{
        display: 'block',
        borderRadius: '6px',
        overflow: 'hidden',
        border: '1px solid var(--border-hairline)',
        aspectRatio: '4 / 3',
        background: 'var(--bg-chassis)',
      }}
    >
      <img
        src={src}
        alt={photo.fileName}
        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
      />
    </a>
  );
}

const DESKTOP_TAGS = [
  'AVES',
  'BOSQUE',
  'COSTA',
  'AGUA',
  'VIENTO',
  'LLUVIA',
  'TRÁFICO',
  'VOZ',
  'SILENCIO',
] as const;

export function DesktopStudioApp({ store }: { store: FieldAtlasStore }) {
  const [filters, setFilters] = useState<SoundscapeFilterState>({
    syncStatus: 'all',
    acousticTags: [],
    weatherConditions: [],
    searchQuery: '',
  });
  const [selectedTakeIds, setSelectedTakeIds] = useState<string[]>([]);
  const [newName, setNewName] = useState('');
  const [newRegion, setNewRegion] = useState('');
  const [newPreset, setNewPreset] = useState('Zoom H6 · XY');
  const [clockOffsetMin, setClockOffsetMin] = useState('0');
  const h6FileRef = useRef<HTMLInputElement | null>(null);
  const h6FolderRef = useRef<HTMLInputElement | null>(null);
  const h6DistributeRef = useRef<HTMLInputElement | null>(null);

  const visibleTakes = useMemo(
    () => filterSoundscapeTakes(store.soundscapeTakes, filters),
    [store.soundscapeTakes, filters],
  );

  const acousticTags = useMemo(() => {
    const all = new Set<string>();
    for (const t of store.soundscapeTakes) {
      for (const tag of t.acoustics.classification?.tags ?? []) all.add(tag);
    }
    return Array.from(all);
  }, [store.soundscapeTakes]);

  const mapSession = store.selectedSession ?? store.activeSession;
  const mapPoints = (mapSession?.points ?? []).map((pt, i) => ({
    id: pt.id,
    placeName: pt.placeName || `P-${i + 1}`,
    lat: pt.gps.lat,
    lon: pt.gps.lon,
    orderLabel: String(i + 1).padStart(2, '0'),
  }));

  const clusters = store.sessions
    .filter((s) => s.points.length > 0)
    .map((s) => ({
      id: s.id,
      lat: s.points[0].gps.lat,
      lon: s.points[0].gps.lon,
      count: s.points.length,
      label: s.name,
    }));

  const isSun = store.displayMode === 'sun';

  return (
    <div className="v2-studio-shell">
      <input
        ref={h6FileRef}
        type="file"
        accept=".wav,.bwf,.flac,.mp3,.m4a,audio/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const targetId = store.selectedSession?.id ?? store.activeSession?.id;
          if (targetId) {
            void store.importZoomFiles(targetId, e.target.files, Number(clockOffsetMin) || 0);
          }
          e.currentTarget.value = '';
        }}
      />

      <input
        ref={h6FolderRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        className="hidden"
        onChange={(e) => {
          const targetId = store.selectedSession?.id ?? store.activeSession?.id;
          if (targetId) {
            void store.importZoomFiles(targetId, e.target.files, Number(clockOffsetMin) || 0);
          }
          e.currentTarget.value = '';
        }}
      />

      <input
        ref={h6DistributeRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        className="hidden"
        onChange={(e) => {
          void store.autoDistributeZoomFiles(
            e.target.files,
            Number(clockOffsetMin) || 0,
            store.selectedSession?.id,
          );
          e.currentTarget.value = '';
        }}
      />

      {/* LEFT RAIL: Precision Navigation & System Telemetry */}
      <aside className="v2-studio-rail" aria-label="Navegación de estudio">
        <div style={{ display: 'grid', gap: '0.85rem' }}>
          <div className="v2-brand">
            <div className="v2-brand__name">
              <img src="/icon-192.png" alt="" className="v2-brand__logo" width="26" height="26" />
              <span className={`v2-led ${store.activeSession ? 'is-rec' : 'is-ok'}`} />
              <span>FIELD ATLAS</span>
            </div>
            <button
              type="button"
              className="v2-icon-btn"
              onClick={() => store.setDisplayMode(isSun ? 'night' : 'sun')}
              aria-label={isSun ? 'Modo noche' : 'Modo sol'}
            >
              {isSun ? <MoonStar className="h-3.5 w-3.5" /> : <SunMedium className="h-3.5 w-3.5" />}
            </button>
          </div>

          <nav aria-label="Vistas principales">
            <ul className="v2-nav-list">
              <li>
                <button
                  type="button"
                  className={`v2-nav-btn ${store.view === 'home' ? 'is-active' : ''}`}
                  onClick={() => store.setView('home')}
                >
                  <span className="v2-nav-btn__lead">
                    <Compass className="h-4 w-4" aria-hidden="true" />
                    <span>Inicio · Mapa</span>
                  </span>
                  <span className="v2-mono-dim">{store.soundscapeTakes.length}</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className={`v2-nav-btn ${store.view === 'session' ? 'is-active' : ''}`}
                  onClick={() => store.setView('session')}
                >
                  <span className="v2-nav-btn__lead">
                    <Layers className="h-4 w-4" aria-hidden="true" />
                    <span>Salidas</span>
                  </span>
                  <span className="v2-mono-dim">{store.sessions.length}</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className={`v2-nav-btn ${store.view === 'point' ? 'is-active' : ''}`}
                  onClick={() => store.setView('point')}
                >
                  <span className="v2-nav-btn__lead">
                    <Disc className="h-4 w-4" aria-hidden="true" />
                    <span>Captura</span>
                  </span>
                  {store.activeSession ? <span className="v2-led is-rec" /> : null}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className={`v2-nav-btn ${store.view === 'export' ? 'is-active' : ''}`}
                  onClick={() => store.setView('export')}
                >
                  <span className="v2-nav-btn__lead">
                    <FolderOpen className="h-4 w-4" aria-hidden="true" />
                    <span>Archivo</span>
                  </span>
                  <span className="v2-mono-dim">UCS</span>
                </button>
              </li>
            </ul>
          </nav>

          {/* Active Session Quick Module */}
          <div className="v2-panel" style={{ padding: '0.7rem', background: 'var(--bg-well)' }}>
            <div className="v2-bar">
              <span className="v2-mono-label">
                {store.activeSession ? '● ACTIVA' : 'STANDBY'}
              </span>
              <button
                type="button"
                className={`v2-pill ${store.currentGps ? 'is-ok' : ''}`}
                onClick={store.refreshGps}
              >
                <LocateFixed className="h-3 w-3" aria-hidden="true" />
                {store.currentGps?.accuracy ? `±${store.currentGps.accuracy}m` : 'GPS'}
              </button>
            </div>
            {store.activeSession ? (
              <>
                <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>
                  {store.activeSession.name}
                </div>
                <div className="v2-mono-dim">
                  {store.activeSession.points.length} PTS · {store.activeSession.audioTakes.length} H6
                </div>
                <button
                  type="button"
                  className="v2-btn v2-btn--danger"
                  onClick={() => void store.closeSession()}
                >
                  <Square className="h-3 w-3" aria-hidden="true" /> CERRAR
                </button>
              </>
            ) : (
              <button
                type="button"
                className="v2-btn v2-btn--primary"
                onClick={() => void store.startSession()}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> SALIDA RÁPIDA
              </button>
            )}
          </div>
        </div>

        {/* Bottom System Telemetry */}
        <div className="v2-panel" style={{ padding: '0.65rem', background: 'var(--bg-well)' }}>
          <div className="v2-bar">
            <span className="v2-mono-dim">
              <HardDrive className="inline h-3 w-3" />{' '}
              {store.storageQuota ? formatStorageBytes(store.storageQuota.usageBytes) : 'LOCAL'}
            </span>
            <button
              type="button"
              className={`v2-pill ${store.isOnline ? 'is-ok' : ''}`}
              onClick={() => void store.syncAllNow()}
              disabled={!store.isOnline || store.busyAction === 'sync-all'}
              style={{ cursor: 'pointer' }}
              title="Sincronizar con iPhone / Catálogo"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              {store.busyAction === 'sync-all' ? 'SYNC…' : store.isOnline ? 'SYNC' : 'OFFLINE'}
            </button>
          </div>
          {store.releasableBlobs.totalBytes > 0 ? (
            <button
              type="button"
              className="v2-btn v2-btn--ghost"
              onClick={() => void store.releaseSyncedBlobs()}
            >
              LIBERAR {formatStorageBytes(store.releasableBlobs.totalBytes)}
            </button>
          ) : null}
        </div>
      </aside>

      {/* CENTER STAGE */}
      <main className="v2-studio-stage">
        {/* STAGE 1: INICIO (Atlas Map + Take Workbench) */}
        {store.view === 'home' ? (
          <>
            <section className="v2-panel">
              <div className="v2-bar">
                <div className="v2-bar" style={{ gap: '0.5rem' }}>
                  <span className="v2-mono-label">ATLAS CARTOGRÁFICO</span>
                  {store.sessions.length > 0 ? (
                    <select
                      className="v2-input"
                      style={{ width: 'auto', paddingBlock: '0.28rem' }}
                      value={mapSession?.id ?? ''}
                      onChange={(e) => store.setSelectedSessionId(e.target.value)}
                      aria-label="Salida visible en el mapa"
                    >
                      {store.sessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.points.length} pts)
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>

                <div className="v2-bar">
                  <span className="v2-mono-dim">
                    {store.detectedPlace?.placeName || 'Vigo'} · {store.weather?.summary || '—'}
                  </span>
                  <button
                    type="button"
                    className="v2-btn"
                    disabled={!mapSession}
                    onClick={() => h6FileRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" /> IMPORTAR H6
                  </button>
                </div>
              </div>

              {mapPoints.length > 0 ? (
                <SessionMap
                  points={mapPoints}
                  selectedPointId={store.selectedPoint?.id ?? null}
                  onSelectPoint={(id) => store.setSelectedPointId(id)}
                />
              ) : (
                <FieldActivityMap
                  clusters={clusters}
                  currentLocation={
                    store.currentGps
                      ? { lat: store.currentGps.lat, lon: store.currentGps.lon, label: 'GPS' }
                      : null
                  }
                />
              )}
            </section>

            <SoundscapeFilterToolbar
              value={filters}
              onChange={setFilters}
              acousticTags={acousticTags}
              resultCount={visibleTakes.length}
              totalCount={store.soundscapeTakes.length}
            />

            <SoundscapeDataTable
              takes={visibleTakes}
              selectedIds={selectedTakeIds}
              onSelectionChange={setSelectedTakeIds}
              onInspect={(take) => store.setInspectedTake(take)}
              onSyncSelected={(ids) => {
                const sessionIds = new Set(
                  ids
                    .map((id) => store.soundscapeTakes.find((t) => t.id === id)?.sessionId)
                    .filter((v): v is string => Boolean(v)),
                );
                setSelectedTakeIds([]);
                for (const sid of sessionIds) void store.syncSessionRemote(sid);
              }}
            />

            <UnlinkedZoomTray
              takes={store.unlinkedZoomTakes}
              sessions={store.sessions.map((s) => ({ id: s.id, name: s.name }))}
              currentGps={store.currentGps}
              onImport={mapSession ? () => h6FileRef.current?.click() : undefined}
              onOpenInspector={(t) => store.setInspectedTake(t)}
              onLinkToSession={store.linkOrphanTakeToSession}
              onAssociateCoordinates={store.associateOrphanTakeCoords}
            />
          </>
        ) : null}

        {/* STAGE 2: SALIDAS */}
        {store.view === 'session' ? (
          <>
            <section className="v2-panel">
              <span className="v2-mono-label">NUEVA SALIDA</span>
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr auto', gap: '0.5rem' }}>
                <input
                  className="v2-input"
                  placeholder="Código / Nombre"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
                <input
                  className="v2-input"
                  placeholder={store.detectedPlace?.placeName || 'Zona / Región'}
                  value={newRegion}
                  onChange={(e) => setNewRegion(e.target.value)}
                />
                <input
                  className="v2-input"
                  placeholder="Equipo (Zoom H6 · XY)"
                  value={newPreset}
                  onChange={(e) => setNewPreset(e.target.value)}
                />
                <button
                  type="button"
                  className="v2-btn v2-btn--primary"
                  onClick={() =>
                    void store.startSession({
                      name: newName,
                      region: newRegion,
                      equipmentPreset: newPreset,
                    })
                  }
                >
                  <Disc className="h-4 w-4" aria-hidden="true" /> INICIAR
                </button>
              </div>
            </section>

            <section className="v2-panel">
              <span className="v2-mono-label">REGISTRO DE SALIDAS ({store.sessions.length})</span>
              {store.sessions.length === 0 ? (
                <p className="v2-mono-dim">0 SALIDAS</p>
              ) : (
                <ul className="v2-log-list">
                  {store.sessions.map((s) => (
                    <li key={s.id}>
                      <div
                        className={`v2-log-row ${store.selectedSession?.id === s.id ? 'is-selected' : ''}`}
                      >
                        <span
                          className={`v2-led ${
                            s.status === 'active'
                              ? 'is-rec'
                              : s.cloudSyncStatus === 'synced'
                                ? 'is-ok'
                                : 'is-warn'
                          }`}
                        />
                        <div
                          style={{ minWidth: 0, cursor: 'pointer' }}
                          onClick={() => store.setSelectedSessionId(s.id)}
                        >
                          <div className="v2-log-row__title">
                            {s.name} {s.region ? `· ${s.region}` : ''}
                          </div>
                          <div className="v2-mono-dim">
                            {formatShortDate(s.startedAt)} · {s.equipmentPreset} · {s.points.length}{' '}
                            PTS · {s.audioTakes.length} H6
                          </div>
                        </div>

                        <div className="v2-bar">
                          {s.status === 'closed' ? (
                            <button
                              type="button"
                              className="v2-btn v2-btn--ghost"
                              onClick={() => void store.reopenSession(s.id)}
                            >
                              REABRIR
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="v2-btn"
                            onClick={() => {
                              store.setSelectedSessionId(s.id);
                              store.setView('export');
                            }}
                          >
                            ARCHIVO
                          </button>
                          <button
                            type="button"
                            className="v2-icon-btn"
                            onClick={() => void store.removeSession(s.id)}
                            aria-label={`Eliminar ${s.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}

        {/* STAGE 3: CAPTURA */}
        {store.view === 'point' ? (
          <>
            <LiveLevelMeter
              nextTakeLabel={store.zoomRefDraft || store.nextZoomRef}
              onRecordingComplete={(rec) => store.logFieldPoint(rec)}
              onError={(msg) => store.notify(msg, 'err')}
            />

            <section className="v2-panel">
              <div className="v2-bar">
                <span className="v2-mono-label">REGISTRO DE PUNTO</span>
                <div className="v2-bar">
                  <label className="v2-btn" style={{ cursor: 'pointer' }}>
                    <span>+ FOTOS ({store.stagedPhotos.length})</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        store.stagePhotoFiles(e.target.files);
                        e.currentTarget.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="v2-btn"
                    onClick={() => void store.runAmbientAiListen()}
                    disabled={store.listenState === 'listening'}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{store.listenState === 'listening' ? 'ANALIZANDO…' : 'IA 15s'}</span>
                  </button>
                  <button
                    type="button"
                    className="v2-btn v2-btn--primary"
                    onClick={() => void store.logFieldPoint()}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" /> MARCAR H6 ({store.zoomRefDraft || store.nextZoomRef})
                  </button>
                </div>
              </div>

              <div className="v2-tag-grid">
                {DESKTOP_TAGS.map((tag) => {
                  const selected = store.selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      className={`v2-tag-key ${selected ? 'is-selected' : ''}`}
                      onClick={() => store.toggleTag(tag)}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 160px 1.4fr', gap: '0.5rem' }}>
                <input
                  className="v2-input"
                  placeholder={store.detectedPlace?.placeName || 'Nombre del lugar'}
                  value={store.placeDraft}
                  onChange={(e) => store.setPlaceDraft(e.target.value)}
                />
                <input
                  className="v2-input"
                  placeholder={store.nextZoomRef}
                  value={store.zoomRefDraft}
                  onChange={(e) => store.setZoomRefDraft(e.target.value)}
                />
                <input
                  className="v2-input"
                  placeholder="Nota técnica"
                  value={store.notesDraft}
                  onChange={(e) => store.setNotesDraft(e.target.value)}
                />
              </div>
            </section>
          </>
        ) : null}

        {/* STAGE 4: ARCHIVO */}
        {store.view === 'export' ? (
          !store.selectedSession ? (
            <section className="v2-panel">
              <span className="v2-mono-dim">0 SALIDAS DISPONIBLES</span>
            </section>
          ) : (
            <>
              <section className="v2-panel">
                <div className="v2-bar">
                  <div className="v2-bar">
                    <select
                      className="v2-input"
                      style={{ width: 'auto' }}
                      value={store.selectedSession.id}
                      onChange={(e) => store.setSelectedSessionId(e.target.value)}
                    >
                      {store.sessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      className="v2-btn"
                      onClick={() => h6FileRef.current?.click()}
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" /> ARCHIVOS H6
                    </button>

                    <button
                      type="button"
                      className="v2-btn"
                      onClick={() => h6FolderRef.current?.click()}
                      title="Seleccionar FOLDER01 o carpeta completa de la SD"
                    >
                      <FolderUp className="h-3.5 w-3.5" aria-hidden="true" /> CARPETA H6
                    </button>

                    <button
                      type="button"
                      className="v2-btn"
                      onClick={() => h6DistributeRef.current?.click()}
                      title="Reparte automáticamente una carpeta mezclada entre todas tus salidas según su fecha y hora"
                    >
                      <Layers className="h-3.5 w-3.5" aria-hidden="true" /> REPARTIR POR FECHA
                    </button>

                    <div className="v2-bar" style={{ gap: '0.25rem' }}>
                      <input
                        className="v2-input"
                        style={{ width: '74px', paddingBlock: '0.35rem' }}
                        value={clockOffsetMin}
                        onChange={(e) => setClockOffsetMin(e.target.value)}
                        title="Desfase reloj H6 (minutos)"
                        aria-label="Desfase de reloj en minutos"
                      />
                      <button
                        type="button"
                        className="v2-btn v2-btn--ghost"
                        onClick={() =>
                          void store.realignSessionZoomClock(
                            store.selectedSession!.id,
                            Number(clockOffsetMin) !== 0 ? Number(clockOffsetMin) : undefined,
                          )
                        }
                      >
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" /> ALINEAR H6
                      </button>
                    </div>
                  </div>

                  <div className="v2-bar">
                    <button
                      type="button"
                      className="v2-btn v2-btn--primary"
                      onClick={() => void store.exportZip(store.selectedSession!)}
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> ZIP (UCS)
                    </button>
                    <button
                      type="button"
                      className="v2-btn"
                      onClick={() => store.exportGeoJson(store.selectedSession!)}
                    >
                      GeoJSON
                    </button>
                    <button
                      type="button"
                      className="v2-btn"
                      onClick={() => store.exportGpx(store.selectedSession!)}
                    >
                      GPX
                    </button>
                    <button
                      type="button"
                      className="v2-btn"
                      onClick={() => void store.syncSessionRemote(store.selectedSession!.id)}
                    >
                      <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" /> SYNC
                    </button>
                  </div>
                </div>
              </section>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <section className="v2-panel">
                  <span className="v2-mono-label">
                    PUNTOS ({store.selectedSession.points.length})
                  </span>
                  <ul className="v2-log-list">
                    {store.selectedSession.points.map((pt, idx) => (
                      <li key={pt.id}>
                        <button
                          type="button"
                          className={`v2-log-row ${store.selectedPoint?.id === pt.id ? 'is-selected' : ''}`}
                          onClick={() => store.setSelectedPointId(pt.id)}
                        >
                          <span className="v2-mono-label" style={{ color: 'var(--accent)' }}>
                            #{String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="v2-log-row__title">{pt.placeName}</span>
                          <span className="v2-mono-dim">{pt.zoomTakeReference}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="v2-panel">
                  <div className="v2-bar">
                    <span className="v2-mono-label">
                      TOMAS H6 / SLATES ({store.selectedSession.audioTakes.length})
                    </span>
                    {store.selectedSession.audioTakes.some((t) => !t.inputSetup.includes('iPhone')) ? (
                      <button
                        type="button"
                        className="v2-btn v2-btn--danger"
                        style={{ padding: '0.24rem 0.5rem', minBlockSize: '26px', fontSize: '0.68rem' }}
                        onClick={() => void store.clearSessionZoomTakes(store.selectedSession!.id)}
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" /> VACIAR H6
                      </button>
                    ) : null}
                  </div>
                  <ul className="v2-log-list">
                    {store.selectedSession.audioTakes.map((take) => (
                      <li key={take.id}>
                        <div
                          className={`v2-log-row ${store.inspectedTake?.id === take.id ? 'is-selected' : ''}`}
                          style={{ gridTemplateColumns: 'auto minmax(0, 1fr) auto auto' }}
                        >
                          <span className={`v2-led ${take.associatedPointId ? 'is-ok' : 'is-warn'}`} />
                          <button
                            type="button"
                            style={{ all: 'unset', cursor: 'pointer', minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}
                            onClick={() => store.setInspectedTake(take)}
                          >
                            <span className="v2-log-row__title">{take.fileName}</span>
                            <span className="v2-pill" style={{ padding: '0.18rem 0.4rem' }}>
                              {formatTakeMicBadge(take)}
                            </span>
                            <span className="v2-mono-dim">
                              {take.durationSeconds ? `${take.durationSeconds}s` : 'WAV'}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="v2-icon-btn"
                            style={{ width: '24px', height: '24px', minBlockSize: '24px' }}
                            onClick={() => void store.removeAudioTake(store.selectedSession!.id, take.id)}
                            aria-label={`Eliminar ${take.fileName}`}
                            title={`Eliminar ${take.fileName}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </>
          )
        ) : null}
      </main>

      {/* RIGHT INSPECTOR: Always-On Hardware Take & Point Readout */}
      <aside className="v2-studio-inspector" aria-label="Inspector técnico">
        <div className="v2-brand">
          <span className="v2-mono-label">INSPECTOR TÉCNICO</span>
          <span className="v2-mono-dim">DSP / BWF</span>
        </div>

        {store.inspectedTake ? (
          <>
            <AcousticInspectorPlayer
              selectedTake={store.inspectedTake}
              classification={
                'fileName' in store.inspectedTake
                  ? (mapSession?.points.find(
                      (p) => p.id === (store.inspectedTake as SessionAudioTake).associatedPointId,
                    )?.soundscapeClassification ?? null)
                  : store.inspectedTake.acoustics.classification
              }
              isAnalyzing={store.busyAction === `yamnet-${store.inspectedTake.id}`}
              onAnalyzeWithYamNet={store.analyzeTakeWithYamNet}
              onRemoveClassificationTag={store.removeClassificationTag}
            />
            {'fileName' in store.inspectedTake && mapSession ? (
              <AudacitySoundlyPanel
                session={mapSession}
                take={store.inspectedTake}
                linkedPoint={
                  mapSession.points.find(
                    (p) => p.id === (store.inspectedTake as SessionAudioTake).associatedPointId,
                  ) ?? null
                }
                isBusy={
                  store.busyAction === `replace-${store.inspectedTake.id}` ||
                  store.busyAction === `soundly-${store.inspectedTake.id}`
                }
                onExportAudacity={store.downloadForAudacity}
                onReplaceWav={store.replaceAudioTakeBlob}
                onUpdateMetadata={store.updateAudioTakeMetadata}
                onExportSoundly={store.downloadForSoundly}
              />
            ) : null}
          </>
        ) : (
          <div className="v2-panel" style={{ background: 'var(--bg-well)' }}>
            <span className="v2-mono-dim">SELECCIONA UNA TOMA PARA ABRIR ONDA / ESPECTROGRAMA</span>
          </div>
        )}

        {store.selectedPoint && mapSession ? (
          <section className="v2-panel" style={{ background: 'var(--bg-well)' }}>
            <div className="v2-bar">
              <span className="v2-mono-label">PUNTO</span>
              <span className="v2-mono-dim">{store.selectedPoint.zoomTakeReference}</span>
            </div>
            <div style={{ fontWeight: 700 }}>{store.selectedPoint.placeName}</div>
            <div className="v2-mono-dim">
              {store.selectedPoint.gps.lat.toFixed(5)}, {store.selectedPoint.gps.lon.toFixed(5)}
            </div>
            <div className="v2-mono-dim">
              {formatShortDate(store.selectedPoint.createdAt, 'dd MMM HH:mm:ss')} ·{' '}
              {store.selectedPoint.observedWeather || store.selectedPoint.automaticWeather?.summary || '—'}
            </div>
            {store.selectedPoint.tags.length > 0 ? (
              <div className="v2-tag-grid">
                {store.selectedPoint.tags.map((t) => (
                  <span key={t} className="v2-pill">
                    {t}
                  </span>
                ))}
              </div>
            ) : null}
            {store.selectedPoint.notes ? (
              <p className="module-copy">{store.selectedPoint.notes}</p>
            ) : null}
            {store.selectedPoint.photos.length > 0 ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem' }}>
                {store.selectedPoint.photos.map((ph) => (
                  <PointPhotoThumb key={ph.id} photo={ph} />
                ))}
              </div>
            ) : null}
            <div className="v2-bar">
              <button
                type="button"
                className="v2-btn v2-btn--ghost"
                onClick={() => store.exportPointCsv(mapSession, store.selectedPoint!)}
              >
                CSV
              </button>
              <button
                type="button"
                className="v2-btn v2-btn--ghost"
                onClick={() => store.exportPointKml(mapSession, store.selectedPoint!)}
              >
                KML
              </button>
            </div>
          </section>
        ) : null}
      </aside>
    </div>
  );
}
