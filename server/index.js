import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createStorage } from './storage.js';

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

/** Supabase si hay credenciales; si no, archivo local. La API es la misma. */
const storage = createStorage();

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

async function resolveTimeZone(requestTimeZone) {
  if (isValidTimeZone(process.env.DOJO_TIMEZONE)) return process.env.DOJO_TIMEZONE;

  const saved = await storage.getTimeZone();
  if (isValidTimeZone(saved)) return saved;

  if (isValidTimeZone(requestTimeZone) && !UNRELIABLE_ZONES.has(requestTimeZone)) {
    // La primera persona que abre la app desde el dojo fija la zona horaria.
    try {
      await storage.setTimeZone(requestTimeZone);
    } catch (error) {
      console.warn('[datos] no se pudo guardar la zona horaria:', error.message);
    }
    return requestTimeZone;
  }
  return isValidTimeZone(requestTimeZone) ? requestTimeZone : DEFAULT_TIME_ZONE;
}

/* ------------------------------- días de clase ------------------------------ */

/**
 * Días de la semana en los que hay clase (0 = domingo … 6 = sábado).
 * En el dojo no hay clase los martes ni los jueves.
 * Se puede ajustar sin tocar el código con la variable DOJO_CLASS_DAYS="1,3,5".
 */
const DEFAULT_CLASS_WEEKDAYS = [1, 3, 5]; // lunes, miércoles y viernes

function readClassWeekdays() {
  const raw = String(process.env.DOJO_CLASS_DAYS ?? '').trim();
  if (!raw) return DEFAULT_CLASS_WEEKDAYS;

  const days = [
    ...new Set(
      raw
        .split(',')
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isInteger(value) && value >= 0 && value <= 6),
    ),
  ].sort((a, b) => a - b);

  return days.length > 0 ? days : DEFAULT_CLASS_WEEKDAYS;
}

const CLASS_WEEKDAYS = readClassWeekdays();

function weekdayOf(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function isClassDay(year, month, day) {
  return CLASS_WEEKDAYS.includes(weekdayOf(year, month, day));
}

/** Primer día de clase a partir de la fecha indicada (incluida). */
function nextClassDay(year, month, day) {
  const cursor = new Date(Date.UTC(year, month - 1, day));
  for (let step = 0; step < 14; step += 1) {
    if (CLASS_WEEKDAYS.includes(cursor.getUTCDay())) {
      return {
        year: cursor.getUTCFullYear(),
        month: cursor.getUTCMonth() + 1,
        day: cursor.getUTCDate(),
      };
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return { year, month, day };
}

/**
 * Fecha (YYYY-MM-DD) de la clase vigente: la de hoy si hoy hay clase y todavía
 * se puede confirmar; si no, la del próximo día de clase. Los días sin clase
 * (martes y jueves) se saltan, así que nunca se ofrece una clase inexistente.
 */
function activeClassDate(timeZone) {
  const now = timeZoneParts(new Date(), timeZone);
  const beforeCutoff =
    now.hour < CUTOFF.hour || (now.hour === CUTOFF.hour && now.minute < CUTOFF.minute);

  if (isClassDay(now.year, now.month, now.day) && beforeCutoff) {
    return `${now.year}-${pad(now.month)}-${pad(now.day)}`;
  }

  const next = nextClassDay(now.year, now.month, now.day + 1);
  return `${next.year}-${pad(next.month)}-${pad(next.day)}`;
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

/** Identificador del teléfono que confirma: solo ese teléfono puede cancelar. */
function cleanOwnerToken(value) {
  const token = String(value ?? '').trim();
  return /^[A-Za-z0-9_-]{8,64}$/.test(token) ? token : null;
}

function readOwnerToken(request, url) {
  return cleanOwnerToken(request.headers['x-owner-token'] ?? url.searchParams.get('owner'));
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
    sendJson(response, 200, { ok: true, ...storage.describe() });
    return true;
  }

  if (pathname === '/api/classes' && request.method === 'GET') {
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    sendJson(response, 200, {
      time_zone: timeZone,
      class_weekdays: CLASS_WEEKDAYS,
      classes: activeClasses(timeZone),
    });
    return true;
  }

  if (pathname === '/api/confirmations' && request.method === 'GET') {
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    const classIds = activeClasses(timeZone).map((row) => row.id);
    const ownerToken = readOwnerToken(request, url);
    const rows = await storage.listConfirmations(classIds);
    // El token de cada teléfono nunca sale del servidor: solo se marca cuáles son "mías".
    const confirmations = rows.map((row) => {
      const { owner_token: rowOwner, ...rest } = row;
      return { ...rest, mine: Boolean(ownerToken && rowOwner && rowOwner === ownerToken) };
    });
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

    const timeZone = await resolveTimeZone(body.tz);
    const classes = activeClasses(timeZone);
    const target = classes.find((row) => row.id === body.class_id);
    const studentName = cleanName(body.student_name);
    const ownerToken = cleanOwnerToken(body.owner_token);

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

    const rowsForClass = await storage.listConfirmations([target.id]);
    if (rowsForClass.length >= target.max_capacity) {
      sendJson(response, 409, { error: 'Ya no quedan lugares en esta clase.' });
      return true;
    }
    if (rowsForClass.some((row) => normalizeName(row.student_name) === normalizeName(studentName))) {
      sendJson(response, 409, { error: 'Ese nombre ya tiene un lugar confirmado en esta clase.' });
      return true;
    }

    const confirmation = await storage.addConfirmation({
      class_id: target.id,
      student_name: studentName,
      owner_token: ownerToken,
    });
    const { owner_token: _ownerToken, ...safeConfirmation } = confirmation ?? {};
    sendJson(response, 201, { confirmation: { ...safeConfirmation, mine: true } });
    return true;
  }

  if (pathname.startsWith('/api/confirmations/') && request.method === 'DELETE') {
    const id = decodeURIComponent(pathname.slice('/api/confirmations/'.length));
    const existing = await storage.getConfirmation(id);
    if (!existing) {
      sendJson(response, 404, { error: 'Esa confirmación ya no existe.' });
      return true;
    }

    // Solo el teléfono que confirmó puede cancelar. Las confirmaciones viejas
    // (sin dueño guardado) se aceptan con el nombre exacto de la lista.
    const ownerToken = readOwnerToken(request, url);
    const rowOwner = existing.owner_token ?? null;
    const ownsRow = Boolean(ownerToken && rowOwner && rowOwner === ownerToken);
    const requestedName = normalizeName(url.searchParams.get('name'));
    const claimsLegacy =
      !rowOwner &&
      requestedName.length >= 3 &&
      requestedName === normalizeName(existing.student_name);
    if (!ownsRow && !claimsLegacy) {
      sendJson(response, 403, { error: 'Solo puedes cancelar tu propia asistencia.' });
      return true;
    }
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    const target = activeClasses(timeZone).find((row) => row.id === existing.class_id);
    if (target && confirmationsClosed(target.date, timeZone)) {
      sendJson(response, 403, { error: 'La lista de esa clase ya está cerrada (18:30).' });
      return true;
    }
    await storage.removeConfirmation(id);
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
    if (response.headersSent) {
      response.end();
      return;
    }
    if (error?.code === 'STORAGE_UNAVAILABLE') {
      sendJson(response, 503, {
        error: 'La base de datos no responde en este momento. Inténtalo otra vez en un minuto.',
      });
      return;
    }
    sendJson(response, 500, { error: 'Error interno del servidor.' });
  }
});

async function start() {
  await storage.init();
  console.log('[datos] almacenamiento:', JSON.stringify(storage.describe()));
  server.listen(PORT, HOST, () => {
    console.log(`[dojo] escuchando en http://${HOST}:${PORT}`);
  });
}

start().catch((error) => {
  console.error('[dojo] no se pudo iniciar:', error);
  process.exit(1);
});
