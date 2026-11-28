import { useState } from 'react';
import type { SessionAudioTake } from '../types/fieldSessions';
import { CoordinatePickerMap } from './CoordinatePickerMap';

export interface UnlinkedZoomTake extends SessionAudioTake {
  /**
   * The tray deliberately accepts the catalog relationship separately from
   * the embedded take model. Older IndexedDB rows do not have this field.
   */
  sessionId: string | null;
}

export interface UnlinkedZoomSessionOption {
  id: string;
  name: string;
}

export interface UnlinkedZoomCoordinates {
  lat: number;
  lon: number;
}

interface UnlinkedZoomTrayProps {
  takes: UnlinkedZoomTake[];
  sessions: UnlinkedZoomSessionOption[];
  currentGps?: UnlinkedZoomCoordinates | null;
  onImport?: (source?: 'files' | 'folder') => void;
  isImporting?: boolean;
  onOpenInspector?: (take: UnlinkedZoomTake) => void;
  onLinkToSession: (take: UnlinkedZoomTake, sessionId: string) => void | Promise<void>;
  onAssociateCoordinates: (
    take: UnlinkedZoomTake,
    coordinates: UnlinkedZoomCoordinates,
  ) => void | Promise<void>;
}

function formatDuration(seconds: number | null) {
  if (seconds === null) {
    return 'Duración no disponible';
  }

  const minutes = Math.floor(seconds / 60);
  const remainder = Math.round(seconds % 60).toString().padStart(2, '0');
  return `${minutes}:${remainder}`;
}

export function UnlinkedZoomTray({
  takes,
  sessions,
  currentGps = null,
  onImport,
  isImporting = false,
  onOpenInspector,
  onLinkToSession,
  onAssociateCoordinates,
}: UnlinkedZoomTrayProps) {
  const [targetByTake, setTargetByTake] = useState<Record<string, string>>({});
  const [coordinatesByTake, setCoordinatesByTake] = useState<
    Record<string, { lat: string; lon: string }>
  >({});
  const [openMapTakeId, setOpenMapTakeId] = useState<string | null>(null);
  const [busyTakeId, setBusyTakeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (takes.length === 0 && !onImport) {
    return null;
  }

  async function linkTake(take: UnlinkedZoomTake) {
    const sessionId = targetByTake[take.id] ?? sessions[0]?.id;
    if (!sessionId) {
      setError('Crea o selecciona una salida antes de vincular la toma.');
      return;
    }

    setBusyTakeId(take.id);
    setError(null);
    try {
      await onLinkToSession(take, sessionId);
    } catch {
      setError(`No se pudo vincular ${take.fileName}. La toma local se conserva.`);
    } finally {
      setBusyTakeId(null);
    }
  }

  function applyCoordinatesDraft(takeId: string, coords: UnlinkedZoomCoordinates) {
    setCoordinatesByTake((current) => ({
      ...current,
      [takeId]: {
        lat: coords.lat.toFixed(6),
        lon: coords.lon.toFixed(6),
      },
    }));
    setError(null);
  }

  function fillFromCurrentGps(takeId: string) {
    if (currentGps) {
      applyCoordinatesDraft(takeId, currentGps);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('La geolocalización no está disponible en este navegador.');
      return;
    }

    setBusyTakeId(takeId);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        applyCoordinatesDraft(takeId, {
          lat: position.coords.latitude,
          lon: position.coords.longitude,
        });
        setBusyTakeId(null);
      },
      () => {
        setError('No se pudo leer la posición GPS actual. Puedes elegirla en el mapa.');
        setBusyTakeId(null);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  async function associateCoordinates(take: UnlinkedZoomTake) {
    const draft = coordinatesByTake[take.id];
    const lat = Number(draft?.lat);
    const lon = Number(draft?.lon);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      setError('Introduce una latitud entre -90 y 90 y una longitud entre -180 y 180.');
      return;
    }

    setBusyTakeId(take.id);
    setError(null);
    try {
      await onAssociateCoordinates(take, { lat, lon });
    } catch {
      setError(`No se pudieron asociar coordenadas a ${take.fileName}.`);
    } finally {
      setBusyTakeId(null);
    }
  }

  return (
    <section className="unlinked-zoom-tray" aria-labelledby="unlinked-zoom-tray-title">
      <div className="panel-heading unlinked-zoom-tray__header">
        <div>
          <p className="eyebrow">Revisión pendiente</p>
          <h3 id="unlinked-zoom-tray-title" className="display-heading text-2xl">
            Tomas H6 sin salida
          </h3>
          <p className="module-copy text-sm">
            Estas tomas siguen en IndexedDB hasta que las vincules o les asignes una posición.
          </p>
        </div>
        {onImport ? (
          <div className="unlinked-zoom-tray__import-actions">
            <button
              type="button"
              className="ui-button ui-button-secondary unlinked-zoom-tray__import"
              onClick={() => onImport('files')}
              disabled={isImporting}
              aria-busy={isImporting}
              aria-label="Importar Zoom H6"
            >
              {isImporting ? 'Importando…' : 'Importar Zoom H6'}
            </button>
            <button
              type="button"
              className="ui-button ui-button-secondary unlinked-zoom-tray__import"
              onClick={() => onImport('folder')}
              disabled={isImporting}
              aria-busy={isImporting}
              aria-label="Importar carpeta Zoom H6"
            >
              Carpeta ZOOMxxxx
            </button>
          </div>
        ) : null}
      </div>

      {error ? <p role="alert" className="module-copy text-sm">{error}</p> : null}
      <div className="archive-audio-list" aria-live="polite">
        {takes.map((take) => {
          const coordinates = coordinatesByTake[take.id] ?? { lat: '', lon: '' };
          const isBusy = busyTakeId === take.id;
          return (
            <article key={take.id} className="library-entry-card unlinked-zoom-tray__item">
              <div className="library-entry-card__copy">
                <span className="library-entry-card__eyebrow">Zoom H6 · Pendiente</span>
                <strong className="library-entry-card__title">{take.fileName}</strong>
                <span className="library-entry-card__meta">
                  {formatDuration(take.durationSeconds)} · {take.mimeType || 'audio/wav'}
                </span>
              </div>
              <div className="unlinked-zoom-tray__actions">
                {onOpenInspector ? (
                  <button
                    type="button"
                    className="ui-button ui-button-secondary"
                    onClick={() => onOpenInspector(take)}
                    disabled={isBusy}
                  >
                    Abrir inspector
                  </button>
                ) : null}
                <label>
                  <span className="sr-only">Salida destino para {take.fileName}</span>
                  <select
                    value={targetByTake[take.id] ?? sessions[0]?.id ?? ''}
                    onChange={(event) =>
                      setTargetByTake((current) => ({ ...current, [take.id]: event.target.value }))
                    }
                    disabled={isBusy || sessions.length === 0}
                  >
                    {sessions.length === 0 ? <option value="">Sin salidas disponibles</option> : null}
                    {sessions.map((session) => (
                      <option key={session.id} value={session.id}>{session.name}</option>
                    ))}
                  </select>
                </label>
                <button type="button" className="ui-button ui-button-secondary" onClick={() => void linkTake(take)} disabled={isBusy}>
                  Vincular a salida
                </button>
                <div className="unlinked-zoom-tray__coordinates">
                  <label>
                    <span className="sr-only">Latitud de {take.fileName}</span>
                    <input
                      inputMode="decimal"
                      aria-label={`Latitud de ${take.fileName}`}
                      placeholder="Latitud"
                      value={coordinates.lat}
                      onChange={(event) =>
                        setCoordinatesByTake((current) => ({
                          ...current,
                          [take.id]: { ...coordinates, lat: event.target.value },
                        }))
                      }
                      disabled={isBusy}
                    />
                  </label>
                  <label>
                    <span className="sr-only">Longitud de {take.fileName}</span>
                    <input
                      inputMode="decimal"
                      aria-label={`Longitud de ${take.fileName}`}
                      placeholder="Longitud"
                      value={coordinates.lon}
                      onChange={(event) =>
                        setCoordinatesByTake((current) => ({
                          ...current,
                          [take.id]: { ...coordinates, lon: event.target.value },
                        }))
                      }
                      disabled={isBusy}
                    />
                  </label>
                  <button
                    type="button"
                    className="ui-button ui-button-ghost"
                    onClick={() => fillFromCurrentGps(take.id)}
                    disabled={isBusy}
                  >
                    Usar GPS
                  </button>
                  <button
                    type="button"
                    className="ui-button ui-button-ghost"
                    aria-expanded={openMapTakeId === take.id}
                    onClick={() => setOpenMapTakeId((current) => (current === take.id ? null : take.id))}
                    disabled={isBusy}
                  >
                    {openMapTakeId === take.id ? 'Ocultar mapa' : 'Elegir en mapa'}
                  </button>
                  <button type="button" className="ui-button ui-button-secondary" onClick={() => void associateCoordinates(take)} disabled={isBusy}>
                    Asociar coordenadas
                  </button>
                </div>
                {openMapTakeId === take.id ? (
                  <CoordinatePickerMap
                    lat={coordinates.lat !== '' && Number.isFinite(Number(coordinates.lat)) ? Number(coordinates.lat) : currentGps?.lat ?? null}
                    lon={coordinates.lon !== '' && Number.isFinite(Number(coordinates.lon)) ? Number(coordinates.lon) : currentGps?.lon ?? null}
                    onPick={(picked) => applyCoordinatesDraft(take.id, picked)}
                  />
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
