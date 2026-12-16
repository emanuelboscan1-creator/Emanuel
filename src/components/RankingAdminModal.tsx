import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  Award,
  CalendarDays,
  CircleAlert,
  ImagePlus,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Save,
  Settings2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { initials } from '@/lib/format';
import { compressImage } from '@/lib/image';
import {
  addCompetitor,
  addRankingRecord,
  addTournament,
  formatRecordDate,
  loadRankingAdmin,
  removeCompetitor,
  removeRankingRecord,
  removeTournament,
  saveRankingConfig,
  todayLocalDate,
  updateCompetitor,
  updateRankingRecord,
  updateTournament,
  type CompetitorInput,
  type RankingAdminData,
  type RankingAdminPayload,
  type RankingCompetitorAdmin,
  type RankingConfig,
  type RankingHistoryRow,
  type RankingTournament,
  type RecordInput,
} from '@/lib/ranking';

interface RankingAdminModalProps {
  savedPin: string | null;
  onSavePin: (pin: string) => void;
  onChanged?: () => void;
  onClose: () => void;
}

type AdminSection = 'competitors' | 'tournaments' | 'results' | 'config';

type RunFn = (action: (pin: string) => Promise<RankingAdminPayload>) => Promise<boolean>;

interface TabProps {
  admin: RankingAdminData;
  pin: string;
  busy: boolean;
  run: RunFn;
  setError: (message: string | null) => void;
}

const inputClass =
  'w-full rounded-lg border border-ink-700 bg-ink-950/70 px-3 py-2 text-sm text-ink-100 placeholder:text-ink-600 focus:border-gold-500/60 focus:outline-none focus:ring-1 focus:ring-gold-500/40';
const labelClass =
  'mb-1 block text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-400';
const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-gold-600 to-gold-400 px-4 py-2 text-sm font-bold uppercase tracking-wider text-ink-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50';
const ghostButton =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-ink-700 px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-300 transition hover:border-gold-500/40 hover:text-gold-200 disabled:cursor-not-allowed disabled:opacity-50';
const sectionCard =
  'space-y-3 rounded-xl border border-gold-500/25 bg-ink-950/50 p-3 sm:p-4';

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className={labelClass}>{label}</span>
      {children}
    </label>
  );
}

function AvatarBadge({ name, avatar, className = 'h-9 w-9' }: { name: string; avatar: string; className?: string }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-gold-500/40 bg-ink-900 text-xs font-bold text-gold-300 ${className}`}
    >
      {avatar ? (
        <img src={avatar} alt="" className="h-full w-full object-cover" />
      ) : (
        <span>{initials(name)}</span>
      )}
    </span>
  );
}

/* ------------------------------ competidores ------------------------------ */

function CompetitorsTab({ admin, pin, busy, run, setError }: TabProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState(admin.categories[0]?.key ?? 'ninos');
  const [gender, setGender] = useState(admin.genders[0]?.key ?? 'masculino');
  const [avatar, setAvatar] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [openHistoryId, setOpenHistoryId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  function resetForm() {
    setEditingId(null);
    setName('');
    setCategory(admin.categories[0]?.key ?? 'ninos');
    setGender(admin.genders[0]?.key ?? 'masculino');
    setAvatar('');
    if (fileRef.current) fileRef.current.value = '';
  }

  async function handlePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    setError(null);
    try {
      setAvatar(await compressImage(file, { maxSide: 480, maxBytes: 280 * 1024 }));
    } catch {
      setError('No pudimos procesar esa imagen. Prueba con otra foto.');
    } finally {
      setPhotoBusy(false);
      event.target.value = '';
    }
  }

  function startEdit(competitor: RankingCompetitorAdmin) {
    setEditingId(competitor.id);
    setName(competitor.name);
    setCategory(competitor.category);
    setGender(competitor.gender);
    setAvatar(competitor.avatar);
    setError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setError('Escribe el nombre y apellido del competidor.');
      return;
    }
    const input: CompetitorInput = { name: cleanName, category, gender, avatar };
    const ok = await run((activePin) =>
      editingId
        ? updateCompetitor(activePin, editingId, input, admin.year)
        : addCompetitor(activePin, input, admin.year),
    );
    if (ok) resetForm();
  }

  async function handleDelete(competitor: RankingCompetitorAdmin) {
    if (busy) return;
    if (!window.confirm(`¿Eliminar a ${competitor.name}? También se borra su historial de resultados.`)) {
      return;
    }
    const ok = await run((activePin) => removeCompetitor(activePin, competitor.id, admin.year));
    if (ok && editingId === competitor.id) resetForm();
  }

  const categoryLabel = useMemo(
    () => new Map(admin.categories.map((row) => [row.key, row.label])),
    [admin.categories],
  );
  const genderLabel = useMemo(
    () => new Map(admin.genders.map((row) => [row.key, row.label])),
    [admin.genders],
  );

  const sorted = useMemo(() => {
    const categoryOrder = new Map(admin.categories.map((row, index) => [row.key, index]));
    const genderOrder = new Map(admin.genders.map((row, index) => [row.key, index]));
    return admin.competitors
      .slice()
      .sort(
        (a, b) =>
          (categoryOrder.get(a.category) ?? 99) - (categoryOrder.get(b.category) ?? 99) ||
          (genderOrder.get(a.gender) ?? 99) - (genderOrder.get(b.gender) ?? 99) ||
          a.name.localeCompare(b.name, 'es'),
      );
  }, [admin.competitors, admin.categories, admin.genders]);

  return (
    <div className="space-y-4">
      <form onSubmit={(event) => void handleSubmit(event)} className={sectionCard}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold uppercase tracking-[0.16em] text-gold-300">
            {editingId ? 'Editar competidor' : 'Agregar competidor'}
          </h3>
          {editingId && (
            <button type="button" onClick={resetForm} disabled={busy} className={ghostButton}>
              <X className="h-3.5 w-3.5" />
              Cancelar
            </button>
          )}
        </div>

        <Field label="Nombre y apellido">
          <input
            className={inputClass}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ej: Ana Pérez"
            maxLength={80}
            autoComplete="off"
          />
        </Field>

        <div className="grid grid-cols-2 gap-2">
          <Field label="Categoría">
            <select
              className={inputClass}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              {admin.categories.map((row) => (
                <option key={row.key} value={row.key}>
                  {row.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Rama">
            <select
              className={inputClass}
              value={gender}
              onChange={(event) => setGender(event.target.value)}
            >
              {admin.genders.map((row) => (
                <option key={row.key} value={row.key}>
                  {row.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div>
          <span className={labelClass}>Fotografía de perfil (opcional)</span>
          <div className="flex items-center gap-3">
            <AvatarBadge name={name || '?'} avatar={avatar} className="h-12 w-12 text-sm" />
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => void handlePhoto(event)}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={photoBusy || busy}
              className={ghostButton}
            >
              {photoBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImagePlus className="h-3.5 w-3.5" />
              )}
              {avatar ? 'Cambiar foto' : 'Elegir foto'}
            </button>
            {avatar && (
              <button
                type="button"
                onClick={() => {
                  setAvatar('');
                  if (fileRef.current) fileRef.current.value = '';
                }}
                disabled={busy}
                className={ghostButton}
              >
                Quitar
              </button>
            )}
          </div>
        </div>

        <button type="submit" disabled={busy || photoBusy} className={`${primaryButton} w-full`}>
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : editingId ? (
            <Save className="h-4 w-4" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          {editingId ? 'Guardar cambios' : 'Agregar competidor'}
        </button>
      </form>

      <div className="space-y-2">
        <h3 className="font-display text-sm font-bold uppercase tracking-[0.16em] text-gold-300">
          Competidores registrados ({sorted.length})
        </h3>
        {sorted.length === 0 && (
          <p className="rounded-xl border border-dashed border-ink-700 px-4 py-6 text-center text-sm text-ink-400">
            Todavía no hay competidores. Agrega el primero aquí arriba.
          </p>
        )}
        {sorted.map((competitor) => {
          const records = admin.records
            .filter((row) => row.competitor_id === competitor.id)
            .slice()
            .sort((a, b) => b.date.localeCompare(a.date));
          return (
            <div
              key={competitor.id}
              className={`rounded-xl border bg-ink-950/60 ${
                editingId === competitor.id ? 'border-gold-500/60' : 'border-ink-800'
              }`}
            >
              <div className="flex items-center gap-3 px-3 py-2.5">
                <AvatarBadge name={competitor.name} avatar={competitor.avatar} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink-100">{competitor.name}</p>
                  <p className="text-[11px] text-ink-400">
                    {categoryLabel.get(competitor.category) ?? competitor.category} ·{' '}
                    {genderLabel.get(competitor.gender) ?? competitor.gender}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setOpenHistoryId(openHistoryId === competitor.id ? null : competitor.id)
                  }
                  className={ghostButton}
                  aria-label={`Historial de ${competitor.name}`}
                >
                  <Award className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{records.length} res.</span>
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(competitor)}
                  disabled={busy}
                  className={ghostButton}
                  aria-label={`Editar a ${competitor.name}`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(competitor)}
                  disabled={busy}
                  className={`${ghostButton} hover:border-red-400/50 hover:text-red-300`}
                  aria-label={`Eliminar a ${competitor.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {openHistoryId === competitor.id && (
                <div className="border-t border-ink-800 px-3 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-500">
                    Historial {admin.year}
                  </p>
                  {records.length === 0 ? (
                    <p className="mt-1 text-xs text-ink-500">Sin resultados registrados.</p>
                  ) : (
                    <ul className="mt-1.5 space-y-1.5">
                      {records.map((row) => (
                        <li key={row.id} className="flex items-start justify-between gap-2 text-xs">
                          <span className="min-w-0">
                            <span className="block text-ink-200">
                              {row.kind_label}
                              {row.tournament_name ? ` · ${row.tournament_name}` : ''}
                            </span>
                            {row.label && row.kind === 'extra' && (
                              <span className="block text-gold-300">{row.label}</span>
                            )}
                            <span className="text-ink-500">{formatRecordDate(row.date)}</span>
                            {row.notes && <span className="block text-ink-400">{row.notes}</span>}
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums text-gold-300">
                            +{row.points} pts
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------- torneos ---------------------------------- */

function TournamentsTab({ admin, pin, busy, run, setError }: TabProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [date, setDate] = useState(todayLocalDate());

  function resetForm() {
    setEditingId(null);
    setName('');
    setDate(todayLocalDate());
  }

  function startEdit(tournament: RankingTournament) {
    setEditingId(tournament.id);
    setName(tournament.name);
    setDate(tournament.date);
    setError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setError('Escribe el nombre del torneo.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Elige una fecha válida para el torneo.');
      return;
    }
    const ok = await run((activePin) =>
      editingId
        ? updateTournament(activePin, editingId, { name: cleanName, date }, admin.year)
        : addTournament(activePin, { name: cleanName, date }, admin.year),
    );
    if (ok) resetForm();
  }

  async function handleDelete(tournament: RankingTournament) {
    if (busy) return;
    if (
      !window.confirm(
        `¿Eliminar el torneo "${tournament.name}"? También se borran los resultados registrados en ese torneo.`,
      )
    ) {
      return;
    }
    const ok = await run((activePin) => removeTournament(activePin, tournament.id, admin.year));
    if (ok && editingId === tournament.id) resetForm();
  }

  const sorted = useMemo(
    () =>
      admin.tournaments
        .slice()
        .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, 'es')),
    [admin.tournaments],
  );

  return (
    <div className="space-y-4">
      <form onSubmit={(event) => void handleSubmit(event)} className={sectionCard}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold uppercase tracking-[0.16em] text-gold-300">
            {editingId ? 'Editar torneo' : 'Registrar torneo'}
          </h3>
          {editingId && (
            <button type="button" onClick={resetForm} disabled={busy} className={ghostButton}>
              <X className="h-3.5 w-3.5" />
              Cancelar
            </button>
          )}
        </div>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <Field label="Nombre del torneo">
            <input
              className={inputClass}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ej: Copa Kemono 2026"
              maxLength={90}
              autoComplete="off"
            />
          </Field>
          <Field label="Fecha">
            <input
              type="date"
              className={inputClass}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
        </div>
        <button type="submit" disabled={busy} className={`${primaryButton} w-full`}>
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : editingId ? (
            <Save className="h-4 w-4" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          {editingId ? 'Guardar cambios' : 'Guardar torneo'}
        </button>
      </form>

      <div className="space-y-2">
        <h3 className="font-display text-sm font-bold uppercase tracking-[0.16em] text-gold-300">
          Torneos registrados ({sorted.length})
        </h3>
        {sorted.length === 0 && (
          <p className="rounded-xl border border-dashed border-ink-700 px-4 py-6 text-center text-sm text-ink-400">
            Todavía no hay torneos registrados.
          </p>
        )}
        {sorted.map((tournament) => (
          <div
            key={tournament.id}
            className={`flex items-center gap-3 rounded-xl border bg-ink-950/60 px-3 py-2.5 ${
              editingId === tournament.id ? 'border-gold-500/60' : 'border-ink-800'
            }`}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gold-500/40 bg-ink-900 text-gold-300">
              <CalendarDays className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink-100">{tournament.name}</p>
              <p className="text-[11px] text-ink-400">{formatRecordDate(tournament.date)}</p>
            </div>
            <button
              type="button"
              onClick={() => startEdit(tournament)}
              disabled={busy}
              className={ghostButton}
              aria-label={`Editar torneo ${tournament.name}`}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void handleDelete(tournament)}
              disabled={busy}
              className={`${ghostButton} hover:border-red-400/50 hover:text-red-300`}
              aria-label={`Eliminar torneo ${tournament.name}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------ resultados -------------------------------- */

function ResultsTab({ admin, pin, busy, run, setError }: TabProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [competitorId, setCompetitorId] = useState('');
  const [kind, setKind] = useState(admin.kinds[0]?.key ?? 'participant');
  const [tournamentId, setTournamentId] = useState('');
  const [extraRuleId, setExtraRuleId] = useState('');
  const [date, setDate] = useState(todayLocalDate());
  const [label, setLabel] = useState('');
  const [notes, setNotes] = useState('');

  const competitorName = useMemo(
    () => new Map(admin.competitors.map((row) => [row.id, row.name])),
    [admin.competitors],
  );

  function resetForm() {
    setEditingId(null);
    setCompetitorId('');
    setKind(admin.kinds[0]?.key ?? 'participant');
    setTournamentId('');
    setExtraRuleId('');
    setDate(todayLocalDate());
    setLabel('');
    setNotes('');
  }

  function startEdit(record: RankingHistoryRow) {
    setEditingId(record.id);
    setCompetitorId(record.competitor_id);
    setKind(record.kind);
    setTournamentId(record.tournament_id ?? '');
    setExtraRuleId(record.extra_rule_id ?? '');
    setDate(record.date);
    setLabel(record.label ?? '');
    setNotes(record.notes ?? '');
    setError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!competitorId) {
      setError('Elige el competidor.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Elige una fecha válida para el resultado.');
      return;
    }
    if (kind === 'participant' && !tournamentId) {
      setError('Elige el torneo en el que participó.');
      return;
    }
    let ruleId = '';
    if (kind === 'extra') {
      ruleId = extraRuleId || admin.config.extras[0]?.id || '';
      if (!ruleId) {
        setError('Primero crea un resultado adicional en la pestaña Puntuación.');
        return;
      }
    }
    const payload = {
      kind,
      tournament_id: tournamentId || null,
      extra_rule_id: ruleId,
      label: label.trim(),
      notes: notes.trim(),
      date,
    };
    const ok = await run((activePin) =>
      editingId
        ? updateRankingRecord(activePin, editingId, payload, admin.year)
        : addRankingRecord(
            activePin,
            { ...payload, competitor_id: competitorId } as RecordInput,
            admin.year,
          ),
    );
    if (ok) resetForm();
  }

  async function handleDelete(record: RankingHistoryRow) {
    if (busy) return;
    if (!window.confirm(`¿Eliminar el resultado de ${record.competitor_name}?`)) return;
    const ok = await run((activePin) => removeRankingRecord(activePin, record.id, admin.year));
    if (ok && editingId === record.id) resetForm();
  }

  const sorted = useMemo(
    () =>
      admin.records
        .slice()
        .sort((a, b) => b.date.localeCompare(a.date) || a.competitor_name.localeCompare(b.competitor_name, 'es')),
    [admin.records],
  );

  return (
    <div className="space-y-4">
      <form onSubmit={(event) => void handleSubmit(event)} className={sectionCard}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold uppercase tracking-[0.16em] text-gold-300">
            {editingId ? 'Corregir resultado' : 'Registrar resultado'}
          </h3>
          {editingId && (
            <button type="button" onClick={resetForm} disabled={busy} className={ghostButton}>
              <X className="h-3.5 w-3.5" />
              Cancelar
            </button>
          )}
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Competidor">
            <select
              className={inputClass}
              value={competitorId}
              onChange={(event) => setCompetitorId(event.target.value)}
              disabled={Boolean(editingId)}
            >
              <option value="">Elige el competidor</option>
              {admin.competitors.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tipo de resultado">
            <select
              className={inputClass}
              value={kind}
              onChange={(event) => setKind(event.target.value)}
            >
              {admin.kinds.map((row) => (
                <option key={row.key} value={row.key}>
                  {row.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {editingId && (
          <p className="text-[11px] text-ink-500">
            Competidor: <span className="text-ink-300">{competitorName.get(competitorId) ?? '—'}</span>{' '}
            (para cambiarlo, elimina el resultado y regístralo de nuevo)
          </p>
        )}

        {kind === 'extra' && (
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Resultado adicional">
              <select
                className={inputClass}
                value={extraRuleId || admin.config.extras[0]?.id || ''}
                onChange={(event) => setExtraRuleId(event.target.value)}
              >
                {admin.config.extras.length === 0 && (
                  <option value="">Sin resultados configurados</option>
                )}
                {admin.config.extras.map((rule) => (
                  <option key={rule.id} value={rule.id}>
                    {rule.label} (+{rule.points} pts)
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Detalle (opcional)">
              <input
                className={inputClass}
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="Ej: Mejor técnica"
                maxLength={80}
                autoComplete="off"
              />
            </Field>
          </div>
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <Field label={kind === 'participant' ? 'Torneo' : 'Torneo (opcional)'}>
            <select
              className={inputClass}
              value={tournamentId}
              onChange={(event) => setTournamentId(event.target.value)}
            >
              <option value="">
                {kind === 'participant' ? 'Elige el torneo' : 'Sin torneo'}
              </option>
              {admin.tournaments.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Fecha">
            <input
              type="date"
              className={inputClass}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
        </div>

        {admin.tournaments.length === 0 && (
          <p className="text-[11px] text-ink-500">
            No hay torneos todavía: créalos en la pestaña Torneos para registrar participaciones.
          </p>
        )}

        <Field label="Notas (opcional)">
          <textarea
            className={`${inputClass} min-h-[64px] resize-y`}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Ej: Final de categoría, rival de Caracas…"
            maxLength={300}
          />
        </Field>

        <button type="submit" disabled={busy} className={`${primaryButton} w-full`}>
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : editingId ? (
            <Save className="h-4 w-4" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          {editingId ? 'Guardar corrección' : 'Registrar resultado'}
        </button>
      </form>

      <div className="space-y-2">
        <h3 className="font-display text-sm font-bold uppercase tracking-[0.16em] text-gold-300">
          Resultados registrados ({sorted.length})
        </h3>
        {sorted.length === 0 && (
          <p className="rounded-xl border border-dashed border-ink-700 px-4 py-6 text-center text-sm text-ink-400">
            Todavía no hay resultados registrados.
          </p>
        )}
        {sorted.map((row) => (
          <div
            key={row.id}
            className={`rounded-xl border bg-ink-950/60 px-3 py-2.5 ${
              editingId === row.id ? 'border-gold-500/60' : 'border-ink-800'
            }`}
          >
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink-100">{row.competitor_name}</p>
                <p className="text-xs text-ink-300">
                  {row.kind_label}
                  {row.tournament_name ? ` · ${row.tournament_name}` : ''}
                </p>
                {row.kind === 'extra' && row.label && (
                  <p className="text-xs text-gold-300">{row.label}</p>
                )}
                <p className="mt-0.5 text-[11px] text-ink-500">{formatRecordDate(row.date)}</p>
                {row.notes && <p className="mt-0.5 text-xs text-ink-400">{row.notes}</p>}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1.5">
                <span className="rounded-full bg-gold-500/15 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-gold-300">
                  +{row.points} pts
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => startEdit(row)}
                    disabled={busy}
                    className={ghostButton}
                    aria-label={`Editar resultado de ${row.competitor_name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(row)}
                    disabled={busy}
                    className={`${ghostButton} hover:border-red-400/50 hover:text-red-300`}
                    aria-label={`Eliminar resultado de ${row.competitor_name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------- puntuación ------------------------------- */

function parsePoints(value: string): number | null {
  const clean = value.trim();
  if (!/^\d{1,3}$/.test(clean)) return null;
  return Number(clean);
}

function PointsTab({ admin, pin, busy, run, setError }: TabProps) {
  const [tournament, setTournament] = useState(String(admin.config.tournament));
  const [win, setWin] = useState(String(admin.config.win));
  const [loss, setLoss] = useState(String(admin.config.loss));
  const [extras, setExtras] = useState<{ id: string; label: string; points: string }[]>(() =>
    admin.config.extras.map((rule) => ({ id: rule.id, label: rule.label, points: String(rule.points) })),
  );

  useEffect(() => {
    setTournament(String(admin.config.tournament));
    setWin(String(admin.config.win));
    setLoss(String(admin.config.loss));
    setExtras(
      admin.config.extras.map((rule) => ({
        id: rule.id,
        label: rule.label,
        points: String(rule.points),
      })),
    );
  }, [admin.config]);

  function updateExtra(index: number, patch: Partial<{ label: string; points: string }>) {
    setExtras((rows) => rows.map((row, position) => (position === index ? { ...row, ...patch } : row)));
  }

  function addExtra() {
    setExtras((rows) => [...rows, { id: '', label: '', points: '0' }]);
  }

  function removeExtra(index: number) {
    setExtras((rows) => rows.filter((_, position) => position !== index));
  }

  function applyDefaults() {
    const defaults = admin.defaults;
    setTournament(String(defaults.tournament));
    setWin(String(defaults.win));
    setLoss(String(defaults.loss));
    setExtras(
      defaults.extras.map((rule) => ({ id: rule.id, label: rule.label, points: String(rule.points) })),
    );
    setError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const tournamentPts = parsePoints(tournament);
    const winPts = parsePoints(win);
    const lossPts = parsePoints(loss);
    if (tournamentPts === null || winPts === null || lossPts === null) {
      setError('Los puntos deben ser números enteros entre 0 y 999.');
      return;
    }
    const cleanExtras: { id: string; label: string; points: number }[] = [];
    for (const rule of extras) {
      const cleanLabel = rule.label.trim();
      const points = parsePoints(rule.points);
      if (cleanLabel.length < 2 || points === null) {
        setError('Cada resultado adicional necesita un nombre y puntos enteros entre 0 y 999.');
        return;
      }
      cleanExtras.push({ id: rule.id, label: cleanLabel, points });
    }
    const config: RankingConfig = {
      tournament: tournamentPts,
      win: winPts,
      loss: lossPts,
      extras: cleanExtras,
    };
    await run((activePin) => saveRankingConfig(activePin, config, admin.year));
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className={sectionCard}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-sm font-bold uppercase tracking-[0.16em] text-gold-300">
          Puntos por resultado
        </h3>
        <button
          type="button"
          onClick={applyDefaults}
          disabled={busy}
          className={ghostButton}
        >
          Usar valores por defecto
        </button>
      </div>
      <p className="text-xs leading-relaxed text-ink-400">
        El ranking se recalcula solo: cada resultado suma los puntos vigentes en el momento de
        guardar. Si cambias la puntuación, se actualiza el total de todos los resultados
        registrados y se reordenan las posiciones.
      </p>

      <div className="grid grid-cols-3 gap-2">
        <Field label="Torneo">
          <input
            type="number"
            min={0}
            max={999}
            step={1}
            inputMode="numeric"
            className={inputClass}
            value={tournament}
            onChange={(event) => setTournament(event.target.value)}
          />
        </Field>
        <Field label="Victoria">
          <input
            type="number"
            min={0}
            max={999}
            step={1}
            inputMode="numeric"
            className={inputClass}
            value={win}
            onChange={(event) => setWin(event.target.value)}
          />
        </Field>
        <Field label="Derrota">
          <input
            type="number"
            min={0}
            max={999}
            step={1}
            inputMode="numeric"
            className={inputClass}
            value={loss}
            onChange={(event) => setLoss(event.target.value)}
          />
        </Field>
      </div>

      <div className="space-y-2">
        <span className={labelClass}>Otros resultados</span>
        {extras.length === 0 && (
          <p className="text-xs text-ink-500">
            Puedes agregar premios o logros que otorguen puntos, como "Mejor técnica" o "Champion
            del torneo".
          </p>
        )}
        {extras.map((rule, index) => (
          <div key={`extra-${index}-${rule.id}`} className="flex items-end gap-2">
            <label className="block flex-1">
              <span className={labelClass}>Nombre</span>
              <input
                className={inputClass}
                value={rule.label}
                onChange={(event) => updateExtra(index, { label: event.target.value })}
                placeholder="Ej: Mejor técnica"
                maxLength={60}
                autoComplete="off"
              />
            </label>
            <label className="block w-24">
              <span className={labelClass}>Puntos</span>
              <input
                type="number"
                min={0}
                max={999}
                step={1}
                inputMode="numeric"
                className={inputClass}
                value={rule.points}
                onChange={(event) => updateExtra(index, { points: event.target.value })}
              />
            </label>
            <button
              type="button"
              onClick={() => removeExtra(index)}
              disabled={busy}
              className={`${ghostButton} mb-0.5 hover:border-red-400/50 hover:text-red-300`}
              aria-label="Quitar resultado adicional"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        <button type="button" onClick={addExtra} disabled={busy} className={ghostButton}>
          <Plus className="h-3.5 w-3.5" />
          Agregar resultado adicional
        </button>
      </div>

      <button type="submit" disabled={busy} className={`${primaryButton} w-full`}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        Guardar puntuación
      </button>
    </form>
  );
}

/* --------------------------------- modal ---------------------------------- */

export default function RankingAdminModal({
  savedPin,
  onSavePin,
  onChanged,
  onClose,
}: RankingAdminModalProps) {
  const [pin, setPin] = useState(savedPin ?? '');
  const [pinDraft, setPinDraft] = useState('');
  const [admin, setAdmin] = useState<RankingAdminData | null>(null);
  const [loading, setLoading] = useState(Boolean(savedPin));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<AdminSection>('competitors');

  useEffect(() => {
    if (!savedPin) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const payload = await loadRankingAdmin(savedPin);
        if (!cancelled) {
          setAdmin(payload);
          setPin(savedPin);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setAdmin(null);
          setError(
            err instanceof Error && err.message
              ? err.message
              : 'No pudimos entrar al panel con el código guardado.',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [savedPin]);

  async function handlePinSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    const clean = pinDraft.trim();
    if (!clean) {
      setError('Escribe el código del sensei.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const payload = await loadRankingAdmin(clean);
      setAdmin(payload);
      setPin(clean);
      setPinDraft('');
      onSavePin(clean);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'No pudimos validar el código.');
    } finally {
      setLoading(false);
    }
  }

  async function run(action: (activePin: string) => Promise<RankingAdminPayload>): Promise<boolean> {
    if (!pin || busy) return false;
    setBusy(true);
    setError(null);
    try {
      const payload = await action(pin);
      setAdmin(payload);
      onChanged?.();
      return true;
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'No pudimos guardar el cambio. Inténtalo de nuevo.',
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  const sections: { key: AdminSection; label: string; icon: typeof Users }[] = [
    { key: 'competitors', label: 'Competidores', icon: Users },
    { key: 'tournaments', label: 'Torneos', icon: CalendarDays },
    { key: 'results', label: 'Resultados', icon: Award },
    { key: 'config', label: 'Puntuación', icon: Settings2 },
  ];

  const tabProps: TabProps | null = admin ? { admin, pin, busy, run, setError } : null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4">
      <div
        className="absolute inset-0 bg-black/85 backdrop-blur-sm"
        onClick={busy ? undefined : onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Panel del sensei"
        className="animate-fade-up relative flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-gold-500/30 bg-ink-900 shadow-2xl sm:rounded-2xl"
      >
        <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-gold-700/0 via-gold-400 to-gold-700/0" />
        <header className="flex items-center gap-3 border-b border-gold-500/20 px-4 py-3.5 sm:px-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-500/40 bg-gold-500/10 text-gold-300">
            <Lock className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="gold-text font-display text-lg font-bold uppercase leading-none tracking-[0.1em]">
              Panel del sensei
            </h2>
            <p className="mt-1 text-[11px] text-ink-400">
              Ranking de competidores · Temporada {admin?.year ?? new Date().getFullYear()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-full p-1.5 text-ink-400 transition hover:bg-ink-800 hover:text-gold-300 disabled:opacity-50"
            aria-label="Cerrar panel"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        {error && (
          <div className="mx-4 mt-3 flex items-start gap-2 rounded-lg border border-vermilion-500/40 bg-vermilion-900/20 px-3 py-2 text-xs text-vermilion-200 sm:mx-5">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        )}

        {!admin && (
          <div className="px-5 py-6 sm:px-7">
            {loading ? (
              <div className="flex items-center justify-center gap-3 py-8 text-sm text-ink-400">
                <Loader2 className="h-5 w-5 animate-spin text-gold-500" />
                Validando código…
              </div>
            ) : (
              <form onSubmit={(event) => void handlePinSubmit(event)} className="space-y-3">
                <p className="text-sm leading-relaxed text-ink-400">
                  Los alumnos solo pueden consultar el ranking. Para agregar competidores, torneos,
                  resultados o cambiar la puntuación escribe el código del sensei.
                </p>
                <Field label="Código del sensei">
                  <input
                    type="password"
                    className={inputClass}
                    value={pinDraft}
                    onChange={(event) => setPinDraft(event.target.value)}
                    placeholder="••••••"
                    autoComplete="current-password"
                    autoFocus
                  />
                </Field>
                <button type="submit" className={`${primaryButton} w-full`}>
                  <Lock className="h-4 w-4" />
                  Entrar al panel
                </button>
              </form>
            )}
          </div>
        )}

        {admin && tabProps && (
          <>
            <div className="grid grid-cols-4 gap-1 px-4 pt-3 sm:px-5">
              {sections.map((item) => {
                const Icon = item.icon;
                const active = section === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setSection(item.key)}
                    aria-pressed={active}
                    className={`flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[10px] font-semibold uppercase tracking-wider transition ${
                      active
                        ? 'bg-gradient-to-r from-gold-600 to-gold-400 text-ink-950'
                        : 'text-ink-300 hover:bg-gold-500/10 hover:text-gold-200'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="scrollbar-gold mt-3 flex-1 overflow-y-auto px-4 pb-5 sm:px-5">
              {section === 'competitors' && <CompetitorsTab {...tabProps} />}
              {section === 'tournaments' && <TournamentsTab {...tabProps} />}
              {section === 'results' && <ResultsTab {...tabProps} />}
              {section === 'config' && <PointsTab {...tabProps} />}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
