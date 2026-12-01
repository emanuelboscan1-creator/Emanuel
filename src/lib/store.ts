import {
  isSupabaseConfigured,
  supabase,
  type ClassConfirmation,
  type DojoClass,
} from '@/lib/supabase';

/**
 * Capa de datos de la app.
 * - `supabase`: clases y confirmaciones reales (tiempo real incluido).
 * - `demo`: si faltan VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY, se usan las
 *   dos clases del dojo y las confirmaciones se guardan solo en este navegador.
 *   La interfaz muestra un aviso para que nadie confunda los datos.
 */
export const dataMode: 'supabase' | 'demo' = isSupabaseConfigured ? 'supabase' : 'demo';

const DEMO_CONFIRMATIONS_KEY = 'dojo_demo_confirmations_v1';

function readDemo(): ClassConfirmation[] | null {
  try {
    const raw = localStorage.getItem(DEMO_CONFIRMATIONS_KEY);
    return raw ? (JSON.parse(raw) as ClassConfirmation[]) : null;
  } catch {
    return null;
  }
}

function writeDemo(rows: ClassConfirmation[]) {
  try {
    localStorage.setItem(DEMO_CONFIRMATIONS_KEY, JSON.stringify(rows));
  } catch {
    /* almacenamiento no disponible: la sesión sigue en memoria */
  }
}

function demoClasses(): DojoClass[] {
  const day = new Date();
  day.setDate(day.getDate() + 1);
  const at = (hour: number): string => {
    const d = new Date(day);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
  };

  return [
    {
      id: 'demo-ninos',
      title: 'Clase Niños',
      instructor: 'Sensei Felipe',
      starts_at: at(19),
      location: 'Dojo Kemono · Sala principal',
      max_capacity: 35,
    },
    {
      id: 'demo-juveniles',
      title: 'Clase Juveniles',
      instructor: 'Sensei Felipe',
      starts_at: at(20),
      location: 'Dojo Kemono · Sala principal',
      max_capacity: 35,
    },
  ];
}

function demoSeed(classes: DojoClass[]): ClassConfirmation[] {
  const now = Date.now();
  const [ninos, juveniles] = classes;
  const row = (id: string, classId: string, name: string, minutesAgo: number): ClassConfirmation => ({
    id,
    class_id: classId,
    student_name: name,
    created_at: new Date(now - minutesAgo * 60000).toISOString(),
  });

  const rows: ClassConfirmation[] = [];
  if (ninos) {
    rows.push(row('demo-c1', ninos.id, 'Ana Rivas', 168));
    rows.push(row('demo-c2', ninos.id, 'Luis Paredes', 104));
    rows.push(row('demo-c3', ninos.id, 'Marcos Quintero', 51));
  }
  if (juveniles) {
    rows.push(row('demo-c4', juveniles.id, 'Valeria Suárez', 23));
  }
  return rows;
}

function demoConfirmations(): ClassConfirmation[] {
  const stored = readDemo();
  if (stored) return stored;
  const seed = demoSeed(demoClasses());
  writeDemo(seed);
  return seed;
}

export async function loadClasses(): Promise<DojoClass[]> {
  if (dataMode === 'demo') return demoClasses();

  const { data, error } = await supabase
    .from('dojo_classes')
    .select('*')
    .order('starts_at', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function loadConfirmations(): Promise<ClassConfirmation[]> {
  if (dataMode === 'demo') return demoConfirmations();

  const { data, error } = await supabase
    .from('class_confirmations')
    .select('*')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function addConfirmation(
  classId: string,
  studentName: string,
): Promise<ClassConfirmation> {
  const createdAt = new Date().toISOString();

  if (dataMode === 'demo') {
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `demo-${Date.now()}`;
    const row: ClassConfirmation = {
      id,
      class_id: classId,
      student_name: studentName,
      created_at: createdAt,
    };
    writeDemo([...demoConfirmations(), row]);
    return row;
  }

  const { data, error } = await supabase
    .from('class_confirmations')
    .insert({ class_id: classId, student_name: studentName })
    .select()
    .single();
  if (error) throw error;
  return data as ClassConfirmation;
}

export async function removeConfirmation(id: string): Promise<void> {
  if (dataMode === 'demo') {
    writeDemo(demoConfirmations().filter((row) => row.id !== id));
    return;
  }

  const { error } = await supabase.from('class_confirmations').delete().eq('id', id);
  if (error) throw error;
}

/** Avisa cuando otro alumno confirma o cancela (solo en modo Supabase). */
export function subscribeConfirmations(onChange: () => void): () => void {
  if (dataMode === 'demo') return () => {};

  const channel = supabase
    .channel('dojo-realtime')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'class_confirmations' },
      () => onChange(),
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
