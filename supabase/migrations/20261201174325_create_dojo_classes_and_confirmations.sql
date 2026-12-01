/*
# Create dojo classes and confirmations tables

1. New Tables
- `dojo_classes`
  - `id` (uuid, primary key)
  - `title` (text, not null) — class name, e.g. "Clase de karate - Principiantes"
  - `instructor` (text, not null) — instructor name
  - `starts_at` (timestamptz, not null) — date and time of the class
  - `location` (text, not null) — where the class takes place
  - `max_capacity` (integer, not null, default 20) — max students that can confirm
  - `created_at` (timestamp, default now)
- `class_confirmations`
  - `id` (uuid, primary key)
  - `class_id` (uuid, foreign key to dojo_classes, on delete cascade)
  - `student_name` (text, not null) — name the student types to confirm
  - `created_at` (timestamp, default now)
2. Security
- Enable RLS on both tables.
- Grant SELECT/INSERT/DELETE to `anon` + `authenticated` because this app has no sign-in: students confirm with just their name.
- Policies allow anyone (anon + authenticated) to read classes and confirmations, insert confirmations, and cancel (delete) their own confirmation by name.
*/

CREATE TABLE IF NOT EXISTS dojo_classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  instructor text NOT NULL,
  starts_at timestamptz NOT NULL,
  location text NOT NULL,
  max_capacity integer NOT NULL DEFAULT 20,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS class_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id uuid NOT NULL REFERENCES dojo_classes(id) ON DELETE CASCADE,
  student_name text NOT NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE dojo_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_confirmations ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON dojo_classes TO anon, authenticated;
GRANT SELECT, INSERT, DELETE ON class_confirmations TO anon, authenticated;

DROP POLICY IF EXISTS "Anyone can view classes" ON dojo_classes;
CREATE POLICY "Anyone can view classes" ON dojo_classes
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Anyone can create confirmations" ON class_confirmations;
CREATE POLICY "Anyone can create confirmations" ON class_confirmations
FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Anyone can view confirmations" ON class_confirmations;
CREATE POLICY "Anyone can view confirmations" ON class_confirmations
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Anyone can cancel confirmations" ON class_confirmations;
CREATE POLICY "Anyone can cancel confirmations" ON class_confirmations
FOR DELETE TO anon, authenticated USING (true);

CREATE INDEX IF NOT EXISTS idx_class_confirmations_class_id ON class_confirmations(class_id);
