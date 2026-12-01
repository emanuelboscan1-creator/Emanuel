/**
 * Prueba funcional de la API del dojo (sin base de datos externa).
 *
 * Levanta el servidor con almacenamiento en archivo temporal y comprueba el
 * ciclo completo: clases, confirmar, lista compartida, duplicado y cancelar.
 * Falla con código distinto de 0 si algo no se cumple.
 */

import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const PORT = 4599;
const BASE = `http://127.0.0.1:${PORT}`;
const TZ = 'America/Caracas';

const dataDir = await mkdtemp(path.join(tmpdir(), 'dojo-api-check-'));

const env = {
  ...process.env,
  PORT: String(PORT),
  DATA_DIR: dataDir,
  // Sin credenciales: la prueba usa el almacenamiento en archivo.
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  SUPABASE_SERVICE_ROLE_KEY: '',
  VITE_SUPABASE_URL: '',
  VITE_SUPABASE_ANON_KEY: '',
};

const child = spawn(process.execPath, ['server/index.js'], {
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverLog = '';
child.stdout.on('data', (chunk) => {
  serverLog += chunk.toString();
});
child.stderr.on('data', (chunk) => {
  serverLog += chunk.toString();
});

function cleanup() {
  if (!child.killed) child.kill('SIGKILL');
}

async function waitForServer() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      if (response.ok) return await response.json();
    } catch {
      /* todavía arrancando */
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`El servidor no respondió a tiempo. Log:\n${serverLog}`);
}

async function api(pathname, init) {
  const response = await fetch(`${BASE}${pathname}`, {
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

try {
  const health = await waitForServer();
  assert.equal(health.ok, true, 'health debe responder ok');
  assert.equal(health.mode, 'file', 'sin credenciales el almacenamiento es archivo');

  // 1. Las dos clases del dojo (niños 19:00, juveniles 20:00)
  const classes = await api(`/api/classes?tz=${encodeURIComponent(TZ)}`);
  assert.equal(classes.status, 200, 'GET /api/classes debe responder 200');
  assert.equal(classes.body.classes.length, 2, 'deben existir dos clases');
  const ninos = classes.body.classes.find((row) => row.id.startsWith('ninos-'));
  const juveniles = classes.body.classes.find((row) => row.id.startsWith('juveniles-'));
  assert.ok(ninos && juveniles, 'las clases deben ser niños y juveniles');
  assert.equal(ninos.hour, 19, 'la clase de niños es a las 19:00');
  assert.equal(juveniles.hour, 20, 'la clase de juveniles es a las 20:00');
  assert.equal(ninos.max_capacity, 35, 'el cupo es de 35 alumnos');

  // 2. Confirmar desde un teléfono
  const created = await api('/api/confirmations', {
    method: 'POST',
    body: JSON.stringify({ class_id: ninos.id, student_name: 'Ana Pérez', tz: TZ }),
  });
  assert.equal(created.status, 201, 'confirmar debe responder 201');
  assert.ok(created.body.confirmation.id, 'la confirmación debe tener id');
  assert.ok(created.body.confirmation.created_at, 'la confirmación debe guardar la hora');

  // 3. Otro teléfono ve la misma lista
  const listed = await api(`/api/confirmations?tz=${encodeURIComponent(TZ)}`);
  assert.equal(listed.status, 200, 'GET /api/confirmations debe responder 200');
  assert.equal(listed.body.confirmations.length, 1, 'la lista compartida debe tener 1 alumno');
  assert.equal(listed.body.confirmations[0].student_name, 'Ana Pérez');

  // 4. No se puede confirmar dos veces el mismo nombre
  const duplicate = await api('/api/confirmations', {
    method: 'POST',
    body: JSON.stringify({ class_id: ninos.id, student_name: 'ana perez', tz: TZ }),
  });
  assert.equal(duplicate.status, 409, 'un nombre repetido debe rechazarse con 409');

  // 5. Nombre demasiado corto
  const tooShort = await api('/api/confirmations', {
    method: 'POST',
    body: JSON.stringify({ class_id: ninos.id, student_name: 'Al', tz: TZ }),
  });
  assert.equal(tooShort.status, 400, 'un nombre de menos de 3 letras debe rechazarse');

  // 6. Clase inexistente
  const unknownClass = await api('/api/confirmations', {
    method: 'POST',
    body: JSON.stringify({ class_id: 'ninos-1999-01-01', student_name: 'Luis Gómez', tz: TZ }),
  });
  assert.equal(unknownClass.status, 404, 'una clase vieja debe responder 404');

  // 7. Cancelar la confirmación
  const removed = await api(
    `/api/confirmations/${created.body.confirmation.id}?tz=${encodeURIComponent(TZ)}`,
    { method: 'DELETE' },
  );
  assert.equal(removed.status, 204, 'cancelar debe responder 204');

  const afterDelete = await api(`/api/confirmations?tz=${encodeURIComponent(TZ)}`);
  assert.equal(afterDelete.body.confirmations.length, 0, 'la lista debe quedar vacía');

  const missing = await api('/api/confirmations/no-existe', { method: 'DELETE' });
  assert.equal(missing.status, 404, 'cancelar algo inexistente debe responder 404');

  console.log('API del dojo: todas las comprobaciones pasaron (7 casos).');
} catch (error) {
  console.error('FALLO en la prueba de la API:', error.message);
  if (serverLog) console.error('--- log del servidor ---\n' + serverLog);
  process.exitCode = 1;
} finally {
  cleanup();
  await rm(dataDir, { recursive: true, force: true }).catch(() => {});
}
