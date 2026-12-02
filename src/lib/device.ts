/**
 * Identificador del teléfono que confirma.
 *
 * Se genera una sola vez y se guarda en el navegador. El servidor lo asocia a
 * la confirmación, así que cada alumno solo puede cancelar la suya.
 */

const OWNER_TOKEN_KEY = 'dojo_owner_token';
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

function createToken(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* navegador sin randomUUID */
  }
  const random = () => Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${random()}${random()}`;
}

/** Token estable de este dispositivo (cadena vacía si el navegador no lo permite). */
export function getOwnerToken(): string {
  try {
    const saved = localStorage.getItem(OWNER_TOKEN_KEY);
    if (saved && TOKEN_PATTERN.test(saved)) return saved;

    const created = createToken();
    localStorage.setItem(OWNER_TOKEN_KEY, created);
    return created;
  } catch {
    return '';
  }
}
