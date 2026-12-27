/**
 * Cuentas de los alumnos.
 *
 * Cada persona crea su usuario con su correo y sus datos del dojo. El servidor
 * guarda la contraseña cifrada y devuelve un token de sesión que el teléfono
 * conserva para reconocer la cuenta la próxima vez.
 */

export interface AccountUser {
  id: string;
  email: string;
  name: string;
  age: number;
  category: string;
  belt: string;
  avatar: string;
  /** SENPAI puede administrar; ALUMNO solo consulta y confirma. Lo decide el servidor. */
  role?: 'SENPAI' | 'ALUMNO';
  created_at?: string;
}

/** Datos del perfil que se pueden crear y editar. */
export interface AccountProfile {
  name: string;
  age: number;
  category: string;
  belt: string;
  avatar: string;
}

export const ACCOUNT_CATEGORIES = ['Niños', 'Juveniles', 'Adultos'];
export const ACCOUNT_BELTS = ['Blanco', 'Amarillo', 'Naranja', 'Verde', 'Azul', 'Marrón', 'Negro'];

const TOKEN_KEY = 'dojo_account_token';

export function getAccountToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function saveAccountToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* navegación privada: la sesión solo dura lo que la pestaña */
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAccountToken();
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'x-user-token': token } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new Error('No pudimos conectar con el servidor del dojo.');
  }

  if (!response.ok) {
    let message = 'No pudimos completar la operación. Inténtalo de nuevo.';
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      /* respuesta sin cuerpo */
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export async function registerAccount(
  input: AccountProfile & { email: string; password: string },
): Promise<AccountUser> {
  const data = await request<{ user: AccountUser; token: string }>('/api/account/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  saveAccountToken(data.token);
  return data.user;
}

export async function loginAccount(email: string, password: string): Promise<AccountUser> {
  const data = await request<{ user: AccountUser; token: string }>('/api/account/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  saveAccountToken(data.token);
  return data.user;
}

/** Cuenta guardada en este teléfono, o null si no hay sesión. */
export async function fetchAccount(): Promise<AccountUser | null> {
  const token = getAccountToken();
  if (!token) return null;
  try {
    const response = await fetch('/api/account', { headers: { 'x-user-token': token } });
    if (response.status === 401) {
      saveAccountToken(null);
      return null;
    }
    if (!response.ok) return null;
export interface AccountState {
  user: AccountUser | null;
  /** Ya existe una cuenta SENPAI autorizada en este dojo. */
  senpaiConfigured: boolean;
}

/** Cuenta guardada en este teléfono, o null si no hay sesión. */
export async function fetchAccountState(): Promise<AccountState> {
  const token = getAccountToken();
  if (!token) return { user: null, senpaiConfigured: false };
  try {
    const response = await fetch('/api/account', { headers: { 'x-user-token': token } });
    if (response.status === 401) {
      saveAccountToken(null);
      return { user: null, senpaiConfigured: false };
    }
    if (!response.ok) return { user: null, senpaiConfigured: false };
    const data = (await response.json()) as {
      user?: AccountUser;
      senpai_configured?: boolean;
    };
    return { user: data.user ?? null, senpaiConfigured: Boolean(data.senpai_configured) };
  } catch {
    return { user: null, senpaiConfigured: false };
  }
}

/** Cuenta guardada en este teléfono, o null si no hay sesión. */
export async function fetchAccount(): Promise<AccountUser | null> {
  const state = await fetchAccountState();
  return state.user;
}

/**
 * Autoriza la cuenta abierta como SENPAI con el código del sentido.
 * El servidor comprueba la sesión y el código; si ya existe otra cuenta
 * SENPAI o el código no coincide, responde con error y no cambia el rol.
 */
export async function claimSenpai(pin: string): Promise<AccountUser> {
  const data = await request<{ user: AccountUser }>('/api/account/senpai', {
    method: 'POST',
    body: JSON.stringify({ pin }),
  });
  return data.user;
}
  fields: Partial<AccountProfile> & { password?: string },
): Promise<AccountUser> {
  const data = await request<{ user: AccountUser }>('/api/account', {
    method: 'PATCH',
    body: JSON.stringify(fields),
  });
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  try {
    await request<{ ok: boolean }>('/api/account/logout', { method: 'POST' });
  } finally {
    saveAccountToken(null);
  }
}

/** ¿Está activado "Entrar con Google" en este servidor? */
export async function loadGoogleConfig(): Promise<{ enabled: boolean; clientId: string }> {
  try {
    const data = await request<{ enabled?: boolean; client_id?: string }>('/api/account/google');
    const clientId = data.client_id ?? '';
    return { enabled: Boolean(data.enabled) && Boolean(clientId), clientId };
  } catch {
    return { enabled: false, clientId: '' };
  }
}

export interface GoogleLoginResult {
  user: AccountUser;
  /** La cuenta es nueva o le faltan datos del dojo. */
  needsProfile: boolean;
}

/** Entrar con la cuenta de Google: el servidor comprueba el token firmado. */
export async function loginWithGoogle(credential: string): Promise<GoogleLoginResult> {
  const data = await request<{ user: AccountUser; token: string; needs_profile?: boolean }>(
    '/api/account/google',
    { method: 'POST', body: JSON.stringify({ credential }) },
  );
  saveAccountToken(data.token);
  return { user: data.user, needsProfile: Boolean(data.needs_profile) };
}
