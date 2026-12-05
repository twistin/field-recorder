import { Check, Download, Scissors, Sparkles, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { buildUcsAudioFileName } from '../../lib/exportFieldSession';
import { UCS_FIELD_CATEGORIES } from '../../lib/wavMetadataWriter';
import type { FieldSession, SessionAudioTake, SessionPoint } from '../../types/fieldSessions';

export interface AudacitySoundlyPanelProps {
  session: FieldSession;
  take: SessionAudioTake;
  linkedPoint: SessionPoint | null;
  isBusy: boolean;
  onExportAudacity: (take: SessionAudioTake) => Promise<void>;
  onReplaceWav: (sessionId: string, takeId: string, file: File) => Promise<void>;
  onUpdateMetadata: (
    sessionId: string,
    takeId: string,
    patch: Partial<
      Pick<
        SessionAudioTake,
        'ucsCatId' | 'ucsFxName' | 'ucsCreatorId' | 'ucsKeywords' | 'takeNotes'
      >
    >,
  ) => Promise<void>;
  onExportSoundly: (session: FieldSession, take: SessionAudioTake) => Promise<void>;
}

export function AudacitySoundlyPanel({
  session,
  take,
  linkedPoint,
  isBusy,
  onExportAudacity,
  onReplaceWav,
  onUpdateMetadata,
  onExportSoundly,
}: AudacitySoundlyPanelProps) {
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const [catId, setCatId] = useState(take.ucsCatId || 'AMBGen');
  const [fxName, setFxName] = useState(
    take.ucsFxName || linkedPoint?.placeName || session.name,
  );
  const [creatorId, setCreatorId] = useState(
    take.ucsCreatorId || session.projectName || 'FieldAtlas',
  );
  const [keywordsText, setKeywordsText] = useState(() => {
    const merged = Array.from(
      new Set([
        ...(take.ucsKeywords ?? []),
        ...(linkedPoint?.tags ?? []),
        ...(linkedPoint?.soundscapeClassification?.tags ?? []),
      ]),
    );
    return merged.join(', ');
  });

  useEffect(() => {
    const fallbackUcs = buildUcsAudioFileName(session, take, linkedPoint);
    const inferredCat = fallbackUcs.split('_')[0] || 'AMBGen';
    setCatId(take.ucsCatId || inferredCat);
    setFxName(take.ucsFxName || linkedPoint?.placeName || session.name);
    setCreatorId(take.ucsCreatorId || session.projectName || 'FieldAtlas');
    const merged = Array.from(
      new Set([
        ...(take.ucsKeywords ?? []),
        ...(linkedPoint?.tags ?? []),
        ...(linkedPoint?.soundscapeClassification?.tags ?? []),
      ]),
    );
    setKeywordsText(merged.join(', '));
  }, [take.id, take.ucsCatId, take.ucsFxName, take.ucsCreatorId, take.ucsKeywords, linkedPoint, session]);

  function commitMetadata(nextCat = catId, nextFx = fxName, nextCreator = creatorId, nextKw = keywordsText) {
    const parsedKeywords = nextKw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    void onUpdateMetadata(session.id, take.id, {
      ucsCatId: nextCat,
      ucsFxName: nextFx,
      ucsCreatorId: nextCreator,
      ucsKeywords: parsedKeywords,
    });
  }

  const previewFileName = buildUcsAudioFileName(
    session,
    {
      ...take,
      ucsCatId: catId,
      ucsFxName: fxName,
      ucsCreatorId: creatorId,
    },
    linkedPoint,
  );

  return (
    <section className="v2-panel" style={{ background: 'var(--bg-well)' }} aria-label="Flujo Audacity y Soundly">
      <input
        ref={replaceInputRef}
        type="file"
        accept=".wav,.bwf,audio/wav"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void onReplaceWav(session.id, take.id, file);
          e.currentTarget.value = '';
        }}
      />

      {/* 1. Audacity Round-Trip */}
      <div className="v2-bar">
        <span className="v2-mono-label v2-audacity-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
          <span
            className="v2-led"
            style={{ background: 'var(--audacity)', boxShadow: '0 0 8px color-mix(in srgb, var(--audacity) 70%, transparent)' }}
            aria-hidden="true"
          />
          AUDACITY · EDICIÓN
        </span>
        {take.editedInAudacityAt ? (
          <span className="v2-pill is-ok">
            <Check className="h-3 w-3" aria-hidden="true" /> EDITADO
          </span>
        ) : null}
      </div>

      <div className="v2-bar">
        <button
          type="button"
          className="v2-btn v2-btn--audacity"
          style={{ flex: 1 }}
          disabled={isBusy}
          onClick={() => void onExportAudacity(take)}
          title="Abre el WAV directamente en Audacity (en local) y guarda las marcas .labels.txt"
        >
          <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
          <span>ABRIR EN AUDACITY</span>
        </button>

        <button
          type="button"
          className="v2-btn"
          style={{ flex: 1 }}
          disabled={isBusy}
          onClick={() => replaceInputRef.current?.click()}
          title="Sustituye el audio por el WAV ya editado en Audacity conservando GPS, fotos y tags"
        >
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          <span>REEMPLAZAR WAV</span>
        </button>
      </div>

      {/* 2. Soundly UCS + BWF/iXML Tagger */}
      <div className="v2-bar" style={{ marginTop: '0.2rem' }}>
        <span className="v2-mono-label">SOUNDLY · UCS + BWF/iXML</span>
      </div>

      <div style={{ display: 'grid', gap: '0.4rem' }}>
        <select
          className="v2-input"
          value={catId}
          aria-label="Categoría UCS"
          onChange={(e) => {
            setCatId(e.target.value);
            commitMetadata(e.target.value, fxName, creatorId, keywordsText);
          }}
        >
          {UCS_FIELD_CATEGORIES.map((cat) => (
            <option key={cat.catId} value={cat.catId}>
              {cat.label}
            </option>
          ))}
        </select>

        <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '0.4rem' }}>
          <input
            className="v2-input"
            value={fxName}
            placeholder="FXName (título)"
            aria-label="Título UCS FXName"
            onChange={(e) => setFxName(e.target.value)}
            onBlur={() => commitMetadata()}
          />
          <input
            className="v2-input"
            value={creatorId}
            placeholder="CreatorID"
            aria-label="CreatorID UCS"
            onChange={(e) => setCreatorId(e.target.value)}
            onBlur={() => commitMetadata()}
          />
        </div>

        <input
          className="v2-input"
          value={keywordsText}
          placeholder="Keywords (aves, bosque, mke600...)"
          aria-label="Keywords para Soundly"
          onChange={(e) => setKeywordsText(e.target.value)}
          onBlur={() => commitMetadata()}
        />

        <div
          className="v2-mono-dim"
          style={{
            fontSize: '0.68rem',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={previewFileName}
        >
          {previewFileName}
        </div>
      </div>

      <button
        type="button"
        className="v2-btn v2-btn--primary"
        disabled={isBusy}
        onClick={() => {
          commitMetadata();
          void onExportSoundly(session, {
            ...take,
            ucsCatId: catId,
            ucsFxName: fxName,
            ucsCreatorId: creatorId,
            ucsKeywords: keywordsText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          });
        }}
      >
        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>GUARDAR PARA SOUNDLY (.WAV)</span>
      </button>
    </section>
  );
}
