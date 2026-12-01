import { useCallback, useEffect, useMemo, useState } from 'react';
import { CircleAlert, Clock, Loader2, Lock, Plus, RefreshCw, Users } from 'lucide-react';
import ClassCard from '@/components/ClassCard';
import ConfirmModal from '@/components/ConfirmModal';
import DojoEmblem from '@/components/DojoEmblem';
import InstallAppButton from '@/components/InstallAppButton';
import InstructorPanel from '@/components/InstructorPanel';
import type { ClassConfirmation, DojoClass } from '@/lib/supabase';
import {
  CONFIRM_CUTOFF_LABEL,
  classDisplayName,
  classHourRange,
  isConfirmationClosed,
  minutesUntilClose,
} from '@/lib/format';
import {
  addConfirmation,
  dataMode,
  loadClasses,
  loadConfirmations,
  removeConfirmation,
  subscribeConfirmations,
} from '@/lib/store';

const MY_NAME_KEY = 'dojo_my_name';

function groupByHour(classes: DojoClass[]): { hour: string; classes: DojoClass[] }[] {
  const groups = new Map<number, DojoClass[]>();
  for (const c of classes) {
    const h = new Date(c.starts_at).getHours();
    const list = groups.get(h) ?? [];
    list.push(c);
    groups.set(h, list);
  }
  return [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([h, list]) => ({
      hour: `${String(h).padStart(2, '0')}:00 - ${String(h + 1).padStart(2, '0')}:00`,
      classes: list,
    }));
}

function countdownLabel(minutes: number): string {
  if (minutes <= 0) return 'cerradas';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return `${h} h ${m} min`;
}

export default function App() {
  const [classes, setClasses] = useState<DojoClass[]>([]);
  const [confirmations, setConfirmations] = useState<ClassConfirmation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [myName, setMyName] = useState<string | null>(() => localStorage.getItem(MY_NAME_KEY));
  const [modalOpen, setModalOpen] = useState(false);
  const [preselectedClass, setPreselectedClass] = useState<DojoClass | null>(null);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [cardBusy, setCardBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  // Mantiene el cierre de las 18:30 y los contadores al día sin recargar.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const load = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setLoadError(null);
    try {
      const [classRows, confirmationRows] = await Promise.all([
        loadClasses(),
        loadConfirmations(),
      ]);
      setClasses(classRows);
      setConfirmations(confirmationRows);
    } catch {
      setLoadError('No pudimos cargar las clases. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const unsubscribe = subscribeConfirmations(() => {
      void (async () => {
        try {
          setConfirmations(await loadConfirmations());
        } catch {
          /* el siguiente refresco manual lo resolverá */
        }
      })();
    });
    return unsubscribe;
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const hourGroups = useMemo(() => groupByHour(classes), [classes]);

  const openClasses = useMemo(
    () => classes.filter((c) => !isConfirmationClosed(c.starts_at, now)),
    [classes, now],
  );

  const nextCloseMinutes = useMemo(() => {
    if (openClasses.length === 0) return null;
    return Math.min(...openClasses.map((c) => minutesUntilClose(c.starts_at, now)));
  }, [openClasses, now]);

  const totalConfirmed = confirmations.length;

  async function handleConfirm(dojoClass: DojoClass, name: string) {
    if (isConfirmationClosed(dojoClass.starts_at, new Date())) {
      setModalError(`Las confirmaciones cerraron a las ${CONFIRM_CUTOFF_LABEL}.`);
      return;
    }

    setModalBusy(true);
    setModalError(null);

    const already = confirmations.some(
      (c) =>
        c.class_id === dojoClass.id && c.student_name.trim().toLowerCase() === name.toLowerCase(),
    );
    if (already) {
      setModalError('Ese nombre ya tiene un lugar confirmado en esta clase.');
      setModalBusy(false);
      return;
    }

    try {
      await addConfirmation(dojoClass.id, name);
      setConfirmations(await loadConfirmations());
    } catch {
      setModalError('No pudimos registrar tu confirmación. Inténtalo de nuevo.');
      setModalBusy(false);
      return;
    }

    localStorage.setItem(MY_NAME_KEY, name);
    setMyName(name);
    setModalOpen(false);
    setPreselectedClass(null);
    setModalBusy(false);
    setToast(
      `¡Listo, ${name.split(' ')[0]}! Te esperamos en ${classDisplayName(dojoClass)} (${classHourRange(
        dojoClass.starts_at,
      )}).`,
    );
  }

  async function handleCancel(confirmation: ClassConfirmation) {
    const target = classes.find((c) => c.id === confirmation.class_id);
    if (target && isConfirmationClosed(target.starts_at, new Date())) {
      setToast(`La lista de ${classDisplayName(target)} ya está cerrada (${CONFIRM_CUTOFF_LABEL}).`);
      return;
    }

    setCardBusy(true);
    try {
      await removeConfirmation(confirmation.id);
      setConfirmations(await loadConfirmations());
      setToast('Se canceló tu asistencia.');
    } catch {
      setToast('No pudimos cancelar tu asistencia. Inténtalo de nuevo.');
    } finally {
      setCardBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-ink-950 text-ink-100">
      <header className="sticky top-0 z-30 border-b border-gold-500/25 bg-ink-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <DojoEmblem className="h-12 w-12" />
            <div>
              <p className="font-display text-[10px] uppercase tracking-[0.3em] text-gold-600">
                空手 · Karate Kyokushin
              </p>
              <h1 className="gold-text font-display text-2xl font-bold uppercase leading-none tracking-[0.16em] sm:text-[26px]">
                Dojo Kemono
              </h1>
              <p className="mt-1 text-xs text-ink-400">Clases con el Sensei Felipe</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <InstallAppButton />
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg border border-gold-500/40 px-3 py-2 text-sm font-medium text-gold-300 transition hover:bg-gold-500/10 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <div className="dojo-grid pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent_60%)]" />

        {dataMode === 'demo' && (
          <div className="rounded-2xl border border-gold-500/40 bg-gold-500/10 px-4 py-3 text-sm text-gold-100">
            <p className="font-display text-xs font-semibold uppercase tracking-[0.2em] text-gold-300">
              Modo demostración
            </p>
            <p className="mt-1 text-gold-200/80">
              Faltan las claves de Supabase (<code className="text-gold-300">VITE_SUPABASE_URL</code>{' '}
              y <code className="text-gold-300">VITE_SUPABASE_ANON_KEY</code>). Las confirmaciones se
              guardan solo en este navegador.
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setPreselectedClass(null);
            setModalError(null);
            setModalOpen(true);
          }}
          disabled={loading || openClasses.length === 0}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-gold-700 via-gold-400 to-gold-600 px-5 py-4 font-display text-base font-bold uppercase tracking-[0.18em] text-ink-950 shadow-lg shadow-gold-900/40 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:from-ink-800 disabled:via-ink-700 disabled:to-ink-800 disabled:text-ink-500 disabled:shadow-none"
        >
          {openClasses.length === 0 ? <Lock className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
          {openClasses.length === 0 ? 'Confirmaciones cerradas' : 'Confirmar mi asistencia'}
        </button>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-gold-500/25 bg-ink-900/70 px-4 py-3 text-sm text-ink-200">
          <Lock className="h-4 w-4 text-gold-400" />
          <span>
            Las confirmaciones cierran a las{' '}
            <strong className="font-semibold text-gold-300">{CONFIRM_CUTOFF_LABEL}</strong> del día de
            la clase.
          </span>
          {nextCloseMinutes !== null && nextCloseMinutes > 0 && (
            <span className="rounded-full bg-gold-500/15 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-gold-300">
              Cierra en {countdownLabel(nextCloseMinutes)}
            </span>
          )}
        </div>

        {myName && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-gold-500/30 bg-ink-900/50 px-4 py-3 text-sm text-ink-200">
            <Users className="h-4 w-4 text-gold-400" />
            <span>
              Hola, <strong className="font-semibold text-gold-200">{myName}</strong>. Elige tu clase
              por horario y confirma tu lugar.
            </span>
            <span className="rounded-full bg-gold-500/15 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-gold-300">
              {totalConfirmed} {totalConfirmed === 1 ? 'confirmación' : 'confirmaciones'} en total
            </span>
          </div>
        )}

        {loading && (
          <div className="flex items-center justify-center gap-3 py-20 text-ink-400">
            <Loader2 className="h-6 w-6 animate-spin text-gold-500" />
            Cargando clases…
          </div>
        )}

        {!loading && loadError && (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-gold-500/30 bg-ink-900/70 px-6 py-12 text-center">
            <CircleAlert className="h-8 w-8 text-gold-500" />
            <p className="text-sm text-ink-300">{loadError}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-lg bg-gradient-to-r from-gold-600 to-gold-400 px-4 py-2 text-sm font-bold uppercase tracking-wider text-ink-950 transition hover:brightness-110"
            >
              Reintentar
            </button>
          </div>
        )}

        {!loading && !loadError && classes.length === 0 && (
          <div className="rounded-2xl border border-dashed border-ink-700 bg-ink-900/50 px-6 py-16 text-center text-ink-400">
            Todavía no hay clases programadas. Vuelve a consultar más tarde.
          </div>
        )}

        {!loading &&
          !loadError &&
          hourGroups.map((group) => {
            const groupClosed = group.classes.every((c) => isConfirmationClosed(c.starts_at, now));
            return (
              <section key={group.hour} className="space-y-4">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/40 bg-gold-500/10 px-3 py-1 font-display text-sm font-semibold uppercase tracking-[0.16em] text-gold-300">
                    <Clock className="h-4 w-4" />
                    {group.hour}
                  </span>
                  <div className="h-px flex-1 bg-gradient-to-r from-gold-500/40 to-transparent" />
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.15em] ${
                      groupClosed
                        ? 'bg-ink-800 text-ink-400'
                        : 'bg-gold-500/15 text-gold-300 ring-1 ring-inset ring-gold-500/40'
                    }`}
                  >
                    {groupClosed ? 'Cerrado' : 'Abierto'}
                  </span>
                </div>

                <div className="space-y-4">
                  {group.classes.map((dojoClass) => (
                    <ClassCard
                      key={dojoClass.id}
                      dojoClass={dojoClass}
                      confirmations={confirmations.filter((c) => c.class_id === dojoClass.id)}
                      myName={myName}
                      closed={isConfirmationClosed(dojoClass.starts_at, now)}
                      onConfirm={(c) => {
                        setPreselectedClass(c);
                        setModalError(null);
                        setModalOpen(true);
                      }}
                      onCancel={handleCancel}
                      busy={cardBusy}
                    />
                  ))}
                </div>
              </section>
            );
          })}

        {!loading && !loadError && (
          <InstructorPanel
            classes={classes}
            confirmations={confirmations}
            onRemove={handleCancel}
          />
        )}

        <footer className="pb-6 pt-2 text-center">
          <p className="font-display text-[11px] uppercase tracking-[0.35em] text-gold-700">
            空手道 · Disciplina y respeto
          </p>
          <p className="mt-1 text-xs text-ink-600">Dojo Kemono · Sensei Felipe</p>
        </footer>
      </main>

      {modalOpen && (
        <ConfirmModal
          key={preselectedClass?.id ?? 'new'}
          classes={openClasses}
          preselected={preselectedClass}
          savedName={myName}
          busy={modalBusy}
          error={modalError}
          onConfirm={handleConfirm}
          onClose={() => {
            setModalOpen(false);
            setModalError(null);
          }}
        />
      )}

      {toast && (
        <div className="animate-fade-up fixed bottom-6 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-xl border border-gold-500/50 bg-ink-950 px-5 py-3 text-center text-sm font-medium text-gold-200 shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}
