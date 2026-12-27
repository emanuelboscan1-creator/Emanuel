/**
 * Prueba funcional de la API del dojo, sin base de datos externa.
 *
 * Escenario 1: almacenamiento en archivo. Ciclo completo de la API.
 * Escenario 2: credenciales de base de datos que no responden. La app debe
 *              seguir funcionando con el respaldo y avisar en /api/health.
 *
 * Falla con código distinto de 0 si algo no se cumple.
 */

import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { isMissingTableError } from '../server/migrate.js';

const TZ = 'America/Caracas';
// Dos teléfonos distintos: cada uno solo puede cancelar lo suyo.
const PHONE_A = 'phone-a-123456';
const PHONE_B = 'phone-b-654321';

// La prueba nunca debe tocar una base real.
const NO_CREDENTIALS = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  SUPABASE_SERVICE_ROLE_KEY: '',
  VITE_SUPABASE_URL: '',
  VITE_SUPABASE_ANON_KEY: '',
  // La conexión directa a PostgreSQL nunca debe usarse desde la prueba.
  DATABASE_URL: '',
  SUPABASE_DB_CA_CERT: '',
};

async function startServer(port, extraEnv = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'dojo-api-check-'));
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, ...NO_CREDENTIALS, ...extraEnv, PORT: String(port), DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let log = '';
  child.stdout.on('data', (chunk) => {
    log += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    log += chunk.toString();
  });

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20000;
  let health = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) {
        health = await response.json();
        break;
      }
    } catch {
      /* todavía arrancando */
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  if (!health) {
    child.kill('SIGKILL');
    throw new Error(`El servidor no respondió a tiempo. Log:\n${log}`);
  }

  return {
    base,
    health,
    getLog: () => log,
    async stop() {
      if (!child.killed) child.kill('SIGKILL');
      await rm(dataDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

async function api(base, pathname, init) {
  const response = await fetch(`${base}${pathname}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: response.status, body };
}

/**
 * Crea la cuenta del Senpai (nace ALUMNO) y la autoriza con el código del
 * sensei. Devuelve el token de sesión de la cuenta SENPAI y el de un alumno
 * normal para comprobar que el alumno nunca administra.
 */
async function createRoles(base, pin) {
  const register = (email, name, category) =>
    api(base, '/api/account/register', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password: 'clave-segura',
        name,
        age: category === 'Adultos' ? 38 : 12,
        category,
        belt: 'Negro',
      }),
    });

  const senpai = await register('senpai@dojo.test', 'Sensei Kemono', 'Adultos');
  assert.equal(senpai.status, 201, 'se crea la cuenta del sensei');
  assert.equal(senpai.body.user.role, 'ALUMNO', 'una cuenta nueva nace como ALUMNO');

  // Sin sesión el rol no se puede reclamar.
  const anonymous = await api(base, '/api/account/senpai', {
    method: 'POST',
    body: JSON.stringify({ pin }),
  });
  assert.equal(anonymous.status, 401, 'sin sesión no se autoriza el rol SENPAI');

  const alumno = await register('alumno@dojo.test', 'Ana Alumna', 'Niños');
  assert.equal(alumno.status, 201, 'se crea la cuenta de alumno');

  // El alumno escribe el código correcto: no se convierte en Senpai.
  const badClaim = await api(base, '/api/account/senpai', {
    method: 'POST',
    headers: { 'x-user-token': alumno.body.token },
    body: JSON.stringify({ pin: 'codigo-equivocado' }),
  });
  assert.equal(badClaim.status, 403, 'con un código incorrecto no se autoriza como Senpai');

  const claimed = await api(base, '/api/account/senpai', {
    method: 'POST',
    headers: { 'x-user-token': senpai.body.token },
    body: JSON.stringify({ pin }),
  });
  assert.equal(claimed.status, 200, 'el código del sensei autoriza la cuenta como SENPAI');
  assert.equal(claimed.body.user.role, 'SENPAI', 'la cuenta queda con rol SENPAI');

  // Una vez autorizada la cuenta del Senpai, ninguna otra puede reclamar el rol.
  const secondClaim = await api(base, '/api/account/senpai', {
    method: 'POST',
    headers: { 'x-user-token': alumno.body.token },
    body: JSON.stringify({ pin }),
  });
  assert.equal(secondClaim.status, 409, 'ya existe una cuenta SENPAI autorizada');

  return { senpaiToken: senpai.body.token, alumnoToken: alumno.body.token };
}

/* ------------------------ Escenario 1: archivo local ----------------------- */

async function checkFileStorage() {
  // Los límites de horario se prueban aparte (escenario 5): aquí se dejan abiertos.
  const server = await startServer(4599, {
    DOJO_CONFIRM_CUTOFF: '23:59',
    DOJO_CANCEL_CUTOFF: '23:59',
  });
  try {
    const { base, health } = server;
    assert.equal(health.ok, true, 'health debe responder ok');
    assert.equal(health.mode, 'file', 'sin credenciales el almacenamiento es archivo');
    assert.equal(health.fallback_reason, undefined, 'sin credenciales no hay motivo de respaldo');

    // 1. Las dos clases del dojo (niños 19:00, juveniles 20:00)
    const classes = await api(base, `/api/classes?tz=${encodeURIComponent(TZ)}`);
    assert.equal(classes.status, 200, 'GET /api/classes debe responder 200');
    assert.equal(classes.body.classes.length, 2, 'deben existir dos clases');
    const ninos = classes.body.classes.find((row) => row.id.startsWith('ninos-'));
    const juveniles = classes.body.classes.find((row) => row.id.startsWith('juveniles-'));
    assert.ok(ninos && juveniles, 'las clases deben ser niños y juveniles');
    assert.equal(ninos.hour, 19, 'la clase de niños es a las 19:00');
    assert.equal(juveniles.hour, 20, 'la clase de juveniles es a las 20:00');
    assert.equal(ninos.max_capacity, 35, 'el cupo es de 35 alumnos');

    // 2. Confirmar desde un teléfono (con su identificador de dispositivo)
    const created = await api(base, '/api/confirmations', {
      method: 'POST',
      body: JSON.stringify({
        class_id: ninos.id,
        student_name: 'Ana Pérez',
        owner_token: PHONE_A,
        tz: TZ,
      }),
    });
    assert.equal(created.status, 201, 'confirmar debe responder 201');
    assert.ok(created.body.confirmation.id, 'la confirmación debe tener id');
    assert.ok(created.body.confirmation.created_at, 'la confirmación debe guardar la hora');
    assert.equal(created.body.confirmation.mine, true, 'quien confirma ve la suya como propia');
    assert.equal(
      created.body.confirmation.owner_token,
      undefined,
      'el token del dispositivo nunca debe salir del servidor',
    );

    // 3. Otro teléfono ve la misma lista, pero no la marca como suya
    const listed = await api(base, `/api/confirmations?tz=${encodeURIComponent(TZ)}`, {
      headers: { 'x-owner-token': PHONE_A },
    });
    assert.equal(listed.status, 200, 'GET /api/confirmations debe responder 200');
    assert.equal(listed.body.confirmations.length, 1, 'la lista compartida debe tener 1 alumno');
    assert.equal(listed.body.confirmations[0].student_name, 'Ana Pérez');
    assert.equal(listed.body.confirmations[0].mine, true, 'el dueño ve su confirmación como suya');
    assert.equal(
      listed.body.confirmations[0].owner_token,
      undefined,
      'la lista no debe exponer el token del dispositivo',
    );

    const otherPhone = await api(base, `/api/confirmations?tz=${encodeURIComponent(TZ)}`, {
      headers: { 'x-owner-token': PHONE_B },
    });
    assert.equal(
      otherPhone.body.confirmations[0].mine,
      false,
      'otro teléfono no debe ver la confirmación como suya',
    );

    // 4. No se puede confirmar dos veces el mismo nombre
    const duplicate = await api(base, '/api/confirmations', {
      method: 'POST',
      body: JSON.stringify({ class_id: ninos.id, student_name: 'ana perez', tz: TZ }),
    });
    assert.equal(duplicate.status, 409, 'un nombre repetido debe rechazarse con 409');

    // 5. Nombre demasiado corto
    const tooShort = await api(base, '/api/confirmations', {
      method: 'POST',
      body: JSON.stringify({ class_id: ninos.id, student_name: 'Al', tz: TZ }),
    });
    assert.equal(tooShort.status, 400, 'un nombre de menos de 3 letras debe rechazarse');

    // 6. Clase inexistente
    const unknownClass = await api(base, '/api/confirmations', {
      method: 'POST',
      body: JSON.stringify({ class_id: 'ninos-1999-01-01', student_name: 'Luis Gómez', tz: TZ }),
    });
    assert.equal(unknownClass.status, 404, 'una clase vieja debe responder 404');

    // 7. Nadie puede cancelar la confirmación de otro teléfono
    const confirmationId = created.body.confirmation.id;
    const deletePath = `/api/confirmations/${confirmationId}?tz=${encodeURIComponent(TZ)}`;

    const byOtherPhone = await api(base, `${deletePath}&name=Ana%20P%C3%A9rez`, {
      method: 'DELETE',
      headers: { 'x-owner-token': PHONE_B },
    });
    assert.equal(byOtherPhone.status, 403, 'otro teléfono no puede cancelar lo ajeno');
    assert.match(byOtherPhone.body.error ?? '', /tu propia asistencia/i);

    const withoutToken = await api(base, deletePath, { method: 'DELETE' });
    assert.equal(withoutToken.status, 403, 'sin identificador de teléfono no se cancela');

    const stillThere = await api(base, `/api/confirmations?tz=${encodeURIComponent(TZ)}`, {
      headers: { 'x-owner-token': PHONE_A },
    });
    assert.equal(stillThere.body.confirmations.length, 1, 'la confirmación ajena sigue en la lista');

    // 8. El dueño sí cancela la suya
    const removed = await api(base, deletePath, {
      method: 'DELETE',
      headers: { 'x-owner-token': PHONE_A },
    });
    assert.equal(removed.status, 204, 'cancelar la propia debe responder 204');

    const afterDelete = await api(base, `/api/confirmations?tz=${encodeURIComponent(TZ)}`);
    assert.equal(afterDelete.body.confirmations.length, 0, 'la lista debe quedar vacía');

    // 9. Confirmaciones antiguas (sin dueño guardado): se aceptan con el nombre exacto
    const legacy = await api(base, '/api/confirmations', {
      method: 'POST',
      body: JSON.stringify({ class_id: ninos.id, student_name: 'Luis Gómez', tz: TZ }),
    });
    assert.equal(legacy.status, 201, 'la confirmación de prueba debe crearse');
    const legacyPath = `/api/confirmations/${legacy.body.confirmation.id}?tz=${encodeURIComponent(TZ)}`;
    const wrongName = await api(base, `${legacyPath}&name=Otra%20Persona`, { method: 'DELETE' });
    assert.equal(wrongName.status, 403, 'un nombre distinto no puede cancelar');
    const legacyRemoved = await api(base, `${legacyPath}&name=Luis%20G%C3%B3mez`, {
      method: 'DELETE',
    });
    assert.equal(legacyRemoved.status, 204, 'el nombre exacto sí puede cancelar la suya');

    const missing = await api(base, '/api/confirmations/no-existe', { method: 'DELETE' });
    assert.equal(missing.status, 404, 'cancelar algo inexistente debe responder 404');
  } finally {
    await server.stop();
  }
}

/* ------------------ Escenario 2: base de datos no disponible ---------------- */

async function checkFallbackWhenDatabaseFails() {
  const server = await startServer(4598, {
    // Puerto cerrado: simula una base caída o sin tablas creadas.
    SUPABASE_URL: 'http://127.0.0.1:1',
    SUPABASE_ANON_KEY: 'clave-de-prueba',
    DOJO_CONFIRM_CUTOFF: '23:59',
    DOJO_CANCEL_CUTOFF: '23:59',
  });
  try {
    const { base, health } = server;
    assert.equal(health.mode, 'file', 'si la base no responde se usa el respaldo');
    assert.ok(health.fallback_reason, 'health debe explicar por qué no usa la base');

    const classes = await api(base, `/api/classes?tz=${encodeURIComponent(TZ)}`);
    assert.equal(classes.status, 200, 'la app debe seguir sirviendo las clases');

    const ninos = classes.body.classes.find((row) => row.id.startsWith('ninos-'));
    const created = await api(base, '/api/confirmations', {
      method: 'POST',
      body: JSON.stringify({ class_id: ninos.id, student_name: 'Carlos Rivas', tz: TZ }),
    });
    assert.equal(created.status, 201, 'confirmar debe seguir funcionando con el respaldo');

    const listed = await api(base, `/api/confirmations?tz=${encodeURIComponent(TZ)}`);
    assert.equal(listed.body.confirmations.length, 1, 'la confirmación debe guardarse en el respaldo');
  } finally {
    await server.stop();
  }
}

/* ------------- Escenario 3: base conectada pero sin tablas creadas ---------- */

async function checkMissingTables() {
  // Servidor falso que responde igual que Supabase cuando falta la tabla.
  const stub = http.createServer((req, res) => {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        code: 'PGRST205',
        message: "Could not find the table 'public.dojo_confirmations' in the schema cache",
      }),
    );
  });
  await new Promise((resolve) => stub.listen(4596, '0.0.0.0', resolve));

  const server = await startServer(4597, {
    SUPABASE_URL: 'http://127.0.0.1:4596',
    SUPABASE_ANON_KEY: 'clave-de-prueba',
    DATABASE_URL: '',
    DOJO_CONFIRM_CUTOFF: '23:59',
    DOJO_CANCEL_CUTOFF: '23:59',
  });
  try {
    const { base, health } = server;
    assert.equal(health.mode, 'file', 'sin tablas debe usarse el respaldo');
    assert.match(health.fallback_reason, /tablas/i, 'el aviso debe hablar de las tablas');

    const classes = await api(base, `/api/classes?tz=${encodeURIComponent(TZ)}`);
    assert.equal(classes.status, 200, 'la app debe seguir sirviendo las clases');
    const ninos = classes.body.classes.find((row) => row.id.startsWith('ninos-'));

    const created = await api(base, '/api/confirmations', {
      method: 'POST',
      body: JSON.stringify({ class_id: ninos.id, student_name: 'María Díaz', tz: TZ }),
    });
    assert.equal(created.status, 201, 'confirmar debe funcionar mientras se preparan las tablas');
  } finally {
    await server.stop();
    await new Promise((resolve) => stub.close(resolve));
  }
}

/* -------------------- Escenario 4: solo hay clase algunos días -------------- */

function weekdayOfDate(date) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

async function checkClassDays() {
  // Por defecto el dojo tiene clase lunes, miércoles y viernes:
  // en martes y jueves no debe ofrecerse ninguna clase.
  const server = await startServer(4595, { DOJO_CLASS_DAYS: '' });
  try {
    const classes = await api(server.base, `/api/classes?tz=${encodeURIComponent(TZ)}`);
    assert.equal(classes.status, 200, 'GET /api/classes debe responder 200');
    assert.deepEqual(
      classes.body.class_weekdays,
      [1, 3, 5],
      'los días de clase son lunes, miércoles y viernes',
    );
    assert.equal(classes.body.classes.length, 2, 'deben seguir siendo dos clases');
    for (const row of classes.body.classes) {
      assert.ok(
        [1, 3, 5].includes(weekdayOfDate(row.date)),
        `la clase ${row.id} no puede caer en martes ni jueves`,
      );
    }
  } finally {
    await server.stop();
  }

  // Si el dojo solo da clase los lunes, la app ofrece el próximo lunes.
  const onlyMonday = await startServer(4594, { DOJO_CLASS_DAYS: '1' });
  try {
    const classes = await api(onlyMonday.base, `/api/classes?tz=${encodeURIComponent(TZ)}`);
    assert.deepEqual(classes.body.class_weekdays, [1], 'DOJO_CLASS_DAYS fija los días de clase');
    assert.equal(classes.body.classes.length, 2, 'deben seguir siendo dos clases');
    for (const row of classes.body.classes) {
      assert.equal(weekdayOfDate(row.date), 1, `la clase ${row.id} debe ser un lunes`);
    }
  } finally {
    await onlyMonday.stop();
  }
}

/* ------------ Escenario 5: horas límite para confirmar y cancelar ----------- */

/** Día de la semana en el dojo (0 = domingo … 6 = sábado). */
function dojoWeekday() {
  const short = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(
    new Date(),
  );
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(short);
}

async function checkCutoffs() {
  // Valores del dojo: confirmar hasta las 17:00, cancelar hasta las 16:40.
  const defaults = await startServer(4593);
  try {
    const classes = await api(defaults.base, `/api/classes?tz=${encodeURIComponent(TZ)}`);
    assert.equal(classes.body.confirm_cutoff, '17:00', 'confirmar debe cerrar a las 17:00');
    assert.equal(classes.body.cancel_cutoff, '16:40', 'cancelar debe cerrar a las 16:40');
  } finally {
    await defaults.stop();
  }

  // Hoy es día de clase y todavía se puede confirmar, pero ya no cancelar:
  // el servidor debe rechazar la cancelación aunque el teléfono la pida.
  const server = await startServer(4592, {
    DOJO_CLASS_DAYS: String(dojoWeekday()),
    DOJO_CONFIRM_CUTOFF: '23:59',
    DOJO_CANCEL_CUTOFF: '00:00',
  });
  try {
    const classes = await api(server.base, `/api/classes?tz=${encodeURIComponent(TZ)}`);
    const ninos = classes.body.classes.find((row) => row.id.startsWith('ninos-'));
    assert.ok(ninos, 'debe existir la clase de niños');

    const created = await api(server.base, '/api/confirmations', {
      method: 'POST',
      body: JSON.stringify({
        class_id: ninos.id,
        student_name: 'Pedro Silva',
        owner_token: PHONE_A,
        tz: TZ,
      }),
    });
    assert.equal(created.status, 201, 'confirmar debe seguir abierto hasta su hora límite');

    const removed = await api(
      server.base,
      `/api/confirmations/${created.body.confirmation.id}?tz=${encodeURIComponent(TZ)}`,
      { method: 'DELETE', headers: { 'x-owner-token': PHONE_A } },
    );
    assert.equal(removed.status, 403, 'pasada la hora de cancelar no se puede cancelar');
    assert.match(removed.body.error ?? '', /00:00/, 'el aviso debe indicar la hora límite');

    const stillListed = await api(server.base, `/api/confirmations?tz=${encodeURIComponent(TZ)}`);
    assert.equal(stillListed.body.confirmations.length, 1, 'la confirmación sigue en la lista');
  } finally {
    await server.stop();
  }
}

/* --------------------- Escenario 6: eventos del dojo ---------------------- */

/** Fecha futura en formato YYYY-MM-DD (hora local del proceso). */
function futureDate(daysAhead) {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

async function checkEvents() {
  const server = await startServer(4590, { DOJO_TEACHER_PIN: 'secreto-prueba' });
  try {
    const { base } = server;
    const pin = 'secreto-prueba';
    const eventDate = futureDate(30);
    const { senpaiToken, alumnoToken } = await createRoles(base, pin);
    const admin = { 'x-user-token': senpaiToken };

    // 1. Sin sesión SENPAI no se puede publicar: ni anónimo ni alumno con código.
    const noPin = await api(base, '/api/events', {
      method: 'POST',
      body: JSON.stringify({
        kind: 'torneo',
        title: 'Copa Kemono',
        date: eventDate,
        hour: 9,
        minute: 30,
        info: 'Sala principal',
      }),
    });
    assert.equal(noPin.status, 401, 'sin sesión no se publica un evento');

    const alumnoPublish = await api(base, '/api/events', {
      method: 'POST',
      headers: { 'x-user-token': alumnoToken },
      body: JSON.stringify({
        kind: 'torneo',
        title: 'Copa Kemono (alumno)',
        date: eventDate,
        hour: 9,
        minute: 30,
        info: 'Intento de un alumno',
        pin,
      }),
    });
    assert.equal(alumnoPublish.status, 403, 'un alumno con el código no publica eventos');

    // 2. El sensei publica un torneo con fecha, hora e información.
    const created = await api(base, '/api/events', {
      method: 'POST',
      headers: admin,
      body: JSON.stringify({
        kind: 'torneo',
        title: 'Copa Kemono 2026',
        date: eventDate,
        hour: 9,
        minute: 30,
        info: 'Sala principal. Traer protector bucal y guantes.',
        pin,
        tz: TZ,
      }),
    });
    assert.equal(created.status, 201, 'el Senpai publica el evento con su código');
    const event = created.body.event;
    assert.equal(event.kind, 'torneo', 'el tipo de evento es torneo');
    assert.equal(event.kind_label, 'Torneo', 'el evento se muestra con su etiqueta');
    assert.equal(event.date, eventDate, 'se guarda la fecha del evento');
    assert.equal(event.hour, 9, 'se guarda la hora del evento');
    assert.equal(event.minute, 30, 'se guardan los minutos del evento');
    assert.match(event.info, /protector bucal/, 'se guarda la información del evento');
    assert.equal(event.signup_count, 0, 'el evento nuevo no tiene postulados');
    assert.equal(event.past, false, 'el evento futuro no está pasado');

    // 3. Tipos válidos y fecha pasada.
    const badKind = await api(base, '/api/events', {
      method: 'POST',
      headers: admin,
      body: JSON.stringify({
        kind: 'fiesta',
        title: 'Otra cosa',
        date: eventDate,
        hour: 9,
        minute: 0,
        pin,
      }),
    });
    assert.equal(badKind.status, 400, 'un tipo de evento desconocido se rechaza');
    const pastDate = await api(base, '/api/events', {
      method: 'POST',
      headers: admin,
      body: JSON.stringify({
        kind: 'examen',
        title: 'Examen viejo',
        date: '2020-01-05',
        hour: 9,
        minute: 0,
        pin,
      }),
    });
    assert.equal(pastDate.status, 400, 'no se publican eventos con fecha pasada');

    // 3b. El Senpai edita el evento (fecha, hora, descripcion); el alumno no.
    const editedDate = futureDate(45);
    const alumnoEdit = await api(base, `/api/events/${event.id}`, {
      method: 'PATCH',
      headers: { 'x-user-token': alumnoToken },
      body: JSON.stringify({ date: editedDate, hour: 18, minute: 15, info: 'Cambio de alumno', pin }),
    });
    assert.equal(alumnoEdit.status, 403, 'un alumno no puede editar eventos');

    const edited = await api(base, `/api/events/${event.id}`, {
      method: 'PATCH',
      headers: admin,
      body: JSON.stringify({
        date: editedDate,
        hour: 18,
        minute: 15,
        info: 'Cambio de fecha confirmado por el sensei.',
        pin,
      }),
    });
    assert.equal(edited.status, 200, 'el Senpai edita el evento');
    assert.equal(edited.body.event.date, editedDate, 'se guarda la nueva fecha');
    assert.equal(edited.body.event.hour, 18, 'se guarda la nueva hora');
    assert.equal(edited.body.event.minute, 15, 'se guardan los nuevos minutos');
    assert.match(edited.body.event.info, /cambio de fecha/i, 'se guarda la nueva información');

    // 4. Cupos libres: se postulan dos alumnos distintos desde teléfonos distintos.
    const first = await api(base, `/api/events/${event.id}/signups`, {
      method: 'POST',
      headers: { 'x-owner-token': PHONE_A },
      body: JSON.stringify({ student_name: 'Ana Pérez', owner_token: PHONE_A, tz: TZ }),
    });
    assert.equal(first.status, 201, 'el primer alumno se postula');
    assert.equal(first.body.signup.mine, true, 'quien se postula ve la suya como propia');
    assert.equal(
      first.body.signup.owner_token,
      undefined,
      'el token del teléfono no sale del servidor',
    );

    const second = await api(base, `/api/events/${event.id}/signups`, {
      method: 'POST',
      headers: { 'x-owner-token': PHONE_B },
      body: JSON.stringify({ student_name: 'Luis Gómez', owner_token: PHONE_B, tz: TZ }),
    });
    assert.equal(second.status, 201, 'el segundo alumno también se postula: cupos libres');

    const listed = await api(base, `/api/events?tz=${encodeURIComponent(TZ)}`, {
      headers: { 'x-owner-token': PHONE_A },
    });
    assert.equal(listed.status, 200, 'GET /api/events responde 200');
    assert.equal(listed.body.events.length, 1, 'hay un evento publicado');
    assert.equal(listed.body.events[0].signup_count, 2, 'el evento muestra dos postulados');
    assert.equal(listed.body.signups.length, 2, 'se listan las dos postulaciones');
    const mineRow = listed.body.signups.find((row) => row.student_name === 'Ana Pérez');
    assert.equal(mineRow.mine, true, 'el teléfono A reconoce su postulación');
    const otherRow = listed.body.signups.find((row) => row.student_name === 'Luis Gómez');
    assert.equal(otherRow.mine, false, 'el teléfono A no marca como suya la de otro');

    // 5. El mismo nombre no queda dos veces.
    const repeated = await api(base, `/api/events/${event.id}/signups`, {
      method: 'POST',
      headers: { 'x-owner-token': PHONE_B },
      body: JSON.stringify({ student_name: 'ana perez', owner_token: PHONE_B, tz: TZ }),
    });
    assert.equal(repeated.status, 409, 'el mismo nombre no se postula dos veces');

    // 6. Solo el teléfono que se postuló puede quitar su postulación.
    const foreign = await api(base, `/api/events/${event.id}/signups/${first.body.signup.id}`, {
      method: 'DELETE',
      headers: { 'x-owner-token': PHONE_B },
    });
    assert.equal(foreign.status, 403, 'nadie puede quitar la postulación de otro');

    const own = await api(base, `/api/events/${event.id}/signups/${first.body.signup.id}`, {
      method: 'DELETE',
      headers: { 'x-owner-token': PHONE_A },
    });
    assert.equal(own.status, 204, 'el alumno quita su propia postulación');

    const afterLeave = await api(base, `/api/events?tz=${encodeURIComponent(TZ)}`);
    assert.equal(afterLeave.body.events[0].signup_count, 1, 'queda un postulado');

    // 7. El sensei borra el evento y con él sus postulaciones.
    const badPin = await api(base, `/api/events/${event.id}`, {
      method: 'DELETE',
      headers: { ...admin, 'x-teacher-pin': 'otro-codigo' },
    });
    assert.equal(badPin.status, 403, 'con un código incorrecto no se borra el evento');

    const alumnoDelete = await api(base, `/api/events/${event.id}`, {
      method: 'DELETE',
      headers: { 'x-user-token': alumnoToken, 'x-teacher-pin': pin },
    });
    assert.equal(alumnoDelete.status, 403, 'un alumno con el código no borra eventos');

    const removed = await api(base, `/api/events/${event.id}`, {
      method: 'DELETE',
      headers: { ...admin, 'x-teacher-pin': pin },
    });
    assert.equal(removed.status, 204, 'el Senpai borra el evento');

    const empty = await api(base, `/api/events?tz=${encodeURIComponent(TZ)}`);
    assert.equal(empty.body.events.length, 0, 'ya no quedan eventos');
    assert.equal(empty.body.signups.length, 0, 'las postulaciones del evento también se borraron');

    // 8. Foto del evento: se guarda la imagen liviana y vuelve al leer los eventos.
    const tinyPhoto =
      'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABmX/9k=';
    const withPhoto = await api(base, '/api/events', {
      method: 'POST',
      headers: admin,
      body: JSON.stringify({
        kind: 'convivencia',
        title: 'Convivencia con foto',
        date: eventDate,
        hour: 11,
        minute: 0,
        info: 'Traer algo para compartir',
        image: tinyPhoto,
        pin,
      }),
    });
    assert.equal(withPhoto.status, 201, 'se publica un evento con foto');
    assert.equal(withPhoto.body.event.image_url, tinyPhoto, 'la foto vuelve al publicar');

    const withPhotoListed = await api(base, `/api/events?tz=${encodeURIComponent(TZ)}`);
    const photoRow = withPhotoListed.body.events.find((row) => row.id === withPhoto.body.event.id);
    assert.equal(photoRow.image_url, tinyPhoto, 'la foto queda guardada en el evento');

    const badPhoto = await api(base, '/api/events', {
      method: 'POST',
      headers: admin,
      body: JSON.stringify({
        kind: 'torneo',
        title: 'Evento con foto inválida',
        date: eventDate,
        hour: 12,
        minute: 0,
        image: 'javascript:alert(1)',
        pin,
      }),
    });
    assert.equal(badPhoto.status, 400, 'una foto que no es imagen se rechaza');

    const noPhoto = await api(base, '/api/events', {
      method: 'POST',
      headers: admin,
      body: JSON.stringify({
        kind: 'examen',
        title: 'Examen sin foto',
        date: eventDate,
        hour: 13,
        minute: 0,
        pin,
      }),
    });
    assert.equal(noPhoto.status, 201, 'la foto es opcional');
    assert.equal(noPhoto.body.event.image_url, '', 'un evento sin foto queda vacío, no roto');

    for (const created of [withPhoto.body.event.id, noPhoto.body.event.id]) {
      const cleanup = await api(base, `/api/events/${created}`, {
        method: 'DELETE',
        headers: { ...admin, 'x-teacher-pin': pin },
      });
      assert.equal(cleanup.status, 204, 'la prueba de foto limpia lo que publicó');
    }

    // 9. Asistencia administrada: el Senpai quita la confirmación de otro;
    //    el alumno (aunque escriba el código) no puede.
    const classes = await api(base, `/api/classes?tz=${encodeURIComponent(TZ)}`);
    const ninosClass = classes.body.classes.find((row) => row.id.startsWith('ninos-'));
    const confirmation = await api(base, '/api/confirmations', {
      method: 'POST',
      headers: { 'x-owner-token': PHONE_A },
      body: JSON.stringify({ class_id: ninosClass.id, student_name: 'Ana Pérez', tz: TZ }),
    });
    assert.equal(confirmation.status, 201, 'el alumno confirma su asistencia');
    const confirmationPath = `/api/confirmations/${confirmation.body.confirmation.id}?tz=${encodeURIComponent(TZ)}`;

    const alumnoRemove = await api(base, confirmationPath, {
      method: 'DELETE',
      headers: { 'x-user-token': alumnoToken, 'x-teacher-pin': pin },
    });
    assert.equal(alumnoRemove.status, 403, 'un alumno no administra la asistencia de otro');

    const senpaiRemove = await api(base, confirmationPath, {
      method: 'DELETE',
      headers: { ...admin, 'x-teacher-pin': pin },
    });
    assert.equal(senpaiRemove.status, 204, 'el Senpai quita la asistencia de un alumno');

    const remaining = await api(base, `/api/confirmations?tz=${encodeURIComponent(TZ)}`);
    assert.equal(remaining.body.confirmations.length, 0, 'la asistencia administrada se borró');
  }
  } finally {
    await server.stop();
  }
}

/* ------------------- Escenario 7: cuentas de los alumnos ------------------- */

async function checkAccounts() {
  const server = await startServer(4589, {});
  try {
    const { base } = server;
    const tinyAvatar =
      'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABmX/9k=';

    // 1. Sin sesión no hay perfil.
    const anonymous = await api(base, '/api/account');
    assert.equal(anonymous.status, 401, 'sin sesión el perfil responde 401');

    // 2. Las opciones del formulario salen del servidor.
    const options = await api(base, '/api/account/options');
    assert.equal(options.status, 200, 'las opciones del formulario están disponibles');
    assert.ok(options.body.categories.includes('Niños'), 'se ofrecen las categorías del dojo');
    assert.ok(options.body.belts.includes('Negro'), 'se ofrecen los cinturones');

    // 3. Datos inválidos: se explican y no se crea nada.
    const badEmail = await api(base, '/api/account/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'sin-arroba',
        password: 'clave-segura',
        name: 'Ana',
        age: 12,
        category: 'Niños',
        belt: 'Blanco',
      }),
    });
    assert.equal(badEmail.status, 400, 'un correo inválido se rechaza');

    const shortPassword = await api(base, '/api/account/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'ana@dojo.test',
        password: '123',
        name: 'Ana',
        age: 12,
        category: 'Niños',
        belt: 'Blanco',
      }),
    });
    assert.equal(shortPassword.status, 400, 'una contraseña corta se rechaza');

    const badAge = await api(base, '/api/account/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'ana@dojo.test',
        password: 'clave-segura',
        name: 'Ana',
        age: 250,
        category: 'Niños',
        belt: 'Blanco',
      }),
    });
    assert.equal(badAge.status, 400, 'una edad imposible se rechaza');

    // 4. Cuenta nueva con todos los datos del perfil.
    const created = await api(base, '/api/account/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'Ana.Perez@Dojo.test',
        password: 'clave-segura',
        name: 'Ana Pérez',
        age: 12,
        category: 'Niños',
        belt: 'Amarillo',
        avatar: tinyAvatar,
      }),
    });
    assert.equal(created.status, 201, 'se crea la cuenta');
    assert.equal(created.body.user.email, 'ana.perez@dojo.test', 'el correo se guarda en minúsculas');
    assert.equal(created.body.user.name, 'Ana Pérez', 'se guarda el nombre');
    assert.equal(created.body.user.age, 12, 'se guarda la edad');
    assert.equal(created.body.user.category, 'Niños', 'se guarda la categoría');
    assert.equal(created.body.user.belt, 'Amarillo', 'se guarda el cinturón');
    assert.equal(created.body.user.avatar, tinyAvatar, 'se guarda la foto de perfil');
    assert.equal(created.body.user.password, undefined, 'la contraseña no vuelve al teléfono');
    assert.equal(created.body.user.password_hash, undefined, 'el hash tampoco vuelve');
    assert.match(created.body.token, /^[a-f0-9]{64}$/i, 'la cuenta devuelve su token de sesión');

    // 5. El mismo correo no se puede repetir.
    const duplicate = await api(base, '/api/account/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'ana.perez@dojo.test',
        password: 'otra-clave',
        name: 'Otra Ana',
        age: 30,
        category: 'Adultos',
        belt: 'Negro',
      }),
    });
    assert.equal(duplicate.status, 409, 'un correo ya registrado responde 409');

    // 6. Con el token del teléfono se recupera el mismo perfil.
    const profile = await api(base, '/api/account', {
      headers: { 'x-user-token': created.body.token },
    });
    assert.equal(profile.status, 200, 'con sesión se ve el perfil');
    assert.equal(profile.body.user.id, created.body.user.id, 'es la misma cuenta');

    // 7. Entrar: contraseña incorrecta y luego la correcta.
    const wrong = await api(base, '/api/account/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'ana.perez@dojo.test', password: 'no-es-la-clave' }),
    });
    assert.equal(wrong.status, 401, 'con la contraseña equivocada no se entra');

    const login = await api(base, '/api/account/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'ANA.PEREZ@dojo.test', password: 'clave-segura' }),
    });
    assert.equal(login.status, 200, 'con la contraseña correcta se entra');
    assert.equal(login.body.user.id, created.body.user.id, 'entra en la misma cuenta');

    // 8. Cambiar los datos del perfil y la contraseña.
    const updated = await api(base, '/api/account', {
      method: 'PATCH',
      headers: { 'x-user-token': login.body.token },
      body: JSON.stringify({
        name: 'Ana Pérez Rojas',
        age: 13,
        category: 'Juveniles',
        belt: 'Naranja',
        password: 'clave-nueva-2026',
      }),
    });
    assert.equal(updated.status, 200, 'se actualiza el perfil');
    assert.equal(updated.body.user.name, 'Ana Pérez Rojas', 'cambia el nombre');
    assert.equal(updated.body.user.age, 13, 'cambia la edad');
    assert.equal(updated.body.user.category, 'Juveniles', 'cambia la categoría');
    assert.equal(updated.body.user.belt, 'Naranja', 'cambia el cinturón');
    assert.equal(updated.body.user.avatar, tinyAvatar, 'la foto sigue ahí si no se cambia');

    const oldPassword = await api(base, '/api/account/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'ana.perez@dojo.test', password: 'clave-segura' }),
    });
    assert.equal(oldPassword.status, 401, 'la contraseña anterior ya no sirve');

    const newPassword = await api(base, '/api/account/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'ana.perez@dojo.test', password: 'clave-nueva-2026' }),
    });
    assert.equal(newPassword.status, 200, 'la contraseña nueva sí sirve');

    // 9. Cerrar sesión en el teléfono.
    const logout = await api(base, '/api/account/logout', {
      method: 'POST',
      headers: { 'x-user-token': newPassword.body.token },
    });
    assert.equal(logout.status, 200, 'se cierra la sesión');

    const afterLogout = await api(base, '/api/account', {
      headers: { 'x-user-token': newPassword.body.token },
    });
    assert.equal(afterLogout.status, 401, 'el token cerrado ya no da acceso');

    // 10. La otra sesión (otro teléfono) sigue abierta.
    const otherPhone = await api(base, '/api/account', {
      headers: { 'x-user-token': created.body.token },
    });
    assert.equal(otherPhone.status, 200, 'cerrar sesión en un teléfono no cierra los demás');
  } finally {
    await server.stop();
  }
}

/* ------------- Escenario 8: Google y foto de perfil en la lista ------------- */

async function checkGoogleAndAvatar() {
  // Sin GOOGLE_CLIENT_ID el botón no aparece y Google no abre sesiones.
  const server = await startServer(3118, { GOOGLE_CLIENT_ID: '' });
  try {
    const { base } = server;

    const config = await api(base, '/api/account/google');
    assert.equal(config.status, 200, 'la app informa si Google está configurado');
    assert.equal(config.body.enabled, false, 'sin identificador el botón de Google no aparece');
    assert.equal(config.body.client_id, '', 'sin identificador no se inventa uno');

    const closed = await api(base, '/api/account/google', {
      method: 'POST',
      body: JSON.stringify({ credential: 'token.inventado.123' }),
    });
    assert.equal(closed.status, 503, 'sin configurar, Google no abre sesiones');

    // Una cuenta con foto que confirma una clase: el círculo muestra su foto.
    const tinyAvatar =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
    const registered = await api(base, '/api/account/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'foto@dojo.test',
        password: 'clave-segura',
        name: 'Luis Foto',
        age: 15,
        category: 'Juveniles',
        belt: 'Verde',
        avatar: tinyAvatar,
      }),
    });
    assert.equal(registered.status, 201, 'se crea la cuenta con foto');

    const classes = await api(base, `/api/classes?tz=${encodeURIComponent(TZ)}`);
    const target = classes.body.classes[0];

    const confirmed = await api(base, '/api/confirmations', {
      method: 'POST',
      headers: { 'x-owner-token': PHONE_A, 'x-user-token': registered.body.token },
      body: JSON.stringify({
        class_id: target.id,
        student_name: 'Luis Foto',
        owner_token: PHONE_A,
      }),
    });
    assert.equal(confirmed.status, 201, 'se confirma con la cuenta abierta');

    const list = await api(base, `/api/confirmations?tz=${encodeURIComponent(TZ)}`, {
      headers: { 'x-owner-token': PHONE_A },
    });
    const mine = (list.body.confirmations ?? []).find((row) => row.student_name === 'Luis Foto');
    assert.ok(mine, 'la confirmación aparece en la lista de la clase');
    assert.equal(mine.avatar, tinyAvatar, 'el círculo de la lista trae la foto del perfil');
    assert.equal(
      mine.user_id,
      registered.body.user.id,
      'la confirmación queda vinculada a la cuenta',
    );
    assert.equal(mine.owner_token, undefined, 'el token del teléfono nunca sale del servidor');
  } finally {
    await server.stop();
  }
}

/* ------------- Escenario 9: perfil del compañero y foto en grande ---------- */

async function checkPeopleProfiles() {
  const server = await startServer(3119);
  try {
    const { base } = server;
    const tinyAvatar =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

    const registered = await api(base, '/api/account/register', {
      method: 'POST',
      body: JSON.stringify({
        email: 'perfil@dojo.test',
        password: 'clave-segura',
        name: 'Ana Perfil',
        age: 12,
        category: 'Infantiles',
        belt: 'Amarillo',
        avatar: tinyAvatar,
      }),
    });
    assert.equal(registered.status, 201, 'se crea la cuenta del compañero');
    const userId = registered.body.user.id;

    // Al tocar a un compañero se ve su perfil del dojo, nunca su correo.
    const person = await api(base, `/api/people/${userId}`);
    assert.equal(person.status, 200, 'el perfil público se puede abrir');
    assert.equal(person.body.person.name, 'Ana Perfil', 'muestra el nombre');
    assert.equal(person.body.person.age, 12, 'muestra la edad');
    assert.equal(person.body.person.category, 'Infantiles', 'muestra la categoría');
    assert.equal(person.body.person.belt, 'Amarillo', 'muestra el cinturón');
    assert.equal(person.body.person.avatar, tinyAvatar, 'trae la foto para verla en grande');
    assert.equal(person.body.person.email, undefined, 'el correo nunca se publica');
    assert.equal(
      person.body.person.password_hash,
      undefined,
      'la contraseña nunca se publica',
    );

    const missing = await api(base, '/api/people/00000000-0000-4000-8000-000000000000');
    assert.equal(missing.status, 404, 'un perfil inexistente avisa sin romper la app');
    const invalid = await api(base, '/api/people/no-es-un-id');
    assert.equal(invalid.status, 400, 'un identificador inválido se rechaza');

    // Una confirmación hecha antes de tener cuenta recupera su foto por nombre.
    const classes = await api(base, `/api/classes?tz=${encodeURIComponent(TZ)}`);
    const target = classes.body.classes[0];
    const old = await api(base, '/api/confirmations', {
      method: 'POST',
      headers: { 'x-owner-token': PHONE_A },
      body: JSON.stringify({
        class_id: target.id,
        student_name: 'Ana Perfil',
        owner_token: PHONE_A,
      }),
    });
    assert.equal(old.status, 201, 'se confirma sin cuenta abierta');

    const list = await api(base, `/api/confirmations?tz=${encodeURIComponent(TZ)}`, {
      headers: { 'x-owner-token': PHONE_A, 'x-user-token': registered.body.token },
    });
    const mine = (list.body.confirmations ?? []).find((row) => row.student_name === 'Ana Perfil');
    assert.ok(mine, 'la confirmación sigue en la lista');
    assert.equal(mine.avatar, tinyAvatar, 'el círculo muestra la foto de su perfil');
    assert.equal(mine.user_id, userId, 'queda vinculada a la cuenta para abrir su perfil');

    // Nombre escrito más corto en este teléfono: también recupera su foto.
    const PHONE_B = 'phone-b-ana';
    const short = await api(base, '/api/confirmations', {
      method: 'POST',
      headers: { 'x-owner-token': PHONE_B },
      body: JSON.stringify({ class_id: target.id, student_name: 'Ana', owner_token: PHONE_B }),
    });
    assert.equal(short.status, 201, 'se confirma escribiendo solo el nombre corto');
    const shortList = await api(base, `/api/confirmations?tz=${encodeURIComponent(TZ)}`, {
      headers: { 'x-owner-token': PHONE_B, 'x-user-token': registered.body.token },
    });
    const shortRow = (shortList.body.confirmations ?? []).find(
      (row) => row.student_name === 'Ana',
    );
    assert.ok(shortRow, 'la confirmación con nombre corto sigue en la lista');
    assert.equal(
      shortRow.avatar,
      tinyAvatar,
      'la foto de la cuenta sale junto al nombre aunque se escriba más corto',
    );
  } finally {
    await server.stop();
  }
}


try {
  // Detección del aviso de tabla inexistente frente a un error de conexión.
  assert.equal(
    isMissingTableError('La base de datos respondió 404: {"code":"PGRST205"}'),
    true,
    'debe reconocer una tabla inexistente',
  );
  assert.equal(
    isMissingTableError('No pudimos conectar con la base de datos: ECONNREFUSED'),
    false,
    'un fallo de conexión no es una tabla inexistente',
  );
  await checkFileStorage();
  console.log('Escenario 1 (archivo): 7 casos correctos.');
  await checkFallbackWhenDatabaseFails();
  console.log('Escenario 2 (base caída): respaldo activo y avisado en /api/health.');
  await checkMissingTables();
  console.log('Escenario 3 (sin tablas): la app avisa y sigue funcionando.');
  await checkClassDays();
  console.log('Escenario 4 (días de clase): sin martes ni jueves; se ofrece el próximo día con clase.');
  await checkCutoffs();
  console.log('Escenario 5 (horas límite): confirmar hasta las 17:00 y cancelar hasta las 16:40.');
  await checkEvents();
  console.log('Escenario 6 (eventos): el sensei publica y los alumnos se postulan con cupos libres.');
  await checkAccounts();
  console.log('Escenario 7 (cuentas): correo, nombre, edad, categoría, cinturón y foto de perfil.');
  await checkGoogleAndAvatar();
  console.log('Escenario 8 (Google y foto): botón solo si está configurado y foto en la lista.');
  await checkPeopleProfiles();
  console.log('Escenario 9 (perfiles): perfil público sin correo y foto en el círculo.');
  console.log('API del dojo: todas las comprobaciones pasaron.');
} catch (error) {
  console.error('FALLO en la prueba de la API:', error.message);
  process.exitCode = 1;
}
