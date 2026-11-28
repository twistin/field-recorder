import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  CloudRain,
  LocateFixed,
  MapPin,
  Mic,
  MoonStar,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  SunMedium,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useState, type ChangeEvent } from 'react';

export interface MobileFieldPointSummary {
  id: string;
  index: number;
  timeLabel: string;
  placeName: string;
  photoCount: number;
  zoomRef: string;
  topTag: string | null;
}

export interface MobileFieldCaptureProps {
  hasActiveSession: boolean;
  sessionName: string;
  sessionRegion: string;
  nextPointNumber: number;
  gpsReady: boolean;
  gpsAccuracyLabel: string;
  placeLabel: string;
  climateLabel: string;
  isOnline: boolean;
  isSunMode: boolean;
  onToggleDisplayMode: () => void;
  wakeLockSupported: boolean;
  keepScreenAwake: boolean;
  wakeLockActive: boolean;
  onToggleKeepScreenAwake: () => void;
  // Quick start when no session is active
  onQuickStartSession: () => void;
  onOpenSessionSetup: () => void;
  // Active session capture controls
  isSaving: boolean;
  soundscapeStatus: 'idle' | 'listening' | 'ready' | 'error';
  detectedTagPreview: string | null;
  stagedPhotoCount: number;
  placeDraft: string;
  zoomRefDraft: string;
  notesDraft: string;
  selectedTags: string[];
  onPlaceDraftChange: (value: string) => void;
  onZoomRefDraftChange: (value: string) => void;
  onNotesDraftChange: (value: string) => void;
  onToggleQuickTag: (tag: string) => void;
  onQuickSavePoint: () => void;
  onPhotos: (event: ChangeEvent<HTMLInputElement>) => void;
  onListen: () => void;
  onActivateGps: () => void;
  onRefreshWeather: () => void;
  canRefreshWeather: boolean;
  weatherLoading: boolean;
  recentPoints: MobileFieldPointSummary[];
  onOpenPoint: (pointId: string) => void;
  onCloseSession: () => void;
}

const QUICK_FIELD_TAGS = [
  'Aves',
  'Bosque',
  'Costa',
  'Agua',
  'Viento',
  'Lluvia',
  'Urbano',
  'Tráfico',
  'Silencio',
] as const;

export function MobileFieldCapture({
  hasActiveSession,
  sessionName,
  sessionRegion,
  nextPointNumber,
  gpsReady,
  gpsAccuracyLabel,
  placeLabel,
  climateLabel,
  isOnline,
  isSunMode,
  onToggleDisplayMode,
  wakeLockSupported,
  keepScreenAwake,
  wakeLockActive,
  onToggleKeepScreenAwake,
  onQuickStartSession,
  onOpenSessionSetup,
  isSaving,
  soundscapeStatus,
  detectedTagPreview,
  stagedPhotoCount,
  placeDraft,
  zoomRefDraft,
  notesDraft,
  selectedTags,
  onPlaceDraftChange,
  onZoomRefDraftChange,
  onNotesDraftChange,
  onToggleQuickTag,
  onQuickSavePoint,
  onPhotos,
  onListen,
  onActivateGps,
  onRefreshWeather,
  canRefreshWeather,
  weatherLoading,
  recentPoints,
  onOpenPoint,
  onCloseSession,
}: MobileFieldCaptureProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  function triggerQuickSave() {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(18);
    }
    onQuickSavePoint();
  }

  if (!hasActiveSession) {
    return (
      <section className="iphone-field-deck iphone-field-deck--idle" aria-label="Inicio rápido en campo">
        <header className="iphone-field-hud">
          <div className="iphone-field-hud__title">
            <span className="iphone-field-dot" />
            <strong>Modo Campo</strong>
          </div>
          <div className="iphone-field-hud__pills">
            <span className={`iphone-hud-pill ${gpsReady ? 'is-ok' : ''}`}>
              <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
              {gpsReady ? gpsAccuracyLabel : 'GPS'}
            </span>
            <span className={`iphone-hud-pill ${isOnline ? 'is-ok' : 'is-offline'}`}>
              {isOnline ? <Wifi className="h-3.5 w-3.5" aria-hidden="true" /> : <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />}
              {isOnline ? 'Online' : 'Offline'}
            </span>
            <button
              type="button"
              className="iphone-hud-icon"
              onClick={onToggleDisplayMode}
              aria-label={isSunMode ? 'Activar modo noche' : 'Activar modo sol'}
            >
              {isSunMode ? <MoonStar className="h-4 w-4" /> : <SunMedium className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <div className="iphone-idle-card">
          <p className="iphone-idle-card__eyebrow">LISTO PARA GRABAR</p>
          <h2 className="iphone-idle-card__title">Empieza en 1 toque</h2>
          <p className="iphone-idle-card__sub">
            Abre una salida automática con fecha, GPS y preset Zoom H6.
          </p>

          <button
            type="button"
            className="iphone-primary-trigger"
            onClick={onQuickStartSession}
          >
            <Mic className="h-5 w-5" aria-hidden="true" />
            <span>Empezar salida ahora</span>
          </button>

          <button
            type="button"
            className="iphone-secondary-link"
            onClick={onOpenSessionSetup}
          >
            Configurar nombre, zona o ruta
          </button>
        </div>
      </section>
    );
  }

  const activeDetailsCount =
    selectedTags.length +
    (placeDraft.trim() ? 1 : 0) +
    (zoomRefDraft.trim() ? 1 : 0) +
    (notesDraft.trim() ? 1 : 0);

  return (
    <section className="iphone-field-deck" aria-label="Captura rápida en campo">
      {/* 1. Compact Telemetry HUD */}
      <header className="iphone-field-hud">
        <div className="iphone-field-hud__title">
          <span className="iphone-field-dot is-live" />
          <div>
            <strong>{sessionName}</strong>
            {sessionRegion ? <small>{sessionRegion}</small> : null}
          </div>
        </div>
        <div className="iphone-field-hud__pills">
          <button
            type="button"
            className={`iphone-hud-pill ${gpsReady ? 'is-ok' : ''}`}
            onClick={onActivateGps}
            aria-label="Actualizar GPS"
          >
            <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
            {gpsReady ? gpsAccuracyLabel : 'GPS'}
          </button>
          {wakeLockSupported ? (
            <button
              type="button"
              className={`iphone-hud-icon ${keepScreenAwake && wakeLockActive ? 'is-active' : ''}`}
              onClick={onToggleKeepScreenAwake}
              aria-pressed={keepScreenAwake}
              aria-label={keepScreenAwake ? 'Pantalla fija activada' : 'Activar pantalla fija'}
            >
              <Sun className="h-4 w-4" />
            </button>
          ) : null}
          <button
            type="button"
            className="iphone-hud-icon"
            onClick={onToggleDisplayMode}
            aria-label={isSunMode ? 'Activar modo noche' : 'Activar modo sol'}
          >
            {isSunMode ? <MoonStar className="h-4 w-4" /> : <SunMedium className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* 2. Compact 3-chip live context bar */}
      <div className="iphone-context-strip" role="list" aria-label="Contexto actual">
        <div className="iphone-context-chip" role="listitem">
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{placeDraft.trim() || placeLabel || 'Sin lugar'}</span>
        </div>
        <button
          type="button"
          className="iphone-context-chip"
          onClick={onRefreshWeather}
          disabled={!canRefreshWeather || weatherLoading}
        >
          <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{weatherLoading ? 'Clima…' : climateLabel || 'Sin clima'}</span>
        </button>
        <div className="iphone-context-chip is-mono" role="listitem">
          <span>{zoomRefDraft.trim() || `#${String(nextPointNumber).padStart(2, '0')}`}</span>
        </div>
      </div>

      {/* 3. Giant Thumb Primary CTA */}
      <button
        type="button"
        className="iphone-primary-trigger"
        onClick={triggerQuickSave}
        disabled={isSaving}
        aria-busy={isSaving}
      >
        <Plus className="h-6 w-6" aria-hidden="true" />
        <span>
          {isSaving
            ? 'Guardando punto…'
            : `Registrar punto #${String(nextPointNumber).padStart(2, '0')}`}
        </span>
        {stagedPhotoCount > 0 || selectedTags.length > 0 ? (
          <em className="iphone-primary-trigger__meta">
            {[
              stagedPhotoCount > 0 ? `${stagedPhotoCount} foto${stagedPhotoCount > 1 ? 's' : ''}` : '',
              selectedTags.length > 0 ? `${selectedTags.length} tag${selectedTags.length > 1 ? 's' : ''}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </em>
        ) : null}
      </button>

      {/* 4. 3 Large Tactile Quick-Action Tiles */}
      <div className="iphone-tool-grid" role="group" aria-label="Herramientas rápidas">
        <label className={`iphone-tool-tile ${stagedPhotoCount > 0 ? 'is-active' : ''}`}>
          <Camera className="h-5 w-5" aria-hidden="true" />
          <span>Cámara</span>
          {stagedPhotoCount > 0 ? <b className="iphone-tool-badge">{stagedPhotoCount}</b> : null}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            className="hidden"
            onChange={onPhotos}
          />
        </label>

        <button
          type="button"
          className={`iphone-tool-tile ${soundscapeStatus === 'listening' ? 'is-listening' : detectedTagPreview ? 'is-active' : ''}`}
          onClick={onListen}
          disabled={soundscapeStatus === 'listening'}
          aria-busy={soundscapeStatus === 'listening'}
        >
          <Sparkles className="h-5 w-5" aria-hidden="true" />
          <span>
            {soundscapeStatus === 'listening'
              ? 'Escuchando…'
              : detectedTagPreview || 'Escuchar IA'}
          </span>
        </button>

        <button
          type="button"
          className={`iphone-tool-tile ${detailsOpen || activeDetailsCount > 0 ? 'is-active' : ''}`}
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((current) => !current)}
        >
          <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
          <span>
            Detalles {detailsOpen ? <ChevronUp className="inline h-3.5 w-3.5" /> : <ChevronDown className="inline h-3.5 w-3.5" />}
          </span>
          {activeDetailsCount > 0 ? <b className="iphone-tool-badge">{activeDetailsCount}</b> : null}
        </button>
      </div>

      {/* 5. Collapsible Compact Details & Quick Tags */}
      {detailsOpen ? (
        <div className="iphone-details-sheet">
          <div className="iphone-tag-chips" role="group" aria-label="Etiquetas rápidas">
            {QUICK_FIELD_TAGS.map((tag) => {
              const active = selectedTags.some(
                (entry) => entry.toLocaleLowerCase() === tag.toLocaleLowerCase(),
              );
              return (
                <button
                  key={tag}
                  type="button"
                  className={`iphone-tag-chip ${active ? 'is-selected' : ''}`}
                  aria-pressed={active}
                  onClick={() => onToggleQuickTag(tag)}
                >
                  {active ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                  {tag}
                </button>
              );
            })}
          </div>

          <div className="iphone-details-fields">
            <label>
              <span>Lugar</span>
              <input
                type="text"
                className="field-input"
                value={placeDraft}
                onChange={(event) => onPlaceDraftChange(event.target.value)}
                placeholder={placeLabel || 'Ej. Mirador norte'}
              />
            </label>
            <label>
              <span>Ref. Zoom H6</span>
              <input
                type="text"
                className="field-input"
                value={zoomRefDraft}
                onChange={(event) => onZoomRefDraftChange(event.target.value)}
                placeholder={`ZOOM000${nextPointNumber}`}
              />
            </label>
            <label>
              <span>Nota rápida</span>
              <textarea
                rows={2}
                className="field-input"
                value={notesDraft}
                onChange={(event) => onNotesDraftChange(event.target.value)}
                placeholder="Micro, viento, aves, incidencia…"
              />
            </label>
          </div>
        </div>
      ) : null}

      {/* 6. Compact Live Feed of Today's Points */}
      {recentPoints.length > 0 ? (
        <section className="iphone-point-feed" aria-label="Puntos de esta salida">
          <div className="iphone-point-feed__header">
            <span>Puntos ({recentPoints.length})</span>
            <button type="button" className="iphone-close-session" onClick={onCloseSession}>
              <Square className="h-3 w-3" aria-hidden="true" />
              Cerrar salida
            </button>
          </div>
          <ul className="iphone-point-feed__list">
            {recentPoints.slice(0, 6).map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="iphone-point-row"
                  onClick={() => onOpenPoint(item.id)}
                >
                  <span className="iphone-point-row__num">#{String(item.index).padStart(2, '0')}</span>
                  <div className="iphone-point-row__body">
                    <strong>{item.placeName}</strong>
                    <small>
                      {[
                        item.timeLabel,
                        item.zoomRef || '',
                        item.photoCount > 0 ? `${item.photoCount} foto${item.photoCount > 1 ? 's' : ''}` : '',
                        item.topTag || '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <div className="iphone-empty-feed">
          <span>Pulsa <strong>Registrar punto</strong> para marcar tu primera toma.</span>
          <button type="button" className="iphone-close-session" onClick={onCloseSession}>
            <Square className="h-3 w-3" aria-hidden="true" />
            Cerrar salida
          </button>
        </div>
      )}
    </section>
  );
}
