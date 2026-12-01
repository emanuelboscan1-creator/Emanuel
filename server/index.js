import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

/**
 * Servidor del dojo: sirve la app (dist) y una API compartida.
 * Todas las confirmaciones viven aquí, así que cualquier teléfono ve la misma lista.
 */

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const DIST_DIR = path.join(process.cwd(), 'dist');

const CUTOFF = { hour: 18, minute: 30 };
const DEFAULT_TIME_ZONE = 'America/Caracas';
const MAX_CAPACITY = 35;
const INSTRUCTOR = 'Sensei Felipe';
const LOCATION = 'Dojo Kemono · Sala principal';

/** 19:00 → Clase Niños · 20:00 → Clase Juveniles */
const CLASS_TEMPLATES = [
  { key: 'ninos', title: 'Clase Niños', hour: 19 },
  { key: 'juveniles', title: 'Clase Juveniles', hour: 20 },
];

/* ------------------------------- almacenamiento ------------------------------ */

let dataDir = null;
let store = { timeZone: null, confirmations: [] };
let writeChain = Promise.resolve();

async function ensureWritable(dir) {
  await fs.mkdir(dir, { recursive: true });
  const probe = path.join(dir, '.write-probe');
  await fs.writeFile(probe, 'ok');
  await fs.rm(probe, { force: true });
}

async function resolveDataDir() {
  const candidates = [
    process.env.DATA_DIR,
    path.join(process.cwd(), 'data'),
    path.join(os.tmpdir(), 'dojo-data'),
  ].filter(Boolean);

  for (const dir of candidates) {
    try {
      await ensureWritable(dir);
      return dir;
    } catch (error) {
      console.warn(`[datos] no se puede escribir en ${dir}: ${error.message}`);
    }
  }
  throw new Error('No hay ninguna carpeta escribible para guardar las confirmaciones.');
}

async function loadStore() {
  const file = path.join(dataDir, 'store.json');
  try {
    const raw = await fs.readFile(file, 'utf8');
    const parsed = JSON.parse(raw);
    store = {
      timeZone: typeof parsed.timeZone === 'string' ? parsed.timeZone : null,
      confirmations: Array.isArray(parsed.confirmations) ? parsed.confirmations : [],
    };
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('[datos] no se pudo leer store.json:', error.message);
  }
}

function persistStore() {
  const target = path.join(dataDir, 'store.json');
  const payload = JSON.stringify(store, null, 2);
  writeChain = writeChain
    .then(async () => {
      const tmp = `${target}.${process.pid}.tmp`;
      await fs.writeFile(tmp, payload, 'utf8');
      await fs.rename(tmp, target);
    })
    .catch((error) => {
      console.error('[datos] no se pudo guardar:', error.message);
    });
  return writeChain;
}

/* ---------------------------------- horarios --------------------------------- */

function pad(value) {
  return String(value).padStart(2, '0');
}

function isValidTimeZone(timeZone) {
  if (!timeZone || typeof timeZone !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return true;
  } catch {
    return false;
  }
}

function timeZoneParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const hour = Number(parts.hour) % 24;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour,
    minute: Number(parts.minute),
  };
}

/** Zonas que usan servidores y navegadores automáticos: no sirven para fijar la del dojo. */
const UNRELIABLE_ZONES = new Set(['UTC', 'Etc/UTC', 'Etc/GMT', 'Etc/GMT0', 'GMT', 'Etc/Universal']);

function resolveTimeZone(requestTimeZone) {
  if (isValidTimeZone(process.env.DOJO_TIMEZONE)) return process.env.DOJO_TIMEZONE;
  if (isValidTimeZone(store.timeZone)) return store.timeZone;
  if (isValidTimeZone(requestTimeZone) && !UNRELIABLE_ZONES.has(requestTimeZone)) {
    // La primera persona que abre la app desde el dojo fija la zona horaria.
    store.timeZone = requestTimeZone;
    void persistStore();
    return requestTimeZone;
  }
  return isValidTimeZone(requestTimeZone) ? requestTimeZone : DEFAULT_TIME_ZONE;
}

/** Fecha (YYYY-MM-DD) de la clase vigente: hoy, o mañana si ya pasaron las 18:30. */
function activeClassDate(timeZone) {
  const now = timeZoneParts(new Date(), timeZone);
  const beforeCutoff =
    now.hour < CUTOFF.hour || (now.hour === CUTOFF.hour && now.minute < CUTOFF.minute);

  let { year, month, day } = now;
  if (!beforeCutoff) {
    const next = new Date(Date.UTC(year, month - 1, day + 1));
    year = next.getUTCFullYear();
    month = next.getUTCMonth() + 1;
    day = next.getUTCDate();
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

function activeClasses(timeZone) {
  const date = activeClassDate(timeZone);
  return CLASS_TEMPLATES.map((template) => ({
    id: `${template.key}-${date}`,
    title: template.title,
    instructor: INSTRUCTOR,
    location: LOCATION,
    date,
    hour: template.hour,
    max_capacity: MAX_CAPACITY,
  }));
}

/** ¿Ya cerraron las confirmaciones para esa fecha de clase? (18:30 hora del dojo) */
function confirmationsClosed(classDate, timeZone) {
  const now = timeZoneParts(new Date(), timeZone);
  const today = `${now.year}-${pad(now.month)}-${pad(now.day)}`;
  if (classDate < today) return true;
  if (classDate > today) return false;
  return now.hour > CUTOFF.hour || (now.hour === CUTOFF.hour && now.minute >= CUTOFF.minute);
}

function normalizeName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function cleanName(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

/* ----------------------------------- http ----------------------------------- */

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  response.end(body);
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16 * 1024) throw new Error('payload demasiado grande');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('JSON inválido');
  }
}

async function serveStatic(request, response, pathname) {
  const decoded = decodeURIComponent(pathname);
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const filePath = path.join(DIST_DIR, path.normalize(relative));

  if (!filePath.startsWith(DIST_DIR)) {
    response.writeHead(403).end('Forbidden');
    return;
  }

  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    response.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    response.end(request.method === 'HEAD' ? undefined : data);
  } catch {
    // Rutas del cliente (SPA) y archivos inexistentes → index.html
    try {
      const html = await fs.readFile(path.join(DIST_DIR, 'index.html'));
      response.writeHead(200, { 'Content-Type': MIME_TYPES['.html'], 'Cache-Control': 'no-cache' });
      response.end(request.method === 'HEAD' ? undefined : html);
    } catch {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('No encontrado');
    }
  }
}

async function handleApi(request, response, url) {
  const { pathname } = url;

  if (pathname === '/api/health') {
    sendJson(response, 200, { ok: true, dataDir });
    return true;
  }

  if (pathname === '/api/classes' && request.method === 'GET') {
    const timeZone = resolveTimeZone(url.searchParams.get('tz'));
    sendJson(response, 200, { time_zone: timeZone, classes: activeClasses(timeZone) });
    return true;
  }

  if (pathname === '/api/confirmations' && request.method === 'GET') {
    const timeZone = resolveTimeZone(url.searchParams.get('tz'));
    const activeIds = new Set(activeClasses(timeZone).map((row) => row.id));
    const confirmations = store.confirmations
      .filter((row) => activeIds.has(row.class_id))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    sendJson(response, 200, { confirmations });
    return true;
  }

  if (pathname === '/api/confirmations' && request.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }

    const timeZone = resolveTimeZone(body.tz);
    const classes = activeClasses(timeZone);
    const target = classes.find((row) => row.id === body.class_id);
    const studentName = cleanName(body.student_name);

    if (!target) {
      sendJson(response, 404, { error: 'Esa clase ya no está disponible.' });
      return true;
    }
    if (studentName.length < 3 || studentName.length > 60) {
      sendJson(response, 400, { error: 'Escribe tu nombre y apellido (entre 3 y 60 letras).' });
      return true;
    }
    if (confirmationsClosed(target.date, timeZone)) {
      sendJson(response, 403, { error: 'Las confirmaciones cerraron a las 18:30.' });
      return true;
    }

    const rowsForClass = store.confirmations.filter((row) => row.class_id === target.id);
    if (rowsForClass.length >= target.max_capacity) {
      sendJson(response, 409, { error: 'Ya no quedan lugares en esta clase.' });
      return true;
    }
    if (rowsForClass.some((row) => normalizeName(row.student_name) === normalizeName(studentName))) {
      sendJson(response, 409, { error: 'Ese nombre ya tiene un lugar confirmado en esta clase.' });
      return true;
    }

    const confirmation = {
      id: crypto.randomUUID(),
      class_id: target.id,
      student_name: studentName,
      created_at: new Date().toISOString(),
    };
    store.confirmations.push(confirmation);
    await persistStore();
    sendJson(response, 201, { confirmation });
    return true;
  }

  if (pathname.startsWith('/api/confirmations/') && request.method === 'DELETE') {
    const id = decodeURIComponent(pathname.slice('/api/confirmations/'.length));
    const index = store.confirmations.findIndex((row) => row.id === id);
    if (index === -1) {
      sendJson(response, 404, { error: 'Esa confirmación ya no existe.' });
      return true;
    }
    const [removed] = store.confirmations.splice(index, 1);
    const timeZone = resolveTimeZone(url.searchParams.get('tz'));
    const target = activeClasses(timeZone).find((row) => row.id === removed.class_id);
    if (target && confirmationsClosed(target.date, timeZone)) {
      store.confirmations.push(removed);
      sendJson(response, 403, { error: 'La lista de esa clase ya está cerrada (18:30).' });
      return true;
    }
    await persistStore();
    response.writeHead(204).end();
    return true;
  }

  if (pathname.startsWith('/api/')) {
    sendJson(response, 404, { error: 'Ruta no encontrada.' });
    return true;
  }

  return false;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);

  try {
    if (await handleApi(request, response, url)) return;
    if (request.method === 'GET' || request.method === 'HEAD') {
      await serveStatic(request, response, url.pathname);
      return;
    }
    response.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Método no permitido');
  } catch (error) {
    console.error('[servidor] error inesperado:', error);
    if (!response.headersSent) sendJson(response, 500, { error: 'Error interno del servidor.' });
    else response.end();
  }
});

async function start() {
  dataDir = await resolveDataDir();
  await loadStore();
  console.log(`[datos] guardando confirmaciones en ${dataDir}`);
  server.listen(PORT, HOST, () => {
    console.log(`[dojo] escuchando en http://${HOST}:${PORT}`);
  });
}

start().catch((error) => {
  console.error('[dojo] no se pudo iniciar:', error);
  process.exit(1);
});
