import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CircleAlert,
  Clock,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Users,
} from 'lucide-react';
import ClassCard from '@/components/ClassCard';
import ConfirmModal from '@/components/ConfirmModal';
import DojoEmblem from '@/components/DojoEmblem';
import EventCard from '@/components/EventCard';
import EventFormModal from '@/components/EventFormModal';
import EventSignupModal from '@/components/EventSignupModal';
import InstallAppButton from '@/components/InstallAppButton';
import InstructorPanel from '@/components/InstructorPanel';
import type { ClassConfirmation, DojoClass, DojoEvent, EventSignup } from '@/lib/supabase';
import {
  CANCEL_CUTOFF_LABEL,
  CONFIRM_CUTOFF_LABEL,
  classDisplayName,
  classHourRange,
  isCancellationClosed,
  isConfirmationClosed,
  minutesUntilClose,
} from '@/lib/format';
import {
  addConfirmation,
  addEventSignup,
  createEvent,
  loadClasses,
  loadConfirmations,
  loadEvents,
  removeConfirmation,
  removeEvent,
  removeEventSignup,
  subscribeUpdates,
  type EventInput,
} from '@/lib/store';

const MY_NAME_KEY = 'dojo_my_name';
/** Código del sensei, guardado solo en el teléfono del profesor. */
const TEACHER_PIN_KEY = 'dojo_teacher_pin';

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
  // Apartados de la app: las clases de siempre y los eventos del dojo.
  const [tab, setTab] = useState<'classes' | 'events'>(() =>
    window.location.hash === '#eventos' ? 'events' : 'classes',
  );

  function changeTab(next: 'classes' | 'events') {
    setTab(next);
    const hash = next === 'events' ? '#eventos' : '#clases';
    if (window.location.hash !== hash) {
      window.history.replaceState(null, '', hash);
    }
  }

  useEffect(() => {
    const syncTabWithHash = () => {
      setTab(window.location.hash === '#eventos' ? 'events' : 'classes');
    };
    window.addEventListener('hashchange', syncTabWithHash);
    return () => window.removeEventListener('hashchange', syncTabWithHash);
  }, []);

  // Eventos: torneos, exámenes de grado y convivencias.
  const [events, setEvents] = useState<DojoEvent[]>([]);
  const [eventSignups, setEventSignups] = useState<EventSignup[]>([]);
  const [teacherPin, setTeacherPin] = useState<string | null>(() =>
    localStorage.getItem(TEACHER_PIN_KEY),
  );
  const [eventFormOpen, setEventFormOpen] = useState(false);
  const [signupTarget, setSignupTarget] = useState<DojoEvent | null>(null);
  const [eventBusy, setEventBusy] = useState(false);
  const [eventError, setEventError] = useState<string | null>(null);

  // Mantiene al día los cierres (17:00 para confirmar, 16:40 para cancelar).
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const load = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setLoadError(null);
    try {
      const [classRows, confirmationRows, eventData] = await Promise.all([
        loadClasses(),
        loadConfirmations(),
        loadEvents(),
      ]);
      setClasses(classRows);
      setConfirmations(confirmationRows);
      setEvents(eventData.events);
      setEventSignups(eventData.signups);
    } catch {
      setLoadError('No pudimos cargar las clases. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const unsubscribe = subscribeUpdates(() => {
      void (async () => {
        try {
          const [confirmationRows, eventData] = await Promise.all([
            loadConfirmations(),
            loadEvents(),
          ]);
          setConfirmations(confirmationRows);
          setEvents(eventData.events);
          setEventSignups(eventData.signups);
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

  const upcomingEvents = useMemo(
    () =>
      events
        .filter((event) => !event.past)
        .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime()),
    [events],
  );

  const pastEvents = useMemo(
    () =>
      events
        .filter((event) => event.past)
        .sort((a, b) => new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime()),
    [events],
  );

  async function reloadEvents() {
    const data = await loadEvents();
    setEvents(data.events);
    setEventSignups(data.signups);
  }

  async function handleCreateEvent(input: EventInput, pin: string) {
    setEventBusy(true);
    setEventError(null);
    try {
      await createEvent(input, pin);
      localStorage.setItem(TEACHER_PIN_KEY, pin);
      setTeacherPin(pin);
      await reloadEvents();
      setEventFormOpen(false);
      setToast('Evento publicado. Ya pueden postularse.');
    } catch (error) {
      setEventError(
        error instanceof Error && error.message
          ? error.message
          : 'No pudimos publicar el evento. Inténtalo de nuevo.',
      );
    } finally {
      setEventBusy(false);
    }
  }

  async function handleEventSignup(event: DojoEvent, name: string) {
    setEventBusy(true);
    setEventError(null);
    try {
      await addEventSignup(event.id, name);
      localStorage.setItem(MY_NAME_KEY, name);
      setMyName(name);
      await reloadEvents();
      setSignupTarget(null);
      setToast(`¡Listo, ${name.split(' ')[0]}! Quedaste postulado en ${event.title}.`);
    } catch (error) {
      setEventError(
        error instanceof Error && error.message
          ? error.message
          : 'No pudimos registrar tu postulación. Inténtalo de nuevo.',
      );
    } finally {
      setEventBusy(false);
    }
  }

  async function handleLeaveEventSignup(signup: EventSignup) {
    setEventBusy(true);
    try {
      await removeEventSignup(signup.event_id, signup.id, myName);
      await reloadEvents();
      setToast('Quitamos tu postulación.');
    } catch (error) {
      setToast(
        error instanceof Error && error.message
          ? error.message
          : 'No pudimos quitar tu postulación. Inténtalo de nuevo.',
      );
    } finally {
      setEventBusy(false);
    }
  }

  async function handleDeleteEvent(event: DojoEvent) {
    if (!teacherPin) {
      setToast('Escribe el código del sensei para borrar un evento.');
      setEventFormOpen(true);
      return;
    }
    if (!window.confirm(`¿Borrar el evento "${event.title}"? También se borran sus postulaciones.`)) {
      return;
    }
    setEventBusy(true);
    try {
      await removeEvent(event.id, teacherPin);
      await reloadEvents();
      setToast('Evento borrado.');
    } catch (error) {
      setToast(
        error instanceof Error && error.message
          ? error.message
          : 'No pudimos borrar el evento. Inténtalo de nuevo.',
      );
    } finally {
      setEventBusy(false);
    }
  }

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
    if (target && isCancellationClosed(target.starts_at, new Date())) {
      setToast(
        `Ya no puedes cancelar tu asistencia: el límite es a las ${CANCEL_CUTOFF_LABEL} del día de la clase.`,
      );
      return;
    }

    setCardBusy(true);
    try {
      await removeConfirmation(confirmation.id, myName);
      setConfirmations(await loadConfirmations());
      setToast('Se canceló tu asistencia.');
    } catch (error) {
      setToast(
        error instanceof Error && error.message
          ? error.message
          : 'No pudimos cancelar tu asistencia. Inténtalo de nuevo.',
      );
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
                空手 · KARATE KYOKUSHIN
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

        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-gold-500/25 bg-ink-900/70 p-1.5">
          <button
            type="button"
            onClick={() => changeTab('classes')}
            aria-pressed={tab === 'classes'}
            aria-label="Clases"
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 font-display text-sm font-bold uppercase tracking-[0.16em] transition ${
              tab === 'classes'
                ? 'bg-gradient-to-r from-gold-600 to-gold-400 text-ink-950 shadow shadow-gold-900/30'
                : 'text-ink-300 hover:bg-gold-500/10 hover:text-gold-200'
            }`}
          >
            <Clock className="h-4 w-4" />
            Clases
          </button>
          <button
            type="button"
            onClick={() => changeTab('events')}
            aria-pressed={tab === 'events'}
            aria-label="Eventos"
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 font-display text-sm font-bold uppercase tracking-[0.16em] transition ${
              tab === 'events'
                ? 'bg-gradient-to-r from-gold-600 to-gold-400 text-ink-950 shadow shadow-gold-900/30'
                : 'text-ink-300 hover:bg-gold-500/10 hover:text-gold-200'
            }`}
          >
            <CalendarDays className="h-4 w-4" />
            Eventos
            {events.length > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  tab === 'events' ? 'bg-ink-950/25 text-ink-950' : 'bg-gold-500/20 text-gold-300'
                }`}
              >
                {events.length}
              </span>
            )}
          </button>
        </div>

        {tab === 'classes' && (
          <>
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
            Confirmar hasta las{' '}
            <strong className="font-semibold text-gold-300">{CONFIRM_CUTOFF_LABEL}</strong> y cancelar
            hasta las{' '}
            <strong className="font-semibold text-gold-300">{CANCEL_CUTOFF_LABEL}</strong> del día de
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
              Ossu, <strong className="font-semibold text-gold-200">{myName}</strong>. Elige tu clase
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
                      cancelClosed={isCancellationClosed(dojoClass.starts_at, now)}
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
          </>
        )}

        {tab === 'events' && loading && (
          <div className="flex items-center justify-center gap-3 py-20 text-ink-400">
            <Loader2 className="h-6 w-6 animate-spin text-gold-500" />
            Cargando eventos…
          </div>
        )}

        {tab === 'events' && !loading && loadError && (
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

        {!loading && !loadError && tab === 'events' && (
          <section className="space-y-4">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/40 bg-gold-500/10 px-3 py-1 font-display text-sm font-semibold uppercase tracking-[0.16em] text-gold-300">
                <CalendarDays className="h-4 w-4" />
                Eventos
              </span>
              <div className="h-px flex-1 bg-gradient-to-r from-gold-500/40 to-transparent" />
              <button
                type="button"
                id="publish-event"
                onClick={() => {
                  setEventError(null);
                  setEventFormOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/40 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-gold-300 transition hover:bg-gold-500/10"
              >
                <Plus className="h-4 w-4" />
                Publicar
              </button>
            </div>

            <p className="text-sm text-ink-400">
              Torneos, exámenes de grado y convivencias.{' '}
              <strong className="font-semibold text-gold-300">Cupos libres:</strong> pueden participar
              todos los que quieran.
            </p>

            {events.length === 0 && (
              <div className="rounded-2xl border border-dashed border-ink-700 bg-ink-900/50 px-6 py-10 text-center text-sm text-ink-400">
                Todavía no hay eventos publicados.
              </div>
            )}

            {upcomingEvents.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                signups={eventSignups.filter((signup) => signup.event_id === event.id)}
                canManage={Boolean(teacherPin)}
                busy={eventBusy}
                onSignup={(target) => {
                  setEventError(null);
                  setSignupTarget(target);
                }}
                onLeave={handleLeaveEventSignup}
                onDelete={handleDeleteEvent}
              />
            ))}

            {pastEvents.length > 0 && (
              <div className="space-y-3 pt-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-500">
                  Eventos que ya pasaron
                </p>
                {pastEvents.map((event) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    signups={eventSignups.filter((signup) => signup.event_id === event.id)}
                    canManage={Boolean(teacherPin)}
                    busy={eventBusy}
                    onSignup={(target) => {
                      setEventError(null);
                      setSignupTarget(target);
                    }}
                    onLeave={handleLeaveEventSignup}
                    onDelete={handleDeleteEvent}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {!loading && !loadError && tab === 'classes' && (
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

      {eventFormOpen && (
        <EventFormModal
          busy={eventBusy}
          error={eventError}
          savedPin={teacherPin}
          onSubmit={handleCreateEvent}
          onClose={() => {
            setEventFormOpen(false);
            setEventError(null);
          }}
        />
      )}

      {signupTarget && (
        <EventSignupModal
          event={signupTarget}
          savedName={myName}
          busy={eventBusy}
          error={eventError}
          onSubmit={(name) => handleEventSignup(signupTarget, name)}
          onClose={() => {
            setSignupTarget(null);
            setEventError(null);
          }}
        />
      )}

      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
          <div className="animate-fade-up w-full max-w-md break-words rounded-xl border border-gold-500/50 bg-ink-950 px-5 py-3 text-center text-sm font-medium leading-snug text-gold-200 shadow-2xl">
            {toast}
          </div>
        </div>
      )}
    </div>
  );
}
