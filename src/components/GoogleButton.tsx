import { useEffect, useRef, useState } from 'react';

/**
 * Botón oficial de "Entrar con Google".
 *
 * Carga el script de Google Identity Services y dibuja su botón dentro de este
 * contenedor. Cuando la persona elige su cuenta, Google entrega un token firmado
 * que el servidor del dojo comprueba antes de abrir la sesión.
 */

interface GoogleButtonProps {
  clientId: string;
  onCredential: (credential: string) => void;
  disabled?: boolean;
}

interface GoogleIdentity {
  initialize: (options: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
  }) => void;
  renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleIdentity } };
  }
}

const SCRIPT_ID = 'google-identity-services';

function loadGoogleScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) {
      resolve();
      return;
    }

    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('google')));
      return;
    }

    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('google'));
    document.head.appendChild(script);
  });
}

export default function GoogleButton({ clientId, onCredential, disabled }: GoogleButtonProps) {
  const holder = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    loadGoogleScript()
      .then(() => {
        if (cancelled) return;
        const identity = window.google?.accounts?.id;
        if (!identity || !holder.current) return;
        identity.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response.credential) onCredential(response.credential);
          },
        });
        identity.renderButton(holder.current, {
          theme: 'filled_black',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          logo_alignment: 'left',
          width: 288,
        });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [clientId, onCredential]);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-ink-600">
        <span className="h-px flex-1 bg-gold-500/20" />o<span className="h-px flex-1 bg-gold-500/20" />
      </div>
      {failed ? (
        <p className="text-center text-xs text-ink-500">
          No pudimos cargar el botón de Google. Usa tu correo y contraseña.
        </p>
      ) : (
        <div className="flex justify-center">
          <div ref={holder} className={disabled ? 'pointer-events-none opacity-60' : ''} />
        </div>
      )}
    </div>
  );
}
