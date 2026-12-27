import { useState } from 'react';
import { LogIn, LogOut, Pencil, ShieldCheck, UserPlus, UserRound } from 'lucide-react';
import type { AccountUser } from '@/lib/account';
import { initials } from '@/lib/format';

interface ProfileCardProps {
  user: AccountUser | null;
  loading: boolean;
  busy: boolean;
  /** Ya existe una cuenta SENPAI autorizada en el dojo. */
  senpaiConfigured: boolean;
  onRegister: () => void;
  onLogin: () => void;
  onEdit: () => void;
  onLogout: () => void;
  /** Autoriza esta cuenta como SENPAI con el código del sensei. */
  onClaimSenpai: (pin: string) => Promise<void>;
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

function beltStyle(belt: string): string {
  return BELT_STYLES[belt] ?? 'bg-ink-600';
}

export default function ProfileCard({
  user,
  loading,
  busy,
  onRegister,
  onLogin,
  onEdit,
  onLogout,
  senpaiConfigured,
  onClaimSenpai,
}: ProfileCardProps) {
  const [claimPin, setClaimPin] = useState('');
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const isSenpai = user?.role === 'SENPAI';

  async function handleClaim() {
    const pin = claimPin.trim();
    if (!pin || claimBusy) return;
    setClaimBusy(true);
    setClaimError(null);
    try {
      await onClaimSenpai(pin);
      setClaimPin('');
    } catch (error) {
      setClaimError(
        error instanceof Error && error.message
          ? error.message
          : 'No pudimos autorizar la cuenta de Senpai.',
      );
    } finally {
      setClaimBusy(false);
    }
  }

  if (loading) {
    return (
      <section className="rounded-2xl border border-gold-500/25 bg-ink-900/70 p-6 text-center">
        <p className="text-sm text-ink-400">Buscando tu cuenta…</p>
      </section>
    );
  }

  if (!user) {
    return (
      <section className="rounded-2xl border border-gold-500/25 bg-ink-900/70 p-6">
        <div className="flex flex-col items-center text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-gold-500/40 bg-ink-950 text-gold-400">
            <UserRound className="h-8 w-8" />
          </span>
          <h2 className="gold-text mt-4 font-display text-xl font-bold uppercase tracking-[0.12em]">
            Tu perfil del dojo
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-300">
            Crea tu cuenta con tu correo y guarda tu nombre, edad, categoría, cinturón y tu foto de
            perfil. Después entras desde cualquier teléfono con tu correo y tu contraseña.
          </p>
          <div className="mt-5 grid w-full gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={onRegister}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-gold-700 via-gold-400 to-gold-600 px-4 py-3 font-display text-sm font-bold uppercase tracking-[0.14em] text-ink-950 shadow-lg shadow-gold-900/30 transition hover:brightness-110 active:scale-[0.99]"
            >
              <UserPlus className="h-4 w-4" />
              Crear mi cuenta
            </button>
            <button
              type="button"
              onClick={onLogin}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-gold-500/40 px-4 py-3 font-display text-sm font-bold uppercase tracking-[0.14em] text-gold-300 transition hover:bg-gold-500/10"
            >
              <LogIn className="h-4 w-4" />
              Ya tengo cuenta
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-gold-500/30 bg-ink-900/70">
      <div className="h-1 w-full bg-gradient-to-r from-gold-700 via-gold-400 to-gold-700" />
      <div className="p-5">
        <div className="flex items-center gap-4">
          <div className="h-20 w-20 shrink-0 overflow-hidden rounded-full border-2 border-gold-500/50 bg-ink-950">
            {user.avatar ? (
              <img
                src={user.avatar}
                alt={`Foto de perfil de ${user.name}`}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center font-display text-2xl font-bold text-gold-400">
                {initials(user.name)}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <p className="font-display text-[10px] uppercase tracking-[0.3em] text-gold-600">
              Mi perfil{' '}
              <span
                className={`ml-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold tracking-[0.14em] ${
                  isSenpai
                    ? 'border-gold-500/60 bg-gold-500/15 text-gold-200'
                    : 'border-ink-600 bg-ink-950/60 text-ink-400'
                }`}
              >
                {isSenpai ? 'SENPAI · Administrador' : 'ALUMNO'}
              </span>
            </p>
            <h2 className="truncate font-display text-xl font-bold uppercase tracking-[0.06em] text-ink-50">
              {user.name}
            </h2>
            <p className="truncate text-sm text-ink-400">{user.email}</p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-gold-500/20 bg-ink-950/60 px-3 py-2.5 text-center">
            <p className="font-display text-[10px] uppercase tracking-[0.16em] text-gold-600">
              Edad
            </p>
            <p className="mt-1 font-display text-lg font-bold text-ink-100">{user.age} años</p>
          </div>
          <div className="rounded-xl border border-gold-500/20 bg-ink-950/60 px-3 py-2.5 text-center">
            <p className="font-display text-[10px] uppercase tracking-[0.16em] text-gold-600">
              Categoría
            </p>
            <p className="mt-1 truncate font-display text-lg font-bold text-ink-100">
              {user.category}
            </p>
          </div>
          <div className="rounded-xl border border-gold-500/20 bg-ink-950/60 px-3 py-2.5 text-center">
            <p className="font-display text-[10px] uppercase tracking-[0.16em] text-gold-600">
              Cinturón
            </p>
            <p className="mt-1 flex items-center justify-center gap-1.5 truncate font-display text-lg font-bold text-ink-100">
              <span className={`h-3 w-3 shrink-0 rounded-full ${beltStyle(user.belt)}`} />
              {user.belt}
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-gold-500/40 px-4 py-2.5 font-display text-sm font-bold uppercase tracking-[0.14em] text-gold-300 transition hover:bg-gold-500/10"
          >
            <Pencil className="h-4 w-4" />
            Editar mis datos
          </button>
          <button
            type="button"
            onClick={onLogout}
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-ink-600 px-4 py-2.5 font-display text-sm font-bold uppercase tracking-[0.14em] text-ink-300 transition hover:border-red-500/50 hover:text-red-300 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" />
            Cerrar sesión
          </button>
        </div>

        {/* El código del sensei sirve únicamente para autorizar UNA cuenta como
            SENPAI en la base de datos; una vez existe, los alumnos no pueden
            usarlo para ascender su cuenta. */}
        {!isSenpai && !senpaiConfigured && (
          <div className="mt-4 rounded-xl border border-gold-500/25 bg-ink-950/60 p-4">
            <p className="inline-flex items-center gap-2 font-display text-xs font-semibold uppercase tracking-[0.16em] text-gold-300">
              <ShieldCheck className="h-4 w-4" />
              Autorizar cuenta de Senpai
            </p>
            <p className="mt-1 text-xs leading-relaxed text-ink-400">
              Solo el sensei conoce este código. Escribe el código del sensei para que esta
              cuenta quede como administrador en la base de datos.
            </p>
            <div className="mt-3 flex gap-2">
              <input
                id="claim-senpai-pin"
                type="password"
                value={claimPin}
                onChange={(event) => setClaimPin(event.target.value)}
                placeholder="Código del sensei"
                autoComplete="off"
                className="min-w-0 flex-1 rounded-lg border border-ink-700 bg-ink-950 px-3 py-2.5 text-sm text-ink-100 placeholder-ink-500 outline-none transition focus:border-gold-500 focus:ring-2 focus:ring-gold-500/30"
              />
              <button
                type="button"
                onClick={() => void handleClaim()}
                disabled={!claimPin.trim() || claimBusy}
                className="shrink-0 rounded-lg border border-gold-500/50 px-3 py-2.5 font-display text-xs font-bold uppercase tracking-[0.12em] text-gold-300 transition hover:bg-gold-500/10 disabled:opacity-50"
              >
                {claimBusy ? 'Validando…' : 'Autorizar'}
              </button>
            </div>
            {claimError && <p className="mt-2 text-xs text-vermilion-400">{claimError}</p>}
          </div>
        )}
      </div>
    </section>
  );
}
