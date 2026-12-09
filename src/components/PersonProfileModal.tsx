import { Loader2, UserRound, X } from 'lucide-react';
import type { PublicProfile } from '@/lib/store';
import { initials } from '@/lib/format';

interface PersonProfileModalProps {
  person: PublicProfile | null;
  loading: boolean;
  error: string | null;
  /** Nombre de la confirmación, por si la persona no tiene cuenta. */
  fallbackName: string;
  /** Clase y hora en la que aparece confirmada. */
  classLabel: string;
  onOpenPhoto: () => void;
  onClose: () => void;
}

/** Color de la insignia según el cinturón del alumno. */
const BELT_STYLES: Record<string, string> = {
  Blanco: 'bg-white',
  Amarillo: 'bg-yellow-400',
  Naranja: 'bg-orange-500',
  Verde: 'bg-emerald-500',
  Azul: 'bg-blue-500',
  'Marrón': 'bg-amber-800',
  Negro: 'bg-ink-950 ring-1 ring-gold-500/60',
};

/**
 * Perfil de un compañero del dojo.
 *
 * Se abre al tocar su confirmación: muestra su foto (que se puede ver en
 * grande), su nombre, edad, categoría y cinturón. Nunca muestra el correo.
 */
export default function PersonProfileModal({
  person,
  loading,
  error,
  fallbackName,
  classLabel,
  onOpenPhoto,
  onClose,
}: PersonProfileModalProps) {
  const name = person?.name ?? fallbackName;
  const hasPhoto = Boolean(person?.avatar);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="w-full max-w-md overflow-hidden rounded-t-2xl border border-gold-500/30 bg-ink-950 shadow-2xl shadow-black/60 sm:rounded-2xl">
        <div className="h-1 w-full bg-gradient-to-r from-gold-700 via-gold-400 to-gold-700" />

        <div className="flex items-start justify-between gap-3 px-5 pt-4">
          <p className="font-display text-[10px] uppercase tracking-[0.3em] text-gold-600">
            Perfil del dojo
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-ink-700 text-ink-300 transition hover:border-gold-500/50 hover:text-gold-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pb-5">
          <div className="mt-2 flex flex-col items-center text-center">
            <button
              type="button"
              onClick={onOpenPhoto}
              disabled={!hasPhoto}
              aria-label={hasPhoto ? `Ver la foto de ${name} en grande` : `${name} no tiene foto de perfil`}
              className={`h-24 w-24 shrink-0 overflow-hidden rounded-full border-2 border-gold-500/50 bg-ink-900 transition ${
                hasPhoto ? 'hover:border-gold-300 active:scale-[0.98]' : 'cursor-default'
              }`}
            >
              {hasPhoto ? (
                <img src={person?.avatar} alt={`Foto de perfil de ${name}`} className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center bg-ink-900 text-gold-400">
                  {person || fallbackName ? (
                    <span className="font-display text-2xl font-bold">{initials(name)}</span>
                  ) : (
                    <UserRound className="h-9 w-9" />
                  )}
                </span>
              )}
            </button>
            <h2 className="mt-3 max-w-full truncate font-display text-xl font-bold uppercase tracking-[0.06em] text-ink-50">
              {name}
            </h2>
            {classLabel && <p className="mt-1 text-xs text-ink-400">{classLabel}</p>}
          </div>

          {loading && (
            <div className="mt-5 flex items-center justify-center gap-2 text-sm text-ink-400">
              <Loader2 className="h-4 w-4 animate-spin text-gold-500" />
              Cargando su perfil…
            </div>
          )}

          {!loading && error && (
            <p className="mt-5 rounded-xl border border-vermilion-500/40 bg-vermilion-600/10 px-4 py-3 text-center text-sm text-vermilion-200">
              {error}
            </p>
          )}

          {!loading && !error && person && (
            <>
              <div className="mt-5 grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-gold-500/20 bg-ink-900/70 px-2 py-2.5 text-center">
                  <p className="font-display text-[10px] uppercase tracking-[0.16em] text-gold-600">
                    Edad
                  </p>
                  <p className="mt-1 font-display text-base font-bold text-ink-100">
                    {person.age > 0 ? `${person.age} años` : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-gold-500/20 bg-ink-900/70 px-2 py-2.5 text-center">
                  <p className="font-display text-[10px] uppercase tracking-[0.16em] text-gold-600">
                    Categoría
                  </p>
                  <p className="mt-1 truncate font-display text-base font-bold text-ink-100">
                    {person.category || '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-gold-500/20 bg-ink-900/70 px-2 py-2.5 text-center">
                  <p className="font-display text-[10px] uppercase tracking-[0.16em] text-gold-600">
                    Cinturón
                  </p>
                  <p className="mt-1 flex items-center justify-center gap-1.5 truncate font-display text-base font-bold text-ink-100">
                    <span
                      className={`h-3 w-3 shrink-0 rounded-full ${
                        BELT_STYLES[person.belt] ?? 'bg-ink-600'
                      }`}
                    />
                    {person.belt || '—'}
                  </p>
                </div>
              </div>

              {hasPhoto && (
                <p className="mt-4 text-center text-xs text-ink-500">
                  Toca la foto para verla en grande
                </p>
              )}
            </>
          )}

          {!loading && !error && !person && (
            <p className="mt-5 rounded-xl border border-ink-800 bg-ink-900/60 px-4 py-3 text-center text-sm text-ink-400">
              Esta persona confirmó sin cuenta del dojo, así que todavía no tiene perfil guardado.
            </p>
          )}

          <button
            type="button"
            onClick={onClose}
            className="mt-5 w-full rounded-xl border border-gold-500/40 px-4 py-2.5 font-display text-sm font-bold uppercase tracking-[0.14em] text-gold-300 transition hover:bg-gold-500/10"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
