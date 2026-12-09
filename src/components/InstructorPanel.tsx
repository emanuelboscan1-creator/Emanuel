import { useState } from 'react';
import { Clock, Lock, Trash2, Users, X } from 'lucide-react';
import type { ClassConfirmation, DojoClass } from '@/lib/supabase';
import {
  classDisplayName,
  classHourRange,
  formatClassDate,
  formatConfirmationTime,
  initials,
  isConfirmationClosed,
} from '@/lib/format';

interface InstructorPanelProps {
  classes: DojoClass[];
  confirmations: ClassConfirmation[];
  onRemove: (confirmation: ClassConfirmation) => void;
  /** Borra todas las confirmaciones y los eventos publicados (pide el código). */
  onClearAll: (pin: string) => Promise<void>;
  clearing: boolean;
}

export default function InstructorPanel({
  classes,
  confirmations,
  onRemove,
  onClearAll,
  clearing,
}: InstructorPanelProps) {
  const [resetOpen, setResetOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [askConfirm, setAskConfirm] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  async function handleReset() {
    setResetError(null);
    try {
      await onClearAll(pin.trim());
      setPin('');
      setAskConfirm(false);
      setResetOpen(false);
    } catch (error) {
      setResetError(
        error instanceof Error && error.message
          ? error.message
          : 'No pudimos borrar los datos. Inténtalo de nuevo.',
      );
      setAskConfirm(false);
    }
  }

  if (classes.length === 0) return null;

  return (
    <section className="rounded-2xl border border-gold-500/25 bg-ink-900/60 p-5 shadow-lg shadow-black/40 sm:p-6">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-gold-400 to-gold-700 text-ink-950">
          <Users className="h-5 w-5" />
        </span>
        <div>
          <h2 className="font-display text-xl font-semibold uppercase tracking-[0.12em] text-gold-300">
            Lista del sensei
          </h2>
          <p className="text-sm text-ink-400">
            Alumnos confirmados, con la hora de su confirmación. Cada alumno solo puede cancelar la
            suya.
          </p>
        </div>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {classes.map((dojoClass) => {
          const list = confirmations.filter((c) => c.class_id === dojoClass.id);
          const { weekday, date } = formatClassDate(dojoClass.starts_at);
          const closed = isConfirmationClosed(dojoClass.starts_at);

          return (
            <div
              key={dojoClass.id}
              className="rounded-xl border border-ink-800 bg-ink-950/70 p-4"
            >
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-display text-base font-semibold uppercase tracking-wide text-white">
                  {classDisplayName(dojoClass)}
                </h3>
                <span className="shrink-0 rounded-full border border-gold-500/40 bg-gold-500/10 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-gold-300">
                  {classHourRange(dojoClass.starts_at)}
                </span>
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-500">
                <span className="capitalize">
                  {weekday} {date}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {list.length}/{dojoClass.max_capacity} alumnos
                </span>
                {closed && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-ink-800 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-400">
                    <Lock className="h-3 w-3" />
                    Cerrada
                  </span>
                )}
              </p>

              {list.length === 0 ? (
                <p className="mt-3 rounded-lg border border-dashed border-ink-800 bg-ink-950 px-3 py-4 text-center text-sm text-ink-500">
                  Nadie ha confirmado aún
                </p>
              ) : (
                <ul className="scrollbar-gold mt-3 max-h-64 space-y-1.5 overflow-y-auto pr-1">
                  {list.map((c, i) => (
                    <li
                      key={c.id}
                      className="flex items-center gap-2.5 rounded-lg border border-ink-800 bg-ink-900/70 px-2.5 py-1.5"
                    >
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-gold-400 to-gold-700 text-[10px] font-bold text-ink-950">
                        {(c as unknown as { avatar?: string }).avatar ? (
                          <img
                            src={(c as unknown as { avatar?: string }).avatar}
                            alt=""
                            className="h-full w-full rounded-full object-cover"
                          />
                        ) : (
                          initials(c.student_name)
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink-100">
                        {c.student_name}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold tabular-nums text-gold-400">
                        <Clock className="h-3 w-3" />
                        {formatConfirmationTime(c.created_at)}
                      </span>
                      <span className="shrink-0 text-[10px] tabular-nums text-ink-600">#{i + 1}</span>
                      {c.mine && (
                        <button
                          type="button"
                          onClick={() => onRemove(c)}
                          title="Cancelar mi asistencia"
                          className="shrink-0 rounded p-1 text-ink-600 transition hover:bg-vermilion-600/15 hover:text-vermilion-400"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-5 rounded-xl border border-vermilion-600/35 bg-ink-950/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-[0.14em] text-vermilion-300">
              <Trash2 className="h-4 w-4" />
              Empezar de cero
            </h3>
            <p className="mt-1 text-xs text-ink-500">
              Borra todas las confirmaciones y los eventos publicados con sus postulaciones.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setResetOpen((open) => !open);
              setAskConfirm(false);
              setResetError(null);
            }}
            className="shrink-0 rounded-lg border border-vermilion-600/50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-vermilion-300 transition hover:bg-vermilion-600/15"
          >
            {resetOpen ? 'Cancelar' : 'Borrar todo'}
          </button>
        </div>

        {resetOpen && (
          <div className="mt-3 space-y-2">
            <label
              htmlFor="reset-pin"
              className="block text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-500"
            >
              Código del sensei
            </label>
            <input
              id="reset-pin"
              type="password"
              inputMode="text"
              autoComplete="off"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              placeholder="Tu código"
              className="w-full rounded-lg border border-ink-800 bg-ink-950 px-3 py-2 text-sm text-ink-100 outline-none transition focus:border-vermilion-600/70"
            />
            {askConfirm ? (
              <div className="rounded-lg border border-vermilion-600/40 bg-vermilion-600/10 p-3">
                <p className="text-sm font-medium text-vermilion-200">
                  ¿Seguro? Se borran todas las confirmaciones y los eventos. No se puede deshacer.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={clearing}
                    onClick={() => void handleReset()}
                    className="rounded-lg bg-vermilion-600 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-vermilion-500 disabled:opacity-60"
                  >
                    {clearing ? 'Borrando…' : 'Sí, borrar todo'}
                  </button>
                  <button
                    type="button"
                    disabled={clearing}
                    onClick={() => setAskConfirm(false)}
                    className="rounded-lg border border-ink-700 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-ink-300 transition hover:bg-ink-800 disabled:opacity-60"
                  >
                    Mejor no
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={clearing || pin.trim().length === 0}
                onClick={() => setAskConfirm(true)}
                className="rounded-lg border border-vermilion-600/50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-vermilion-300 transition hover:bg-vermilion-600/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Continuar
              </button>
            )}
            {resetError && (
              <p className="rounded-lg border border-vermilion-600/40 bg-vermilion-600/10 px-3 py-2 text-sm text-vermilion-200">
                {resetError}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
