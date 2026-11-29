# Field Atlas V2 — Product, UI/UX & Engineering Rules

These standards are mandatory for every change in this repository. Never regress to generic SaaS cards, verbose filler copy, or monolithic files.

## 1. Product Identity & UX Philosophy

- **Tactical Precision Instrument:** Design every surface like physical field-recording hardware (Blackmagic Camera / Teenage Engineering TP-7 / Soundminer / Linear) — never like a generic CRUD dashboard or form wizard.
- **Zero Explanatory Prose:** Do NOT add instructional paragraphs, marketing subtitles, helper sentences, or decorative eyebrows inside the UI. Communicate state exclusively through telemetry pills, LED indicators, tabular numbers (`font-variant-numeric: tabular-nums`), icons, and concise labels.
- **Dual Form-Factor Specialization:**
  - **iPhone / Mobile (`< 900px` — `src/components/v2/MobileInstrumentApp.tsx`):** One-handed, thumb-first field deck with 4 bottom tabs (`Inicio`, `Salidas`, `Captura`, `Archivo`), `>= 44px` touch targets, safe-area inset padding (`env(safe-area-inset-*)`), haptic feedback where supported, and 1-tap actions (`REC TOMA / SLATE` + `MARCAR PUNTO H6`).
  - **Mac / Desktop (`>= 900px` — `src/components/v2/DesktopStudioApp.tsx`):** Fixed 3-column studio workbench (`224px` navigation/telemetry rail · `1fr` map/table stage · `330px` always-on DSP/BWF technical inspector).
- **Subtract Before Adding:** When introducing a capability, integrate it into existing tactical controls, drawers, or inspector panels instead of stacking new cards or banners onto the primary viewport.

## 2. Visual System & Modern CSS (`src/index.css`)

- **Cascade Layers Only — Zero `!important`:** Keep all styles inside `@layer reset, tokens, base, layout, components;`. Never use `!important` or universal `*` resets that fight component specificity.
- **Dual Hardware Palette (`data-theme="night" | "sun"`):**
  - `night` (default): Graphite/anodized black chassis (`#0a0c0f` / `#12161c`), recessed OLED wells (`#07090c`), international-orange trigger (`#ff5a1f`), and functional signal LEDs (`--led-rec`, `--led-ok`, `--led-warn`, `--led-clip`).
  - `sun`: Anodized aluminum daylight palette (`#e3e1dc` / `#f2f1ed`) with high-contrast dark ink (`#11141a`) for direct outdoor sunlight legibility.
  - Always keep `:root` `color-scheme` synchronized with the active theme.
- **Typography:** Pair `Plus Jakarta Sans` for UI labels/titles with `JetBrains Mono` for timecodes, dBFS meters, coordinates, frequencies, durations, and take references.
- **Leaflet Stacking Isolation:** Map containers (`.field-map`) must maintain `position: relative; z-index: 0; isolation: isolate;` so internal Leaflet panes never overlap HUD bars or docks.

## 3. Architecture & Domain Invariants

- **Keep Files Modular:** Never grow `src/App.tsx` or view components into multi-thousand-line monoliths. Domain state belongs in hooks (`src/hooks/useFieldAtlasStore.ts`), pure logic/IO in `src/lib/*`, and focused UI in `src/components/v2/*` (aim for `< 450` lines per file).
- **Uncolored Field Audio (`src/lib/liveAudioEngine.ts`):** When capturing microphone/USB-C input via WebAudio / `getUserMedia`, keep `echoCancellation: false`, `noiseSuppression: false`, and `autoGainControl: false` to preserve true acoustic dynamics and accurate dBFS metering.
- **Offline-First & Safe Sync (`src/lib/fieldSessionsDb.ts`, `src/lib/storageQuota.ts`):**
  - Persist every session, point, photo, and audio take to IndexedDB first before attempting Vercel Blob or Neon Catalog sync.
  - Never delete or empty a local `Blob` unless a verified remote `cloudPath` or `cloudUrl` already exists on that asset.
- **Pro Audio Interoperability:** Preserve BWF `bext` + `iXML` header metadata parsing on Zoom H6 WAV imports, clock-drift offset matching, and UCS (`CatID_FXName_CreatorID_SourceID.ext`) + GeoJSON + GPX exports.

## 4. Verification Before Completion

Run and pass all three checks in a single command after code changes:

```sh
npm run lint && npm run test:unit && npm run build
```
