# Soundscape Recorder Project Guidelines

## Architecture

- This is a Vite + React 19 + TypeScript application. `src/` owns the field UI and browser capabilities; `api/` contains Vercel serverless handlers and Neon/Vercel Blob integration; `python_src/` contains the separate Kivy/Plyer recorder prototype.
- IndexedDB (`field-session-atlas`, store `sessions`) is the local source of truth for complete field sessions and the pending offline state. Save locally before attempting network work. A network failure must leave the session and unsynced media recoverable locally and must be represented explicitly, never as a false success.
- The remote catalog in Neon stores searchable session, point, photo, audio-take, and published-selection metadata. Vercel Blob stores media assets through the `/api/storage/*` handlers. Keep the mapping from local IDs to cloud paths/URLs stable.
- Use the existing domain types and payload builders rather than introducing duplicate session or point models. Preserve export fidelity for ZIP, CSV, and GeoJSON.

## Security

- AI provider credentials (Gemini or any other model) may live only in server functions under `api/` or in `python_src/`. They must never be placed in `src/`, Vite environment variables exposed to the client, browser bundles, tests, or committed documentation.
- Validate and constrain AI input/output at the server boundary. If AI or a remote API is unavailable, expose an explicit error or pending state and preserve local data; do not fabricate classifications or captions.
- Keep database and Blob credentials server-side. Do not log secrets or raw sensitive media.

## UI and accessibility

- Design for outdoor mobile use: fast capture, one-handed controls, sunlight contrast, clear GPS/recording/saving/offline states, and accessible touch targets.
- Reuse the shared components in `src/components/ui/` and existing responsive conventions. Preserve keyboard focus, semantic names, reduced-motion behavior, and empty/error/loading states.

## Build and validation

- `npm run build` is the production build and required for changes.
- `npm run lint` runs the TypeScript check (`tsc --noEmit`).
- Any interface or interaction change must use the existing Playwright scripts: `npm run test:a11y`, `npm run test:keyboard`, and `npm run test:visual`. Use `npm run test:e2e` when broader end-to-end coverage is needed.
- Do not update visual snapshots merely to hide a regression; investigate layout, typography, focus, and responsive causes first.

## Change discipline

- Keep changes surgical, preserve existing behavior, and update directly related tests or documentation.
- Trace synchronization and export paths before changing session data. Never make a UI-only change that bypasses IndexedDB or changes the meaning of catalog/cloud status.
