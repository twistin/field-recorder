import { useMemo } from 'react';

import { Badge, Button, Card } from './ui';
import type { SoundscapeTake, SoundscapeTakeSyncStatus } from '../types/fieldSessions';

export type SoundscapeSyncFilter = 'all' | SoundscapeTakeSyncStatus;

export interface SoundscapeFilterState {
  syncStatus: SoundscapeSyncFilter;
  acousticTags: string[];
  weatherConditions: string[];
  searchQuery: string;
}

export interface SoundscapeFilterToolbarProps {
  value: SoundscapeFilterState;
  onChange: (value: SoundscapeFilterState) => void;
  acousticTags?: readonly string[];
  weatherConditions?: readonly string[];
  resultCount?: number;
  totalCount?: number;
  className?: string;
}

/** Shared predicate for the screen-level query; does not load or mutate storage. */
export function filterSoundscapeTakes(
  takes: readonly SoundscapeTake[],
  filters: SoundscapeFilterState,
): SoundscapeTake[] {
  const normalize = (value: string) => value.trim().toLocaleLowerCase();
  return takes.filter((take) => {
    const searchQuery = filters.searchQuery.trim().toLocaleLowerCase();
    if (searchQuery) {
      const searchableText = [
        take.id,
        take.source === 'zoom-h6' ? 'zoom h6' : 'app',
        ...(take.acoustics.classification?.tags ?? []),
        take.weather.observed,
        take.weather.automatic?.summary ?? '',
        take.weather.automatic?.details ?? '',
      ]
        .join(' ')
        .toLocaleLowerCase();
      if (!searchableText.includes(searchQuery)) return false;
    }

    if (filters.syncStatus !== 'all' && take.syncStatus !== filters.syncStatus) return false;

    if (filters.acousticTags.length > 0) {
      const tags = take.acoustics.classification?.tags.map(normalize) ?? [];
      if (!filters.acousticTags.every((tag) => tags.includes(normalize(tag)))) return false;
    }

    if (filters.weatherConditions.length > 0) {
      const weather = normalize(
        `${take.weather.observed} ${take.weather.automatic?.summary ?? ''} ${take.weather.automatic?.details ?? ''}`,
      );
      if (!filters.weatherConditions.every((condition) => weather.includes(normalize(condition)))) return false;
    }

    return true;
  });
}

const SYNC_FILTERS: Array<{ value: SoundscapeSyncFilter; label: string }> = [
  { value: 'all', label: 'Todos' },
  { value: 'local-only', label: 'Solo local' },
  { value: 'pending', label: 'Pendiente' },
  { value: 'syncing', label: 'Sincronizando' },
  { value: 'synced', label: 'Sincronizado' },
  { value: 'error', label: 'Con error' },
];

function toggleValue(values: string[], nextValue: string): string[] {
  return values.includes(nextValue) ? values.filter((value) => value !== nextValue) : [...values, nextValue];
}

/**
 * Pure filter controls. It intentionally only emits filter state: loading,
 * persistence and the offline queue remain owned by the screen that has them.
 */
export function SoundscapeFilterToolbar({
  value,
  onChange,
  acousticTags = [],
  weatherConditions = [],
  resultCount,
  totalCount,
  className,
}: SoundscapeFilterToolbarProps) {
  const activeFilterCount = useMemo(
    () =>
      (value.syncStatus === 'all' ? 0 : 1) +
      value.acousticTags.length +
      value.weatherConditions.length +
      (value.searchQuery.trim() ? 1 : 0),
    [value],
  );

  function resetFilters() {
    onChange({ syncStatus: 'all', acousticTags: [], weatherConditions: [], searchQuery: '' });
  }

  return (
    <Card
      as="section"
      aria-labelledby="soundscape-filters-title"
      className={`soundscape-filter-toolbar${className ? ` ${className}` : ''}`}
    >
      <div className="soundscape-filter-toolbar__header">
        <div>
          <p className="eyebrow">Explorador de tomas</p>
          <h2 id="soundscape-filters-title" className="soundscape-filter-toolbar__title">
            Filtrar catálogo
          </h2>
        </div>
        <label className="soundscape-filter-toolbar__search">
          <span className="sr-only">Búsqueda rápida del catálogo</span>
          <input
            type="search"
            value={value.searchQuery}
            onChange={(event) => onChange({ ...value, searchQuery: event.target.value })}
            placeholder="Filtrar por archivo, etiqueta acústica o clima..."
          />
        </label>
        {activeFilterCount > 0 ? <Badge variant="muted">{activeFilterCount} activos</Badge> : null}
        {resultCount != null && totalCount != null ? (
          <span className="soundscape-filter-toolbar__count" aria-live="polite">
            {resultCount} de {totalCount}
          </span>
        ) : null}
        <fieldset className="soundscape-filter-toolbar__group soundscape-filter-toolbar__status-group">
          <legend>Estado de sincronización</legend>
          <div className="soundscape-filter-toolbar__pills">
            {SYNC_FILTERS.map((filter) => (
              <label key={filter.value} className="soundscape-filter-toolbar__pill">
                <input
                  type="radio"
                  name="soundscape-sync-status"
                  value={filter.value}
                  checked={value.syncStatus === filter.value}
                  onChange={() => onChange({ ...value, syncStatus: filter.value })}
                />
                <span>{filter.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      {acousticTags.length > 0 ? (
        <fieldset className="soundscape-filter-toolbar__group">
          <legend>Etiquetas acústicas · MediaPipe / YAMNet</legend>
          <div className="soundscape-filter-toolbar__checks">
            {acousticTags.map((tag) => (
              <label key={tag} className="soundscape-filter-toolbar__check">
                <input
                  type="checkbox"
                  checked={value.acousticTags.includes(tag)}
                  onChange={() =>
                    onChange({ ...value, acousticTags: toggleValue(value.acousticTags, tag) })
                  }
                />
                <span>{tag}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      {weatherConditions.length > 0 ? (
        <fieldset className="soundscape-filter-toolbar__group">
          <legend>Condiciones climáticas</legend>
          <div className="soundscape-filter-toolbar__checks">
            {weatherConditions.map((condition) => (
              <label key={condition} className="soundscape-filter-toolbar__check">
                <input
                  type="checkbox"
                  checked={value.weatherConditions.includes(condition)}
                  onChange={() =>
                    onChange({
                      ...value,
                      weatherConditions: toggleValue(value.weatherConditions, condition),
                    })
                  }
                />
                <span>{condition}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      {activeFilterCount > 0 ? (
        <Button type="button" variant="ghost" onClick={resetFilters}>
          Limpiar filtros
        </Button>
      ) : null}
    </Card>
  );
}
