import { Camera, CheckCircle2, Clock, Lock, MapPin, User, Users } from 'lucide-react';
import type { ClassConfirmation, DojoClass } from '@/lib/supabase';
import {
  CANCEL_CUTOFF_LABEL,
  CONFIRM_CUTOFF_LABEL,
  classDisplayName,
  classHourRange,
  formatClassDate,
  formatConfirmationTime,
  initials,
} from '@/lib/format';

interface ClassCardProps {
  dojoClass: DojoClass;
  confirmations: ClassConfirmation[];
  myName: string | null;
  /** Foto de la cuenta abierta: se usa si la confirmación aún no está vinculada. */
  myAvatar?: string | null;
  closed: boolean;
  cancelClosed: boolean;
  onConfirm: (dojoClass: DojoClass) => void;
  onCancel: (confirmation: ClassConfirmation) => void;
  /** Ver el perfil del alumno que confirmó. */
  onOpenPerson: (confirmation: ClassConfirmation) => void;
  /** Ver la foto de perfil en grande. */
  onOpenPhoto: (confirmation: ClassConfirmation) => void;
  /** Cambiar mi propia foto de perfil desde el bloque de cancelar. */
  onEditPhoto?: () => void;
  busy: boolean;
}

export default function ClassCard({
  dojoClass,
  confirmations,
  myName,
  myAvatar,
  closed,
  cancelClosed,
  onConfirm,
  onCancel,
  onOpenPerson,
  onOpenPhoto,
  onEditPhoto,
  busy,
}: ClassCardProps) {
  const { weekday, date } = formatClassDate(dojoClass.starts_at);
  const title = classDisplayName(dojoClass);
  const taken = confirmations.length;
  const full = taken >= dojoClass.max_capacity;
  // `mine` lo marca el servidor para las confirmaciones hechas en este teléfono.
  // El nombre queda como respaldo para las confirmaciones anteriores al cambio.
  const byOwner = confirmations.find((c) => c.mine);
  const myConfirmation =
    byOwner ??
    (myName
      ? confirmations.find(
          (c) => c.student_name.trim().toLowerCase() === myName.trim().toLowerCase(),
        )
      : undefined);
  // Foto propia: la de la confirmación o, si aún no está vinculada, la de mi cuenta.
  const myPhoto = myConfirmation?.avatar || myAvatar || '';
  const spotsLeft = Math.max(dojoClass.max_capacity - taken, 0);
  const pct = Math.min(100, Math.round((taken / Math.max(dojoClass.max_capacity, 1)) * 100));

  return (
    <article
      className={`relative overflow-hidden rounded-2xl border bg-ink-900/70 shadow-lg shadow-black/40 backdrop-blur transition ${
        myConfirmation ? 'border-gold-500/60 shadow-gold' : 'border-ink-800 hover:border-gold-500/40'
      }`}
    >
      <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-gold-700/0 via-gold-400 to-gold-700/0" />

      <div className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/40 bg-gold-500/10 px-2.5 py-1 font-display text-sm font-semibold tabular-nums tracking-wide text-gold-300">
                <Clock className="h-3.5 w-3.5" />
                {classHourRange(dojoClass.starts_at)}
              </span>
              <h3 className="font-display text-xl font-semibold uppercase tracking-[0.08em] text-white">
                {title}
              </h3>
            </div>
            <p className="mt-2 text-sm text-ink-400">
              <span className="capitalize">{weekday}</span> {date}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-300">
              <span className="inline-flex items-center gap-1.5">
                <User className="h-4 w-4 text-gold-500" />
                {dojoClass.instructor}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-gold-500" />
                {dojoClass.location}
              </span>
            </div>
          </div>

          <div className="text-right">
            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold tabular-nums ${
                full
                  ? 'bg-vermilion-600 text-white'
                  : 'bg-gold-500/15 text-gold-300 ring-1 ring-inset ring-gold-500/40'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              {taken}/{dojoClass.max_capacity}
            </div>
            {full ? (
              <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-wider text-vermilion-400">
                Completa
              </p>
            ) : (
              <p className="mt-1.5 text-[11px] uppercase tracking-wider text-ink-500">
                {spotsLeft} {spotsLeft === 1 ? 'lugar libre' : 'lugares libres'}
              </p>
            )}
          </div>
        </div>

        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-ink-800">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              full ? 'bg-vermilion-500' : 'bg-gradient-to-r from-gold-600 to-gold-300'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>

        {confirmations.length > 0 && (
          <div className="mt-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-500">
              Confirmados y hora
            </p>
            <ul className="scrollbar-gold mt-2 flex max-h-44 flex-wrap gap-1.5 overflow-y-auto pr-1">
              {confirmations.map((c) => {
                const mine = myConfirmation?.id === c.id;
                const avatar = c.avatar || (mine ? myAvatar ?? '' : '');
                return (
                  <li
                    key={c.id}
                    className={`inline-flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-1 ${
                      mine
                        ? 'border-gold-500/70 bg-gold-500/15'
                        : 'border-ink-700 bg-ink-950/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        avatar ? onOpenPhoto({ ...c, avatar }) : onOpenPerson(c)
                      }
                      aria-label={
                        avatar
                          ? `Ver la foto de perfil de ${c.student_name}`
                          : `Ver el perfil de ${c.student_name}`
                      }
                      className={`flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full text-[10px] font-bold transition active:scale-95 ${
                        mine ? 'bg-gold-400 text-ink-950' : 'bg-ink-800 text-gold-300'
                      } ${avatar ? 'ring-1 ring-gold-500/40' : ''}`}
                    >
                      {avatar ? (
                        <img src={avatar} alt="" className="h-full w-full object-cover" />
                      ) : (
                        initials(c.student_name)
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPerson(c)}
                      aria-label={`Ver el perfil de ${c.student_name}`}
                      className="inline-flex items-center gap-1.5 rounded-full py-1 pl-0.5 pr-2 text-left transition hover:text-gold-200"
                    >
                      <span className="max-w-[9rem] truncate text-xs font-medium text-ink-100">
                        {c.student_name}
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums text-gold-400">
                        <Clock className="h-3 w-3" />
                        {formatConfirmationTime(c.created_at)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-1.5 text-[10px] text-ink-600">
              Toca a un compañero para ver su perfil; toca su foto para verla en grande.
            </p>
          </div>
        )}

        <div className="mt-5">
          {myConfirmation ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold-500/40 bg-gold-500/10 px-4 py-3">
              <span className="inline-flex min-w-0 flex-wrap items-center gap-2 text-sm font-semibold text-gold-200">
                <button
                  type="button"
                  onClick={() => onEditPhoto?.()}
                  aria-label="Cambiar mi foto desde mi confirmación"
                  title="Cambiar mi foto desde mi confirmación"
                  className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gold-400 text-[11px] font-bold text-ink-950 ring-1 ring-gold-500/60 transition hover:brightness-110"
                >
                  {myPhoto ? (
                    <img src={myPhoto} alt="" className="h-full w-full rounded-full object-cover" />
                  ) : (
                    initials(myConfirmation.student_name)
                  )}
                  <span className="absolute -bottom-1 -right-1 rounded-full bg-ink-950 p-0.5 ring-1 ring-gold-500/60">
                    <Camera className="h-2.5 w-2.5 text-gold-300" />
                  </span>
                </button>
                <span className="max-w-[11rem] truncate">{myConfirmation.student_name}</span>
                <CheckCircle2 className="h-5 w-5 shrink-0 text-gold-400" />
                <span className="rounded-full bg-ink-950/70 px-2 py-0.5 text-[11px] font-bold tabular-nums text-gold-300">
                  a las {formatConfirmationTime(myConfirmation.created_at)}
                </span>
              </span>
              {cancelClosed ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-ink-400">
                  <Lock className="h-3.5 w-3.5" />
                  Ya no se puede cancelar ({CANCEL_CUTOFF_LABEL})
                </span>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onCancel(myConfirmation)}
                  className="rounded-lg border border-ink-700 px-3.5 py-2 text-xs font-semibold uppercase tracking-wider text-ink-300 transition hover:border-vermilion-500 hover:bg-vermilion-600/10 hover:text-vermilion-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancelar asistencia
                </button>
              )}
            </div>
          ) : closed ? (
            <div className="flex items-center gap-2 rounded-xl border border-ink-800 bg-ink-950/60 px-4 py-3 text-sm text-ink-400">
              <Lock className="h-4 w-4 text-gold-500/70" />
              Confirmaciones cerradas a las {CONFIRM_CUTOFF_LABEL}
            </div>
          ) : (
            <button
              type="button"
              disabled={busy || full}
              onClick={() => onConfirm(dojoClass)}
              className="w-full rounded-xl bg-gradient-to-r from-gold-700 via-gold-400 to-gold-600 px-4 py-3 font-display text-sm font-bold uppercase tracking-[0.16em] text-ink-950 shadow-md shadow-gold-900/40 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:from-ink-800 disabled:via-ink-700 disabled:to-ink-800 disabled:text-ink-500 disabled:shadow-none"
            >
              {full ? 'Clase completa' : 'Confirmar mi asistencia'}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
