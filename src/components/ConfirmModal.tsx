import { useState } from 'react';
import { X } from 'lucide-react';
import type { DojoClass } from '@/lib/supabase';
import { classHourRange, formatClassDate } from '@/lib/format';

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
    preselected?.id ?? null,
  );
  const [name, setName] = useState(savedName ?? '');

  const selectedClass = classes.find((c) => c.id === selectedClassId) ?? null;
  const valid = selectedClass && name.trim().length >= 3;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-ink-950/60 backdrop-blur-sm"
        onClick={busy ? undefined : onClose}
      />
      <div className="animate-fade-up relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="absolute right-4 top-4 rounded-full p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 disabled:opacity-50"
          aria-label="Cerrar"
        >
          <X className="h-5 w-5" />
        </button>

        <h2 className="font-display text-2xl font-semibold text-ink-900">Confirmar asistencia</h2>
        <p className="mt-1 text-sm text-ink-500">
          {preselected
            ? 'Esta es la clase que elegiste. Si es correcta, escribe tu nombre.'
            : 'Elige la clase a la que vas a asistir y luego escribe tu nombre.'}
        </p>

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
                    ? 'border-gold-600 bg-gold-50 ring-2 ring-gold-200'
                    : 'border-ink-200 bg-white hover:border-gold-400'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-ink-900">{dojoClass.title}</p>
                    <p className="mt-0.5 text-sm text-ink-500">
                      <span className="capitalize">{weekday}</span> {date} ·{' '}
                      {classHourRange(dojoClass.starts_at)}
                    </p>
                  </div>
                  <span
                    className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                      selected ? 'border-gold-600 bg-gold-600' : 'border-ink-300'
                    }`}
                  >
                    {selected && <span className="h-2 w-2 rounded-full bg-white" />}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {selectedClass && (
          <form
            className="mt-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid && !busy) onConfirm(selectedClass, name.trim());
            }}
          >
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tu nombre y apellido"
              autoFocus
              maxLength={60}
              className="w-full rounded-lg border border-ink-300 px-4 py-3 text-ink-900 placeholder-ink-400 outline-none transition focus:border-gold-500 focus:ring-2 focus:ring-gold-200"
            />
            {error && <p className="mt-2 text-sm text-vermilion-700">{error}</p>}
            <button
              type="submit"
              disabled={!valid || busy}
              className="mt-4 w-full rounded-lg bg-gold-500 px-4 py-3 text-sm font-bold text-ink-950 transition hover:bg-gold-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-ink-300"
            >
              {busy ? 'Confirmando…' : 'Confirmar asistencia'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
