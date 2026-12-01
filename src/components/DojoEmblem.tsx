interface DojoEmblemProps {
  className?: string;
}

/** Logo oficial del dojo (DOJO KEMONO), recortado en círculo con fondo transparente. */
export default function DojoEmblem({ className = 'h-12 w-12' }: DojoEmblemProps) {
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center ${className}`}>
      <img
        src="/logo-dojo.png"
        alt="Logo del Dojo Kemono"
        className="h-full w-full rounded-full object-contain ring-1 ring-gold-500/30 drop-shadow-[0_0_14px_rgba(217,181,58,0.35)]"
        width={512}
        height={512}
        loading="eager"
        decoding="async"
      />
    </span>
  );
}
