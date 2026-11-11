import { AlertCircle, CheckCircle2, Cloud, LocateFixed, Mic, RefreshCw, WifiOff } from 'lucide-react';

import { Badge } from './ui';

type GpsState = 'active' | 'imprecise' | 'unavailable';
type SyncState = 'pending' | 'synced' | 'error' | 'local-only' | 'syncing';

export type FieldStatusBarProps = {
  gpsState: GpsState;
  gpsLabel: string;
  isRecording: boolean;
  cloudSyncStatus: SyncState;
  catalogSyncStatus: SyncState;
  isOnline: boolean;
  onRetrySync?: () => void;
  isRetrying?: boolean;
};

const syncLabels: Record<SyncState, string> = {
  pending: 'Pendiente',
  synced: 'Sincronizado',
  error: 'Error de sync',
  syncing: 'Sincronizando',
  'local-only': 'Solo local',
};

/**
 * Operational status rail for field work. It intentionally keeps status text
 * visible (rather than relying on colour) for bright light and gloves.
 */
export function FieldStatusBar({
  gpsState,
  gpsLabel,
  isRecording,
  cloudSyncStatus,
  catalogSyncStatus,
  isOnline,
  onRetrySync,
  isRetrying = false,
}: FieldStatusBarProps) {
  const hasSyncError = cloudSyncStatus === 'error' || catalogSyncStatus === 'error';
  const gpsText = gpsState === 'active' ? 'GPS activo' : gpsState === 'imprecise' ? 'GPS impreciso' : 'GPS no disponible';

  return (
    <div className="field-status-bar" role="status" aria-live="polite">
      <div className="field-status-bar__items">
        <Badge
          variant={gpsState === 'unavailable' ? 'offline' : 'default'}
          icon={<LocateFixed className="h-4 w-4" aria-hidden="true" />}
        >
          {gpsText} · {gpsLabel}
        </Badge>
        <Badge
          variant={isRecording ? 'default' : 'muted'}
          icon={<Mic className="h-4 w-4" aria-hidden="true" />}
        >
          {isRecording ? 'Grabando' : 'Sin grabación'}
        </Badge>
        <Badge
          variant={hasSyncError ? 'offline' : cloudSyncStatus === 'synced' && catalogSyncStatus === 'synced' ? 'default' : 'muted'}
          icon={hasSyncError ? <AlertCircle className="h-4 w-4" aria-hidden="true" /> : <Cloud className="h-4 w-4" aria-hidden="true" />}
        >
          Sync: {syncLabels[cloudSyncStatus]} · Catálogo: {syncLabels[catalogSyncStatus]}
        </Badge>
        {!isOnline ? (
          <Badge variant="offline" icon={<WifiOff className="h-4 w-4" aria-hidden="true" />}>
            Offline
          </Badge>
        ) : null}
      </div>
      {hasSyncError && onRetrySync ? (
        <button
          type="button"
          className="ui-button ui-button-secondary field-status-bar__retry"
          onClick={onRetrySync}
          disabled={isRetrying || !isOnline}
          aria-busy={isRetrying}
        >
          {isRetrying ? <RefreshCw className="h-4 w-4 busy-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          {isRetrying ? 'Reintentando…' : 'Reintentar sync'}
        </button>
      ) : null}
    </div>
  );
}
