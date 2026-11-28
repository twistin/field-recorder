import { useMemo, useState } from 'react';

import { Badge, Button, Card } from './ui';
import type { SoundscapeTake, SoundscapeTakeSyncStatus } from '../types/fieldSessions';

type SortKey = 'source' | 'status' | 'duration' | 'weather';
type SortDirection = 'ascending' | 'descending';

export interface SoundscapeDataTableProps {
  takes: readonly SoundscapeTake[];
  selectedIds?: readonly string[];
  onSelectionChange?: (ids: string[]) => void;
  /** Enqueues work in the existing offline sync flow; this component never writes storage. */
  onSyncSelected?: (ids: string[]) => void;
  onInspect?: (take: SoundscapeTake) => void;
  className?: string;
}

const STATUS_LABELS: Record<SoundscapeTakeSyncStatus, string> = {
  'local-only': 'Solo local',
  pending: 'Pendiente',
  syncing: 'Sincronizando',
  synced: 'Sincronizado',
  error: 'Error',
};

function statusVariant(status: SoundscapeTakeSyncStatus): 'default' | 'muted' | 'offline' {
  if (status === 'error') return 'offline';
  if (status === 'synced') return 'default';
  return 'muted';
}

function weatherLabel(take: SoundscapeTake): string {
  return take.weather.automatic?.summary || take.weather.observed || 'Sin datos';
}

function compareTakes(left: SoundscapeTake, right: SoundscapeTake, key: SortKey): number {
  if (key === 'duration') return (left.acoustics.durationSeconds ?? 0) - (right.acoustics.durationSeconds ?? 0);
  if (key === 'source') return left.source.localeCompare(right.source);
  if (key === 'status') return STATUS_LABELS[left.syncStatus].localeCompare(STATUS_LABELS[right.syncStatus]);
  return weatherLabel(left).localeCompare(weatherLabel(right));
}

export function SoundscapeDataTable({
  takes,
  selectedIds = [],
  onSelectionChange,
  onSyncSelected,
  onInspect,
  className,
}: SoundscapeDataTableProps) {
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({
    key: 'source',
    direction: 'ascending',
  });
  const selected = new Set(selectedIds);
  const sortedTakes = useMemo(
    () =>
      [...takes].sort((left, right) => {
        const result = compareTakes(left, right, sort.key);
        return sort.direction === 'ascending' ? result : -result;
      }),
    [takes, sort],
  );
  const allVisibleSelected = sortedTakes.length > 0 && sortedTakes.every((take) => selected.has(take.id));
  const syncableSelected = selectedIds.filter((id) => takes.some((take) => take.id === id));

  function setSortKey(key: SortKey) {
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === 'ascending' ? 'descending' : 'ascending' }
        : { key, direction: 'ascending' },
    );
  }

  function updateSelection(ids: string[]) {
    onSelectionChange?.(ids);
  }

  function toggleAll() {
    const next = allVisibleSelected
      ? selectedIds.filter((id) => !sortedTakes.some((take) => take.id === id))
      : [...new Set([...selectedIds, ...sortedTakes.map((take) => take.id)])];
    updateSelection(next);
  }

  function toggleRow(id: string) {
    updateSelection(selected.has(id) ? selectedIds.filter((selectedId) => selectedId !== id) : [...selectedIds, id]);
  }

  function sortButton(label: string, key: SortKey) {
    const active = sort.key === key;
    return (
      <button
        type="button"
        className="soundscape-data-table__sort"
        onClick={() => setSortKey(key)}
        aria-label={`Ordenar por ${label}`}
      >
        {label}
        <span aria-hidden="true">{active ? (sort.direction === 'ascending' ? ' ↑' : ' ↓') : ' ↕'}</span>
      </button>
    );
  }

  return (
    <Card
      as="section"
      aria-labelledby="soundscape-table-title"
      className={`soundscape-data-table${className ? ` ${className}` : ''}`}
    >
      <div className="soundscape-data-table__header">
        <div>
          <p className="eyebrow">Registro local</p>
          <h2 id="soundscape-table-title" className="soundscape-data-table__title">
            Tomas de paisaje sonoro
          </h2>
        </div>
        {onSyncSelected ? (
          <Button
            type="button"
            variant="primary"
            className="soundscape-data-table__sync-button"
            disabled={syncableSelected.length === 0}
            onClick={() => onSyncSelected(syncableSelected)}
          >
            Sincronizar selección ({syncableSelected.length})
          </Button>
        ) : null}
      </div>
      <div className="soundscape-data-table__scroll">
        <table>
          <caption className="sr-only">Tomas de paisaje sonoro y su estado de sincronización</caption>
          <thead>
            <tr>
              <th scope="col" className="soundscape-data-table__select-cell">
                <input
                  type="checkbox"
                  aria-label="Seleccionar todas las tomas visibles"
                  checked={allVisibleSelected}
                  onChange={toggleAll}
                />
              </th>
              <th scope="col" aria-sort={sort.key === 'source' ? sort.direction : 'none'}>{sortButton('Origen', 'source')}</th>
              <th scope="col" aria-sort={sort.key === 'status' ? sort.direction : 'none'}>{sortButton('Estado', 'status')}</th>
              <th scope="col" aria-sort={sort.key === 'duration' ? sort.direction : 'none'}>{sortButton('Duración', 'duration')}</th>
              <th scope="col">Etiquetas acústicas</th>
              <th scope="col" aria-sort={sort.key === 'weather' ? sort.direction : 'none'}>{sortButton('Clima', 'weather')}</th>
              {onInspect ? <th scope="col">Acción</th> : null}
            </tr>
          </thead>
          <tbody>
            {sortedTakes.map((take) => (
              <tr
                key={take.id}
                data-selected={selected.has(take.id) ? 'true' : 'false'}
                tabIndex={onInspect ? 0 : undefined}
                aria-label={onInspect ? `Inspeccionar toma ${take.id}` : undefined}
                onClick={(event) => {
                  if (!onInspect || (event.target as HTMLElement).closest('input,button,select,a')) return;
                  onInspect(take);
                }}
                onKeyDown={(event) => {
                  if (!onInspect || (event.key !== 'Enter' && event.key !== ' ')) return;
                  if ((event.target as HTMLElement).closest('input,button,select,a')) return;
                  event.preventDefault();
                  onInspect(take);
                }}
              >
                <td className="soundscape-data-table__select-cell">
                  <input
                    type="checkbox"
                    aria-label={`Seleccionar toma ${take.id}`}
                    checked={selected.has(take.id)}
                    onChange={() => toggleRow(take.id)}
                  />
                </td>
                <th scope="row">{take.source === 'zoom-h6' ? 'Zoom H6' : 'App'}</th>
                <td><Badge variant={statusVariant(take.syncStatus)}>{STATUS_LABELS[take.syncStatus]}</Badge></td>
                <td>{take.acoustics.durationSeconds == null ? '—' : `${Math.round(take.acoustics.durationSeconds)} s`}</td>
                <td>
                  {take.acoustics.classification?.tags.length
                    ? take.acoustics.classification.tags.join(', ')
                    : 'Sin clasificación'}
                  {take.acoustics.classification ? (
                    <span className="soundscape-data-table__engine"> · {take.acoustics.classification.engine}</span>
                  ) : null}
                </td>
                <td>{weatherLabel(take)}</td>
                {onInspect ? (
                  <td>
                    <button
                      type="button"
                      className="ui-button ui-button-secondary"
                      onClick={() => onInspect(take)}
                      aria-label={`Inspeccionar toma ${take.id}`}
                    >
                      Inspeccionar
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
        {sortedTakes.length === 0 ? <p className="soundscape-data-table__empty">No hay tomas que coincidan.</p> : null}
      </div>
    </Card>
  );
}
