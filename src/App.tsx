import { useEffect, useMemo, useState } from 'react';
import { CircleAlert, Clock, Loader2, Plus, RefreshCw, ScrollText } from 'lucide-react';
import ClassCard from '@/components/ClassCard';
import ConfirmModal from '@/components/ConfirmModal';
import InstructorPanel from '@/components/InstructorPanel';
import { supabase, type ClassConfirmation, type DojoClass } from '@/lib/supabase';
import { classHourRange } from '@/lib/format';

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

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    async function init() {
      const [classesRes, confirmationsRes] = await Promise.all([
        supabase.from('dojo_classes').select('*').order('starts_at', { ascending: true }),
        supabase.from('class_confirmations').select('*').order('created_at', { ascending: true }),
      ]);

      if (classesRes.error || confirmationsRes.error) {
        setLoadError('No pudimos cargar las clases. Revisa tu conexión e inténtalo de nuevo.');
        setLoading(false);
        return;
      }

      setClasses(classesRes.data ?? []);
      setConfirmations(confirmationsRes.data ?? []);
      setLoading(false);

      const channel = supabase
        .channel('dojo-realtime')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'class_confirmations' },
          async () => {
            const { data } = await supabase
              .from('class_confirmations')
              .select('*')
              .order('created_at', { ascending: true });
            if (data) setConfirmations(data);
          },
        )
        .subscribe();
      unsubscribe = () => {
        supabase.removeChannel(channel);
      };
    }

    init();
    return () => {
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const hourGroups = useMemo(() => groupByHour(classes), [classes]);

  async function refresh() {
    setLoading(true);
    setLoadError(null);
    const [classesRes, confirmationsRes] = await Promise.all([
      supabase.from('dojo_classes').select('*').order('starts_at', { ascending: true }),
      supabase.from('class_confirmations').select('*').order('created_at', { ascending: true }),
    ]);
    if (classesRes.error || confirmationsRes.error) {
      setLoadError('No pudimos cargar las clases. Revisa tu conexión e inténtalo de nuevo.');
    } else {
      setClasses(classesRes.data ?? []);
      setConfirmations(confirmationsRes.data ?? []);
    }
    setLoading(false);
  }

  async function handleConfirm(dojoClass: DojoClass, name: string) {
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

    const { error } = await supabase
      .from('class_confirmations')
      .insert({ class_id: dojoClass.id, student_name: name });

    if (error) {
      setModalError('No pudimos registrar tu confirmación. Inténtalo de nuevo.');
      setModalBusy(false);
      return;
    }

    localStorage.setItem(MY_NAME_KEY, name);
    setMyName(name);
    setModalOpen(false);
    setPreselectedClass(null);
    setModalBusy(false);
    setToast(`¡Listo, ${name.split(' ')[0]}! Tu lugar en ${classHourRange(dojoClass.starts_at)} está confirmado.`);
  }

  async function handleCancel(confirmation: ClassConfirmation) {
    setCardBusy(true);
    const { error } = await supabase.from('class_confirmations').delete().eq('id', confirmation.id);
    if (!error) {
      setToast('Se canceló tu asistencia.');
    }
    setCardBusy(false);
  }

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="border-b border-gold-500/40 bg-ink-950 text-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-6 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gold-500 text-ink-950">
              <ScrollText className="h-5 w-5" />
            </span>
            <div>
              <h1 className="font-display text-2xl font-bold leading-tight text-gold-400">Dojo Kemono</h1>
              <p className="text-sm text-ink-300">Confirmación de clases con Sensei Felipe</p>
            </div>
          </div>
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-ink-700 px-3 py-2 text-sm text-ink-200 transition hover:bg-ink-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-8 px-4 py-8 sm:px-6">
        <button
          type="button"
          onClick={() => {
            setPreselectedClass(null);
            setModalError(null);
            setModalOpen(true);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gold-500 px-5 py-4 text-base font-semibold text-ink-950 shadow-md shadow-gold-900/30 transition hover:bg-gold-400 active:scale-[0.99]"
        >
          <Plus className="h-5 w-5" />
          Confirmar mi asistencia
        </button>

        {myName && (
          <div className="rounded-xl border border-gold-300/60 bg-gold-50 px-4 py-3 text-sm text-ink-800">
            Hola, <strong>{myName}</strong>. Elige la clase por horario y toca "Confirmar mi
            asistencia" en la que quieras.
          </div>
        )}

        {loading && (
          <div className="flex items-center justify-center gap-3 py-20 text-ink-400">
            <Loader2 className="h-6 w-6 animate-spin" />
            Cargando clases…
          </div>
        )}

        {!loading && loadError && (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-gold-300/60 bg-gold-50 px-6 py-12 text-center">
            <CircleAlert className="h-8 w-8 text-gold-600" />
            <p className="text-sm text-ink-800">{loadError}</p>
            <button
              type="button"
              onClick={refresh}
              className="rounded-lg bg-ink-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-ink-700"
            >
              Reintentar
            </button>
          </div>
        )}

        {!loading && !loadError && classes.length === 0 && (
          <div className="rounded-2xl border border-dashed border-ink-300 bg-white px-6 py-16 text-center text-ink-500">
            Todavía no hay clases programadas. Vuelve a consultar más tarde.
          </div>
        )}

        {!loading &&
          !loadError &&
          hourGroups.map((group) => (
            <section key={group.hour}>
              <div className="mb-3 flex items-center gap-2">
                <Clock className="h-5 w-5 text-gold-600" />
                <h2 className="font-display text-2xl font-bold text-ink-900">{group.hour}</h2>
                <span className="text-sm text-ink-400">
                  {group.classes.length}{' '}
                  {group.classes.length === 1 ? 'clase' : 'clases'} en este horario
                </span>
              </div>
              <div className="space-y-5">
                {group.classes.map((dojoClass) => (
                  <ClassCard
                    key={dojoClass.id}
                    dojoClass={dojoClass}
                    confirmations={confirmations.filter((c) => c.class_id === dojoClass.id)}
                    myName={myName}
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
          ))}

        <InstructorPanel
          classes={classes}
          confirmations={confirmations}
          onRemove={handleCancel}
        />
      </main>

      {modalOpen && (
        <ConfirmModal
          key={preselectedClass?.id ?? 'new'}
          classes={classes}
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
        <div className="animate-fade-up fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink-950 px-5 py-3 text-sm font-medium text-gold-300 shadow-xl ring-1 ring-gold-500/40">
          {toast}
        </div>
      )}
    </div>
  );
}
