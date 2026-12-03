import { useState } from 'react';
import { Lock, X } from 'lucide-react';
import type { DojoClass } from '@/lib/supabase';
import {
  CANCEL_CUTOFF_LABEL,
  CONFIRM_CUTOFF_LABEL,
  classDisplayName,
  classHourRange,
  formatClassDate,
} from '@/lib/format';

interface ConfirmModalProps {
  classes: DojoClass[];
  preselected: DojoClass | null;
  savedName: string | null;
  busy: boolean;
  error: string | null;
  onConfirm: (dojoClass: DojoClass, name: string) => void;
  onClose: () => void;
}

export default function ConfirmModal({
  classes,
  preselected,
  savedName,
  busy,
  error,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  const [selectedClassId, setSelectedClassId] = useState<string | null>(
    preselected?.id ?? classes[0]?.id ?? null,
  );
  const [name, setName] = useState(savedName ?? '');

  const selectedClass = classes.find((c) => c.id === selectedClassId) ?? null;
  const valid = Boolean(selectedClass) && name.trim().length >= 3;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        onClick={busy ? undefined : onClose}
      />
      <div className="animate-fade-up relative max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-gold-500/30 bg-ink-900 p-6 shadow-2xl sm:rounded-2xl">
        <div className="absolute inset-x-0 top-0 h-[3px] rounded-t-2xl bg-gradient-to-r from-gold-700/0 via-gold-400 to-gold-700/0" />
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="absolute right-4 top-4 rounded-full p-1.5 text-ink-400 transition hover:bg-ink-800 hover:text-gold-300 disabled:opacity-50"
          aria-label="Cerrar"
        >
          <X className="h-5 w-5" />
        </button>

        <h2 className="font-display text-2xl font-semibold uppercase tracking-[0.12em] text-gold-300">
          Confirmar asistencia
        </h2>
        <p className="mt-1 text-sm text-ink-400">
          {preselected
            ? 'Esta es la clase que elegiste. Escribe tu nombre para reservar tu lugar.'
            : 'Elige la clase y escribe tu nombre para reservar tu lugar.'}
        </p>

        {classes.length === 0 ? (
          <div className="mt-5 flex items-start gap-2 rounded-xl border border-ink-800 bg-ink-950/60 px-4 py-4 text-sm text-ink-400">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-gold-500/70" />
            No hay clases abiertas: las confirmaciones cierran a las {CONFIRM_CUTOFF_LABEL}.
          </div>
        ) : (
          <div className="mt-5 space-y-2">
            {classes.map((dojoClass) => {
              const { weekday, date } = formatClassDate(dojoClass.starts_at);
              const selected = selectedClassId === dojoClass.id;
              return (
                <button
                  key={dojoClass.id}
                  type="button"
                  disabled={busy}
                  onClick={() => setSelectedClassId(dojoClass.id)}
                  className={`w-full rounded-xl border px-4 py-3 text-left transition ${
                    selected
                      ? 'border-gold-500/70 bg-gold-500/10 ring-1 ring-gold-500/40'
                      : 'border-ink-800 bg-ink-950/50 hover:border-gold-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-display text-base font-semibold uppercase tracking-wide text-white">
                        {classDisplayName(dojoClass)}
                      </p>
                      <p className="mt-0.5 text-sm text-ink-400">
                        <span className="capitalize">{weekday}</span> {date} ·{' '}
                        <span className="tabular-nums text-gold-300">
                          {classHourRange(dojoClass.starts_at)}
                        </span>
                      </p>
                    </div>
                    <span
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                        selected ? 'border-gold-400 bg-gold-400' : 'border-ink-600'
                      }`}
                    >
                      {selected && <span className="h-2 w-2 rounded-full bg-ink-950" />}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {selectedClass && (
          <form
            className="mt-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid && !busy) onConfirm(selectedClass, name.trim());
            }}
          >
            <label
              htmlFor="student-name"
              className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-500"
            >
              Tu nombre
            </label>
            <input
              id="student-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre y apellido"
              autoFocus
              maxLength={60}
              className="mt-1.5 w-full rounded-lg border border-ink-700 bg-ink-950 px-4 py-3 text-ink-100 placeholder-ink-500 outline-none transition focus:border-gold-500 focus:ring-2 focus:ring-gold-500/30"
            />
            {error && <p className="mt-2 text-sm text-vermilion-400">{error}</p>}
            <button
              type="submit"
              disabled={!valid || busy}
              className="mt-4 w-full rounded-xl bg-gradient-to-r from-gold-700 via-gold-400 to-gold-600 px-4 py-3 font-display text-sm font-bold uppercase tracking-[0.16em] text-ink-950 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:from-ink-800 disabled:via-ink-700 disabled:to-ink-800 disabled:text-ink-500"
            >
              {busy ? 'Confirmando…' : 'Confirmar asistencia'}
            </button>
            <p className="mt-3 text-center text-[11px] text-ink-500">
              Confirmar hasta las {CONFIRM_CUTOFF_LABEL} del día de la clase; para cancelar tienes
              hasta las {CANCEL_CUTOFF_LABEL}.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
