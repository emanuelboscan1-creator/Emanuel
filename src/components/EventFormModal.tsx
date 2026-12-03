import { useState } from 'react';
import { CalendarPlus, X } from 'lucide-react';
import type { EventInput } from '@/lib/store';
import type { EventKind } from '@/lib/supabase';
import { EVENT_KINDS } from '@/lib/format';

interface EventFormModalProps {
  busy: boolean;
  error: string | null;
  savedPin: string | null;
  onSubmit: (input: EventInput, pin: string) => void;
  onClose: () => void;
}

/** Fecha de hoy + 7 días en formato YYYY-MM-DD (hora local del teléfono). */
function defaultDate(): string {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export default function EventFormModal({
  busy,
  error,
  savedPin,
  onSubmit,
  onClose,
}: EventFormModalProps) {
  const [kind, setKind] = useState<EventKind>('torneo');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState('09:00');
  const [info, setInfo] = useState('');
  const [pin, setPin] = useState(savedPin ?? '');

  const valid =
    title.trim().length >= 3 && Boolean(date) && /^\d{2}:\d{2}$/.test(time) && pin.trim().length > 0;

  function submit() {
    if (!valid || busy) return;
    const [hour, minute] = time.split(':').map(Number);
    onSubmit(
      { kind, title: title.trim(), date, hour, minute, info: info.trim() },
      pin.trim(),
    );
  }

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
          Publicar evento
        </h2>
        <p className="mt-1 text-sm text-ink-400">
          Torneos, exámenes de grado y convivencias. Los alumnos verán la fecha, la hora y esta
          información.
        </p>

        <form
          className="mt-5 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-500">
              Tipo de evento
            </span>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {EVENT_KINDS.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  disabled={busy}
                  onClick={() => setKind(option.key)}
                  className={`rounded-lg border px-2 py-2 text-xs font-semibold uppercase tracking-wider transition ${
                    kind === option.key
                      ? 'border-gold-500/70 bg-gold-500/10 text-gold-200 ring-1 ring-gold-500/40'
                      : 'border-ink-700 bg-ink-950/50 text-ink-300 hover:border-gold-500/40'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="event-title"
              className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-500"
            >
              Nombre del evento
            </label>
            <input
              id="event-title"
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Copa Kemono 2026"
              maxLength={80}
              className="mt-1.5 w-full rounded-lg border border-ink-700 bg-ink-950 px-4 py-3 text-ink-100 placeholder-ink-500 outline-none transition focus:border-gold-500 focus:ring-2 focus:ring-gold-500/30"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="event-date"
                className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-500"
              >
                Fecha
              </label>
              <input
                id="event-date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className="mt-1.5 w-full rounded-lg border border-ink-700 bg-ink-950 px-3 py-3 text-ink-100 outline-none transition focus:border-gold-500 focus:ring-2 focus:ring-gold-500/30"
              />
            </div>
            <div>
              <label
                htmlFor="event-time"
                className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-500"
              >
                Hora
              </label>
              <input
                id="event-time"
                type="time"
                value={time}
                onChange={(event) => setTime(event.target.value)}
                className="mt-1.5 w-full rounded-lg border border-ink-700 bg-ink-950 px-3 py-3 tabular-nums text-ink-100 outline-none transition focus:border-gold-500 focus:ring-2 focus:ring-gold-500/30"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="event-info"
              className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-500"
            >
              Información del evento
            </label>
            <textarea
              id="event-info"
              value={info}
              onChange={(event) => setInfo(event.target.value)}
              rows={3}
              maxLength={600}
              placeholder="Lugar, categorías, qué llevar, costo de inscripción…"
              className="mt-1.5 w-full resize-none rounded-lg border border-ink-700 bg-ink-950 px-4 py-3 text-ink-100 placeholder-ink-500 outline-none transition focus:border-gold-500 focus:ring-2 focus:ring-gold-500/30"
            />
          </div>

          <div>
            <label
              htmlFor="event-pin"
              className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-500"
            >
              Código del sensei
            </label>
            <input
              id="event-pin"
              type="password"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              placeholder="Solo el profesor"
              autoComplete="off"
              className="mt-1.5 w-full rounded-lg border border-ink-700 bg-ink-950 px-4 py-3 text-ink-100 placeholder-ink-500 outline-none transition focus:border-gold-500 focus:ring-2 focus:ring-gold-500/30"
            />
            <p className="mt-1.5 text-[11px] text-ink-500">
              Solo el profesor puede publicar eventos. El código se guarda en este teléfono.
            </p>
          </div>

          {error && <p className="text-sm text-vermilion-400">{error}</p>}

          <button
            type="submit"
            disabled={!valid || busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-gold-700 via-gold-400 to-gold-600 px-4 py-3 font-display text-sm font-bold uppercase tracking-[0.16em] text-ink-950 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:from-ink-800 disabled:via-ink-700 disabled:to-ink-800 disabled:text-ink-500"
          >
            <CalendarPlus className="h-4 w-4" />
            {busy ? 'Publicando…' : 'Publicar evento'}
          </button>
        </form>
      </div>
    </div>
  );
}
