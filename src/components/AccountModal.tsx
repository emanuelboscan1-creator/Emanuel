import { useRef, useState } from 'react';
import { Camera, Eye, EyeOff, Loader2, Trash2, X } from 'lucide-react';
import GoogleButton from '@/components/GoogleButton';
import type { AccountUser } from '@/lib/account';
import { ACCOUNT_BELTS, ACCOUNT_CATEGORIES } from '@/lib/account';
import { compressImage } from '@/lib/image';

export interface AccountDraft {
  email: string;
  password: string;
  name: string;
  age: string;
  category: string;
  belt: string;
  avatar: string;
}

interface AccountModalProps {
  mode: 'register' | 'login' | 'edit';
  user?: AccountUser | null;
  busy: boolean;
  error: string | null;
  /** Identificador público de Google; si falta, el botón no se muestra. */
  googleClientId?: string;
  onGoogle?: (credential: string) => void;
  onSubmit: (draft: AccountDraft) => void;
  onClose: () => void;
}

const TITLES: Record<AccountModalProps['mode'], string> = {
  register: 'Crear mi cuenta',
  login: 'Entrar a mi cuenta',
  edit: 'Editar mi perfil',
};

const SUBTITLES: Record<AccountModalProps['mode'], string> = {
  register: 'Tus datos del dojo, en tu propio perfil.',
  login: 'Entra con el correo y la contraseña de tu cuenta.',
  edit: 'Actualiza tus datos cuando quieras.',
};

const inputClass =
  'w-full rounded-lg border border-gold-500/30 bg-ink-950 px-3 py-2.5 text-ink-100 placeholder:text-ink-600 focus:border-gold-400 focus:outline-none focus:ring-1 focus:ring-gold-500/40';

const labelClass =
  'mb-1.5 block font-display text-[11px] font-bold uppercase tracking-[0.2em] text-gold-600';

export default function AccountModal({
  mode,
  user,
  busy,
  error,
  googleClientId,
  onGoogle,
  onSubmit,
  onClose,
}: AccountModalProps) {
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState(user?.name ?? '');
  const [age, setAge] = useState(user ? String(user.age) : '');
  const [category, setCategory] = useState(user?.category ?? '');
  const [belt, setBelt] = useState(user?.belt ?? '');
  const [avatar, setAvatar] = useState(user?.avatar ?? '');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const isLogin = mode === 'login';
  const title = TITLES[mode];

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoError(null);
    if (!file.type.startsWith('image/')) {
      setPhotoError('Elige una imagen (JPG, PNG o similar).');
      return;
    }
    setPhotoBusy(true);
    try {
      const compressed = await compressImage(file, { maxSide: 640, maxBytes: 300 * 1024 });
      setAvatar(compressed);
    } catch {
      setPhotoError('No pudimos preparar la foto. Prueba con otra imagen.');
    } finally {
      setPhotoBusy(false);
    }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    onSubmit({ email, password, name, age, category, belt, avatar });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/85 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-gold-500/40 bg-ink-900 p-5 shadow-2xl"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="gold-text font-display text-xl font-bold uppercase tracking-[0.12em]">
              {title}
            </h2>
            <p className="mt-1 text-xs text-ink-400">{SUBTITLES[mode]}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-lg border border-gold-500/30 p-1.5 text-gold-300 transition hover:bg-gold-500/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3.5">
          {!isLogin && (
            <div className="flex items-center gap-4">
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full border border-gold-500/40 bg-ink-950">
                {avatar ? (
                  <img src={avatar} alt="Foto de perfil" className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-ink-600">
                    <Camera className="h-7 w-7" />
                  </span>
                )}
                {photoBusy && (
                  <span className="absolute inset-0 flex items-center justify-center bg-ink-950/70">
                    <Loader2 className="h-5 w-5 animate-spin text-gold-400" />
                  </span>
                )}
              </div>
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  disabled={photoBusy || busy}
                  className="inline-flex items-center gap-2 rounded-lg border border-gold-500/40 px-3 py-2 text-sm font-medium text-gold-300 transition hover:bg-gold-500/10 disabled:opacity-50"
                >
                  <Camera className="h-4 w-4" />
                  {avatar ? 'Cambiar foto' : 'Subir foto'}
                </button>
                {avatar && (
                  <button
                    type="button"
                    onClick={() => setAvatar('')}
                    className="flex items-center gap-1.5 text-xs text-ink-400 transition hover:text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Quitar foto
                  </button>
                )}
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  aria-label="Foto de perfil"
                  onChange={(event) => {
                    void pickPhoto(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
              </div>
            </div>
          )}

          {photoError && <p className="text-xs text-red-300">{photoError}</p>}

          {mode === 'edit' ? (
            <div>
              <span className={labelClass}>Correo</span>
              <p className="rounded-lg border border-gold-500/15 bg-ink-950/60 px-3 py-2.5 text-sm text-ink-300">
                {user?.email}
              </p>
            </div>
          ) : (
            <div>
              <label className={labelClass} htmlFor="account-email">
                Correo
              </label>
              <input
                id="account-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="nombre@correo.com"
                className={inputClass}
              />
            </div>
          )}

          <div>
            <label className={labelClass} htmlFor="account-password">
              {mode === 'edit' ? 'Nueva contraseña (opcional)' : 'Contraseña'}
            </label>
            <div className="relative">
              <input
                id="account-password"
                type={showPassword ? 'text' : 'password'}
                required={mode === 'register'}
                minLength={mode === 'edit' ? undefined : 6}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={mode === 'edit' ? 'Déjala vacía para no cambiarla' : 'Al menos 6 caracteres'}
                className={`${inputClass} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                aria-pressed={showPassword}
                title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-lg text-gold-400 transition hover:text-gold-200"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {!isLogin && (
            <>
              <div>
                <label className={labelClass} htmlFor="account-name">
                  Nombre y apellido
                </label>
                <input
                  id="account-name"
                  type="text"
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Ej. Emanuel Boscán"
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass} htmlFor="account-age">
                    Edad
                  </label>
                  <input
                    id="account-age"
                    type="number"
                    inputMode="numeric"
                    required
                    min={3}
                    max={100}
                    value={age}
                    onChange={(event) => setAge(event.target.value)}
                    placeholder="Ej. 14"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="account-category">
                    Categoría
                  </label>
                  <select
                    id="account-category"
                    required
                    value={category}
                    onChange={(event) => setCategory(event.target.value)}
                    className={inputClass}
                  >
                    <option value="">Elige…</option>
                    {ACCOUNT_CATEGORIES.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className={labelClass} htmlFor="account-belt">
                  Cinturón
                </label>
                <select
                  id="account-belt"
                  required
                  value={belt}
                  onChange={(event) => setBelt(event.target.value)}
                  className={inputClass}
                >
                  <option value="">Elige…</option>
                  {ACCOUNT_BELTS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {error && (
            <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
              {error}
            </p>
          )}

          {mode !== 'edit' && googleClientId && onGoogle && (
            <GoogleButton clientId={googleClientId} onCredential={onGoogle} disabled={busy} />
          )}

          <button
            type="submit"
            disabled={busy || photoBusy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-gold-700 via-gold-400 to-gold-600 px-4 py-3 font-display text-sm font-bold uppercase tracking-[0.16em] text-ink-950 shadow-lg shadow-gold-900/30 transition hover:brightness-110 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === 'register' ? 'Crear cuenta' : mode === 'login' ? 'Entrar' : 'Guardar cambios'}
          </button>
        </form>
      </div>
    </div>
  );
}
