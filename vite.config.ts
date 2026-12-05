import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';

const execFileAsync = promisify(execFile);

const LOCAL_SYNC_DIR = path.resolve(__dirname, '.local-dev-sync');
const LOCAL_SESSIONS_DIR = path.join(LOCAL_SYNC_DIR, 'sessions');
const LOCAL_BLOBS_DIR = path.join(LOCAL_SYNC_DIR, 'blobs');

function readRequestBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

/**
 * Dev-only middleware so `npm run dev` supports real bi-directional sync between
 * iPhone (`http://<mac-ip>:3000`) and Mac (`http://localhost:3000`) over local Wi-Fi.
 * Production builds on Vercel use the serverless `/api/*` functions with Neon + Blob.
 */
function localFieldSyncDevPlugin(): Plugin {
  return {
    name: 'local-field-sync-dev',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) {
          next();
          return;
        }

        const url = new URL(req.url, 'http://localhost:3000');

        try {
          await fs.mkdir(LOCAL_SESSIONS_DIR, { recursive: true });
          await fs.mkdir(LOCAL_BLOBS_DIR, { recursive: true });

          if (url.pathname === '/api/catalog/sessions' && req.method === 'GET') {
            const entries = await fs.readdir(LOCAL_SESSIONS_DIR);
            const summaries = [];
            for (const entry of entries) {
              if (!entry.endsWith('.json')) continue;
              const raw = await fs.readFile(path.join(LOCAL_SESSIONS_DIR, entry), 'utf8');
              const parsed = JSON.parse(raw) as {
                session: Record<string, unknown> & {
                  id: string;
                  name: string;
                  projectName?: string;
                  region?: string;
                  status: string;
                  startedAt: string;
                  endedAt?: string | null;
                  points?: Array<{ photos?: unknown[] }>;
                  audioTakes?: unknown[];
                  cloudSyncStatus?: string | null;
                  cloudSyncedAt?: string | null;
                };
                createdInCatalogAt: string;
                updatedAt: string;
              };
              const s = parsed.session;
              const points = s.points ?? [];
              const photoCount = points.reduce(
                (acc, pt) => acc + (Array.isArray(pt.photos) ? pt.photos.length : 0),
                0,
              );
              summaries.push({
                id: s.id,
                name: s.name,
                projectName: s.projectName ?? '',
                region: s.region ?? '',
                status: s.status,
                startedAt: s.startedAt,
                endedAt: s.endedAt ?? null,
                pointCount: points.length,
                photoCount,
                audioTakeCount: (s.audioTakes ?? []).length,
                cloudSyncStatus: s.cloudSyncStatus ?? null,
                cloudSyncedAt: s.cloudSyncedAt ?? null,
                createdInCatalogAt: parsed.createdInCatalogAt,
                updatedAt: parsed.updatedAt,
              });
            }
            summaries.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
            sendJson(res, 200, summaries);
            return;
          }

          if (url.pathname === '/api/catalog/session' && req.method === 'GET') {
            const id = url.searchParams.get('id')?.replace(/[^a-zA-Z0-9_-]/g, '');
            if (!id) {
              sendJson(res, 400, { error: 'Missing session id.' });
              return;
            }
            const filePath = path.join(LOCAL_SESSIONS_DIR, `${id}.json`);
            try {
              const raw = await fs.readFile(filePath, 'utf8');
              const parsed = JSON.parse(raw) as { session: unknown };
              sendJson(res, 200, { session: parsed.session });
            } catch {
              sendJson(res, 404, { error: 'Catalog session not found.' });
            }
            return;
          }

          if (url.pathname === '/api/catalog/session' && req.method === 'POST') {
            const body = JSON.parse((await readRequestBody(req)).toString('utf8')) as {
              session?: {
                id?: string;
                points?: Array<{ photos?: unknown[] }>;
                audioTakes?: unknown[];
              };
            };
            const session = body.session;
            const safeId = session?.id?.replace(/[^a-zA-Z0-9_-]/g, '');
            if (!session || !safeId) {
              sendJson(res, 400, { error: 'Missing catalog session payload.' });
              return;
            }
            const filePath = path.join(LOCAL_SESSIONS_DIR, `${safeId}.json`);
            const nowIso = new Date().toISOString();
            let createdInCatalogAt = nowIso;
            try {
              const prev = JSON.parse(await fs.readFile(filePath, 'utf8')) as {
                createdInCatalogAt?: string;
              };
              if (prev.createdInCatalogAt) createdInCatalogAt = prev.createdInCatalogAt;
            } catch {
              // First save
            }
            await fs.writeFile(
              filePath,
              JSON.stringify({ session, createdInCatalogAt, updatedAt: nowIso }, null, 2),
              'utf8',
            );
            const points = session.points ?? [];
            const photoCount = points.reduce(
              (acc, pt) => acc + (Array.isArray(pt.photos) ? pt.photos.length : 0),
              0,
            );
            sendJson(res, 200, {
              sessionId: safeId,
              syncedAt: nowIso,
              pointCount: points.length,
              photoCount,
              audioTakeCount: (session.audioTakes ?? []).length,
            });
            return;
          }

          if (url.pathname === '/api/storage/local-blob' && req.method === 'PUT') {
            const rawKey = url.searchParams.get('key') ?? `blob-${Date.now()}`;
            const safeKey = rawKey.replace(/[^a-zA-Z0-9._/-]/g, '_').replace(/\.\./g, '_');
            const targetPath = path.join(LOCAL_BLOBS_DIR, safeKey);
            await fs.mkdir(path.dirname(targetPath), { recursive: true });
            const buf = await readRequestBody(req);
            const contentType = req.headers['content-type'] || 'application/octet-stream';
            await fs.writeFile(targetPath, buf);
            await fs.writeFile(`${targetPath}.meta.json`, JSON.stringify({ contentType }), 'utf8');
            const blobUrl = `/api/storage/blob?blob=${encodeURIComponent(safeKey)}`;
            sendJson(res, 200, { pathname: safeKey, url: blobUrl });
            return;
          }

          if (url.pathname === '/api/storage/blob' && req.method === 'GET') {
            const blobRef = url.searchParams.get('blob') ?? '';
            const safeKey = blobRef.replace(/[^a-zA-Z0-9._/-]/g, '_').replace(/\.\./g, '_');
            const targetPath = path.join(LOCAL_BLOBS_DIR, safeKey);
            try {
              const data = await fs.readFile(targetPath);
              let contentType = 'application/octet-stream';
              try {
                const meta = JSON.parse(
                  await fs.readFile(`${targetPath}.meta.json`, 'utf8'),
                ) as { contentType?: string };
                if (meta.contentType) contentType = meta.contentType;
              } catch {
                // Default content-type
              }
              res.statusCode = 200;
              res.setHeader('content-type', contentType);
              res.setHeader('cache-control', 'public, max-age=3600');
              res.end(data);
            } catch {
              sendJson(res, 404, { error: 'Blob not found.' });
            }
            return;
          }

          if (url.pathname === '/api/local/open-audacity' && req.method === 'POST') {
            const rawName = url.searchParams.get('fileName') || 'take.wav';
            const safeName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_') || 'take.wav';
            const targetDir = path.join(os.homedir(), 'Downloads', 'FieldAtlas-Audacity');
            await fs.mkdir(targetDir, { recursive: true });
            const wavPath = path.join(targetDir, safeName);
            const body = await readRequestBody(req);
            await fs.writeFile(wavPath, body);

            const labelsHeader = req.headers['x-audacity-labels-b64'];
            let labelsPath: string | null = null;
            if (typeof labelsHeader === 'string' && labelsHeader.trim().length > 0) {
              const labelsText = Buffer.from(labelsHeader, 'base64').toString('utf8');
              const stem = safeName.replace(/\.[^/.]+$/, '');
              labelsPath = path.join(targetDir, `${stem}.labels.txt`);
              await fs.writeFile(labelsPath, labelsText, 'utf8');
            }

            if (process.platform === 'darwin') {
              await execFileAsync('open', ['-a', 'Audacity', wavPath]);
              sendJson(res, 200, { opened: true, wavPath, labelsPath });
            } else {
              sendJson(res, 200, { opened: false, wavPath, labelsPath });
            }
            return;
          }

          next();
        } catch (err) {
          sendJson(res, 500, {
            error: err instanceof Error ? err.message : 'Local sync error',
          });
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localFieldSyncDevPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            return undefined;
          }

          if (id.includes('react') || id.includes('scheduler')) {
            return 'react-vendor';
          }

          if (id.includes('motion')) {
            return 'motion-vendor';
          }

          if (id.includes('date-fns')) {
            return 'date-vendor';
          }

          if (id.includes('lucide-react')) {
            return 'icons-vendor';
          }

          if (id.includes('leaflet')) {
            return 'map-vendor';
          }

          if (id.includes('jszip')) {
            return 'export-vendor';
          }

          if (id.includes('@mediapipe')) {
            return 'audio-vendor';
          }

          if (id.includes('@vercel/blob')) {
            return 'cloud-vendor';
          }

          return 'vendor';
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
  },
});
