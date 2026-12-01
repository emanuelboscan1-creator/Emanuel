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

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}
