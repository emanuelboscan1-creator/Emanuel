/** Hora límite (local) para confirmar asistencia: 17:00 del día de la clase. */
export const CONFIRM_CUTOFF_HOUR = 17;
export const CONFIRM_CUTOFF_MINUTE = 0;
export const CONFIRM_CUTOFF_LABEL = '17:00';

/** Hora límite (local) para cancelar una asistencia ya confirmada: 16:40. */
export const CANCEL_CUTOFF_HOUR = 16;
export const CANCEL_CUTOFF_MINUTE = 40;
export const CANCEL_CUTOFF_LABEL = '16:40';

export function formatClassDate(iso: string): { weekday: string; date: string; time: string } {
  const d = new Date(iso);
  const weekday = d.toLocaleDateString('es-ES', { weekday: 'long' });
  const date = d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
  const time = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return { weekday, date, time };
}

export function classHourRange(iso: string): string {
  const d = new Date(iso);
  const startHour = d.getHours();
  return `${String(startHour).padStart(2, '0')}:00 - ${String(startHour + 1).padStart(2, '0')}:00`;
}

/** Hora exacta en la que el alumno confirmó (ej. "18:12"). */
export function formatConfirmationTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** Momento en que se cierran las confirmaciones para una clase. */
export function confirmationCloseAt(startsAt: string): Date {
  const close = new Date(startsAt);
  close.setHours(CONFIRM_CUTOFF_HOUR, CONFIRM_CUTOFF_MINUTE, 0, 0);
  return close;
}

export function isConfirmationClosed(startsAt: string, now: Date = new Date()): boolean {
  return now.getTime() >= confirmationCloseAt(startsAt).getTime();
}

/** Momento en que se cierra la opción de cancelar una asistencia. */
export function cancellationCloseAt(startsAt: string): Date {
  const close = new Date(startsAt);
  close.setHours(CANCEL_CUTOFF_HOUR, CANCEL_CUTOFF_MINUTE, 0, 0);
  return close;
}

/** ¿Ya pasó la hora para cancelar la asistencia de esa clase? */
export function isCancellationClosed(startsAt: string, now: Date = new Date()): boolean {
  return now.getTime() >= cancellationCloseAt(startsAt).getTime();
}

export function minutesUntilClose(startsAt: string, now: Date = new Date()): number {
  return Math.round((confirmationCloseAt(startsAt).getTime() - now.getTime()) / 60000);
}

/**
 * Nombre visible de cada clase según su horario:
 * 19:00 → "Clase Niños", 20:00 → "Clase Juveniles".
 * Cualquier otro horario conserva el título guardado en la base de datos.
 */
const HOUR_TITLES: Record<number, string> = {
  19: 'Clase Niños',
  20: 'Clase Juveniles',
};

export function classDisplayName(dojoClass: { title: string; starts_at: string }): string {
  const hour = new Date(dojoClass.starts_at).getHours();
  return HOUR_TITLES[hour] ?? dojoClass.title;
}

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

/* --------------------------------- eventos --------------------------------- */

/** Tipos de evento del dojo (el servidor acepta estas mismas claves). */
export const EVENT_KINDS = [
  { key: 'torneo', label: 'Torneo' },
  { key: 'examen', label: 'Examen de grado' },
  { key: 'convivencia', label: 'Convivencia' },
] as const;

/** Fecha y hora del evento, por ejemplo "sábado 20 de diciembre · 09:30". */
export function formatEventWhen(iso: string): string {
  const { weekday, date, time } = formatClassDate(iso);
  return `${weekday} ${date} · ${time}`;
}
