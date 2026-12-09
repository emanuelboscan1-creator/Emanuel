import type {
  ClassConfirmation,
  DojoClass,
  DojoEvent,
  EventKind,
  EventSignup,
} from '@/lib/supabase';
import { getOwnerToken } from '@/lib/device';
import { getAccountToken } from '@/lib/account';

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
        // Y con este, qué cuenta está confirmando (para guardar su foto).
        ...(getAccountToken() ? { 'x-user-token': String(getAccountToken()) } : {}),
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

/* --------------------------------- eventos --------------------------------- */

interface ApiEvent {
  id: string;
  kind: EventKind;
  kind_label: string;
  title: string;
  /** Fecha del evento en formato YYYY-MM-DD. */
  date: string;
  hour: number;
  minute: number;
  info: string;
  /** Foto del evento: enlace o imagen comprimida. */
  image_url: string;
  created_at: string;
  signup_count: number;
  past: boolean;
}

/** Datos que llena el sensei al publicar un evento. */
export interface EventInput {
  kind: EventKind;
  title: string;
  /** Fecha en formato YYYY-MM-DD. */
  date: string;
  hour: number;
  minute: number;
  info: string;
  /** Foto del evento: enlace o imagen comprimida. Opcional. */
  image: string;
}

/** El servidor manda la fecha y la hora; aquí se arma el instante local. */
function localEventStart(date: string, hour: number, minute: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

function mapEvent(row: ApiEvent): DojoEvent {
  return { ...row, starts_at: localEventStart(row.date, row.hour, row.minute) };
}

export async function loadEvents(): Promise<{ events: DojoEvent[]; signups: EventSignup[] }> {
  const tz = browserTimeZone();
  const query = tz ? `?tz=${encodeURIComponent(tz)}` : '';
  const data = await request<{ events: ApiEvent[]; signups: EventSignup[] }>(`/api/events${query}`, {
    cache: 'no-store',
  });
  return { events: (data.events ?? []).map(mapEvent), signups: data.signups ?? [] };
}

/** Publica un evento. El servidor exige el código del sensei. */
export async function createEvent(input: EventInput, teacherPin: string): Promise<DojoEvent> {
  const data = await request<{ event: ApiEvent }>('/api/events', {
    method: 'POST',
    headers: { 'x-teacher-pin': teacherPin },
    body: JSON.stringify({ ...input, pin: teacherPin, tz: browserTimeZone() }),
  });
  return mapEvent(data.event);
}

export async function removeEvent(id: string, teacherPin: string): Promise<void> {
  await request<void>(`/api/events/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'x-teacher-pin': teacherPin },
  });
}

/**
 * Borra de una vez todas las confirmaciones, las postulaciones y los eventos
 * publicados. Solo funciona con el código del sensei.
 */
export async function clearAllData(
  teacherPin: string,
): Promise<{ confirmations: number; signups: number; events: number }> {
  const data = await request<{
    cleared?: { confirmations?: number; signups?: number; events?: number };
  }>('/api/admin/reset', {
    method: 'POST',
    headers: { 'x-teacher-pin': teacherPin },
    body: JSON.stringify({ pin: teacherPin }),
  });
  return {
    confirmations: data.cleared?.confirmations ?? 0,
    signups: data.cleared?.signups ?? 0,
    events: data.cleared?.events ?? 0,
  };
}

/**
 * Postula al alumno en un evento. Cupos libres: el servidor no limita cuántos
 * participan, solo evita que el mismo nombre quede dos veces.
 */
export async function addEventSignup(
  eventId: string,
  studentName: string,
): Promise<EventSignup> {
  const data = await request<{ signup: EventSignup }>(
    `/api/events/${encodeURIComponent(eventId)}/signups`,
    {
      method: 'POST',
      body: JSON.stringify({
        student_name: studentName,
        owner_token: getOwnerToken(),
        tz: browserTimeZone(),
      }),
    },
  );
  return data.signup;
}

/** Quita una postulación. El servidor solo la borra si es de este teléfono. */
export async function removeEventSignup(
  eventId: string,
  signupId: string,
  studentName?: string | null,
): Promise<void> {
  const params = new URLSearchParams();
  const tz = browserTimeZone();
  if (tz) params.set('tz', tz);
  if (studentName) params.set('name', studentName);
  const query = params.toString() ? `?${params.toString()}` : '';
  await request<void>(
    `/api/events/${encodeURIComponent(eventId)}/signups/${encodeURIComponent(signupId)}${query}`,
    { method: 'DELETE' },
  );
}

/* ---------------------------- perfiles del dojo ---------------------------- */

/** Datos del dojo que se muestran al tocar a un compañero (nunca el correo). */
export interface PublicProfile {
  id: string;
  name: string;
  age: number;
  category: string;
  belt: string;
  avatar: string;
}

/** Perfil público de un alumno: nombre, edad, categoría, cinturón y foto. */
export async function loadPersonProfile(id: string): Promise<PublicProfile> {
  const data = await request<{ person: PublicProfile }>(
    `/api/people/${encodeURIComponent(id)}`,
    { cache: 'no-store' },
  );
  return data.person;
}

const POLL_INTERVAL_MS = 10000;

/**
 * Avisa cuando cambian los datos en otro teléfono (confirmaciones o eventos).
 * Se consulta al servidor cada 10 s y también al volver a la app.
 */
export function subscribeUpdates(onChange: () => void): () => void {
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
