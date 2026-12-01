/*
# Confirmaciones compartidas del dojo (persistentes)

1. Tablas nuevas
- `dojo_confirmations`: una fila por alumno confirmado.
  - `id` uuid primary key
  - `class_id` text not null — id de la clase, por ejemplo `ninos-2026-12-02`
  - `student_name` text not null
  - `created_at` timestamptz not null default now() — hora exacta de la confirmación
- `dojo_settings`: ajustes del dojo (zona horaria fijada por la primera persona que abre la app).
  - `key` text primary key
  - `value` text not null

2. Seguridad
- RLS activado en ambas tablas.
- La app no tiene inicio de sesión: los alumnos confirman con su nombre.
- Se permite a `anon` y `authenticated` leer/insertar/borrar confirmaciones y leer/escribir ajustes.

3. Reglas
- Un alumno no puede confirmar dos veces la misma clase (índice único sobre class_id + nombre en minúsculas).
*/

CREATE TABLE IF NOT EXISTS dojo_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id text NOT NULL,
  student_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS dojo_confirmations_student_unique
  ON dojo_confirmations (class_id, lower(student_name));

CREATE INDEX IF NOT EXISTS dojo_confirmations_class_idx
  ON dojo_confirmations (class_id);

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
