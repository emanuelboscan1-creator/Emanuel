import { useEffect, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  Maximize2,
  Pencil,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { DojoEvent, EventSignup } from '@/lib/supabase';
import { formatClassDate, formatConfirmationTime, initials } from '@/lib/format';

interface EventCardProps {
  event: DojoEvent;
  signups: EventSignup[];
  canManage: boolean;
  busy: boolean;
  onSignup: (event: DojoEvent) => void;
  onLeave: (signup: EventSignup) => void;
  onDelete: (event: DojoEvent) => void;
  /** Editar fecha, hora, título, información o foto (solo Senpai). */
  onEdit: (event: DojoEvent) => void;
  /** Ver el perfil del alumno postulado. */
  onOpenPerson: (signup: EventSignup) => void;
  /** Ver la foto de perfil en grande. */
  onOpenPhoto: (name: string, src: string) => void;
}

/** Color del distintivo según el tipo de evento. */
const KIND_STYLES: Record<string, string> = {
  torneo: 'border-vermilion-500/50 bg-vermilion-500/10 text-vermilion-300',
  examen: 'border-gold-500/50 bg-gold-500/10 text-gold-300',
  convivencia: 'border-ink-600 bg-ink-800 text-ink-200',
};

export default function EventCard({
  event,
  signups,
  canManage,
  busy,
  onSignup,
  onLeave,
  onDelete,
  onEdit,
  onOpenPerson,
  onOpenPhoto,
}: EventCardProps) {
  const { weekday, date, time } = formatClassDate(event.starts_at);
  const mine = signups.find((signup) => signup.mine) ?? null;
  const total = signups.length;
  const [photoOpen, setPhotoOpen] = useState(false);

  useEffect(() => {
    if (!photoOpen) return;
    const onKey = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') setPhotoOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [photoOpen]);

  return (
    <article
      className={`relative overflow-hidden rounded-2xl border bg-ink-900/70 p-5 shadow-lg shadow-black/30 ${
        event.past ? 'border-ink-800 opacity-80' : 'border-gold-500/30'
      }`}
    >
      <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-gold-700/0 via-gold-400 to-gold-700/0" />

      {event.image_url && (
        <div className="-mx-5 -mt-5 mb-4 overflow-hidden rounded-t-2xl border-b border-ink-800 bg-ink-950">
          <button
            type="button"
            onClick={() => setPhotoOpen(true)}
            aria-label={`Ver la foto completa del evento ${event.title}`}
            className="group relative block w-full cursor-zoom-in"
          >
            <img
              src={event.image_url}
              alt="Foto del evento"
              loading="lazy"
              className="h-44 w-full object-cover transition duration-200 group-hover:brightness-110"
            />
            <span className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-ink-950/85 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-gold-200 ring-1 ring-inset ring-gold-500/40">
              <Maximize2 className="h-3 w-3" /> Ver completa
            </span>
          </button>
        </div>
      )}

      {photoOpen && event.image_url && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Foto completa del evento ${event.title}`}
          onClick={() => setPhotoOpen(false)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-ink-950/95 p-4"
        >
          <button
            type="button"
            onClick={() => setPhotoOpen(false)}
            aria-label="Cerrar la imagen"
            className="absolute right-4 top-4 rounded-full border border-gold-500/40 bg-ink-900/80 p-2 text-gold-200 transition hover:bg-gold-500/15"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={event.image_url}
            alt={`Foto completa del evento ${event.title}`}
            onClick={(clickEvent) => clickEvent.stopPropagation()}
            className="max-h-[82vh] w-auto max-w-full rounded-xl object-contain shadow-2xl shadow-black/60"
          />
          <p className="max-w-md text-center text-xs text-ink-400">
            Toca fuera de la foto para cerrarla.
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.18em] ${
              KIND_STYLES[event.kind] ?? KIND_STYLES.convivencia
            }`}
          >
            {event.kind_label}
          </span>
          <h3 className="mt-2 font-display text-xl font-semibold uppercase leading-tight tracking-wide text-white">
            {event.title}
          </h3>
        </div>
        {canManage && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onEdit(event)}
              disabled={busy}
              className="rounded-lg border border-ink-700 p-2 text-ink-500 transition hover:border-gold-500/50 hover:text-gold-300 disabled:opacity-40"
              aria-label={`Editar el evento ${event.title}`}
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(event)}
              disabled={busy}
              className="rounded-lg border border-ink-700 p-2 text-ink-500 transition hover:border-vermilion-500/50 hover:text-vermilion-400 disabled:opacity-40"
              aria-label={`Borrar el evento ${event.title}`}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="inline-flex items-center gap-1.5 text-ink-200">
          <CalendarDays className="h-4 w-4 text-gold-400" />
          <span className="capitalize">{weekday}</span> {date}
        </span>
        <span className="inline-flex items-center gap-1.5 tabular-nums text-gold-300">
          <Clock className="h-4 w-4" />
          {time}
        </span>
      </div>

      {event.info && (
        <p className="mt-3 flex gap-2 whitespace-pre-line rounded-xl border border-ink-800 bg-ink-950/60 px-4 py-3 text-sm leading-relaxed text-ink-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold-500/70" />
          <span>{event.info}</span>
        </p>
      )}

      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-sm text-ink-400">
          <Users className="h-4 w-4 text-gold-500/80" />
          <strong className="tabular-nums text-gold-200">{total}</strong>
          {total === 1 ? 'postulado' : 'postulados'}
        </span>
        <span className="rounded-full bg-gold-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-gold-300 ring-1 ring-inset ring-gold-500/30">
          Cupos libres
        </span>
      </div>

      {total > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {signups.map((signup) => (
            <li
              key={signup.id}
              className={`inline-flex items-center gap-2 rounded-full border py-1 pl-1 pr-2 text-xs ${
                signup.mine
                  ? 'border-gold-500/50 bg-gold-500/10 text-gold-200'
                  : 'border-ink-700 bg-ink-950/60 text-ink-300'
              }`}
            >
              <button
                type="button"
                onClick={() =>
                  signup.avatar
                    ? onOpenPhoto(signup.student_name, signup.avatar)
                    : onOpenPerson(signup)
                }
                aria-label={
                  signup.avatar
                    ? `Ver la foto de perfil de ${signup.student_name}`
                    : `Ver el perfil de ${signup.student_name}`
                }
                className={`flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full text-[9px] font-bold transition active:scale-95 ${
                  signup.mine ? 'bg-gold-400 text-ink-950' : 'bg-ink-800 text-gold-300'
                } ${signup.avatar ? 'ring-1 ring-gold-500/40' : ''}`}
              >
                {signup.avatar ? (
                  <img src={signup.avatar} alt="" className="h-full w-full object-cover" />
                ) : (
                  initials(signup.student_name)
                )}
              </button>
              <button
                type="button"
                onClick={() => onOpenPerson(signup)}
                aria-label={`Ver el perfil de ${signup.student_name}`}
                className="max-w-[9rem] truncate rounded text-left transition hover:text-gold-200"
              >
                {signup.student_name}
              </button>
              <span className="tabular-nums text-[10px] text-ink-500">
                {formatConfirmationTime(signup.created_at)}
              </span>
              {signup.mine && (
                <button
                  type="button"
                  onClick={() => onLeave(signup)}
                  disabled={busy}
                  className="ml-0.5 rounded-full p-0.5 text-ink-400 transition hover:text-vermilion-400 disabled:opacity-40"
                  aria-label="Quitar mi postulación"
                >
                  <UserMinus className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {total > 0 && (
        <p className="mt-1.5 text-[10px] text-ink-600">
          Toca un nombre para ver su perfil; toca su foto para verla en grande.
        </p>
      )}

      <div className="mt-4">
        {mine ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gold-500/40 bg-gold-500/10 px-4 py-3">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-gold-300" />
            <p className="flex-1 text-sm text-gold-100">
              Estás postulado. Nos vemos en {event.title}.
            </p>
            <button
              type="button"
              onClick={() => onLeave(mine)}
              disabled={busy}
              className="rounded-lg border border-gold-500/40 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-gold-200 transition hover:bg-gold-500/15 disabled:opacity-50"
            >
              {busy ? 'Quitando…' : 'Quitar'}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onSignup(event)}
            disabled={busy || event.past}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-gold-700 via-gold-400 to-gold-600 px-4 py-3 font-display text-sm font-bold uppercase tracking-[0.16em] text-ink-950 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:from-ink-800 disabled:via-ink-700 disabled:to-ink-800 disabled:text-ink-500"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : event.past ? (
              <Clock className="h-4 w-4" />
            ) : (
              <UserPlus className="h-4 w-4" />
            )}
            {event.past ? 'Este evento ya comenzó' : 'Postularme'}
          </button>
        )}
      </div>
    </article>
  );
}
