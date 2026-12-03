import { useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import type { DojoEvent } from '@/lib/supabase';
import { formatEventWhen } from '@/lib/format';

interface EventSignupModalProps {
  event: DojoEvent;
  savedName: string | null;
  busy: boolean;
  error: string | null;
  onSubmit: (name: string) => void;
  onClose: () => void;
}

export default function EventSignupModal({
  event,
  savedName,
  busy,
  error,
  onSubmit,
  onClose,
}: EventSignupModalProps) {
  const [name, setName] = useState(savedName ?? '');
  const valid = name.trim().length >= 3;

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
          Postularme
        </h2>
        <p className="mt-1 text-sm text-ink-400">
          {event.kind_label} · <span className="capitalize">{formatEventWhen(event.starts_at)}</span>
        </p>
        <p className="mt-3 rounded-xl border border-gold-500/25 bg-gold-500/5 px-4 py-3 font-display text-base uppercase tracking-wide text-gold-200">
          {event.title}
        </p>
        <p className="mt-3 text-sm text-ink-400">
          Cupos libres: pueden participar todos los que quieran. Escribe tu nombre para quedar en la
          lista.
        </p>

        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !busy) onSubmit(name.trim());
          }}
        >
          <label
            htmlFor="signup-name"
            className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-500"
          >
            Tu nombre
          </label>
          <input
            id="signup-name"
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
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-gold-700 via-gold-400 to-gold-600 px-4 py-3 font-display text-sm font-bold uppercase tracking-[0.16em] text-ink-950 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:from-ink-800 disabled:via-ink-700 disabled:to-ink-800 disabled:text-ink-500"
          >
            <UserPlus className="h-4 w-4" />
            {busy ? 'Postulando…' : 'Confirmar postulación'}
          </button>
        </form>
      </div>
    </div>
  );
}
