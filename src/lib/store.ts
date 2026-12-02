import type { ClassConfirmation, DojoClass } from '@/lib/supabase';
import { getOwnerToken } from '@/lib/device';

/**
 * Capa de datos de la app.
 *
 * Todo pasa por el servidor del dojo (`/api`), así que la lista de confirmados
 * es la misma en todos los teléfonos: lo que confirma un alumno en su celular
 * lo ve el sensei en el suyo.
 */

interface ApiClass {
  id: string;
  title: string;
  instructor: string;
  location: string;
  /** Fecha de la clase en formato YYYY-MM-DD. */
  date: string;
  hour: number;
  max_capacity: number;
}

function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/** El servidor manda la fecha y la hora; aquí se arma el instante local. */
function localStartsAt(date: string, hour: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day, hour, 0, 0, 0).toISOString();
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        // Con este token el servidor sabe qué confirmaciones son de este teléfono.
        'x-owner-token': getOwnerToken(),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new Error('No pudimos conectar con el servidor del dojo.');
  }

  if (!response.ok) {
    let message = 'No pudimos completar la operación. Inténtalo de nuevo.';
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      /* respuesta sin cuerpo */
    }
    throw new Error(message);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function loadClasses(): Promise<DojoClass[]> {
  const tz = browserTimeZone();
  const query = tz ? `?tz=${encodeURIComponent(tz)}` : '';
  const data = await request<{ classes: ApiClass[] }>(`/api/classes${query}`, { cache: 'no-store' });

  return (data.classes ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    instructor: row.instructor,
    starts_at: localStartsAt(row.date, row.hour),
    location: row.location,
    max_capacity: row.max_capacity,
  }));
}

export async function loadConfirmations(): Promise<ClassConfirmation[]> {
  const tz = browserTimeZone();
  const query = tz ? `?tz=${encodeURIComponent(tz)}` : '';
  const data = await request<{ confirmations: ClassConfirmation[] }>(
    `/api/confirmations${query}`,
    { cache: 'no-store' },
  );
  return data.confirmations ?? [];
}

export async function addConfirmation(
  classId: string,
  studentName: string,
): Promise<ClassConfirmation> {
  const data = await request<{ confirmation: ClassConfirmation }>('/api/confirmations', {
    method: 'POST',
    body: JSON.stringify({
      class_id: classId,
      student_name: studentName,
      owner_token: getOwnerToken(),
      tz: browserTimeZone(),
    }),
  });
  return data.confirmation;
}

/**
 * Cancela una confirmación. El servidor solo la borra si es de este teléfono
 * (o si es una confirmación antigua y el nombre coincide).
 */
export async function removeConfirmation(
  id: string,
  studentName?: string | null,
): Promise<void> {
  const params = new URLSearchParams();
  const tz = browserTimeZone();
  if (tz) params.set('tz', tz);
  if (studentName) params.set('name', studentName);
  const query = params.toString() ? `?${params.toString()}` : '';
  await request<void>(`/api/confirmations/${encodeURIComponent(id)}${query}`, {
    method: 'DELETE',
  });
}

const POLL_INTERVAL_MS = 10000;

/**
 * Avisa cuando la lista cambia en otro teléfono.
 * Se consulta al servidor cada 10 s y también al volver a la app.
 */
export function subscribeConfirmations(onChange: () => void): () => void {
  const timer = window.setInterval(onChange, POLL_INTERVAL_MS);
  const onFocus = () => {
    if (document.visibilityState === 'visible') onChange();
  };

  document.addEventListener('visibilitychange', onFocus);
  window.addEventListener('focus', onFocus);

  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onFocus);
    window.removeEventListener('focus', onFocus);
  };
}
