import { Camera, CloudRain, LocateFixed, MapPin, Mic, Sparkles, Sun } from 'lucide-react';
import type React from 'react';

import { FieldStatusBar, type FieldStatusBarProps } from './FieldStatusBar';

export type QuickCapturePanelProps = FieldStatusBarProps & {
  heading: string;
  regionLabel: string;
  startedLabel: string;
  gpsAccuracyLabel: string;
  gpsDetail: string;
  placeLabel: string;
  placeDetail: string;
  climateLabel: string;
  climateDetail: string;
  saveSupportCopy: string;
  isSaving: boolean;
  soundscapeStatus: 'idle' | 'listening' | 'ready' | 'error';
  onQuickSave: () => void;
  onListen: () => void;
  onPhotos: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onActivateGps: () => void;
  onRefreshPlace: () => void;
  onRefreshWeather: () => void;
  canRefreshPlace: boolean;
  canRefreshWeather: boolean;
  weatherLoading: boolean;
  wakeLockSupported?: boolean;
  keepScreenAwake?: boolean;
  wakeLockActive?: boolean;
  onToggleKeepScreenAwake?: () => void;
  mobile?: boolean;
};

export function QuickCapturePanel({
  heading,
  regionLabel,
  startedLabel,
  gpsAccuracyLabel,
  gpsDetail,
  placeLabel,
  placeDetail,
  climateLabel,
  climateDetail,
  saveSupportCopy,
  isSaving,
  soundscapeStatus,
  onQuickSave,
  onListen,
  onPhotos,
  onActivateGps,
  onRefreshPlace,
  onRefreshWeather,
  canRefreshPlace,
  canRefreshWeather,
  weatherLoading,
  wakeLockSupported = false,
  keepScreenAwake = false,
  wakeLockActive = false,
  onToggleKeepScreenAwake,
  mobile = false,
  ...statusProps
}: QuickCapturePanelProps) {
  return (
    <div className={`quick-capture-panel ${mobile ? 'quick-capture-panel--mobile' : ''}`}>
      <div className="quick-capture-panel__header">
        <p className="eyebrow eyebrow-inverse">Captura rápida</p>
        <h3 className="display-heading text-3xl panel-primary-title">{heading}</h3>
        <p className="module-copy text-sm">{regionLabel} · {startedLabel}</p>
      </div>
      <FieldStatusBar {...statusProps} />
      <ul className="capture-context-facts capture-mobile-facts" aria-label="Lectura inmediata del punto">
        <li className="capture-context-facts__item"><span className="capture-context-facts__label">GPS</span><strong className="capture-context-facts__value">{gpsAccuracyLabel}</strong><span className="capture-context-facts__detail">{gpsDetail}</span></li>
        <li className="capture-context-facts__item"><span className="capture-context-facts__label">Lugar</span><strong className="capture-context-facts__value">{placeLabel}</strong><span className="capture-context-facts__detail">{placeDetail}</span></li>
        <li className="capture-context-facts__item"><span className="capture-context-facts__label">Clima</span><strong className="capture-context-facts__value">{climateLabel}</strong><span className="capture-context-facts__detail">{climateDetail}</span></li>
      </ul>
      <div className="capture-mobile-primary">
        <button type="button" onClick={onQuickSave} className="ui-button ui-button-primary capture-command-actions__primary-button" disabled={isSaving} aria-busy={isSaving}>
          <Mic className="h-4 w-4" aria-hidden="true" /> {isSaving ? 'Guardando…' : 'Guardar registro rápido'}
        </button>
        <p className="module-copy text-sm capture-command-actions__support">{saveSupportCopy}</p>
      </div>
      <div className="capture-mobile-toolgrid" role="group" aria-label="Acciones rápidas del registro">
        <button type="button" onClick={onListen} disabled={soundscapeStatus === 'listening'} aria-busy={soundscapeStatus === 'listening'} className="listen-button capture-quick-tool">
          <Sparkles className="h-5 w-5" aria-hidden="true" /> {soundscapeStatus === 'listening' ? 'Analizando…' : 'Detectar ambiente'}
        </button>
        <label className="ui-button ui-button-secondary ui-button-upload"><Camera className="h-4 w-4" aria-hidden="true" /> Añadir foto<input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={onPhotos} /></label>
        <button type="button" onClick={onActivateGps} className="ui-button ui-button-ghost"><LocateFixed className="h-4 w-4" aria-hidden="true" /> Activar GPS</button>
      </div>
      <div className="capture-mobile-toolbar">
        <button type="button" onClick={onRefreshPlace} disabled={!canRefreshPlace} className="ui-button ui-button-ghost"><MapPin className="h-4 w-4" aria-hidden="true" /> Releer ubicación</button>
        <button type="button" onClick={onRefreshWeather} disabled={!canRefreshWeather || weatherLoading} aria-busy={weatherLoading} className="ui-button ui-button-ghost"><CloudRain className="h-4 w-4" aria-hidden="true" /> Actualizar clima</button>
        {wakeLockSupported && onToggleKeepScreenAwake ? (
          <button
            type="button"
            onClick={onToggleKeepScreenAwake}
            aria-pressed={keepScreenAwake}
            className="ui-button ui-button-ghost"
          >
            <Sun className="h-4 w-4" aria-hidden="true" />{' '}
            {keepScreenAwake ? (wakeLockActive ? 'Pantalla fija' : 'Mantener pantalla') : 'Pantalla auto'}
          </button>
        ) : null}
      </div>
    </div>
  );
}
