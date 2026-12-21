import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const STATIC = path.join(__dirname, 'src', 'static');
const DATA = path.join(__dirname, 'data');
const PLANS = path.join(DATA, 'plans');
const DELETED = path.join(DATA, 'deleted');

const VERSION = '2.10.10';
const MAX_PHOTO = 6 * 1024 * 1024;
const KEEP_HISTORY = 200;
const MAX_PLANS = 200;
function readCliFlag(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : undefined;
}
const PORT = Number(readCliFlag('--port') || process.env.PORT || 3000);
const HOST = readCliFlag('--host') || process.env.HOST || '0.0.0.0';
const PID = /^[a-z0-9]{1,24}$/;

interface PlanMeta {
  name?: string;
  created?: string;
}

interface LayoutDoc {
  version: number;
  data: Record<string, unknown> | null;
  saved_by: string;
  saved_at: string;
}

interface PlanInfo {
  id: string;
  name: string;
  created: string;
  version: number;
  saved_by: string;
  saved_at: string;
}

function formatTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatCompactTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function readJson<T>(filePath: string, fallback: T): T {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(filePath: string, obj: unknown): void {
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(obj), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

function cleanName(value: unknown, fallback = 'Rack plan'): string {
  const cleaned = String(value ?? '').trim().slice(0, 60);
  return cleaned || fallback;
}

function newPlanDir(name: unknown): { pid: string; dir: string } {
  const pid = Date.now().toString(16) + crypto.randomBytes(2).toString('hex');
  const dir = path.join(PLANS, pid);
  fs.mkdirSync(path.join(dir, 'history'), { recursive: true });
  writeJson(path.join(dir, 'plan.json'), {
    name: cleanName(name),
    created: formatTimestamp(),
  });
  return { pid, dir };
}

function migrate(): void {
  fs.mkdirSync(PLANS, { recursive: true });
  const existingDirs = fs
    .readdirSync(PLANS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory());
  if (existingDirs.length > 0) {
    return;
  }

  const oldLayout = path.join(DATA, 'layout.json');
  const doc = fs.existsSync(oldLayout) ? readJson<Record<string, unknown>>(oldLayout, {}) : {};
  const dataObj =
    doc && typeof doc.data === 'object' && doc.data !== null
      ? (doc.data as Record<string, unknown>)
      : {};
  const racks = Array.isArray(dataObj.racks) ? dataObj.racks : [];
  const firstRack =
    racks.length > 0 && typeof racks[0] === 'object' && racks[0] !== null
      ? (racks[0] as Record<string, unknown>)
      : null;
  const rackName = firstRack && typeof firstRack.name === 'string' ? firstRack.name : null;

  const { dir } = newPlanDir(rackName || 'Rack plan');

  if (fs.existsSync(oldLayout)) {
    fs.renameSync(oldLayout, path.join(dir, 'layout.json'));
  }

  const oldHist = path.join(DATA, 'history');
  if (fs.existsSync(oldHist) && fs.statSync(oldHist).isDirectory()) {
    for (const file of fs.readdirSync(oldHist)) {
      if (file.startsWith('layout-') && file.endsWith('.json')) {
        fs.renameSync(path.join(oldHist, file), path.join(dir, 'history', file));
      }
    }
    try {
      fs.rmdirSync(oldHist);
    } catch {
      // ignore non-empty dir
    }
  }

  const oldPhoto = path.join(DATA, 'photo.jpg');
  if (fs.existsSync(oldPhoto)) {
    fs.renameSync(oldPhoto, path.join(dir, 'photo.jpg'));
  }
}

function getPlanDir(pid: string): string | null {
  if (!PID.test(pid)) {
    return null;
  }
  const dir = path.join(PLANS, pid);
  if (!fs.existsSync(path.join(dir, 'plan.json'))) {
    return null;
  }
  return dir;
}

function readDoc(dir: string): LayoutDoc {
  const doc = readJson<Partial<LayoutDoc> | null>(path.join(dir, 'layout.json'), null);
  if (doc && typeof doc === 'object' && typeof doc.version === 'number') {
    return {
      version: doc.version,
      data: (doc.data as Record<string, unknown> | null) ?? null,
      saved_by: typeof doc.saved_by === 'string' ? doc.saved_by : '',
      saved_at: typeof doc.saved_at === 'string' ? doc.saved_at : '',
    };
  }
  return { version: 0, data: null, saved_by: '', saved_at: '' };
}

function writeDoc(dir: string, doc: LayoutDoc): void {
  writeJson(path.join(dir, 'layout.json'), doc);
  const histDir = path.join(dir, 'history');
  fs.mkdirSync(histDir, { recursive: true });
  const filename = `layout-${String(doc.version).padStart(6, '0')}.json`;
  fs.writeFileSync(path.join(histDir, filename), JSON.stringify(doc), 'utf-8');

  const files = fs
    .readdirSync(histDir)
    .filter((f) => f.startsWith('layout-') && f.endsWith('.json'))
    .sort();
  if (files.length > KEEP_HISTORY) {
    for (const oldFile of files.slice(0, files.length - KEEP_HISTORY)) {
      try {
        fs.unlinkSync(path.join(histDir, oldFile));
      } catch {
        // ignore unlink errors
      }
    }
  }
}

function planInfo(dir: string): PlanInfo {
  const meta = readJson<PlanMeta>(path.join(dir, 'plan.json'), {});
  const doc = readDoc(dir);
  return {
    id: path.basename(dir),
    name: cleanName(meta.name),
    created: typeof meta.created === 'string' ? meta.created : '',
    version: doc.version,
    saved_by: doc.saved_by,
    saved_at: doc.saved_at,
  };
}

function allPlans(): PlanInfo[] {
  if (!fs.existsSync(PLANS)) {
    return [];
  }
  const entries = fs.readdirSync(PLANS, { withFileTypes: true });
  const plans: PlanInfo[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(PLANS, entry.name);
    if (fs.existsSync(path.join(dir, 'plan.json'))) {
      plans.push(planInfo(dir));
    }
  }
  plans.sort((a, b) => {
    if (a.created !== b.created) return a.created.localeCompare(b.created);
    return a.id.localeCompare(b.id);
  });
  return plans;
}

function isValidLayoutData(data: unknown): data is Record<string, unknown> {
  return (
    typeof data === 'object' &&
    data !== null &&
    !Array.isArray(data) &&
    Array.isArray((data as Record<string, unknown>).devices)
  );
}

migrate();

const app = express();

app.use('/api/plans/:pid/photo', express.raw({ type: '*/*', limit: '8mb' }));
app.use(express.json({ limit: '8mb' }));

app.get('/api/info', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ app: 'RackPlanner', version: VERSION });
});

app.get('/api/plans', (_req: Request, res: Response) => {
  let plans = allPlans();
  if (plans.length === 0) {
    newPlanDir('Rack plan');
    plans = allPlans();
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json(plans);
});

app.post('/api/plans', (req: Request, res: Response) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const data = body.data;
  if (data !== undefined && data !== null && !isValidLayoutData(data)) {
    res.sendStatus(400);
    return;
  }
  if (allPlans().length >= MAX_PLANS) {
    res.sendStatus(409);
    return;
  }

  const { dir } = newPlanDir(body.name);
  if (data !== undefined && data !== null && isValidLayoutData(data)) {
    writeDoc(dir, {
      version: 1,
      data,
      saved_by: String(body.by ?? '').slice(0, 40),
      saved_at: formatTimestamp(),
    });
  }

  const src = body.photo_from;
  if (typeof src === 'string' && PID.test(src)) {
    const srcPhoto = path.join(PLANS, src, 'photo.jpg');
    if (fs.existsSync(srcPhoto)) {
      fs.copyFileSync(srcPhoto, path.join(dir, 'photo.jpg'));
    }
  }

  res.status(201).json(planInfo(dir));
});

app.patch('/api/plans/:pid', (req: Request, res: Response) => {
  const dir = getPlanDir(String(req.params.pid));
  if (!dir) {
    res.sendStatus(404);
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const metaPath = path.join(dir, 'plan.json');
  const meta = readJson<PlanMeta>(metaPath, {});
  meta.name = cleanName(body.name, meta.name || 'Rack plan');
  writeJson(metaPath, meta);
  res.json(planInfo(dir));
});

app.delete('/api/plans/:pid', (req: Request, res: Response) => {
  const pid = String(req.params.pid);
  const dir = getPlanDir(pid);
  if (!dir) {
    res.sendStatus(404);
    return;
  }
  if (allPlans().length < 2) {
    res.sendStatus(409);
    return;
  }
  fs.mkdirSync(DELETED, { recursive: true });
  fs.renameSync(dir, path.join(DELETED, `${pid}-${formatCompactTimestamp()}`));
  res.sendStatus(204);
});

app.get('/api/plans/:pid/layout', (req: Request, res: Response) => {
  const dir = getPlanDir(String(req.params.pid));
  if (!dir) {
    res.sendStatus(404);
    return;
  }
  const doc = readDoc(dir);
  const sinceRaw = req.query.since;
  if (typeof sinceRaw === 'string' && sinceRaw.trim() !== '') {
    const since = Number.parseInt(sinceRaw, 10);
    if (!Number.isNaN(since) && since >= doc.version) {
      res.sendStatus(204);
      return;
    }
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json(doc);
});

app.put('/api/plans/:pid/layout', (req: Request, res: Response) => {
  const dir = getPlanDir(String(req.params.pid));
  if (!dir) {
    res.sendStatus(404);
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const data = body.data;
  if (!isValidLayoutData(data)) {
    res.sendStatus(400);
    return;
  }

  const doc = readDoc(dir);
  const base = body.version;
  if (base !== undefined && base !== null && base !== doc.version) {
    res.status(409).json(doc);
    return;
  }

  const updated: LayoutDoc = {
    version: doc.version + 1,
    data,
    saved_by: String(body.name ?? '').slice(0, 40),
    saved_at: formatTimestamp(),
  };
  writeDoc(dir, updated);
  res.json({
    version: updated.version,
    saved_by: updated.saved_by,
    saved_at: updated.saved_at,
  });
});

app.get('/api/plans/:pid/photo', (req: Request, res: Response) => {
  const dir = getPlanDir(String(req.params.pid));
  if (!dir) {
    res.sendStatus(404);
    return;
  }
  const photoPath = path.join(dir, 'photo.jpg');
  if (!fs.existsSync(photoPath)) {
    res.sendStatus(404);
    return;
  }
  res.setHeader('Cache-Control', 'no-cache');
  res.type('image/jpeg');
  res.sendFile(photoPath);
});

app.put('/api/plans/:pid/photo', (req: Request, res: Response) => {
  const dir = getPlanDir(String(req.params.pid));
  if (!dir) {
    res.sendStatus(404);
    return;
  }
  const body = req.body;
  if (
    !Buffer.isBuffer(body) ||
    body.length > MAX_PHOTO ||
    body.length < 3 ||
    body[0] !== 0xff ||
    body[1] !== 0xd8 ||
    body[2] !== 0xff
  ) {
    res.sendStatus(400);
    return;
  }

  const photoPath = path.join(dir, 'photo.jpg');
  const tmpPath = path.join(dir, 'photo.tmp');
  fs.writeFileSync(tmpPath, body);
  fs.renameSync(tmpPath, photoPath);
  res.json({ id: Date.now().toString(16) });
});

app.delete('/api/plans/:pid/photo', (req: Request, res: Response) => {
  const dir = getPlanDir(String(req.params.pid));
  if (!dir) {
    res.sendStatus(404);
    return;
  }
  const photoPath = path.join(dir, 'photo.jpg');
  try {
    fs.unlinkSync(photoPath);
  } catch {
    // ignore if photo does not exist
  }
  res.sendStatus(204);
});

app.use(
  express.static(STATIC, {
    setHeaders: (res, filePath) => {
      res.setHeader('Cache-Control', 'no-cache');
      if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) {
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      }
    },
  }),
);

app.get(['/download/rackplanner-studio.zip', `/download/rackplanner-v${VERSION}.zip`], (_req: Request, res: Response) => {
  const zipPath = path.join(__dirname, 'rackplanner-studio.zip');
  if (!fs.existsSync(zipPath)) {
    res.sendStatus(404);
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.download(zipPath, `rackplanner-v${VERSION}.zip`);
});

app.get('/', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(STATIC, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Comms Rack Planner ${VERSION}`);
  console.log(`  Listening on:  http://${HOST}:${PORT}`);
  console.log(`  Data folder:   ${DATA}`);
});
