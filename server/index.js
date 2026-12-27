import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';
import { createStorage } from './storage.js';

/**
 * Servidor del dojo: sirve la app (dist) y una API compartida.
 * Todas las confirmaciones viven aquí, así que cualquier teléfono ve la misma lista.
 */

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const DIST_DIR = path.join(process.cwd(), 'dist');

/** Confirmar asistencia: hasta las 17:00 del día de la clase. */
const CONFIRM_CUTOFF = readCutoff(process.env.DOJO_CONFIRM_CUTOFF, { hour: 17, minute: 0 });
/** Cancelar una asistencia ya confirmada: hasta las 16:40 del día de la clase. */
const CANCEL_CUTOFF = readCutoff(process.env.DOJO_CANCEL_CUTOFF, { hour: 16, minute: 40 });
const CONFIRM_CUTOFF_LABEL = formatCutoff(CONFIRM_CUTOFF);
const CANCEL_CUTOFF_LABEL = formatCutoff(CANCEL_CUTOFF);
const DEFAULT_TIME_ZONE = 'America/Caracas';
const MAX_CAPACITY = 35;
const INSTRUCTOR = 'Sensei Felipe';
const LOCATION = 'Dojo Kemono · Sala principal';

/** Tipos de evento que puede publicar el sensei. */
const EVENT_KINDS = [
  { key: 'torneo', label: 'Torneo' },
  { key: 'examen', label: 'Examen de grado' },
  { key: 'convivencia', label: 'Convivencia' },
];
const EVENT_KIND_KEYS = EVENT_KINDS.map((row) => row.key);
const EVENT_TITLE_MAX = 80;
const EVENT_INFO_MAX = 600;
/** Foto del evento: data URL comprimida o enlace corto. */
const EVENT_IMAGE_MAX = 900 * 1024;
const EVENT_BODY_MAX = EVENT_IMAGE_MAX + 16 * 1024;
/**
 * Código del sensei para publicar o borrar eventos.
 * Se puede cambiar sin tocar el código con la variable DOJO_TEACHER_PIN.
 */
const TEACHER_PIN = String(process.env.DOJO_TEACHER_PIN || 'kemono').trim();
/** Versión visible en el pie de la app: sirve para saber si ya se actualizó. */
const APP_VERSION = 'v21 · 17 dic';
/** 19:00 → Clase Niños · 20:00 → Clase Juveniles */
const CLASS_TEMPLATES = [
  { key: 'ninos', title: 'Clase Niños', hour: 19 },
  { key: 'juveniles', title: 'Clase Juveniles', hour: 20 },
];

/* ------------------------------- almacenamiento ------------------------------ */

/** Supabase si hay credenciales; si no, archivo local. La API es la misma. */
const storage = createStorage();

/* --------------------------------- google ---------------------------------- */

/**
 * Entrar con Google.
 *
 * El botón oficial devuelve un token firmado por Google. Aquí se comprueba la
 * firma con las llaves públicas de Google, que el token sea para esta app y que
 * el correo venga verificado. Sin el identificador público de la app, el botón
 * no aparece y todo lo demás sigue funcionando igual.
 */
const GOOGLE_CLIENT_ID = String(
  process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '',
).trim();
const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

let googleKeysCache = { keys: [], fetchedAt: 0 };

async function googlePublicKeys() {
  const stillFresh = Date.now() - googleKeysCache.fetchedAt < 60 * 60 * 1000;
  if (stillFresh && googleKeysCache.keys.length > 0) return googleKeysCache.keys;

  const certsResponse = await fetch(GOOGLE_CERTS_URL, { cache: 'no-store' });
  if (!certsResponse.ok) throw new Error('Google no respondió al comprobar la cuenta.');
  const body = await certsResponse.json();
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  if (keys.length === 0) throw new Error('Google no entregó sus llaves de firma.');
  googleKeysCache = { keys, fetchedAt: Date.now() };
  return keys;
}

function decodeBase64Url(part) {
  return Buffer.from(String(part).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

/** Devuelve { email, name } o lanza un error explicando por qué no sirve. */
async function verifyGoogleCredential(credential) {
  const parts = String(credential ?? '').split('.');
  if (parts.length !== 3) throw new Error('Google devolvió una respuesta incompleta.');
  const [rawHeader, rawPayload, rawSignature] = parts;

  let header;
  let payload;
  try {
    header = JSON.parse(decodeBase64Url(rawHeader).toString('utf8'));
    payload = JSON.parse(decodeBase64Url(rawPayload).toString('utf8'));
  } catch {
    throw new Error('No pudimos leer la respuesta de Google.');
  }
  if (header?.alg !== 'RS256') throw new Error('Google devolvió una firma que no reconocemos.');

  const keys = await googlePublicKeys();
  const jwk = keys.find((key) => key.kid === header.kid);
  if (!jwk?.n || !jwk?.e) throw new Error('Google no entregó una llave válida.');

  const publicKey = crypto.createPublicKey({
    key: { kty: jwk.kty || 'RSA', n: jwk.n, e: jwk.e },
    format: 'jwk',
  });
  const signatureOk = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${rawHeader}.${rawPayload}`),
    publicKey,
    decodeBase64Url(rawSignature),
  );
  if (!signatureOk) throw new Error('La firma de Google no es válida.');

  if (!GOOGLE_CLIENT_ID || payload.aud !== GOOGLE_CLIENT_ID) {
    throw new Error('Ese acceso de Google no es para esta app.');
  }
  if (!GOOGLE_ISSUERS.has(payload.iss)) throw new Error('El acceso no viene de Google.');
  if (Number(payload.exp) * 1000 < Date.now()) throw new Error('El acceso de Google venció.');
  if (payload.email_verified === false) throw new Error('Tu correo de Google no está verificado.');

  const email = String(payload.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Google no entregó un correo válido.');
  }
  const name = String(payload.name ?? '').trim().slice(0, 60);
  return { email, name };
}

/* ---------------------------------- horarios --------------------------------- */

function pad(value) {
  return String(value).padStart(2, '0');
}

/** Lee un límite "HH:MM" de una variable de entorno; si no es válido usa el del dojo. */
function readCutoff(envValue, fallback) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(envValue ?? '').trim());
  if (!match) return fallback;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function formatCutoff(cutoff) {
  return `${pad(cutoff.hour)}:${pad(cutoff.minute)}`;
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

/* ---------------------------------- eventos --------------------------------- */

function eventKindLabel(kind) {
  return EVENT_KINDS.find((row) => row.key === kind)?.label ?? 'Evento';
}

/** Compara el código del sensei sin delatar cuánto se acertó. */
function pinMatches(candidate) {
  const given = Buffer.from(String(candidate ?? ''));
  const expected = Buffer.from(TEACHER_PIN);
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(given, expected);
}

/** Freno simple a quien intente adivinar el código a la fuerza. */
const pinAttempts = new Map();
const PIN_MAX_ATTEMPTS = 5;
const PIN_BLOCK_MS = 60_000;

function pinBlocked(ip) {
  const entry = pinAttempts.get(ip);
  if (!entry?.blockedUntil) return false;
  if (entry.blockedUntil > Date.now()) return true;
  pinAttempts.delete(ip);
  return false;
}

function registerPinFailure(ip) {
  const entry = pinAttempts.get(ip) ?? { count: 0, blockedUntil: 0 };
  entry.count += 1;
  if (entry.count >= PIN_MAX_ATTEMPTS) {
    entry.blockedUntil = Date.now() + PIN_BLOCK_MS;
    entry.count = 0;
  }
  pinAttempts.set(ip, entry);
}

function readTeacherPin(request, url) {
  return String(request.headers['x-teacher-pin'] ?? url.searchParams.get('pin') ?? '');
}

/* --------------------------------- ranking ---------------------------------- */

/** Categorías y ramas del ranking: cada combinación es un ranking independiente. */
const RANKING_CATEGORIES = [
  { key: 'ninos', label: 'Niños' },
  { key: 'juveniles', label: 'Juveniles' },
  { key: 'adultos', label: 'Adultos' },
];
const RANKING_GENDERS = [
  { key: 'masculino', label: 'Masculino' },
  { key: 'femenino', label: 'Femenino' },
];
const RANKING_CATEGORY_KEYS = RANKING_CATEGORIES.map((row) => row.key);
const RANKING_GENDER_KEYS = RANKING_GENDERS.map((row) => row.key);
const RANKING_RECORD_KINDS = [
  { key: 'participant', label: 'Participó en torneo' },
  { key: 'win', label: 'Combate ganado' },
  { key: 'loss', label: 'Combate perdido' },
  { key: 'extra', label: 'Otro resultado' },
];
const RANKING_KIND_KEYS = RANKING_RECORD_KINDS.map((row) => row.key);
/** Puntuación inicial (editable por el profesor desde la app). */
const DEFAULT_RANKING_CONFIG = { tournament: 10, win: 5, loss: 0, extras: [] };
const RANKING_EXTRAS_MAX = 20;
const RANKING_BODY_MAX = 480 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isSenpai(user) {
  return Boolean(user && String(user.role ?? '') === 'SENPAI');
}

/**
 * Permiso administrativo: hace falta una sesión abierta de una cuenta SENPAI
 * autorizada en la base de datos Y el código del sensei. Un alumno (o alguien
 * sin sesión) nunca pasa, aunque escriba el código. Devuelve false y responde.
 */
async function senpaiAllowed(request, response, url, body) {
  const user = await sessionUser(request, url);
  if (!user) {
    sendJson(response, 401, {
      error: 'Entra con tu cuenta de Senpai para hacer cambios administrativos.',
    });
    return false;
  }
  if (!isSenpai(user)) {
    sendJson(response, 403, {
      error: 'Solo la cuenta del Senpai puede hacer cambios administrativos.',
    });
    return false;
  }
  const ip = request.socket.remoteAddress ?? 'desconocido';
  if (pinBlocked(ip)) {
    sendJson(response, 429, {
      error: 'Demasiados intentos con el código. Espera un minuto e inténtalo otra vez.',
    });
    return false;
  }
  const candidate = body && typeof body === 'object' && 'pin' in body
    ? body.pin
    : readTeacherPin(request, url);
  if (!pinMatches(candidate)) {
    registerPinFailure(ip);
    sendJson(response, 403, { error: 'Código del sensei incorrecto.' });
    return false;
  }
  pinAttempts.delete(ip);
  return true;
}

function readRankingPoints(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 1000) return null;
  return number;
}

/** Configuración de puntos editable por el profesor. Devuelve { config } o { error }. */
function readRankingConfig(value) {
  const raw = value && typeof value === 'object' ? value : {};
  const tournament = readRankingPoints(raw.tournament, DEFAULT_RANKING_CONFIG.tournament);
  const win = readRankingPoints(raw.win, DEFAULT_RANKING_CONFIG.win);
  const loss = readRankingPoints(raw.loss, DEFAULT_RANKING_CONFIG.loss);
  if (tournament === null || win === null || loss === null) {
    return { error: 'Los puntos por torneo, combate ganado y combate perdido deben ser enteros de 0 a 1000.' };
  }
  const extrasIn = Array.isArray(raw.extras) ? raw.extras : [];
  if (extrasIn.length > RANKING_EXTRAS_MAX) {
    return { error: 'Puedes agregar hasta 20 resultados adicionales.' };
  }
  const extras = [];
  const usedIds = new Set();
  for (const item of extrasIn) {
    const label = cleanShortText(item?.label, 40);
    if (label.length < 2) {
      return { error: 'Cada resultado adicional necesita un nombre de 2 a 40 letras.' };
    }
    const points = readRankingPoints(item?.points, null);
    if (points === null) {
      return { error: 'Los puntos de cada resultado adicional deben ser enteros de 0 a 1000.' };
    }
    const base = cleanShortText(item?.id, 32).toLowerCase().replace(/[^a-z0-9_-]/g, '');
    let id = base;
    if (!id || usedIds.has(id)) id = `extra-${crypto.randomUUID().slice(0, 8)}`;
    usedIds.add(id);
    extras.push({ id, label, points });
  }
  return { config: { tournament, win, loss, extras } };
}

async function rankingConfig() {
  let stored = null;
  try {
    stored = await storage.getRankingConfig();
  } catch (error) {
    console.warn('[ranking] no se pudo leer la puntuación guardada:', error.message);
  }
  if (!stored) return DEFAULT_RANKING_CONFIG;
  return readRankingConfig(stored).config ?? DEFAULT_RANKING_CONFIG;
}

/** Puntos que aporta un resultado según la configuración vigente. */
function recordPoints(record, config, extrasById) {
  if (record.kind === 'win') return config.win;
  if (record.kind === 'loss') return config.loss;
  if (record.kind === 'extra') return extrasById.get(record.extra_rule_id)?.points ?? 0;
  return 0;
}

function rankingYears(records, timeZone) {
  const current = Number(todayInZone(timeZone).slice(0, 4));
  const years = new Set([current]);
  for (const row of records) {
    const text = String(row.record_date ?? '').slice(0, 4);
    if (/^\d{4}$/.test(text)) years.add(Number(text));
  }
  return [...years].sort((a, b) => b - a);
}

function publicCompetitor(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    gender: row.gender,
    avatar: row.avatar ?? '',
  };
}

/**
 * Calcula el ranking de un año: puntos = torneos disputados × puntos por torneo
 * + combates ganados × puntos por victoria + combates perdidos × puntos por
 * derrota + puntos de los resultados adicionales. Se ordena de mayor a menor
 * puntuación (empate: más victorias, menos derrotas y luego por nombre).
 */
function buildRankingView({ competitors, records, config, year }) {
  const extrasById = new Map(config.extras.map((rule) => [rule.id, rule]));
  const prefix = `${year}-`;
  const byCompetitor = new Map();
  for (const row of competitors) byCompetitor.set(row.id, []);
  for (const row of records) {
    if (!String(row.record_date ?? '').startsWith(prefix)) continue;
    const list = byCompetitor.get(row.competitor_id);
    if (list) list.push(row);
  }
  const categories = RANKING_CATEGORIES.map((category) => ({
    key: category.key,
    label: category.label,
    genders: RANKING_GENDERS.map((gender) => {
      const rows = competitors
        .filter((row) => row.category === category.key && row.gender === gender.key)
        .map((row) => {
          const own = byCompetitor.get(row.id) ?? [];
          const tournamentIds = new Set();
          for (const item of own) {
            if (item.tournament_id) tournamentIds.add(item.tournament_id);
          }
          let wins = 0;
          let losses = 0;
          let extraPoints = 0;
          for (const item of own) {
            if (item.kind === 'win') wins += 1;
            else if (item.kind === 'loss') losses += 1;
            else if (item.kind === 'extra') extraPoints += recordPoints(item, config, extrasById);
          }
          const tournaments = tournamentIds.size;
          const points =
            tournaments * config.tournament + wins * config.win + losses * config.loss + extraPoints;
          return {
            id: row.id,
            name: row.name,
            avatar: row.avatar ?? '',
            category: row.category,
            gender: row.gender,
            tournaments,
            wins,
            losses,
            points,
          };
        })
        .sort(
          (a, b) =>
            b.points - a.points ||
            b.wins - a.wins ||
            a.losses - b.losses ||
            a.name.localeCompare(b.name, 'es'),
        );
      return {
        key: gender.key,
        label: gender.label,
        competitors: rows.map((row, index) => ({
          ...row,
          position: index + 1,
          position_label: `TOP ${index + 1}`,
        })),
      };
    }),
  }));
  return { categories };
}

function readRankingYear(raw, years) {
  const requested = Number(raw);
  return years.includes(requested) ? requested : years[0];
}

/** Resultado tal como se muestra en el panel del profesor y en el historial. */
function rankingRecordView(row, config, extrasById, tournamentNames) {
  return {
    id: row.id,
    competitor_id: row.competitor_id,
    tournament_id: row.tournament_id ?? null,
    tournament_name: row.tournament_id ? tournamentNames.get(row.tournament_id) ?? '' : '',
    kind: row.kind,
    kind_label: RANKING_RECORD_KINDS.find((item) => item.key === row.kind)?.label ?? 'Resultado',
    extra_rule_id: row.extra_rule_id ?? '',
    label: row.label ?? '',
    notes: row.notes ?? '',
    date: row.record_date,
    points: recordPoints(row, config, extrasById),
  };
}

/** Valida los datos de un resultado; devuelve { fields } o { error }. */
function readRankingRecord(body, config, competitor, tournaments, timeZone) {
  const kind = String(body.kind ?? '').trim();
  if (!RANKING_KIND_KEYS.includes(kind)) {
    return { error: 'Elige el tipo de resultado.' };
  }
  const tournamentId = body.tournament_id ? String(body.tournament_id).trim() : null;
  if (kind === 'participant' && !tournamentId) {
    return { error: 'Elige el torneo en el que participó.' };
  }
  if (tournamentId && !tournaments.some((row) => row.id === tournamentId)) {
    return { error: 'Ese torneo ya no existe.' };
  }
  const date = normalizeEventDate(body.date || todayInZone(timeZone));
  if (!date) {
    return { error: 'Elige una fecha válida para el resultado.' };
  }
  let extraRuleId = '';
  let label = cleanShortText(body.label, 80);
  if (kind === 'extra') {
    const rule = config.extras.find((item) => item.id === String(body.extra_rule_id ?? ''));
    if (!rule) {
      return { error: 'Elige un resultado adicional configurado en Puntuación.' };
    }
    extraRuleId = rule.id;
    label = label || rule.label;
  }
  const notes = cleanShortText(body.notes, 300);
  return {
    fields: {
      competitor_id: competitor.id,
      tournament_id: tournamentId,
      kind,
      extra_rule_id: extraRuleId,
      label,
      notes,
      record_date: date,
    },
  };
}

/** Fecha del evento en formato YYYY-MM-DD, o null si no es una fecha real. */
function normalizeEventDate(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const [year, month, day] = text.split('-').map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return text;
}

function readClock(value, max) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > max) return null;
  return number;
}

function todayInZone(timeZone) {
  const now = timeZoneParts(new Date(), timeZone);
  return `${now.year}-${pad(now.month)}-${pad(now.day)}`;
}

/** El evento ya comenzó: se deja de mostrar como próximo y cierra postulaciones. */
function eventStarted(event, timeZone) {
  const now = timeZoneParts(new Date(), timeZone);
  const today = `${now.year}-${pad(now.month)}-${pad(now.day)}`;
  if (event.event_date < today) return true;
  if (event.event_date > today) return false;
  const hour = Number(event.start_hour);
  const minute = Number(event.start_minute);
  return now.hour > hour || (now.hour === hour && now.minute >= minute);
}

/** Forma pública de un evento (sin datos internos) con su número de postulados. */
/**
 * Foto del evento: acepta una imagen comprimida (data URL) o un enlace https.
 * Devuelve { value } o { error } con un mensaje para el sensei.
 */
function readEventImage(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return { value: '' };
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(raw)) {
    if (raw.length > EVENT_IMAGE_MAX) {
      return { error: 'La foto es muy grande. Elige una imagen más pequeña.' };
    }
    return { value: raw };
  }
  if (/^https?:\/\/\S+$/i.test(raw) && raw.length <= 500) return { value: raw };
  return { error: 'La foto debe ser una imagen o un enlace que empiece con https://' };
}

function publicEvent(event, timeZone, signupCount) {
  return {
    id: event.id,
    kind: event.kind,
    kind_label: eventKindLabel(event.kind),
    title: event.title,
    date: event.event_date,
    hour: Number(event.start_hour),
    minute: Number(event.start_minute),
    info: event.info ?? '',
    image_url: event.image_url ?? '',
    created_at: event.created_at,
    signup_count: signupCount,
    past: eventStarted(event, timeZone),
  };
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
  const beforeCutoff = !isPastCutoff(now, CONFIRM_CUTOFF);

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

/** ¿La hora del dojo ya llegó al límite indicado? */
function isPastCutoff(now, cutoff) {
  return now.hour > cutoff.hour || (now.hour === cutoff.hour && now.minute >= cutoff.minute);
}

/** Compara la fecha de la clase con hoy del dojo y aplica el límite horario. */
function closedAfterCutoff(classDate, timeZone, cutoff) {
  const now = timeZoneParts(new Date(), timeZone);
  const today = `${now.year}-${pad(now.month)}-${pad(now.day)}`;
  if (classDate < today) return true;
  if (classDate > today) return false;
  return isPastCutoff(now, cutoff);
}

/** ¿Ya cerraron las confirmaciones para esa fecha de clase? (17:00 hora del dojo) */
function confirmationsClosed(classDate, timeZone) {
  return closedAfterCutoff(classDate, timeZone, CONFIRM_CUTOFF);
}

/** ¿Ya cerró la opción de cancelar la asistencia? (16:40 hora del dojo) */
function cancellationsClosed(classDate, timeZone) {
  return closedAfterCutoff(classDate, timeZone, CANCEL_CUTOFF);
}

/** Fecha (YYYY-MM-DD) que llevan los ids de clase: ninos-2026-12-04. */
function classDateFromId(classId) {
  const match = /(\d{4}-\d{2}-\d{2})$/.exec(String(classId ?? ''));
  return match ? match[1] : null;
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

/**
 * Dos nombres son de la misma persona si uno contiene al otro o empiezan igual:
 * así "Ema" encuentra la cuenta "Emanuel Boscan" y el círculo muestra su foto.
 */
function namesRelated(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  const firstA = a.split(' ')[0];
  const firstB = b.split(' ')[0];
  if (!firstA || !firstB) return false;
  return firstA.startsWith(firstB) || firstB.startsWith(firstA);
}

/** Identificador del teléfono que confirma: solo ese teléfono puede cancelar. */
function cleanOwnerToken(value) {
  const token = String(value ?? '').trim();
  return /^[A-Za-z0-9_-]{8,64}$/.test(token) ? token : null;
}

function readOwnerToken(request, url) {
  return cleanOwnerToken(request.headers['x-owner-token'] ?? url.searchParams.get('owner'));
}

/* ---------------------------------- cuentas --------------------------------- */

/** Foto de perfil: imagen ya comprimida en el teléfono (data URL) o un enlace. */
const AVATAR_IMAGE_MAX = 400 * 1024;
const USER_BODY_MAX = AVATAR_IMAGE_MAX + 16 * 1024;
/** Cuánto dura la sesión abierta en un teléfono. */
const SESSION_DAYS = 60;
const MIN_PASSWORD_LENGTH = 6;
const MAX_AGE = 100;
const MIN_AGE = 3;
const scrypt = promisify(crypto.scrypt);

/** Opciones que se ofrecen en el formulario; se guardan como texto libre. */
const USER_CATEGORIES = ['Niños', 'Juveniles', 'Adultos'];
const USER_BELTS = ['Blanco', 'Amarillo', 'Naranja', 'Verde', 'Azul', 'Marrón', 'Negro'];

function cleanEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (email.length < 5 || email.length > 120) return null;
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) return null;
  return email;
}

function cleanShortText(value, max) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
}

function readAge(value) {
  const age = Number(value);
  if (!Number.isInteger(age) || age < MIN_AGE || age > MAX_AGE) return null;
  return age;
}

/** Acepta la foto del perfil: data URL de imagen o un enlace https corto. */
function readAvatarImage(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return { value: '' };
  if (/^data:image\/(png|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(raw)) {
    if (raw.length > AVATAR_IMAGE_MAX) {
      return { error: 'La foto de perfil es muy grande. Elige una imagen más pequeña.' };
    }
    return { value: raw };
  }
  if (/^https?:\/\/\S+$/i.test(raw) && raw.length <= 500) return { value: raw };
  return { error: 'La foto de perfil debe ser una imagen o un enlace que empiece con https://' };
}

/** Contraseña guardada con scrypt y sal: nunca se guarda el texto original. */
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

async function passwordMatches(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored ?? '').split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const derived = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** Forma pública de una cuenta: sin contraseña ni hash. */
function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    age: Number(user.age) || 0,
    category: user.category ?? '',
    belt: user.belt ?? '',
    avatar: user.avatar ?? '',
    role: isSenpai(user) ? 'SENPAI' : 'ALUMNO',
    created_at: user.created_at,
  };
}

function readUserToken(request, url) {
  const token = String(request.headers['x-user-token'] ?? url.searchParams.get('session') ?? '')
    .trim();
  return /^[a-f0-9]{32,128}$/i.test(token) ? token : null;
}

/** Abre una sesión nueva y devuelve el token que se queda el teléfono. */
async function openSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await storage.createSession({
    token_hash: hashToken(token),
    user_id: userId,
    expires_at: expiresAt,
  });
  return token;
}

/** Cuenta dueña de la sesión del teléfono, o null si no hay sesión válida. */
async function sessionUser(request, url) {
  const token = readUserToken(request, url);
  if (!token) return null;
  const tokenHash = hashToken(token);
  const session = await storage.getSession(tokenHash);
  if (!session) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await storage.deleteSession(tokenHash).catch(() => {});
    return null;
  }
  return storage.getUser(session.user_id);
}

/** Freno simple contra quien intente adivinar contraseñas a la fuerza. */
const loginAttempts = new Map();
const LOGIN_MAX_ATTEMPTS = 8;
const LOGIN_BLOCK_MS = 5 * 60_000;

function loginBlocked(key) {
  const entry = loginAttempts.get(key);
  if (!entry?.blockedUntil) return false;
  if (entry.blockedUntil > Date.now()) return true;
  loginAttempts.delete(key);
  return false;
}

function registerLoginFailure(key) {
  const entry = loginAttempts.get(key) ?? { count: 0, blockedUntil: 0 };
  entry.count += 1;
  if (entry.count >= LOGIN_MAX_ATTEMPTS) {
    entry.blockedUntil = Date.now() + LOGIN_BLOCK_MS;
    entry.count = 0;
  }
  loginAttempts.set(key, entry);
}

function clientIp(request) {
  return String(request.socket?.remoteAddress ?? 'local');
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

async function readJsonBody(request, maxBytes = 16 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('payload demasiado grande');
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
      confirm_cutoff: CONFIRM_CUTOFF_LABEL,
      cancel_cutoff: CANCEL_CUTOFF_LABEL,
      classes: activeClasses(timeZone),
    });
    return true;
  }

  // Perfil público de un alumno: solo los datos del dojo (nombre, edad,
  // categoría, cinturón y foto). El correo y la contraseña nunca salen de aquí.
  if (pathname.startsWith('/api/people/') && request.method === 'GET') {
    const id = decodeURIComponent(pathname.slice('/api/people/'.length));
    if (!/^[0-9a-fA-F-]{36}$/.test(id)) {
      sendJson(response, 400, { error: 'Ese perfil no existe.' });
      return true;
    }
    let user = null;
    try {
      user = await storage.getUser(id);
    } catch (error) {
      console.warn('[cuentas] no se pudo leer el perfil:', error.message);
    }
    if (!user) {
      sendJson(response, 404, { error: 'Ese perfil ya no está disponible.' });
      return true;
    }
    sendJson(response, 200, {
      person: {
        id: user.id,
        name: user.name ?? '',
        age: Number(user.age) || 0,
        category: user.category ?? '',
        belt: user.belt ?? '',
        avatar: user.avatar ?? '',
      },
    });
    return true;
  }

  if (pathname === '/api/confirmations' && request.method === 'GET') {
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    const classIds = activeClasses(timeZone).map((row) => row.id);
    const ownerToken = readOwnerToken(request, url);
    const rows = await storage.listConfirmations(classIds);

    // Cuenta abierta en este teléfono: sirve para saber cuáles confirmaciones
    // son mías y para ponerle foto a las que hice antes de tener cuenta (se
    // vinculan por nombre exacto, el mismo respaldo que usa "mine").
    let viewer = null;
    try {
      viewer = await sessionUser(request, url);
    } catch {
      viewer = null;
    }
    const viewerName = normalizeName(viewer?.name ?? '');
    if (viewer && (viewerName || ownerToken)) {
      for (const row of rows) {
        if (row.user_id) continue;
        const rowName = normalizeName(row.student_name);
        const sameName = Boolean(viewerName) && rowName === viewerName;
        // Confirmaciones hechas en este mismo teléfono: se vinculan aunque el
        // nombre se haya escrito más corto, para que salga la foto de la cuenta.
        const samePhone =
          Boolean(ownerToken && row.owner_token && row.owner_token === ownerToken) &&
          namesRelated(rowName, viewerName);
        if (!sameName && !samePhone) continue;
        row.user_id = viewer.id;
        try {
          await storage.attachConfirmationUser(row.id, viewer.id);
        } catch (error) {
          console.warn('[cuentas] no se pudo vincular una confirmación con su cuenta:', error.message);
        }
      }
    }

    // Foto de perfil de quien confirmó: así el círculo de la lista muestra su cara.
    const userIds = [...new Set(rows.map((row) => row.user_id).filter(Boolean))];
    let avatars = new Map();
    if (userIds.length > 0) {
      try {
        const people = await storage.listUsersByIds(userIds);
        avatars = new Map(people.map((person) => [person.id, person.avatar ?? '']));
      } catch (error) {
        console.warn('[cuentas] no se pudieron leer las fotos:', error.message);
      }
    }
    // El token de cada teléfono nunca sale del servidor: solo se marca cuáles son "mías".
    const confirmations = rows.map((row) => {
      const { owner_token: rowOwner, ...rest } = row;
      return {
        ...rest,
        avatar: rest.user_id ? avatars.get(rest.user_id) ?? '' : '',
        mine: Boolean(ownerToken && rowOwner && rowOwner === ownerToken),
      };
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
    const ownerToken = cleanOwnerToken(body.owner_token);
    // Si la persona está con su cuenta abierta, la confirmación queda a su
    // nombre y con su foto de perfil; si no, se usa el nombre escrito a mano.
    let account = null;
    try {
      account = await sessionUser(request, url);
    } catch {
      account = null;
    }
    // El Senpai puede administrar la asistencia: con su sesión y su código
    // puede confirmar a un alumno aunque la hora de cierre ya haya pasado.
    let adminForStudent = false;
    if (isSenpai(account) && body.student_name) {
      const adminIp = request.socket.remoteAddress ?? 'desconocido';
      const adminPin = body.pin ?? readTeacherPin(request, url);
      if (!pinBlocked(adminIp) && pinMatches(adminPin)) {
        pinAttempts.delete(adminIp);
        adminForStudent = true;
      }
    }
    const studentName = adminForStudent
      ? cleanName(body.student_name)
      : account?.name?.trim()
        ? account.name
        : cleanName(body.student_name);

    if (!target) {
      sendJson(response, 404, { error: 'Esa clase ya no está disponible.' });
      return true;
    }
    if (studentName.length < 3 || studentName.length > 60) {
      sendJson(response, 400, { error: 'Escribe tu nombre y apellido (entre 3 y 60 letras).' });
      return true;
    }
    if (!adminForStudent && confirmationsClosed(target.date, timeZone)) {
      sendJson(response, 403, {
        error: `Las confirmaciones cerraron a las ${CONFIRM_CUTOFF_LABEL}.`,
      });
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
      owner_token: adminForStudent ? null : ownerToken,
      user_id: adminForStudent ? null : (account?.id ?? null),
    });
    const { owner_token: _ownerToken, ...safeConfirmation } = confirmation ?? {};
    sendJson(response, 201, {
      confirmation: {
        ...safeConfirmation,
        avatar: adminForStudent ? '' : (account?.avatar ?? ''),
        mine: !adminForStudent,
      },
    });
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
      // El Senpai con su sesión y su código puede administrar la asistencia y
      // quitar cualquier confirmación, sin dueño ni límite de hora. Un alumno
      // (aunque escriba el código) nunca pasa.
      const adminUser = await sessionUser(request, url).catch(() => null);
      const adminIp = request.socket.remoteAddress ?? 'desconocido';
      if (
        isSenpai(adminUser) &&
        !pinBlocked(adminIp) &&
        pinMatches(readTeacherPin(request, url))
      ) {
        pinAttempts.delete(adminIp);
        await storage.removeConfirmation(id);
        response.writeHead(204).end();
        return true;
      }
      sendJson(response, 403, { error: 'Solo puedes cancelar tu propia asistencia.' });
      return true;
    }
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    // La fecha sale del propio id de la clase, así el límite se respeta aunque la
    // clase ya no aparezca en la lista de la app.
    const classDate = classDateFromId(existing.class_id);
    if (classDate && cancellationsClosed(classDate, timeZone)) {
      sendJson(response, 403, {
        error: `Ya no puedes cancelar tu asistencia: el límite es a las ${CANCEL_CUTOFF_LABEL} del día de la clase.`,
      });
      return true;
    }
    await storage.removeConfirmation(id);
    response.writeHead(204).end();
    return true;
  }

  /* ---------------------------------- limpieza --------------------------------- */

  // Deja la app en blanco: borra todas las confirmaciones, las postulaciones y
  // los eventos publicados. Solo con el código del sensei.

  /* --------------------------------- eventos --------------------------------- */

  if (pathname === '/api/account' && request.method === 'GET') {
    const user = await sessionUser(request, url);
    if (!user) {
      sendJson(response, 401, { error: 'No hay una sesión abierta.' });
      return true;
    }
    const senpai = await storage.findSenpai().catch(() => null);
    sendJson(response, 200, {
      user: publicUser(user),
      senpai_configured: Boolean(senpai),
    });
    return true;
  }

  if (pathname === '/api/account/register' && request.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(request, USER_BODY_MAX);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }

    // Una cuenta nueva siempre nace como ALUMNO: nadie puede registrarse como
    // Senpai ni mandar su propio rol. El rol solo lo autoriza el código.
    if (body.role !== undefined) {
      sendJson(response, 403, {
        error: 'El rol de una cuenta solo lo autoriza el código del Senpai.',
      });
      return true;
    }

    const email = cleanEmail(body.email);
    const password = String(body.password ?? '');
    const name = cleanShortText(body.name, 60);
    const age = readAge(body.age);
    const category = cleanShortText(body.category, 40);
    const belt = cleanShortText(body.belt, 40);
    const avatar = readAvatarImage(body.avatar);

    if (!email) {
      sendJson(response, 400, { error: 'Escribe un correo válido, por ejemplo nombre@correo.com' });
      return true;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      sendJson(response, 400, {
        error: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`,
      });
      return true;
    }
    if (name.length < 3) {
      sendJson(response, 400, { error: 'Escribe tu nombre y apellido.' });
      return true;
    }
    if (age === null) {
      sendJson(response, 400, { error: `Escribe una edad entre ${MIN_AGE} y ${MAX_AGE} años.` });
      return true;
    }
    if (!category) {
      sendJson(response, 400, { error: 'Elige tu categoría.' });
      return true;
    }
    if (!belt) {
      sendJson(response, 400, { error: 'Elige tu cinturón.' });
      return true;
    }
    if (avatar.error) {
      sendJson(response, 400, { error: avatar.error });
      return true;
    }

    const existing = await storage.findUserByEmail(email);
    if (existing) {
      sendJson(response, 409, {
        error: 'Ya existe una cuenta con ese correo. Entra con tu contraseña.',
      });
      return true;
    }

    const user = await storage.createUser({
      email,
      password_hash: await hashPassword(password),
      name,
      age,
      category,
      belt,
      avatar: avatar.value,
    });
    const token = await openSession(user.id);
    sendJson(response, 201, { user: publicUser(user), token });
    return true;
  }

  // ¿Está disponible el botón de Google en este servidor?
  if (pathname === '/api/account/google' && request.method === 'GET') {
    sendJson(response, 200, {
      enabled: Boolean(GOOGLE_CLIENT_ID),
      client_id: GOOGLE_CLIENT_ID,
    });
    return true;
  }

  if (pathname === '/api/account/google' && request.method === 'POST') {
    if (!GOOGLE_CLIENT_ID) {
      sendJson(response, 503, { error: 'Entrar con Google todavía no está activado en el dojo.' });
      return true;
    }

    let body;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }

    let google;
    try {
      google = await verifyGoogleCredential(body.credential);
    } catch (error) {
      sendJson(response, 401, { error: error.message });
      return true;
    }

    let user = await storage.findUserByEmail(google.email);
    let created = false;
    if (!user) {
      // La cuenta nace sin contraseña: se entra con Google hasta que la persona
      // ponga una en "Editar mis datos".
      user = await storage.createUser({
        email: google.email,
        password_hash: `google:${crypto.randomBytes(24).toString('hex')}`,
        name: google.name || google.email.split('@')[0],
        age: 0,
        category: '',
        belt: '',
        avatar: '',
      });
      created = true;
    }

    const token = await openSession(user.id);
    sendJson(response, created ? 201 : 200, {
      user: publicUser(user),
      token,
      created,
      needs_profile: !user.age || !user.category || !user.belt,
    });
    return true;
  }

  if (pathname === '/api/account/login' && request.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }

    const email = cleanEmail(body.email);
    const password = String(body.password ?? '');
    const attemptKey = `${clientIp(request)}|${email ?? ''}`;

    if (loginBlocked(attemptKey)) {
      sendJson(response, 429, {
        error: 'Demasiados intentos. Espera unos minutos y vuelve a intentar.',
      });
      return true;
    }
    if (!email || !password) {
      sendJson(response, 400, { error: 'Escribe tu correo y tu contraseña.' });
      return true;
    }

    const user = await storage.findUserByEmail(email);
    if (!user || !(await passwordMatches(password, user.password_hash))) {
      registerLoginFailure(attemptKey);
      sendJson(response, 401, { error: 'Correo o contraseña incorrectos.' });
      return true;
    }

    loginAttempts.delete(attemptKey);
    const token = await openSession(user.id);
    sendJson(response, 200, { user: publicUser(user), token });
    return true;
  }

  if (pathname === '/api/account' && request.method === 'PATCH') {
    const current = await sessionUser(request, url);
    if (!current) {
      sendJson(response, 401, { error: 'Entra a tu cuenta para cambiar tus datos.' });
      return true;
    }

    let body;
    try {
      body = await readJsonBody(request, USER_BODY_MAX);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }

    // Un alumno no puede cambiar su propio rol (ni mandar role a escondidas).
    if (body.role !== undefined) {
      sendJson(response, 403, {
        error: 'No puedes cambiar tu rol. Solo el código del Senpai autoriza una cuenta admin.',
      });
      return true;
    }

    const fields = {};
    if (body.name !== undefined) {
      const name = cleanShortText(body.name, 60);
      if (name.length < 3) {
        sendJson(response, 400, { error: 'Escribe tu nombre y apellido.' });
        return true;
      }
      fields.name = name;
    }
    if (body.age !== undefined) {
      const age = readAge(body.age);
      if (age === null) {
        sendJson(response, 400, { error: `Escribe una edad entre ${MIN_AGE} y ${MAX_AGE} años.` });
        return true;
      }
      fields.age = age;
    }
    if (body.category !== undefined) {
      const category = cleanShortText(body.category, 40);
      if (!category) {
        sendJson(response, 400, { error: 'Elige tu categoría.' });
        return true;
      }
      fields.category = category;
    }
    if (body.belt !== undefined) {
      const belt = cleanShortText(body.belt, 40);
      if (!belt) {
        sendJson(response, 400, { error: 'Elige tu cinturón.' });
        return true;
      }
      fields.belt = belt;
    }
    if (body.avatar !== undefined) {
      const avatar = readAvatarImage(body.avatar);
      if (avatar.error) {
        sendJson(response, 400, { error: avatar.error });
        return true;
      }
      fields.avatar = avatar.value;
    }
    if (body.password !== undefined && String(body.password).length > 0) {
      const password = String(body.password);
      if (password.length < MIN_PASSWORD_LENGTH) {
        sendJson(response, 400, {
          error: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`,
        });
        return true;
      }
      fields.password_hash = await hashPassword(password);
    }

    if (Object.keys(fields).length === 0) {
      sendJson(response, 200, { user: publicUser(current) });
      return true;
    }

    const updated = await storage.updateUser(current.id, fields);
    sendJson(response, 200, { user: publicUser(updated ?? current) });
    return true;
  }

  if (pathname === '/api/account/logout' && request.method === 'POST') {
    const token = readUserToken(request, url);
    if (token) await storage.deleteSession(hashToken(token));
    sendJson(response, 200, { ok: true });
    return true;
  }

  // Autoriza una cuenta ya existente como SENPAI usando el código del sensei.
  // Solo puede existir una cuenta SENPAI: si ya hay una autorizada, ninguna
  // otra cuenta puede reclamar el rol aunque escriba el código.
  if (pathname === '/api/account/senpai' && request.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }
    const current = await sessionUser(request, url);
    if (!current) {
      sendJson(response, 401, {
        error: 'Entra a tu cuenta primero y luego escribe el código del Senpai.',
      });
      return true;
    }
    const ip = request.socket.remoteAddress ?? 'desconocido';
    if (pinBlocked(ip)) {
      sendJson(response, 429, {
        error: 'Demasiados intentos con el código. Espera un minuto e inténtalo otra vez.',
      });
      return true;
    }
    if (!pinMatches(body.pin ?? readTeacherPin(request, url))) {
      registerPinFailure(ip);
      sendJson(response, 403, { error: 'Código del sensei incorrecto.' });
      return true;
    }
    pinAttempts.delete(ip);

    const configuredEmail = String(process.env.DOJO_SENPAI_EMAIL || '').trim().toLowerCase();
    if (configuredEmail && String(current.email ?? '').toLowerCase() !== configuredEmail) {
      sendJson(response, 403, {
        error: 'El código solo autoriza la cuenta configurada del Senpai.',
      });
      return true;
    }

    const existing = await storage.findSenpai();
    if (existing && existing.id !== current.id) {
      sendJson(response, 409, {
        error: 'Ya existe una cuenta de Senpai autorizada. Pide al Senpai que administre con su cuenta.',
      });
      return true;
    }

    const updated = isSenpai(current) ? current : await storage.claimSenpai(current.id);
    if (!updated || !isSenpai(updated)) {
      sendJson(response, 409, { error: 'No se pudo autorizar la cuenta de Senpai.' });
      return true;
    }
    sendJson(response, 200, { user: publicUser(updated), senpai_configured: true });
    return true;
  }

  if (pathname === '/api/account/options' && request.method === 'GET') {
    sendJson(response, 200, { categories: USER_CATEGORIES, belts: USER_BELTS });
    return true;
  }

  if (pathname === '/api/events' && request.method === 'GET') {
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    const ownerToken = readOwnerToken(request, url);
    const rows = await storage.listEvents();
    const signups = await storage.listEventSignups(rows.map((row) => row.id));
    // El token de cada teléfono nunca sale del servidor: solo se marca lo mío.
    // Foto de perfil de cada postulado: se busca por nombre exacto, igual que en
    // las confirmaciones, para que el círculo muestre su cara y su perfil.
    let people = [];
    try {
      people = await storage.listUsers();
    } catch (error) {
      console.warn('[cuentas] no se pudieron leer los perfiles:', error.message);
    }
    const byName = new Map();
    for (const person of people) {
      const key = normalizeName(person.name ?? '');
      if (key && !byName.has(key)) byName.set(key, person);
    }
    const safeSignups = signups.map((row) => {
      const { owner_token: rowOwner, ...rest } = row;
      const person = byName.get(normalizeName(row.student_name ?? '')) ?? null;
      return {
        ...rest,
        user_id: person?.id ?? null,
        avatar: person?.avatar ?? '',
        mine: Boolean(ownerToken && rowOwner && rowOwner === ownerToken),
      };
    });
    const events = rows.map((row) =>
      publicEvent(
        row,
        timeZone,
        safeSignups.filter((signup) => signup.event_id === row.id).length,
      ),
    );
    sendJson(response, 200, { time_zone: timeZone, kinds: EVENT_KINDS, events, signups: safeSignups });
    return true;
  }

  if (pathname === '/api/events' && request.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(request, EVENT_BODY_MAX);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }

    if (!(await senpaiAllowed(request, response, url, body))) return true;

    const timeZone = await resolveTimeZone(body.tz);
    const kind = String(body.kind ?? '').trim();
    const title = String(body.title ?? '').replace(/\s+/g, ' ').trim();
    const date = normalizeEventDate(body.date);
    const hour = readClock(body.hour, 23);
    const minute = readClock(body.minute, 59);
    const info = String(body.info ?? '').trim().slice(0, EVENT_INFO_MAX);
    const image = readEventImage(body.image);

    if (image.error) {
      sendJson(response, 400, { error: image.error });
      return true;
    }

    if (!EVENT_KIND_KEYS.includes(kind)) {
      sendJson(response, 400, { error: 'Elige el tipo de evento.' });
      return true;
    }
    if (title.length < 3 || title.length > EVENT_TITLE_MAX) {
      sendJson(response, 400, { error: 'El título debe tener entre 3 y 80 letras.' });
      return true;
    }
    if (!date) {
      sendJson(response, 400, { error: 'Elige una fecha válida para el evento.' });
      return true;
    }
    if (hour === null || minute === null) {
      sendJson(response, 400, { error: 'Elige la hora del evento.' });
      return true;
    }
    if (date < todayInZone(timeZone)) {
      sendJson(response, 400, { error: 'La fecha del evento ya pasó.' });
      return true;
    }

    const created = await storage.addEvent({
      kind,
      title,
      event_date: date,
      start_hour: hour,
      start_minute: minute,
      info,
      image_url: image.value,
    });
    if (!created) {
      sendJson(response, 500, { error: 'No pudimos guardar el evento.' });
      return true;
    }
    sendJson(response, 201, { event: publicEvent(created, timeZone, 0) });
    return true;
  }

  const eventSignupMatch = /^\/api\/events\/([^/]+)\/signups\/([^/]+)$/.exec(pathname);
  if (eventSignupMatch && request.method === 'DELETE') {
    const eventId = decodeURIComponent(eventSignupMatch[1]);
    const signupId = decodeURIComponent(eventSignupMatch[2]);
    const existing = await storage.getEventSignup(signupId);
    if (!existing || existing.event_id !== eventId) {
      sendJson(response, 404, { error: 'Esa postulación ya no existe.' });
      return true;
    }

    // Solo el teléfono que se postuló puede quitar su postulación.
    const ownerToken = readOwnerToken(request, url);
    const rowOwner = existing.owner_token ?? null;
    const ownsRow = Boolean(ownerToken && rowOwner && rowOwner === ownerToken);
    const requestedName = normalizeName(url.searchParams.get('name'));
    const claimsLegacy =
      !rowOwner &&
      requestedName.length >= 3 &&
      requestedName === normalizeName(existing.student_name);
    if (!ownsRow && !claimsLegacy) {
      const adminUser = await sessionUser(request, url).catch(() => null);
      const adminIp = request.socket.remoteAddress ?? 'desconocido';
      const canAdmin =
        isSenpai(adminUser) &&
        !pinBlocked(adminIp) &&
        pinMatches(readTeacherPin(request, url));
      if (!canAdmin) {
        sendJson(response, 403, { error: 'Solo puedes quitar tu propia postulación.' });
        return true;
      }
      pinAttempts.delete(adminIp);
    }
    await storage.removeEventSignup(signupId);
    response.writeHead(204).end();
    return true;
  }

  const eventSignupsMatch = /^\/api\/events\/([^/]+)\/signups$/.exec(pathname);
  if (eventSignupsMatch && request.method === 'POST') {
    const eventId = decodeURIComponent(eventSignupsMatch[1]);
    let body;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }

    const timeZone = await resolveTimeZone(body.tz);
    const event = await storage.getEvent(eventId);
    if (!event) {
      sendJson(response, 404, { error: 'Ese evento ya no está disponible.' });
      return true;
    }

    const studentName = cleanName(body.student_name);
    const ownerToken = cleanOwnerToken(body.owner_token);
    if (studentName.length < 3 || studentName.length > 60) {
      sendJson(response, 400, { error: 'Escribe tu nombre y apellido (entre 3 y 60 letras).' });
      return true;
    }
    if (eventStarted(event, timeZone)) {
      sendJson(response, 403, {
        error: 'Este evento ya comenzó: las postulaciones están cerradas.',
      });
      return true;
    }

    // Cupos libres: no se limita el número de participantes. Solo se evita que
    // el mismo nombre quede dos veces en el mismo evento.
    const rows = await storage.listEventSignups([eventId]);
    if (rows.some((row) => normalizeName(row.student_name) === normalizeName(studentName))) {
      sendJson(response, 409, { error: 'Ese nombre ya está postulado en este evento.' });
      return true;
    }

    const signup = await storage.addEventSignup({
      event_id: eventId,
      student_name: studentName,
      owner_token: ownerToken,
    });
    const { owner_token: _signupOwner, ...safeSignup } = signup ?? {};
    sendJson(response, 201, { signup: { ...safeSignup, mine: true } });
    return true;
  }

  const eventMatch = /^\/api\/events\/([^/]+)$/.exec(pathname);
  if (eventMatch && request.method === 'PATCH') {
    // Editar un evento (fecha, hora, título, información, foto) es solo del Senpai.
    let body;
    try {
      body = await readJsonBody(request, EVENT_BODY_MAX);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }
    if (!(await senpaiAllowed(request, response, url, body))) return true;

    const id = decodeURIComponent(eventMatch[1]);
    const existing = await storage.getEvent(id);
    if (!existing) {
      sendJson(response, 404, { error: 'Ese evento ya no existe.' });
      return true;
    }

    const timeZone = await resolveTimeZone(body.tz);
    const fields = {};
    if (body.kind !== undefined) {
      const kind = String(body.kind ?? '').trim();
      if (!EVENT_KIND_KEYS.includes(kind)) {
        sendJson(response, 400, { error: 'Elige el tipo de evento.' });
        return true;
      }
      fields.kind = kind;
    }
    if (body.title !== undefined) {
      const title = String(body.title ?? '').replace(/\s+/g, ' ').trim();
      if (title.length < 3 || title.length > EVENT_TITLE_MAX) {
        sendJson(response, 400, { error: 'El título debe tener entre 3 y 80 letras.' });
        return true;
      }
      fields.title = title;
    }
    if (body.date !== undefined) {
      const date = normalizeEventDate(body.date);
      if (!date) {
        sendJson(response, 400, { error: 'Elige una fecha válida para el evento.' });
        return true;
      }
      if (date < todayInZone(timeZone)) {
        sendJson(response, 400, { error: 'La fecha del evento ya pasó.' });
        return true;
      }
      fields.event_date = date;
    }
    if (body.hour !== undefined) {
      const hour = readClock(body.hour, 23);
      if (hour === null) {
        sendJson(response, 400, { error: 'Elige la hora del evento.' });
        return true;
      }
      fields.start_hour = hour;
    }
    if (body.minute !== undefined) {
      const minute = readClock(body.minute, 59);
      if (minute === null) {
        sendJson(response, 400, { error: 'Elige la hora del evento.' });
        return true;
      }
      fields.start_minute = minute;
    }
    if (body.info !== undefined) {
      fields.info = String(body.info ?? '').trim().slice(0, EVENT_INFO_MAX);
    }
    if (body.image !== undefined) {
      const image = readEventImage(body.image);
      if (image.error) {
        sendJson(response, 400, { error: image.error });
        return true;
      }
      if (image.value) fields.image_url = image.value;
    }
    if (Object.keys(fields).length === 0) {
      const count = (await storage.listEventSignups([id])).length;
      sendJson(response, 200, { event: publicEvent(existing, timeZone, count) });
      return true;
    }

    const updated = await storage.updateEvent(id, fields);
    if (!updated) {
      sendJson(response, 500, { error: 'No pudimos guardar los cambios del evento.' });
      return true;
    }
    const count = (await storage.listEventSignups([id])).length;
    sendJson(response, 200, { event: publicEvent(updated, timeZone, count) });
    return true;
  }

  if (eventMatch && request.method === 'DELETE') {
    // Eliminar un evento es solo del Senpai (sesión SENPAI + código).
    if (!(await senpaiAllowed(request, response, url, null))) return true;

    const id = decodeURIComponent(eventMatch[1]);
    const existing = await storage.getEvent(id);
    if (!existing) {
      sendJson(response, 404, { error: 'Ese evento ya no existe.' });
      return true;
    }
    await storage.removeEvent(id);
    response.writeHead(204).end();
    return true;
  }

  /* -------------------------------- ranking -------------------------------- */

  const rankingExtrasById = (config) => new Map(config.extras.map((rule) => [rule.id, rule]));

  async function rankingPublicPayload(timeZone, yearParam) {
    const [config, competitors, tournaments, records] = await Promise.all([
      rankingConfig(),
      storage.listCompetitors(),
      storage.listTournaments(),
      storage.listRankingRecords(),
    ]);
    const extrasById = rankingExtrasById(config);
    const tournamentNames = new Map(tournaments.map((row) => [row.id, row.name]));
    const namesById = new Map(competitors.map((row) => [row.id, row.name]));
    const years = rankingYears(records, timeZone);
    const year = readRankingYear(yearParam, years);
    const view = buildRankingView({ competitors, records, config, year });
    const prefix = `${year}-`;
    const history = records
      .filter((row) => String(row.record_date ?? '').startsWith(prefix))
      .map((row) => ({
        ...rankingRecordView(row, config, extrasById, tournamentNames),
        competitor_name: namesById.get(row.competitor_id) ?? 'Competidor',
      }));
    return {
      time_zone: timeZone,
      year,
      years,
      config,
      kinds: RANKING_RECORD_KINDS,
      categories: view.categories,
      history,
    };
  }

  async function rankingAdminPayload(timeZone, yearParam) {
    const [config, competitors, tournaments, records] = await Promise.all([
      rankingConfig(),
      storage.listCompetitors(),
      storage.listTournaments(),
      storage.listRankingRecords(),
    ]);
    const extrasById = rankingExtrasById(config);
    const tournamentNames = new Map(tournaments.map((row) => [row.id, row.name]));
    const namesById = new Map(competitors.map((row) => [row.id, row.name]));
    const years = rankingYears(records, timeZone);
    const year = readRankingYear(yearParam, years);
    return {
      time_zone: timeZone,
      year,
      years,
      config,
      defaults: DEFAULT_RANKING_CONFIG,
      kinds: RANKING_RECORD_KINDS,
      categories: RANKING_CATEGORIES,
      genders: RANKING_GENDERS,
      competitors: competitors.map(publicCompetitor),
      tournaments: tournaments.map((row) => ({ id: row.id, name: row.name, date: row.event_date })),
      records: records.map((row) => ({
        ...rankingRecordView(row, config, extrasById, tournamentNames),
        competitor_name: namesById.get(row.competitor_id) ?? 'Competidor',
      })),
    };
  }

  if (pathname === '/api/ranking' && request.method === 'GET') {
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    sendJson(response, 200, await rankingPublicPayload(timeZone, url.searchParams.get('year')));
    return true;
  }

  if (pathname === '/api/ranking/admin') {
    if (request.method !== 'GET') {
      sendJson(response, 405, { error: 'Método no permitido.' });
      return true;
    }
    if (!(await senpaiAllowed(request, response, url, null))) return true;
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    sendJson(response, 200, await rankingAdminPayload(timeZone, url.searchParams.get('year')));
    return true;
  }

  if (pathname === '/api/ranking/config' && request.method === 'PUT') {
    let body;
    try {
      body = await readJsonBody(request, RANKING_BODY_MAX);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }
    if (!(await senpaiAllowed(request, response, url, body))) return true;
    const parsed = readRankingConfig(body);
    if (parsed.error) {
      sendJson(response, 400, { error: parsed.error });
      return true;
    }
    await storage.setRankingConfig(parsed.config);
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    sendJson(response, 200, {
      ok: true,
      ...(await rankingPublicPayload(timeZone, url.searchParams.get('year'))),
    });
    return true;
  }

  if (pathname === '/api/ranking/competitors' && request.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(request, RANKING_BODY_MAX);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }
    if (!(await senpaiAllowed(request, response, url, body))) return true;
    const name = cleanName(body.name);
    if (name.length < 2 || name.length > 80) {
      sendJson(response, 400, { error: 'Escribe el nombre y apellido del competidor.' });
      return true;
    }
    if (!RANKING_CATEGORY_KEYS.includes(body.category)) {
      sendJson(response, 400, { error: 'Elige la categoría del competidor.' });
      return true;
    }
    if (!RANKING_GENDER_KEYS.includes(body.gender)) {
      sendJson(response, 400, { error: 'Elige la rama del competidor.' });
      return true;
    }
    const avatar = readAvatarImage(body.avatar);
    if (avatar.error) {
      sendJson(response, 400, { error: avatar.error });
      return true;
    }
    const duplicate = (await storage.listCompetitors()).find(
      (row) =>
        normalizeName(row.name) === normalizeName(name) &&
        row.category === body.category &&
        row.gender === body.gender,
    );
    if (duplicate) {
      sendJson(response, 409, { error: 'Ya existe un competidor con ese nombre en esa categoría.' });
      return true;
    }
    const row = await storage.addCompetitor({
      name,
      category: body.category,
      gender: body.gender,
      avatar: avatar.value,
    });
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    sendJson(response, 201, {
      ok: true,
      id: row?.id,
      ...(await rankingAdminPayload(timeZone, url.searchParams.get('year'))),
    });
    return true;
  }

  const rankingCompetitorMatch = /^\/api\/ranking\/competitors\/([^/]+)$/.exec(pathname);
  if (rankingCompetitorMatch) {
    if (request.method !== 'PATCH' && request.method !== 'DELETE') {
      sendJson(response, 405, { error: 'Método no permitido.' });
      return true;
    }
    let body = {};
    if (request.method === 'PATCH') {
      try {
        body = await readJsonBody(request, RANKING_BODY_MAX);
      } catch (error) {
        sendJson(response, 400, { error: error.message });
        return true;
      }
    }
    if (!(await senpaiAllowed(request, response, url, body))) return true;
    const id = decodeURIComponent(rankingCompetitorMatch[1]);
    if (!UUID_RE.test(id)) {
      sendJson(response, 404, { error: 'Ese competidor ya no existe.' });
      return true;
    }
    const existing = await storage.getCompetitor(id);
    if (!existing) {
      sendJson(response, 404, { error: 'Ese competidor ya no existe.' });
      return true;
    }
    if (request.method === 'DELETE') {
      await storage.removeCompetitor(id);
      const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
      sendJson(response, 200, {
        ok: true,
        ...(await rankingAdminPayload(timeZone, url.searchParams.get('year'))),
      });
      return true;
    }
    const fields = {};
    if (body.name !== undefined) {
      const name = cleanName(body.name);
      if (name.length < 2 || name.length > 80) {
        sendJson(response, 400, { error: 'Escribe el nombre y apellido del competidor.' });
        return true;
      }
      fields.name = name;
    }
    if (body.category !== undefined) {
      if (!RANKING_CATEGORY_KEYS.includes(body.category)) {
        sendJson(response, 400, { error: 'Elige la categoría del competidor.' });
        return true;
      }
      fields.category = body.category;
    }
    if (body.gender !== undefined) {
      if (!RANKING_GENDER_KEYS.includes(body.gender)) {
        sendJson(response, 400, { error: 'Elige la rama del competidor.' });
        return true;
      }
      fields.gender = body.gender;
    }
    if (body.avatar !== undefined) {
      const avatar = readAvatarImage(body.avatar);
      if (avatar.error) {
        sendJson(response, 400, { error: avatar.error });
        return true;
      }
      fields.avatar = avatar.value;
    }
    const others = (await storage.listCompetitors()).filter((row) => row.id !== id);
    const nextName = fields.name ?? existing.name;
    const nextCategory = fields.category ?? existing.category;
    const nextGender = fields.gender ?? existing.gender;
    const duplicate = others.find(
      (row) =>
        normalizeName(row.name) === normalizeName(nextName) &&
        row.category === nextCategory &&
        row.gender === nextGender,
    );
    if (duplicate) {
      sendJson(response, 409, { error: 'Ya existe un competidor con ese nombre en esa categoría.' });
      return true;
    }
    await storage.updateCompetitor(id, fields);
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    sendJson(response, 200, {
      ok: true,
      ...(await rankingAdminPayload(timeZone, url.searchParams.get('year'))),
    });
    return true;
  }

  if (pathname === '/api/ranking/tournaments' && request.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(request, RANKING_BODY_MAX);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }
    if (!(await senpaiAllowed(request, response, url, body))) return true;
    const name = cleanShortText(body.name, 80);
    if (name.length < 2) {
      sendJson(response, 400, { error: 'Escribe el nombre del torneo.' });
      return true;
    }
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    const date = normalizeEventDate(body.date || todayInZone(timeZone));
    if (!date) {
      sendJson(response, 400, { error: 'Elige una fecha válida para el torneo.' });
      return true;
    }
    const row = await storage.addTournament({ name, event_date: date });
    sendJson(response, 201, {
      ok: true,
      id: row?.id,
      ...(await rankingAdminPayload(timeZone, url.searchParams.get('year'))),
    });
    return true;
  }

  const rankingTournamentMatch = /^\/api\/ranking\/tournaments\/([^/]+)$/.exec(pathname);
  if (rankingTournamentMatch) {
    if (request.method !== 'PATCH' && request.method !== 'DELETE') {
      sendJson(response, 405, { error: 'Método no permitido.' });
      return true;
    }
    let body = {};
    if (request.method === 'PATCH') {
      try {
        body = await readJsonBody(request, RANKING_BODY_MAX);
      } catch (error) {
        sendJson(response, 400, { error: error.message });
        return true;
      }
    }
    if (!(await senpaiAllowed(request, response, url, body))) return true;
    const id = decodeURIComponent(rankingTournamentMatch[1]);
    if (!UUID_RE.test(id)) {
      sendJson(response, 404, { error: 'Ese torneo ya no existe.' });
      return true;
    }
    const existing = await storage.getTournament(id);
    if (!existing) {
      sendJson(response, 404, { error: 'Ese torneo ya no existe.' });
      return true;
    }
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    if (request.method === 'DELETE') {
      await storage.removeTournament(id);
      sendJson(response, 200, {
        ok: true,
        ...(await rankingAdminPayload(timeZone, url.searchParams.get('year'))),
      });
      return true;
    }
    const fields = {};
    if (body.name !== undefined) {
      const name = cleanShortText(body.name, 80);
      if (name.length < 2) {
        sendJson(response, 400, { error: 'Escribe el nombre del torneo.' });
        return true;
      }
      fields.name = name;
    }
    if (body.date !== undefined) {
      const date = normalizeEventDate(body.date);
      if (!date) {
        sendJson(response, 400, { error: 'Elige una fecha válida para el torneo.' });
        return true;
      }
      fields.event_date = date;
    }
    await storage.updateTournament(id, fields);
    sendJson(response, 200, {
      ok: true,
      ...(await rankingAdminPayload(timeZone, url.searchParams.get('year'))),
    });
    return true;
  }

  if (pathname === '/api/ranking/records' && request.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(request, RANKING_BODY_MAX);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return true;
    }
    if (!(await senpaiAllowed(request, response, url, body))) return true;
    const competitorId = String(body.competitor_id ?? '').trim();
    if (!UUID_RE.test(competitorId)) {
      sendJson(response, 400, { error: 'Elige el competidor.' });
      return true;
    }
    const competitor = await storage.getCompetitor(competitorId);
    if (!competitor) {
      sendJson(response, 404, { error: 'Ese competidor ya no existe.' });
      return true;
    }
    const config = await rankingConfig();
    const tournaments = await storage.listTournaments();
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    const parsed = readRankingRecord(body, config, competitor, tournaments, timeZone);
    if (parsed.error) {
      sendJson(response, 400, { error: parsed.error });
      return true;
    }
    if (parsed.fields.kind === 'participant' && parsed.fields.tournament_id) {
      const already = (await storage.listRankingRecords()).some(
        (row) =>
          row.competitor_id === competitorId &&
          row.tournament_id === parsed.fields.tournament_id &&
          row.kind === 'participant',
      );
      if (already) {
        sendJson(response, 409, {
          error: 'Ese competidor ya tiene registrada su participación en ese torneo.',
        });
        return true;
      }
    }
    const row = await storage.addRankingRecord(parsed.fields);
    sendJson(response, 201, {
      ok: true,
      id: row?.id,
      ...(await rankingAdminPayload(timeZone, url.searchParams.get('year'))),
    });
    return true;
  }

  const rankingRecordMatch = /^\/api\/ranking\/records\/([^/]+)$/.exec(pathname);
  if (rankingRecordMatch) {
    if (request.method !== 'PATCH' && request.method !== 'DELETE') {
      sendJson(response, 405, { error: 'Método no permitido.' });
      return true;
    }
    let body = {};
    if (request.method === 'PATCH') {
      try {
        body = await readJsonBody(request, RANKING_BODY_MAX);
      } catch (error) {
        sendJson(response, 400, { error: error.message });
        return true;
      }
    }
    if (!(await senpaiAllowed(request, response, url, body))) return true;
    const id = decodeURIComponent(rankingRecordMatch[1]);
    if (!UUID_RE.test(id)) {
      sendJson(response, 404, { error: 'Ese resultado ya no existe.' });
      return true;
    }
    const existing = await storage.getRankingRecord(id);
    if (!existing) {
      sendJson(response, 404, { error: 'Ese resultado ya no existe.' });
      return true;
    }
    const timeZone = await resolveTimeZone(url.searchParams.get('tz'));
    if (request.method === 'DELETE') {
      await storage.removeRankingRecord(id);
      sendJson(response, 200, {
        ok: true,
        ...(await rankingAdminPayload(timeZone, url.searchParams.get('year'))),
      });
      return true;
    }
    const config = await rankingConfig();
    const tournaments = await storage.listTournaments();
    const merged = {
      kind: body.kind !== undefined ? body.kind : existing.kind,
      tournament_id:
        body.tournament_id !== undefined ? body.tournament_id : existing.tournament_id,
      extra_rule_id:
        body.extra_rule_id !== undefined ? body.extra_rule_id : existing.extra_rule_id,
      label: body.label !== undefined ? body.label : existing.label,
      notes: body.notes !== undefined ? body.notes : existing.notes,
      date: body.date !== undefined ? body.date : existing.record_date,
    };
    const parsed = readRankingRecord(
      merged,
      config,
      { id: existing.competitor_id },
      tournaments,
      timeZone,
    );
    if (parsed.error) {
      sendJson(response, 400, { error: parsed.error });
      return true;
    }
    if (parsed.fields.kind === 'participant' && parsed.fields.tournament_id) {
      const already = (await storage.listRankingRecords()).some(
        (row) =>
          row.id !== id &&
          row.competitor_id === existing.competitor_id &&
          row.tournament_id === parsed.fields.tournament_id &&
          row.kind === 'participant',
      );
      if (already) {
        sendJson(response, 409, {
          error: 'Ese competidor ya tiene registrada su participación en ese torneo.',
        });
        return true;
      }
    }
    await storage.updateRankingRecord(id, parsed.fields);
    sendJson(response, 200, {
      ok: true,
      ...(await rankingAdminPayload(timeZone, url.searchParams.get('year'))),
    });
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
