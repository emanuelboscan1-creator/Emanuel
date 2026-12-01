import { CheckCircle2, Clock, MapPin, User, Users, X } from 'lucide-react';
import type { ClassConfirmation, DojoClass } from '@/lib/supabase';
import { classHourRange, formatClassDate, initials } from '@/lib/format';

interface ClassCardProps {
  dojoClass: DojoClass;
  confirmations: ClassConfirmation[];
  myName: string | null;
  onConfirm: (dojoClass: DojoClass) => void;
  onCancel: (confirmation: ClassConfirmation) => void;
  busy: boolean;
}

export default function ClassCard({
  dojoClass,
  confirmations,
  myName,
  onConfirm,
  onCancel,
  busy,
}: ClassCardProps) {
  const { weekday, date } = formatClassDate(dojoClass.starts_at);
  const taken = confirmations.length;
  const full = taken >= dojoClass.max_capacity;
  const myConfirmation = myName
    ? confirmations.find(
        (c) => c.student_name.trim().toLowerCase() === myName.trim().toLowerCase(),
      )
    : undefined;
  const confirmed = Boolean(myConfirmation);
  const spotsLeft = dojoClass.max_capacity - taken;

  return (
    <div
      className={`animate-fade-up overflow-hidden rounded-2xl border transition-all duration-300 ${
        confirmed
          ? 'border-gold-500/70 bg-gold-50 shadow-md shadow-gold-900/10'
          : 'border-ink-200 bg-white hover:border-gold-400 hover:shadow-lg hover:shadow-ink-900/5'
      }`}
    >
      <div className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-ink-950 px-3 py-1 text-sm font-bold text-gold-400">
                <Clock className="mr-1.5 inline h-4 w-4" />
                {classHourRange(dojoClass.starts_at)}
              </span>
              <h3 className="font-display text-xl font-semibold text-ink-900">{dojoClass.title}</h3>
            </div>
            <p className="mt-2 text-sm text-ink-500">
              <span className="capitalize">{weekday}</span> {date}
            </p>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-500">
              <span className="inline-flex items-center gap-1.5">
                <User className="h-4 w-4 text-gold-600" />
                {dojoClass.instructor}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-gold-600" />
                {dojoClass.location}
              </span>
            </div>
          </div>

          <div className="text-right">
            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                full
                  ? 'bg-vermilion-600 text-white'
                  : confirmed
                    ? 'bg-gold-100 text-gold-800'
                    : 'bg-ink-100 text-ink-600'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              {taken}/{dojoClass.max_capacity}
            </div>
            {!full && !confirmed && (
              <p className="mt-1 text-xs text-ink-400">
                {spotsLeft} {spotsLeft === 1 ? 'lugar libre' : 'lugares libres'}
              </p>
            )}
          </div>
        </div>

        {confirmations.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            {confirmations.slice(0, 10).map((c) => (
              <span
                key={c.id}
                title={c.student_name}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold ${
                  myConfirmation && c.id === myConfirmation.id
                    ? 'bg-gold-500 text-ink-950 ring-2 ring-gold-300'
                    : 'bg-ink-200 text-ink-700'
                }`}
              >
                {initials(c.student_name)}
              </span>
            ))}
            {confirmations.length > 10 && (
              <span className="text-xs text-ink-400">+{confirmations.length - 10} más</span>
            )}
          </div>
        )}

        <div className="mt-5">
          {confirmed ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-sm font-medium text-gold-800">
                <CheckCircle2 className="h-5 w-5 text-gold-600" />
                Asistencia confirmada
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => myConfirmation && onCancel(myConfirmation)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 px-4 py-2 text-sm font-medium text-ink-600 transition hover:border-vermilion-400 hover:bg-vermilion-50 hover:text-vermilion-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X className="h-4 w-4" />
                Cancelar asistencia
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy || full}
              onClick={() => onConfirm(dojoClass)}
              className="w-full rounded-lg bg-ink-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-ink-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-ink-300 sm:w-auto"
            >
              {full ? 'Clase completa' : 'Confirmar mi asistencia'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
