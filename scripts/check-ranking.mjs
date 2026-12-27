/**
 * Prueba funcional de la sección "Ranking de Competidores".
 *
 * Comprueba:
 *  1. Solo el sentido (código del profesor) puede modificar el ranking.
 *  2. Los seis ranking (3 categorías × 2 ramas) son independientes.
 *  3. El orden es automático de mayor a menor puntuación y las posiciones TOP N.
 *  4. Los puntos por torneo / ganado / perdido / extras son configurables y
 *     recalcular el ranking al cambiarlos.
 *  5. Cada competidor guarda torneos disputados, combates ganados/perdidos,
 *     puntuación acumulada e historial.
 *  6. Los datos y la configuración sobreviven al reinicio del servidor.
 *
 * Falla con código distinto de 0 si algo no se cumple.
 */

import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const TZ = 'America/Caracas';
const YEAR = '2026';
const PIN = 'clave-ranking-test';

const NO_CREDENTIALS = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  SUPABASE_SERVICE_ROLE_KEY: '',
  VITE_SUPABASE_URL: '',
  VITE_SUPABASE_ANON_KEY: '',
  DATABASE_URL: '',
  SUPABASE_DB_CA_CERT: '',
};

async function startServer(port, dataDir) {
  const child = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      ...NO_CREDENTIALS,
      PORT: String(port),
      DATA_DIR: dataDir,
      DOJO_TEACHER_PIN: PIN,
      DOJO_TIMEZONE: TZ,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let log = '';
  child.stdout.on('data', (chunk) => (log += chunk.toString()));
  child.stderr.on('data', (chunk) => (log += chunk.toString()));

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
      await new Promise((resolve) => setTimeout(resolve, 150));
    },
  };
}

async function api(base, pathname, init = {}) {
  const response = await fetch(`${base}${pathname}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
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

// Se completa al crear la sesión SENPAI: el código solo vale con esa sesión.
let PIN_HEADER = { 'x-teacher-pin': PIN };
let ALUMNO_TOKEN = '';

async function createAccount(base, email, name, age, category) {
  return api(base, '/api/account/register', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'clave-segura', name, age, category, belt: 'Negro' }),
  });
}

function findGender(publicBody, categoryKey, genderKey) {
  const category = publicBody.categories.find((row) => row.key === categoryKey);
  assert.ok(category, `debe existir la categoría ${categoryKey}`);
  const gender = category.genders.find((row) => row.key === genderKey);
  assert.ok(gender, `debe existir la rama ${genderKey}`);
  return gender.competitors;
}

async function main() {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'dojo-ranking-check-'));
  let server = await startServer(4721, dataDir);

  try {
    // Cuenta del Senpai: nace ALUMNO y se autoriza una sola vez con el código.
    const senpaiAccount = await createAccount(
      server.base,
      'senpai-ranking@dojo.test',
      'Sensei Ranking',
      40,
      'Adultos',
    );
    assert.equal(senpaiAccount.status, 201, 'se crea la cuenta del sensei');
    assert.equal(senpaiAccount.body.user.role, 'ALUMNO', 'una cuenta nueva nace ALUMNO');
    const alumnoAccount = await createAccount(
      server.base,
      'alumno-ranking@dojo.test',
      'Alumno Ranking',
      12,
      'Niños',
    );
    assert.equal(alumnoAccount.status, 201, 'se crea la cuenta del alumno');
    ALUMNO_TOKEN = alumnoAccount.body.token;

    const claimed = await api(server.base, '/api/account/senpai', {
      method: 'POST',
      headers: { 'x-user-token': senpaiAccount.body.token },
      body: JSON.stringify({ pin: PIN }),
    });
    assert.equal(claimed.status, 200, 'el código del sensei autoriza la cuenta');
    assert.equal(claimed.body.user.role, 'SENPAI', 'la cuenta del sensei queda como SENPAI');
    PIN_HEADER = { 'x-teacher-pin': PIN, 'x-user-token': senpaiAccount.body.token };

    // 0. La estructura del ranking es pública y trae las 6 combinaciones.
    const initial = await api(server.base, `/api/ranking?tz=${encodeURIComponent(TZ)}&year=${YEAR}`);
    assert.equal(initial.status, 200, 'GET /api/ranking debe responder 200');
    assert.equal(initial.body.categories.length, 3, 'hay tres categorías');
    for (const category of initial.body.categories) {
      assert.equal(category.genders.length, 2, `${category.key} tiene masculino y femenino`);
    }
    assert.deepEqual(
      initial.body.config,
      { tournament: 10, win: 5, loss: 0, extras: [] },
      'la puntuación inicial es editable pero existe por defecto',
    );

    // 1. Alumnos y personas sin sesión SENPAI NO pueden modificar nada.
    const noPin = await api(server.base, '/api/ranking/competitors', {
      method: 'POST',
      body: JSON.stringify({ name: 'Intruso', category: 'ninos', gender: 'masculino' }),
    });
    assert.equal(noPin.status, 401, 'sin sesión no se agregan competidores');

    const alumnoWithPin = await api(server.base, '/api/ranking/competitors', {
      method: 'POST',
      headers: { 'x-user-token': ALUMNO_TOKEN, 'x-teacher-pin': PIN },
      body: JSON.stringify({ name: 'Alumno Intruso', category: 'ninos', gender: 'masculino' }),
    });
    assert.equal(alumnoWithPin.status, 403, 'un alumno con el código no agrega competidores');

    const alumnoConfig = await api(server.base, '/api/ranking/config', {
      method: 'PUT',
      headers: { 'x-user-token': ALUMNO_TOKEN, 'x-teacher-pin': PIN },
      body: JSON.stringify({ tournament: 999 }),
    });
    assert.equal(alumnoConfig.status, 403, 'un alumno con el código no cambia la puntuación');

    const badPin = await api(server.base, '/api/ranking/config', {
      method: 'PUT',
      headers: { 'x-teacher-pin': 'incorrecta', 'x-user-token': PIN_HEADER['x-user-token'] },
      body: JSON.stringify({ tournament: 999 }),
    });
    assert.equal(badPin.status, 403, 'un código incorrecto no puede cambiar la puntuación');

    const alumnoAdmin = await api(server.base, '/api/ranking/admin', {
      headers: { 'x-user-token': ALUMNO_TOKEN, 'x-teacher-pin': PIN },
    });
    assert.equal(alumnoAdmin.status, 403, 'el panel del sensei no se abre para un alumno');

    const noPinAdmin = await api(server.base, '/api/ranking/admin');
    assert.equal(noPinAdmin.status, 401, 'el panel del sensei exige sesión');

    // 2. El sensei agrega competidores en las seis categorías.
    const roster = {
      ninoM1: { name: 'Bruno Diaz', category: 'ninos', gender: 'masculino' },
      ninoM2: { name: 'Andres Soto', category: 'ninos', gender: 'masculino' },
      ninoF1: { name: 'Carla Mendez', category: 'ninos', gender: 'femenino' },
      juvM1: { name: 'Diego Rivas', category: 'juveniles', gender: 'masculino' },
      juvF1: { name: 'Elena Pardo', category: 'juveniles', gender: 'femenino' },
      adultM1: { name: 'Fabio Nunez', category: 'adultos', gender: 'masculino' },
      adultF1: { name: 'Gabriela Luna', category: 'adultos', gender: 'femenino' },
    };
    const ids = {};
    for (const [key, payload] of Object.entries(roster)) {
      const created = await api(server.base, '/api/ranking/competitors', {
        method: 'POST',
        headers: PIN_HEADER,
        body: JSON.stringify(payload),
      });
      assert.equal(created.status, 201, `debe crear el competidor ${payload.name}`);
      ids[key] = created.body.id;
      assert.match(ids[key], /^[0-9a-f-]{36}$/i, 'cada competidor recibe un id');
    }

    // Nombre repetido en la misma categoría: se rechaza, pero en otra categoría se permite.
    const dup = await api(server.base, '/api/ranking/competitors', {
      method: 'POST',
      headers: PIN_HEADER,
      body: JSON.stringify(roster.ninoM1),
    });
    assert.equal(dup.status, 409, 'no se repite el mismo nombre en la misma categoría');

    // 3. El sensei registra torneos.
    const t1 = await api(server.base, '/api/ranking/tournaments', {
      method: 'POST',
      headers: PIN_HEADER,
      body: JSON.stringify({ name: 'Copa Kemono', date: `${YEAR}-03-14` }),
    });
    assert.equal(t1.status, 201, 'debe crear el torneo 1');
    const t2 = await api(server.base, '/api/ranking/tournaments', {
      method: 'POST',
      headers: PIN_HEADER,
      body: JSON.stringify({ name: 'Open Dojo', date: `${YEAR}-06-20` }),
    });
    assert.equal(t2.status, 201, 'debe crear el torneo 2');

    const addRecord = (payload) =>
      api(server.base, '/api/ranking/records', {
        method: 'POST',
        headers: PIN_HEADER,
        body: JSON.stringify({ date: `${YEAR}-03-14`, ...payload }),
      });

    // 4. Resultados: Bruno (niños/masculino) 2 torneos, 3 combates ganados,
    //    1 perdido y un resultado adicional "KO".
    await addRecord({ competitor_id: ids.ninoM1, kind: 'participant', tournament_id: t1.body.id });
    await addRecord({ competitor_id: ids.ninoM1, kind: 'win', tournament_id: t1.body.id });
    await addRecord({ competitor_id: ids.ninoM1, kind: 'participant', tournament_id: t2.body.id });
    await addRecord({ competitor_id: ids.ninoM1, kind: 'win', tournament_id: t2.body.id });
    await addRecord({ competitor_id: ids.ninoM1, kind: 'win', tournament_id: t2.body.id });
    await addRecord({ competitor_id: ids.ninoM1, kind: 'loss', tournament_id: t1.body.id });
    // Andrés: 1 torneo, 1 victoria.
    await addRecord({ competitor_id: ids.ninoM2, kind: 'participant', tournament_id: t1.body.id });
    await addRecord({ competitor_id: ids.ninoM2, kind: 'win', tournament_id: t1.body.id });
    // Carla: 1 torneo, sin combates.
    await addRecord({ competitor_id: ids.ninoF1, kind: 'participant', tournament_id: t1.body.id });
    // Otras categorías independientes.
    await addRecord({ competitor_id: ids.juvM1, kind: 'participant', tournament_id: t1.body.id });
    await addRecord({ competitor_id: ids.juvF1, kind: 'participant', tournament_id: t1.body.id });
    await addRecord({ competitor_id: ids.juvF1, kind: 'win', tournament_id: t1.body.id });
    await addRecord({ competitor_id: ids.adultM1, kind: 'win', tournament_id: t1.body.id });
    await addRecord({ competitor_id: ids.adultF1, kind: 'participant', tournament_id: t2.body.id });

    // Participar dos veces en el mismo torneo se rechaza.
    const dupParticipation = await addRecord({
      competitor_id: ids.ninoM1,
      kind: 'participant',
      tournament_id: t1.body.id,
    });
    assert.equal(dupParticipation.status, 409, 'no se duplica la participación en un torneo');

    // 5. Con la puntuación por defecto (torneo 10, ganado 5, perdido 0):
    //    Bruno = 2×10 + 3×5 + 1×0 = 35; Andrés = 10 + 5 = 15; Carla = 10.
    const beforeConfig = await api(server.base, `/api/ranking?tz=${encodeURIComponent(TZ)}&year=${YEAR}`);
    const ninoM = findGender(beforeConfig.body, 'ninos', 'masculino');
    assert.deepEqual(
      ninoM.map((row) => row.name),
      ['Bruno Diaz', 'Andres Soto'],
      'el ranking se ordena de mayor a menor puntuación automáticamente',
    );
    assert.deepEqual(
      ninoM.map((row) => row.position_label),
      ['TOP 1', 'TOP 2'],
      'las posiciones se etiquetan TOP 1, TOP 2...',
    );
    assert.equal(ninoM[0].tournaments, 2, 'Bruno disputó 2 torneos');
    assert.equal(ninoM[0].wins, 3, 'Bruno ganó 3 combates');
    assert.equal(ninoM[0].losses, 1, 'Bruno perdió 1 combate');
    assert.equal(ninoM[0].points, 35, 'Bruno acumula 35 puntos con la puntuación por defecto');
    assert.equal(ninoM[1].points, 15, 'Andrés acumula 15 puntos');
    assert.equal(findGender(beforeConfig.body, 'ninos', 'femenino')[0].points, 10, 'Carla: 10');
    assert.equal(findGender(beforeConfig.body, 'juveniles', 'femenino')[0].points, 15, 'Elena: 15');
    assert.equal(
      findGender(beforeConfig.body, 'adultos', 'masculino')[0].points,
      15,
      'Fabio: 15 (torneo con victoria registrada = 10 + 5)',
    );

    // Cada combinación es un ranking independiente: adultos/masculino no mezcla niños.
    assert.deepEqual(
      findGender(beforeConfig.body, 'adultos', 'masculino').map((row) => row.name),
      ['Fabio Nunez'],
      'las categorías no se mezclan',
    );

    // 6. El sensei cambia la puntuación y agrega un resultado adicional "KO" (4 pts).
    const configSaved = await api(server.base, `/api/ranking/config?tz=${encodeURIComponent(TZ)}&year=${YEAR}`, {
      method: 'PUT',
      headers: PIN_HEADER,
      body: JSON.stringify({
        tournament: 20,
        win: 2,
        loss: 1,
        extras: [{ id: 'ko', label: 'KO', points: 4 }],
      }),
    });
    assert.equal(configSaved.status, 200, 'debe guardar la puntuación configurada');
    assert.equal(configSaved.body.config.tournament, 20, 'la nueva puntuación por torneo se guarda');

    const extra = await addRecord({
      competitor_id: ids.ninoM1,
      kind: 'extra',
      extra_rule_id: 'ko',
      label: 'KO en la final',
      tournament_id: t1.body.id,
      date: `${YEAR}-03-15`,
    });
    assert.equal(extra.status, 201, 'debe registrar un resultado adicional configurado');

    // Nuevos puntos: Bruno = 2×20 + 3×2 + 1×1 + 4 = 51; Andrés = 20 + 2 = 22; Carla = 20.
    const afterConfig = await api(server.base, `/api/ranking?tz=${encodeURIComponent(TZ)}&year=${YEAR}`);
    const ninoM2 = findGender(afterConfig.body, 'ninos', 'masculino');
    assert.equal(ninoM2[0].points, 51, 'los puntos se recalculan con la nueva configuración');
    assert.equal(ninoM2[0].position_label, 'TOP 1', 'Bruno sigue TOP 1');
    assert.equal(ninoM2[1].points, 22, 'Andrés se recalcula a 22');
    assert.equal(findGender(afterConfig.body, 'ninos', 'femenino')[0].points, 20, 'Carla se recalcula a 20');

    // 7. Historial: los resultados quedan guardados y se ven en el historial del año.
    assert.ok(afterConfig.body.history.length >= 15, 'el historial conserva todos los resultados');
    const extraHistory = afterConfig.body.history.find((row) => row.kind === 'extra');
    assert.ok(extraHistory, 'el resultado adicional aparece en el historial');
    assert.equal(extraHistory.points, 4, 'el historial muestra los puntos del resultado adicional');
    assert.equal(extraHistory.competitor_name, 'Bruno Diaz', 'el historial lleva el nombre del competidor');
    const adminView = await api(server.base, `/api/ranking/admin?tz=${encodeURIComponent(TZ)}&year=${YEAR}`, {
      headers: PIN_HEADER,
    });
    assert.equal(adminView.status, 200, 'el panel del sensei responde 200 con su código');
    assert.equal(adminView.body.records.length, afterConfig.body.history.length, 'el panel ve todos los resultados');
    assert.equal(adminView.body.tournaments.length, 2, 'el panel ve los torneos');

    // 8. Corregir/borrar un resultado cambia el ranking.
    const recordId = extraHistory.id;
    const patched = await api(server.base, `/api/ranking/records/${recordId}`, {
      method: 'PATCH',
      headers: PIN_HEADER,
      body: JSON.stringify({ notes: 'Corregido por el sensei' }),
    });
    assert.equal(patched.status, 200, 'se puede corregir un resultado');
    const removed = await api(server.base, `/api/ranking/records/${recordId}`, {
      method: 'DELETE',
      headers: PIN_HEADER,
    });
    assert.equal(removed.status, 200, 'se puede borrar un resultado');
    const afterDelete = await api(server.base, `/api/ranking?tz=${encodeURIComponent(TZ)}&year=${YEAR}`);
    assert.equal(
      findGender(afterDelete.body, 'ninos', 'masculino')[0].points,
      2 * 20 + 3 * 2 + 1 * 1,
      'al borrar el extra, la puntuación vuelve a 47',
    );

    // 9. Persistencia: reiniciar el servidor con los mismos datos conserva todo.
    await server.stop();
    server = await startServer(4721, dataDir);

    const restarted = await api(server.base, `/api/ranking?tz=${encodeURIComponent(TZ)}&year=${YEAR}`);
    assert.equal(restarted.status, 200, 'tras reiniciar, GET /api/ranking responde 200');
    assert.equal(restarted.body.config.tournament, 20, 'la puntuación configurada persiste');
    assert.equal(restarted.body.config.win, 2, 'los puntos por victoria persisten');
    assert.equal(restarted.body.config.extras.length, 1, 'los resultados adicionales persisten');
    const ninoAfterRestart = findGender(restarted.body, 'ninos', 'masculino');
    assert.deepEqual(
      ninoAfterRestart.map((row) => [row.name, row.points, row.position_label]),
      [
        ['Bruno Diaz', 47, 'TOP 1'],
        ['Andres Soto', 22, 'TOP 2'],
      ],
      'el ranking con puntos y posiciones persiste tras reiniciar',
    );
    assert.equal(restarted.body.history.length >= 14, true, 'el historial persiste tras reiniciar');

    // 10. Borrar un competidor lo saca del ranking.
    const delComp = await api(server.base, `/api/ranking/competitors/${ids.adultF1}`, {
      method: 'DELETE',
      headers: PIN_HEADER,
    });
    assert.equal(delComp.status, 200, 'se puede borrar un competidor');
    const final = await api(server.base, `/api/ranking?tz=${encodeURIComponent(TZ)}&year=${YEAR}`);
    assert.equal(
      findGender(final.body, 'adultos', 'femenino').length,
      0,
      'el competidor borrado ya no aparece en el ranking',
    );

    console.log('Ranking de Competidores: todas las comprobaciones pasaron (permisos, 6 categorías, orden, puntos configurables, historial y persistencia).');
  } finally {
    await server.stop();
    await rm(dataDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((error) => {
  console.error('FALLO en la prueba del ranking:', error.message);
  process.exitCode = 1;
});
