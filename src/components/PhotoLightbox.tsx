import { X } from 'lucide-react';
import { useEffect } from 'react';

interface PhotoLightboxProps {
  src: string;
  alt: string;
  onClose: () => void;
}

/**
 * Foto de perfil en grande.
 *
 * Se abre al tocar el círculo de una confirmación. Se cierra tocando fuera de
 * la imagen, con la X o con la tecla Escape.
 */
export default function PhotoLightbox({ src, alt, onClose }: PhotoLightboxProps) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-ink-950/95 p-4 backdrop-blur"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Cerrar la foto"
        className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-full border border-gold-500/40 bg-ink-900/80 text-gold-300 transition hover:bg-gold-500/10"
      >
        <X className="h-5 w-5" />
      </button>
      <img
        src={src}
        alt={alt}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[88vh] max-w-full rounded-2xl border border-gold-500/30 object-contain shadow-2xl shadow-black/70"
      />
      <p className="pointer-events-none absolute inset-x-0 bottom-4 text-center text-xs uppercase tracking-[0.2em] text-ink-400">
        {alt}
      </p>
    </div>
  );
}
