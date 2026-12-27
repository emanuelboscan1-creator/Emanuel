import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { ensureSchema, isMissingTableError } from './migrate.js';

/**
 * Guardado de las confirmaciones del dojo.
 *
 * Dos modos con la misma interfaz:
 *  - `supabase`: base de datos compartida y permanente (cuando hay credenciales).
 *  - `file`: archivo JSON local, respaldo para que la app nunca deje de funcionar.
 *
 * Interfaz: mode, init(), describe(), getTimeZone(), setTimeZone(tz),
 * listConfirmations(classIds), getConfirmation(id),
 * addConfirmation({ class_id, student_name, owner_token, user_id }), removeConfirmation(id),
 * attachConfirmationUser(id, userId),
 * listEvents(), getEvent(id), addEvent({...}), removeEvent(id),
 * listEventSignups(eventIds), getEventSignup(id),
 * addEventSignup({ event_id, student_name, owner_token }), removeEventSignup(id),
 * findUserByEmail(email), getUser(id), createUser({...}), updateUser(id, fields),
 * createSession({ token_hash, user_id, expires_at }), getSession(token_hash),
 * deleteSession(token_hash), listUsersByIds(ids).
 */

const CONFIRMATIONS_TABLE = 'dojo_confirmations';
const SETTINGS_TABLE = 'dojo_settings';
const EVENTS_TABLE = 'dojo_events';
const SIGNUPS_TABLE = 'dojo_event_signups';
const TIMEZONE_KEY = 'timezone';
const SELECT_COLUMNS =
  'select=id,class_id,student_name,created_at,owner_token,user_id';
const EVENT_COLUMNS =
  'select=id,kind,title,event_date,start_hour,start_minute,info,image_url,created_at';
const SIGNUP_COLUMNS = 'select=id,event_id,student_name,created_at,owner_token';
const USERS_TABLE = 'dojo_users';
const SESSIONS_TABLE = 'dojo_sessions';
const USER_COLUMNS = 'select=id,email,password_hash,name,age,category,belt,avatar,role,created_at';
const SESSION_COLUMNS = 'select=token_hash,user_id,expires_at';

// Limpieza pedida por el sensei: borra las confirmaciones de prueba del 2 de
// diciembre y deja la lista en cero. El corte es fijo, así que nunca puede
// borrar una confirmación hecha después de esa hora, y el marcador evita
// repetir el borrado en cada arranque.
const CLEANUP_KEY = 'limpieza_confirmaciones_2026_12_02';
const COMPETITORS_TABLE = 'dojo_competitors';
const TOURNAMENTS_TABLE = 'dojo_tournaments';
const RANKING_RECORDS_TABLE = 'dojo_ranking_records';
const RANKING_CONFIG_KEY = 'ranking_config';
const COMPETITOR_COLUMNS = 'select=id,name,category,gender,avatar,created_at,updated_at';
const TOURNAMENT_COLUMNS = 'select=id,name,event_date,created_at';
const RANKING_RECORD_COLUMNS =
  'select=id,competitor_id,tournament_id,kind,extra_rule_id,label,notes,record_date,created_at';
const CLEANUP_BEFORE = '2026-12-02T15:30:00.000Z';

function storageError(message) {
  const error = new Error(message);
  error.code = 'STORAGE_UNAVAILABLE';
  return error;
}

function readSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const key = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!url || !key) return null;
  return { url, key };
}

/* --------------------------------- supabase -------------------------------- */

function createSupabaseBackend({ url, key }) {
  const baseHeaders = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };

  async function call(pathAndQuery, init = {}) {
    let response;
    try {
      response = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
        ...init,
        headers: { ...baseHeaders, ...(init.headers ?? {}) },
        cache: 'no-store',
      });
    } catch (error) {
      throw storageError(`No pudimos conectar con la base de datos: ${error.message}`);
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw storageError(
        `La base de datos respondió ${response.status}: ${detail.slice(0, 200)}`.trim(),
      );
    }

    if (response.status === 204) return null;
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  async function runOneTimeCleanup() {
    try {
      const marker = await call(`${SETTINGS_TABLE}?select=key&key=eq.${CLEANUP_KEY}`);
      if (Array.isArray(marker) && marker.length > 0) return;

      await call(
        `${CONFIRMATIONS_TABLE}?created_at=lt.${encodeURIComponent(CLEANUP_BEFORE)}`,
        { method: 'DELETE', headers: { Prefer: 'return=minimal' } },
      );
      await call(`${SETTINGS_TABLE}?on_conflict=key`, {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([{ key: CLEANUP_KEY, value: new Date().toISOString() }]),
      });
      console.log('[datos] limpieza del 2 de diciembre: lista de confirmaciones vaciada.');
    } catch (error) {
      console.warn('[datos] no se pudo completar la limpieza:', error.message);
    }
  }

  return {
    mode: 'supabase',

    async init() {
      // Comprobamos que la tabla y la columna del dueño existan antes de usarlas;
      // si no, se crean (ver ensureSchema) o se usa el respaldo local.
      // Pedimos user_id a propósito: si la tabla es de una versión anterior sin
      // el vínculo con la cuenta, el error dispara la migración que la agrega.
      await call(`${CONFIRMATIONS_TABLE}?select=id,owner_token,user_id&limit=1`);
      await call(`${SETTINGS_TABLE}?select=key&limit=1`);
      // Los eventos también: si faltan, ensureSchema los crea al arrancar.
      // Pedimos image_url a propósito: si la tabla existe pero es de una versión
      // anterior sin la foto, el error 42703 dispara la migración que la agrega.
      await call(`${EVENTS_TABLE}?select=id,image_url&limit=1`);
      await call(`${SIGNUPS_TABLE}?select=id&limit=1`);
      // Cuentas de los alumnos: pedimos avatar a propósito para que una tabla
      // creada por una versión anterior se complete con la migración.
      // Pedimos role a propósito: si la tabla es anterior al sistema de roles,
      // el error dispara la migración que agrega la columna y sus permisos.
      await call(`${USERS_TABLE}?select=id,avatar,role&limit=1`);
      await call(`${SESSIONS_TABLE}?select=token_hash&limit=1`);
      // Ranking de competidores: si faltan las tablas, ensureSchema las crea.
      await call(`${COMPETITORS_TABLE}?select=id,avatar&limit=1`);
      await call(`${TOURNAMENTS_TABLE}?select=id&limit=1`);
      await call(`${RANKING_RECORDS_TABLE}?select=id,kind&limit=1`);
      await runOneTimeCleanup();
    },

    describe() {
      let database = url;
      try {
        database = new URL(url).host;
      } catch {
        /* url ya viene limpia */
      }
      return { mode: 'supabase', database, table: CONFIRMATIONS_TABLE };
    },

    async getTimeZone() {
      const rows = await call(`${SETTINGS_TABLE}?select=value&key=eq.${TIMEZONE_KEY}`);
      return rows?.[0]?.value ?? null;
    },

    async setTimeZone(timeZone) {
      await call(`${SETTINGS_TABLE}?on_conflict=key`, {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([{ key: TIMEZONE_KEY, value: timeZone }]),
      });
    },

    async listConfirmations(classIds) {
      if (!Array.isArray(classIds) || classIds.length === 0) return [];
      const rows = await call(
        `${CONFIRMATIONS_TABLE}?${SELECT_COLUMNS}&class_id=in.(${classIds.join(',')})&order=created_at.asc`,
      );
      return Array.isArray(rows) ? rows : [];
    },

    async getConfirmation(id) {
      const rows = await call(
        `${CONFIRMATIONS_TABLE}?${SELECT_COLUMNS}&id=eq.${encodeURIComponent(id)}`,
      );
      return rows?.[0] ?? null;
    },

    async addConfirmation({ class_id, student_name, owner_token, user_id }) {
      const rows = await call(CONFIRMATIONS_TABLE, {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify([
          {
            class_id,
            student_name,
            owner_token: owner_token ?? null,
            user_id: user_id ?? null,
          },
        ]),
      });
      return rows?.[0] ?? null;
    },

    async removeConfirmation(id) {
      const rows = await call(`${CONFIRMATIONS_TABLE}?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=representation' },
      });
      return rows?.[0] ?? null;
    },


    // Vincula una confirmación hecha sin cuenta con la cuenta del alumno
    // cuando su nombre coincide: así el círculo muestra su foto de perfil.
    async attachConfirmationUser(id, userId) {
      const rows = await call(`${CONFIRMATIONS_TABLE}?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ user_id: userId }),
      });
      return rows?.[0] ?? null;
    },

    async listEvents() {
      const rows = await call(
        `${EVENTS_TABLE}?${EVENT_COLUMNS}&order=event_date.asc,start_hour.asc,start_minute.asc`,
      );
      return Array.isArray(rows) ? rows : [];
    },

    async getEvent(id) {
      const rows = await call(`${EVENTS_TABLE}?${EVENT_COLUMNS}&id=eq.${encodeURIComponent(id)}`);
      return rows?.[0] ?? null;
    },

    async addEvent({ kind, title, event_date, start_hour, start_minute, info, image_url }) {
      const rows = await call(EVENTS_TABLE, {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify([
          { kind, title, event_date, start_hour, start_minute, info, image_url: image_url ?? '' },
        ]),
      });
      return rows?.[0] ?? null;
    },

    async updateEvent(id, fields) {
      const rows = await call(`${EVENTS_TABLE}?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(fields),
      });
      return rows?.[0] ?? null;
    },

    async removeEvent(id) {
      const rows = await call(`${EVENTS_TABLE}?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=representation' },
      });
      return rows?.[0] ?? null;
    },

    async listEventSignups(eventIds) {
      if (!Array.isArray(eventIds) || eventIds.length === 0) return [];
      const rows = await call(
        `${SIGNUPS_TABLE}?${SIGNUP_COLUMNS}&event_id=in.(${eventIds.join(',')})&order=created_at.asc`,
      );
      return Array.isArray(rows) ? rows : [];
    },

    async getEventSignup(id) {
      const rows = await call(`${SIGNUPS_TABLE}?${SIGNUP_COLUMNS}&id=eq.${encodeURIComponent(id)}`);
      return rows?.[0] ?? null;
    },

    async addEventSignup({ event_id, student_name, owner_token }) {
      const rows = await call(SIGNUPS_TABLE, {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify([{ event_id, student_name, owner_token: owner_token ?? null }]),
      });
      return rows?.[0] ?? null;
    },

    async removeEventSignup(id) {
      const rows = await call(`${SIGNUPS_TABLE}?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=representation' },
      });
      return rows?.[0] ?? null;
    },

    /* --------------------------- cuentas de alumnos --------------------------- */

    async findUserByEmail(email) {
      const rows = await call(
        `${USERS_TABLE}?${USER_COLUMNS}&email=eq.${encodeURIComponent(String(email).toLowerCase())}`,
      );
      return rows?.[0] ?? null;
    },

    async getUser(id) {
      const rows = await call(`${USERS_TABLE}?${USER_COLUMNS}&id=eq.${encodeURIComponent(id)}`);
      return rows?.[0] ?? null;
    },

    async findSenpai() {
      const rows = await call(`${USERS_TABLE}?${USER_COLUMNS}&role=eq.SENPAI&limit=1`);
      return rows?.[0] ?? null;
    },

    // Autoriza una cuenta como SENPAI solo si todavía no existe ninguna.
    // El cambio de rol ocurre dentro de dojo_claim_senpai (base de datos):
    // la columna role no se puede escribir directamente por la API REST.
    async claimSenpai(userId) {
      await call('rpc/dojo_claim_senpai', {
        method: 'POST',
        body: JSON.stringify({ p_user_id: userId }),
      });
      const row = await this.getUser(userId);
      return row && row.role === 'SENPAI' ? row : null;
    },

    async listUsersByIds(ids) {
      const list = (Array.isArray(ids) ? ids : []).filter(Boolean);
      if (list.length === 0) return [];
      const filter = list.map((id) => encodeURIComponent(id)).join(',');
      const rows = await call(`${USERS_TABLE}?select=id,name,avatar&id=in.(${filter})`);
      return Array.isArray(rows) ? rows : [];
    },
    async listUsers() {
      const rows = await call(`${USERS_TABLE}?select=id,name,avatar`);
      return Array.isArray(rows) ? rows : [];
    },

    async createUser({ email, password_hash, name, age, category, belt, avatar }) {
      const rows = await call(USERS_TABLE, {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify([
          {
            email: String(email).toLowerCase(),
            password_hash,
            name,
            age,
            category,
            belt,
            avatar: avatar ?? '',
          },
        ]),
      });
      return rows?.[0] ?? null;
    },

    async updateUser(id, fields) {
      const rows = await call(`${USERS_TABLE}?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ ...fields, updated_at: new Date().toISOString() }),
      });
      return rows?.[0] ?? null;
    },

    async createSession({ token_hash, user_id, expires_at }) {
      await call(SESSIONS_TABLE, {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify([{ token_hash, user_id, expires_at }]),
      });
      return { token_hash, user_id, expires_at };
    },

    async getSession(token_hash) {
      const rows = await call(
        `${SESSIONS_TABLE}?${SESSION_COLUMNS}&token_hash=eq.${encodeURIComponent(token_hash)}`,
      );
      return rows?.[0] ?? null;
    },

    async deleteSession(token_hash) {
      await call(`${SESSIONS_TABLE}?token_hash=eq.${encodeURIComponent(token_hash)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
      return null;
    },

    /* ------------------------------- ranking ------------------------------- */

    async getRankingConfig() {
      const rows = await call(`${SETTINGS_TABLE}?select=value&key=eq.${RANKING_CONFIG_KEY}`);
      const raw = rows?.[0]?.value;
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },

    async setRankingConfig(config) {
      await call(`${SETTINGS_TABLE}?on_conflict=key`, {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([{ key: RANKING_CONFIG_KEY, value: JSON.stringify(config) }]),
      });
      return config;
    },

    async listCompetitors() {
      const rows = await call(`${COMPETITORS_TABLE}?${COMPETITOR_COLUMNS}&order=name.asc`);
      return rows ?? [];
    },

    async getCompetitor(id) {
      const rows = await call(
        `${COMPETITORS_TABLE}?${COMPETITOR_COLUMNS}&id=eq.${encodeURIComponent(id)}`,
      );
      return rows?.[0] ?? null;
    },

    async addCompetitor(fields) {
      const rows = await call(COMPETITORS_TABLE, {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify([fields]),
      });
      return rows?.[0] ?? null;
    },

    async updateCompetitor(id, fields) {
      const rows = await call(`${COMPETITORS_TABLE}?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(fields),
      });
      return rows?.[0] ?? null;
    },

    async removeCompetitor(id) {
      // Los resultados se borran primero por si la clave foránea no tiene cascada.
      await call(`${RANKING_RECORDS_TABLE}?competitor_id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
      await call(`${COMPETITORS_TABLE}?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
      return null;
    },

    async listTournaments() {
      const rows = await call(`${TOURNAMENTS_TABLE}?${TOURNAMENT_COLUMNS}&order=event_date.desc`);
      return rows ?? [];
    },

    async getTournament(id) {
      const rows = await call(
        `${TOURNAMENTS_TABLE}?${TOURNAMENT_COLUMNS}&id=eq.${encodeURIComponent(id)}`,
      );
      return rows?.[0] ?? null;
    },

    async addTournament(fields) {
      const rows = await call(TOURNAMENTS_TABLE, {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify([fields]),
      });
      return rows?.[0] ?? null;
    },

    async updateTournament(id, fields) {
      const rows = await call(`${TOURNAMENTS_TABLE}?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(fields),
      });
      return rows?.[0] ?? null;
    },

    async removeTournament(id) {
      await call(`${RANKING_RECORDS_TABLE}?tournament_id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
      await call(`${TOURNAMENTS_TABLE}?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
      return null;
    },

    async listRankingRecords() {
      const rows = await call(
        `${RANKING_RECORDS_TABLE}?${RANKING_RECORD_COLUMNS}&order=record_date.desc,created_at.desc`,
      );
      return rows ?? [];
    },

    async getRankingRecord(id) {
      const rows = await call(
        `${RANKING_RECORDS_TABLE}?${RANKING_RECORD_COLUMNS}&id=eq.${encodeURIComponent(id)}`,
      );
      return rows?.[0] ?? null;
    },

    async addRankingRecord(fields) {
      const rows = await call(RANKING_RECORDS_TABLE, {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify([fields]),
      });
      return rows?.[0] ?? null;
    },

    async updateRankingRecord(id, fields) {
      const rows = await call(`${RANKING_RECORDS_TABLE}?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(fields),
      });
      return rows?.[0] ?? null;
    },

    async removeRankingRecord(id) {
      await call(`${RANKING_RECORDS_TABLE}?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
      return null;
    },
  };
}

/* ----------------------------------- file ---------------------------------- */

function createFileBackend() {
  let dataDir = null;
  let store = {
    timeZone: null,
    confirmations: [],
    events: [],
    eventSignups: [],
    users: [],
    sessions: [],
    competitors: [],
    tournaments: [],
    rankingRecords: [],
    rankingConfig: null,
  };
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

  async function load() {
    const file = path.join(dataDir, 'store.json');
    try {
      const raw = await fs.readFile(file, 'utf8');
      const parsed = JSON.parse(raw);
      store = {
        timeZone: typeof parsed.timeZone === 'string' ? parsed.timeZone : null,
        confirmations: Array.isArray(parsed.confirmations) ? parsed.confirmations : [],
        events: Array.isArray(parsed.events) ? parsed.events : [],
        eventSignups: Array.isArray(parsed.eventSignups) ? parsed.eventSignups : [],
        users: Array.isArray(parsed.users) ? parsed.users : [],
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        competitors: Array.isArray(parsed.competitors) ? parsed.competitors : [],
        tournaments: Array.isArray(parsed.tournaments) ? parsed.tournaments : [],
        rankingRecords: Array.isArray(parsed.rankingRecords) ? parsed.rankingRecords : [],
        rankingConfig: parsed.rankingConfig ?? null,
      };
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error('[datos] no se pudo leer store.json:', error.message);
      }
    }
  }

  function persist() {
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

  return {
    mode: 'file',

    async init() {
      dataDir = await resolveDataDir();
      await load();
    },

    describe() {
      return { mode: 'file', dataDir };
    },

    async getTimeZone() {
      return store.timeZone;
    },

    async listUsersByIds(ids) {
      const wanted = new Set(ids ?? []);
      return store.users
        .filter((row) => wanted.has(row.id))
        .map((row) => ({ id: row.id, name: row.name, avatar: row.avatar ?? '' }));
    },
    async listUsers() {
      return store.users.map((row) => ({ id: row.id, name: row.name, avatar: row.avatar ?? '' }));
    },

    async setTimeZone(timeZone) {
      store.timeZone = timeZone;
      await persist();
    },

    async listConfirmations(classIds) {
      const wanted = new Set(classIds ?? []);
      return store.confirmations
        .filter((row) => wanted.has(row.class_id))
        .sort((a, b) => a.created_at.localeCompare(b.created_at));
    },

    async getConfirmation(id) {
      return store.confirmations.find((row) => row.id === id) ?? null;
    },

    async addConfirmation({ class_id, student_name, owner_token, user_id }) {
      const confirmation = {
        id: crypto.randomUUID(),
        class_id,
        student_name,
        owner_token: owner_token ?? null,
        user_id: user_id ?? null,
        created_at: new Date().toISOString(),
      };
      store.confirmations.push(confirmation);
      await persist();
      return confirmation;
    },

    async removeConfirmation(id) {
      const index = store.confirmations.findIndex((row) => row.id === id);
      if (index === -1) return null;
      const [removed] = store.confirmations.splice(index, 1);
      await persist();
      return removed;
    },

    async attachConfirmationUser(id, userId) {
      const row = store.confirmations.find((item) => item.id === id);
      if (!row) return null;
      row.user_id = userId;
      await persist();
      return row;
    },


    async listEvents() {
      return [...store.events].sort((a, b) => {
        if (a.event_date !== b.event_date) return a.event_date < b.event_date ? -1 : 1;
        const left = Number(a.start_hour) * 60 + Number(a.start_minute);
        const right = Number(b.start_hour) * 60 + Number(b.start_minute);
        return left - right;
      });
    },

    async getEvent(id) {
      return store.events.find((row) => row.id === id) ?? null;
    },

    async addEvent({ kind, title, event_date, start_hour, start_minute, info, image_url }) {
      const event = {
        id: crypto.randomUUID(),
        kind,
        title,
        event_date,
        start_hour,
        start_minute,
        info,
        image_url: image_url ?? '',
        created_at: new Date().toISOString(),
      };
      store.events.push(event);
      await persist();
      return event;
    },

    async updateEvent(id, fields) {
      const event = store.events.find((row) => row.id === id);
      if (!event) return null;
      Object.assign(event, fields);
      await persist();
      return event;
    },

    async removeEvent(id) {
      const index = store.events.findIndex((row) => row.id === id);
      if (index === -1) return null;
      const [removed] = store.events.splice(index, 1);
      store.eventSignups = store.eventSignups.filter((row) => row.event_id !== id);
      await persist();
      return removed;
    },

    async listEventSignups(eventIds) {
      const wanted = new Set(eventIds ?? []);
      return store.eventSignups
        .filter((row) => wanted.has(row.event_id))
        .sort((a, b) => a.created_at.localeCompare(b.created_at));
    },

    async getEventSignup(id) {
      return store.eventSignups.find((row) => row.id === id) ?? null;
    },

    async addEventSignup({ event_id, student_name, owner_token }) {
      const signup = {
        id: crypto.randomUUID(),
        event_id,
        student_name,
        owner_token: owner_token ?? null,
        created_at: new Date().toISOString(),
      };
      store.eventSignups.push(signup);
      await persist();
      return signup;
    },

    async removeEventSignup(id) {
      const index = store.eventSignups.findIndex((row) => row.id === id);
      if (index === -1) return null;
      const [removed] = store.eventSignups.splice(index, 1);
      await persist();
      return removed;
    },

    /* --------------------------- cuentas de alumnos --------------------------- */

    async findUserByEmail(email) {
      const wanted = String(email).toLowerCase();
      return store.users.find((row) => row.email === wanted) ?? null;
    },

    async getUser(id) {
      return store.users.find((row) => row.id === id) ?? null;
    },

    async findSenpai() {
      return store.users.find((row) => row.role === 'SENPAI') ?? null;
    },

    async claimSenpai(userId) {
      const user = store.users.find((row) => row.id === userId);
      if (!user) return null;
      const existing = store.users.find(
        (row) => row.role === 'SENPAI' && row.id !== userId,
      );
      if (existing) return null;
      user.role = 'SENPAI';
      user.updated_at = new Date().toISOString();
      await persist();
      return user;
    },

    async createUser({ email, password_hash, name, age, category, belt, avatar }) {
      const user = {
        id: crypto.randomUUID(),
        email: String(email).toLowerCase(),
        password_hash,
        name,
        age,
        category,
        belt,
        avatar: avatar ?? '',
        // Toda cuenta nueva es ALUMNO; el rol SENPAI solo se autoriza aparte.
        role: 'ALUMNO',
        created_at: new Date().toISOString(),
      };
      store.users.push(user);
      await persist();
      return user;
    },

    async updateUser(id, fields) {
      const user = store.users.find((row) => row.id === id);
      if (!user) return null;
      // El rol nunca se cambia por aquí: solo claimSenpai lo autoriza.
      const { role: _ignoredRole, ...safeFields } = fields ?? {};
      Object.assign(user, safeFields, { updated_at: new Date().toISOString() });
      await persist();
      return user;
    },

    async createSession({ token_hash, user_id, expires_at }) {
      // Limpiamos las sesiones vencidas para que el archivo no crezca sin fin.
      const now = Date.now();
      store.sessions = store.sessions.filter(
        (row) => new Date(row.expires_at).getTime() > now,
      );
      store.sessions.push({ token_hash, user_id, expires_at, created_at: new Date().toISOString() });
      await persist();
      return { token_hash, user_id, expires_at };
    },

    async getSession(token_hash) {
      return store.sessions.find((row) => row.token_hash === token_hash) ?? null;
    },

    async deleteSession(token_hash) {
      store.sessions = store.sessions.filter((row) => row.token_hash !== token_hash);
      await persist();
      return null;
    },

    /* ------------------------------- ranking ------------------------------- */

    async getRankingConfig() {
      return store.rankingConfig ?? null;
    },

    async setRankingConfig(config) {
      store.rankingConfig = config;
      await persist();
      return config;
    },

    async listCompetitors() {
      return store.competitors
        .map((row) => ({ ...row }))
        .sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
    },

    async getCompetitor(id) {
      const row = store.competitors.find((item) => item.id === id);
      return row ? { ...row } : null;
    },

    async addCompetitor(fields) {
      const now = new Date().toISOString();
      const row = {
        id: crypto.randomUUID(),
        avatar: '',
        ...fields,
        created_at: now,
        updated_at: now,
      };
      store.competitors.push(row);
      await persist();
      return { ...row };
    },

    async updateCompetitor(id, fields) {
      const row = store.competitors.find((item) => item.id === id);
      if (!row) return null;
      Object.assign(row, fields, { updated_at: new Date().toISOString() });
      await persist();
      return { ...row };
    },

    async removeCompetitor(id) {
      store.rankingRecords = store.rankingRecords.filter((row) => row.competitor_id !== id);
      store.competitors = store.competitors.filter((row) => row.id !== id);
      await persist();
      return null;
    },

    async listTournaments() {
      return store.tournaments
        .map((row) => ({ ...row }))
        .sort((a, b) => String(b.event_date).localeCompare(String(a.event_date)));
    },

    async getTournament(id) {
      const row = store.tournaments.find((item) => item.id === id);
      return row ? { ...row } : null;
    },

    async addTournament(fields) {
      const row = {
        id: crypto.randomUUID(),
        ...fields,
        created_at: new Date().toISOString(),
      };
      store.tournaments.push(row);
      await persist();
      return { ...row };
    },

    async updateTournament(id, fields) {
      const row = store.tournaments.find((item) => item.id === id);
      if (!row) return null;
      Object.assign(row, fields);
      await persist();
      return { ...row };
    },

    async removeTournament(id) {
      store.rankingRecords = store.rankingRecords.filter((row) => row.tournament_id !== id);
      store.tournaments = store.tournaments.filter((row) => row.id !== id);
      await persist();
      return null;
    },

    async listRankingRecords() {
      return store.rankingRecords
        .map((row) => ({ ...row }))
        .sort(
          (a, b) =>
            String(b.record_date).localeCompare(String(a.record_date)) ||
            String(b.created_at).localeCompare(String(a.created_at)),
        );
    },

    async getRankingRecord(id) {
      const row = store.rankingRecords.find((item) => item.id === id);
      return row ? { ...row } : null;
    },

    async addRankingRecord(fields) {
      const row = {
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        ...fields,
      };
      store.rankingRecords.push(row);
      await persist();
      return { ...row };
    },

    async updateRankingRecord(id, fields) {
      const row = store.rankingRecords.find((item) => item.id === id);
      if (!row) return null;
      Object.assign(row, fields);
      await persist();
      return { ...row };
    },

    async removeRankingRecord(id) {
      store.rankingRecords = store.rankingRecords.filter((row) => row.id !== id);
      await persist();
      return null;
    },
  };
}

export function createStorage() {
  const config = readSupabaseConfig();
  const fileBackend = createFileBackend();
  if (!config) return fileBackend;

  const supabaseBackend = createSupabaseBackend(config);
  let active = supabaseBackend;
  let fallbackReason = null;

  return {
    get mode() {
      return active.mode;
    },

    async init() {
      try {
        await supabaseBackend.init();
        active = supabaseBackend;
        return;
      } catch (error) {
        // Si solo faltan las tablas, las creamos ahora mismo y volvemos a probar.
        if (isMissingTableError(error.message)) {
          try {
            console.log('[datos] faltan las tablas del dojo en Supabase; creándolas…');
            await ensureSchema();

            // La base puede tardar un instante en reconocer las tablas recién creadas.
            let lastProbeError = null;
            for (let attempt = 1; attempt <= 6; attempt += 1) {
              try {
                await supabaseBackend.init();
                lastProbeError = null;
                break;
              } catch (probeError) {
                lastProbeError = probeError;
                console.log(
                  `[datos] la base aún no reconoce las tablas (intento ${attempt} de 6)…`,
                );
                await new Promise((resolve) => setTimeout(resolve, 1500));
              }
            }
            if (lastProbeError) throw lastProbeError;

            active = supabaseBackend;
            console.log('[datos] tablas listas: las confirmaciones se guardan en Supabase.');
            return;
          } catch (migrationError) {
            fallbackReason = `${error.message} | no se pudieron crear las tablas: ${migrationError.message}`;
            active = fileBackend;
            console.error(`[datos] ${fallbackReason}`);
            console.error('[datos] usando el respaldo local mientras tanto.');
            await fileBackend.init();
            return;
          }
        }

        // Cualquier otro fallo: la app sigue viva con el respaldo local.
        fallbackReason = error.message;
        active = fileBackend;
        console.error(`[datos] Supabase no está listo: ${error.message}`);
        console.error('[datos] usando el respaldo local mientras tanto.');
        await fileBackend.init();
      }
    },

    describe() {
      const info = active.describe();
      return fallbackReason ? { ...info, fallback_reason: fallbackReason } : info;
    },

    getTimeZone: () => active.getTimeZone(),
    setTimeZone: (timeZone) => active.setTimeZone(timeZone),
    listConfirmations: (classIds) => active.listConfirmations(classIds),
    getConfirmation: (id) => active.getConfirmation(id),
    addConfirmation: (row) => active.addConfirmation(row),
    removeConfirmation: (id) => active.removeConfirmation(id),
    attachConfirmationUser: (id, userId) => active.attachConfirmationUser(id, userId),
    listEvents: () => active.listEvents(),
    getEvent: (id) => active.getEvent(id),
    addEvent: (row) => active.addEvent(row),
    removeEvent: (id) => active.removeEvent(id),
    listEventSignups: (eventIds) => active.listEventSignups(eventIds),
    getEventSignup: (id) => active.getEventSignup(id),
    addEventSignup: (row) => active.addEventSignup(row),
    removeEventSignup: (id) => active.removeEventSignup(id),
    findUserByEmail: (email) => active.findUserByEmail(email),
    getUser: (id) => active.getUser(id),
    listUsers: () => active.listUsers(),
    createUser: (row) => active.createUser(row),
    updateUser: (id, fields) => active.updateUser(id, fields),
    createSession: (row) => active.createSession(row),
    getSession: (tokenHash) => active.getSession(tokenHash),
    deleteSession: (tokenHash) => active.deleteSession(tokenHash),
    getRankingConfig: () => active.getRankingConfig(),
    setRankingConfig: (config) => active.setRankingConfig(config),
    listCompetitors: () => active.listCompetitors(),
    getCompetitor: (id) => active.getCompetitor(id),
    addCompetitor: (fields) => active.addCompetitor(fields),
    updateCompetitor: (id, fields) => active.updateCompetitor(id, fields),
    removeCompetitor: (id) => active.removeCompetitor(id),
    listTournaments: () => active.listTournaments(),
    getTournament: (id) => active.getTournament(id),
    addTournament: (fields) => active.addTournament(fields),
    updateTournament: (id, fields) => active.updateTournament(id, fields),
    removeTournament: (id) => active.removeTournament(id),
    listRankingRecords: () => active.listRankingRecords(),
    getRankingRecord: (id) => active.getRankingRecord(id),
    addRankingRecord: (fields) => active.addRankingRecord(fields),
    updateRankingRecord: (id, fields) => active.updateRankingRecord(id, fields),
    removeRankingRecord: (id) => active.removeRankingRecord(id),
  };
}
