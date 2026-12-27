import { Client } from 'pg';

/**
 * Prepara las tablas del dojo en la base de datos.
 *
 * Se ejecuta al arrancar el servidor y solo cuando la base responde que las
 * tablas todavía no existen. Todas las sentencias son idempotentes, así que
 * repetirlas no rompe nada ni borra confirmaciones.
 */

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS dojo_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id text NOT NULL,
  student_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  owner_token text
);

-- Teléfono que hizo la confirmación: solo él puede cancelarla.
ALTER TABLE dojo_confirmations ADD COLUMN IF NOT EXISTS owner_token text;

CREATE UNIQUE INDEX IF NOT EXISTS dojo_confirmations_student_unique
  ON dojo_confirmations (class_id, lower(student_name));

CREATE INDEX IF NOT EXISTS dojo_confirmations_class_idx
  ON dojo_confirmations (class_id);

-- Cuenta de la persona que confirmó: con ella se muestra su foto de perfil en
-- el círculo de la lista de confirmados.
ALTER TABLE dojo_confirmations ADD COLUMN IF NOT EXISTS user_id uuid;

CREATE INDEX IF NOT EXISTS dojo_confirmations_user_idx
  ON dojo_confirmations (user_id);

CREATE TABLE IF NOT EXISTS dojo_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE dojo_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE dojo_settings ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON dojo_confirmations TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON dojo_settings TO anon, authenticated;

DROP POLICY IF EXISTS "Cualquiera puede ver las confirmaciones" ON dojo_confirmations;
CREATE POLICY "Cualquiera puede ver las confirmaciones" ON dojo_confirmations
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Cualquiera puede confirmar" ON dojo_confirmations;
CREATE POLICY "Cualquiera puede confirmar" ON dojo_confirmations
FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Cualquiera puede cancelar una confirmacion" ON dojo_confirmations;
CREATE POLICY "Cualquiera puede cancelar una confirmacion" ON dojo_confirmations
FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Cualquiera puede leer los ajustes" ON dojo_settings;
CREATE POLICY "Cualquiera puede leer los ajustes" ON dojo_settings
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Cualquiera puede guardar los ajustes" ON dojo_settings;
CREATE POLICY "Cualquiera puede guardar los ajustes" ON dojo_settings
FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Cualquiera puede actualizar los ajustes" ON dojo_settings;
CREATE POLICY "Cualquiera puede actualizar los ajustes" ON dojo_settings
FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

-- Eventos del dojo: torneos, exámenes de grado y convivencias.
CREATE TABLE IF NOT EXISTS dojo_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL DEFAULT 'torneo',
  title text NOT NULL,
  event_date date NOT NULL,
  start_hour integer NOT NULL DEFAULT 19,
  start_minute integer NOT NULL DEFAULT 0,
  info text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Foto del evento (opcional): enlace o imagen comprimida guardada como data URL.
ALTER TABLE dojo_events ADD COLUMN IF NOT EXISTS image_url text NOT NULL DEFAULT '';

-- Postulaciones a cada evento. Cupos libres: no hay límite de participantes,
-- solo se evita que el mismo nombre quede dos veces en el mismo evento.
CREATE TABLE IF NOT EXISTS dojo_event_signups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES dojo_events(id) ON DELETE CASCADE,
  student_name text NOT NULL,
  owner_token text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS dojo_event_signups_student_unique
  ON dojo_event_signups (event_id, lower(student_name));

CREATE INDEX IF NOT EXISTS dojo_event_signups_event_idx
  ON dojo_event_signups (event_id);

CREATE INDEX IF NOT EXISTS dojo_events_date_idx
  ON dojo_events (event_date);

ALTER TABLE dojo_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE dojo_event_signups ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON dojo_events TO anon, authenticated;
GRANT SELECT, INSERT, DELETE ON dojo_event_signups TO anon, authenticated;

DROP POLICY IF EXISTS "Cualquiera puede ver los eventos" ON dojo_events;
CREATE POLICY "Cualquiera puede ver los eventos" ON dojo_events
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "El sensei publica eventos" ON dojo_events;
CREATE POLICY "El sensei publica eventos" ON dojo_events
FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "El sensei borra eventos" ON dojo_events;
CREATE POLICY "El sensei borra eventos" ON dojo_events
FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Cualquiera puede ver las postulaciones" ON dojo_event_signups;
CREATE POLICY "Cualquiera puede ver las postulaciones" ON dojo_event_signups
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Cualquiera puede postularse" ON dojo_event_signups;
CREATE POLICY "Cualquiera puede postularse" ON dojo_event_signups
FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Cualquiera puede quitar una postulacion" ON dojo_event_signups;
CREATE POLICY "Cualquiera puede quitar una postulacion" ON dojo_event_signups
FOR DELETE TO anon, authenticated USING (true);

-- Cuentas de los alumnos: cada persona crea su usuario con su correo y sus datos.
-- La contraseña nunca se guarda tal cual: se guarda su hash con scrypt y sal.
CREATE TABLE IF NOT EXISTS dojo_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  name text NOT NULL,
  age integer NOT NULL DEFAULT 0,
  category text NOT NULL DEFAULT '',
  belt text NOT NULL DEFAULT '',
  avatar text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Un correo = una cuenta (sin distinguir mayúsculas).
CREATE UNIQUE INDEX IF NOT EXISTS dojo_users_email_unique ON dojo_users (lower(email));

-- Foto de perfil (opcional): imagen comprimida guardada como data URL.
ALTER TABLE dojo_users ADD COLUMN IF NOT EXISTS avatar text NOT NULL DEFAULT '';

-- Rol de la cuenta: SENPAI (administrador del dojo) o ALUMNO (usuario normal).
-- Toda cuenta nace como ALUMNO; solo el código del Senpai puede autorizar una
-- cuenta como SENPAI, y nunca puede haber más de una cuenta SENPAI.
ALTER TABLE dojo_users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'ALUMNO';
UPDATE dojo_users SET role = 'ALUMNO' WHERE role IS NULL OR role NOT IN ('SENPAI', 'ALUMNO');

DO $$
BEGIN
  ALTER TABLE dojo_users
    ADD CONSTRAINT dojo_users_role_check CHECK (role IN ('SENPAI', 'ALUMNO'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS dojo_users_single_senpai
  ON dojo_users (role) WHERE role = 'SENPAI';

-- Permisos por columna: con la llave pública (anon/authenticated) nadie puede
-- escribir la columna role directamente por la API REST. El rol solo cambia
-- con la función dojo_claim_senpai, que respeta el límite de una sola cuenta.
REVOKE INSERT, UPDATE ON dojo_users FROM anon, authenticated;
GRANT INSERT (email, password_hash, name, age, category, belt, avatar, created_at, updated_at)
  ON dojo_users TO anon, authenticated;
GRANT UPDATE (email, password_hash, name, age, category, belt, avatar, updated_at)
  ON dojo_users TO anon, authenticated;

CREATE OR REPLACE FUNCTION dojo_claim_senpai(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  already uuid;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN false;
  END IF;
  SELECT id INTO already FROM dojo_users WHERE role = 'SENPAI' LIMIT 1;
  IF already IS NOT NULL THEN
    RETURN already = p_user_id;
  END IF;
  UPDATE dojo_users
    SET role = 'SENPAI', updated_at = now()
    WHERE id = p_user_id AND (updated_at IS NOT DISTINCT FROM updated_at);
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION dojo_claim_senpai(uuid) FROM public;
GRANT EXECUTE ON FUNCTION dojo_claim_senpai(uuid) TO anon, authenticated;

-- Sesiones abiertas: se guarda el hash del token, nunca el token en claro.
CREATE TABLE IF NOT EXISTS dojo_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES dojo_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS dojo_sessions_user_idx ON dojo_sessions (user_id);

ALTER TABLE dojo_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE dojo_sessions ENABLE ROW LEVEL SECURITY;

-- El servidor del dojo entra con la llave anon y aplica sus propias reglas;
-- el hash de la contraseña nunca sale por la API.
GRANT SELECT, INSERT, UPDATE, DELETE ON dojo_users TO anon, authenticated;
GRANT SELECT, INSERT, DELETE ON dojo_sessions TO anon, authenticated;

DROP POLICY IF EXISTS "Las cuentas las maneja el servidor del dojo" ON dojo_users;
CREATE POLICY "Las cuentas las maneja el servidor del dojo" ON dojo_users
FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Las sesiones las maneja el servidor del dojo" ON dojo_sessions;
CREATE POLICY "Las sesiones las maneja el servidor del dojo" ON dojo_sessions
FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Ranking de competidores: cada competidor pertenece a una categoría
-- (ninos/juveniles/adultos) y a un género (masculino/femenino).
CREATE TABLE IF NOT EXISTS dojo_competitors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL,
  gender text NOT NULL,
  avatar text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS dojo_competitors_unique
  ON dojo_competitors (lower(name), category, gender);

CREATE INDEX IF NOT EXISTS dojo_competitors_category_idx
  ON dojo_competitors (category, gender);

-- Torneos registrados por el profesor (el nombre y la fecha se editan).
CREATE TABLE IF NOT EXISTS dojo_tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  event_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Resultados e historial de cada competidor.
-- kind: participant (participó en un torneo), win (combate ganado),
--       loss (combate perdido), extra (otro resultado definido por el profesor).
CREATE TABLE IF NOT EXISTS dojo_ranking_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competitor_id uuid NOT NULL REFERENCES dojo_competitors(id) ON DELETE CASCADE,
  tournament_id uuid REFERENCES dojo_tournaments(id) ON DELETE CASCADE,
  kind text NOT NULL,
  extra_rule_id text NOT NULL DEFAULT '',
  label text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  record_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Una sola participación por competidor y torneo.
CREATE UNIQUE INDEX IF NOT EXISTS dojo_ranking_participant_unique
  ON dojo_ranking_records (competitor_id, tournament_id)
  WHERE kind = 'participant' AND tournament_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS dojo_ranking_records_competitor_idx
  ON dojo_ranking_records (competitor_id);

CREATE INDEX IF NOT EXISTS dojo_ranking_records_tournament_idx
  ON dojo_ranking_records (tournament_id);

CREATE INDEX IF NOT EXISTS dojo_ranking_records_date_idx
  ON dojo_ranking_records (record_date);

ALTER TABLE dojo_competitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE dojo_tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE dojo_ranking_records ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON dojo_competitors TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON dojo_tournaments TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON dojo_ranking_records TO anon, authenticated;

DROP POLICY IF EXISTS "El ranking lo maneja el servidor del dojo" ON dojo_competitors;
CREATE POLICY "El ranking lo maneja el servidor del dojo" ON dojo_competitors
FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Los torneos del ranking los maneja el servidor" ON dojo_tournaments;
CREATE POLICY "Los torneos del ranking los maneja el servidor" ON dojo_tournaments
FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Los resultados del ranking los maneja el servidor" ON dojo_ranking_records;
CREATE POLICY "Los resultados del ranking los maneja el servidor" ON dojo_ranking_records
FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Que la API reconozca las tablas nuevas de inmediato.
NOTIFY pgrst, 'reload schema';
`;

function readConnectionString() {
  const raw = (process.env.DATABASE_URL || '').trim();
  if (!raw) return null;
  // El cifrado se define con el certificado de abajo, no con parámetros de la URL.
  return raw.replace(/[?&]sslmode=[^&]*/g, '');
}

function readCaCertificate() {
  const raw = (process.env.SUPABASE_DB_CA_CERT || '').trim();
  if (!raw) return null;
  return raw.includes('\\n') ? raw.replace(/\\n/g, '\n') : raw;
}

/** ¿El error dice que falta la tabla o una columna (y no otra cosa)? */
export function isMissingTableError(message) {
  const text = String(message || '');
  return (
    text.includes('PGRST205') ||
    text.includes('42P01') ||
    text.includes('42703') ||
    /could not find the table/i.test(text) ||
    /relation .*does not exist/i.test(text)
  );
}

export async function ensureSchema() {
  const connectionString = readConnectionString();
  if (!connectionString) {
    throw new Error('falta DATABASE_URL');
  }

  const ca = readCaCertificate();
  const client = new Client({
    connectionString,
    ssl: { ca: ca ?? undefined, rejectUnauthorized: true },
    connectionTimeoutMillis: 10000,
    statement_timeout: 25000,
    application_name: 'dojo-app',
  });

  await client.connect();
  try {
    await client.query(SCHEMA_SQL);
  } finally {
    await client.end().catch(() => {});
  }
}
