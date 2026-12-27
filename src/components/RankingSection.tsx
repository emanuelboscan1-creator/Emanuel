import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CircleAlert,
  Crown,
  Loader2,
  Lock,
  RefreshCw,
  Trophy,
  X,
} from 'lucide-react';
import RankingAdminModal from '@/components/RankingAdminModal';
import { initials } from '@/lib/format';
import {
  formatRecordDate,
  loadRanking,
  type RankingCompetitorRow,
  type RankingHistoryRow,
  type RankingPublicData,
} from '@/lib/ranking';

interface RankingSectionProps {
  savedPin: string | null;
  onSavePin: (pin: string) => void;
  /** Solo la cuenta SENPAI ve el panel de administración del ranking. */
  isSenpai: boolean;
}

/** Círculo de foto de perfil; si el competidor no tiene foto, muestra sus iniciales. */
function Avatar({
  name,
  avatar,
  className = 'h-10 w-10',
  textClassName = 'text-sm',
}: {
  name: string;
  avatar: string;
  className?: string;
  textClassName?: string;
}) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-gold-500/40 bg-ink-900 font-display font-bold text-gold-300 ${className}`}
    >
      {avatar ? (
        <img src={avatar} alt="" className="h-full w-full object-cover" />
      ) : (
        <span className={textClassName}>{initials(name)}</span>
      )}
    </span>
  );
}

/**
 * Sección "Ranking de Competidores".
 *
 * Cualquiera puede consultar el ranking; solo el sensei, con su código, puede
 * registrar torneos, resultados y puntuación desde el panel.
 */
export default function RankingSection({ savedPin, onSavePin, isSenpai }: RankingSectionProps) {
  const [data, setData] = useState<RankingPublicData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [categoryKey, setCategoryKey] = useState('ninos');
  const [genderKey, setGenderKey] = useState('masculino');
  const [adminOpen, setAdminOpen] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<RankingCompetitorRow | null>(null);

  const load = useCallback(async (year?: number | null) => {
    setLoading(true);
    setError(null);
    try {
      setData(await loadRanking(year));
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'No pudimos cargar el ranking. Inténtalo de nuevo.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const category = useMemo(
    () => data?.categories.find((row) => row.key === categoryKey) ?? data?.categories[0] ?? null,
    [data, categoryKey],
  );
  const genderGroup = useMemo(
    () => category?.genders.find((row) => row.key === genderKey) ?? category?.genders[0] ?? null,
    [category, genderKey],
  );
  const rows = genderGroup?.competitors ?? [];
  const top3 = rows.slice(0, 3);
  const rest = rows.slice(3);

  const config = data?.config;
  const history = useMemo(() => {
    if (!data || !historyTarget) return [];
    return data.history
      .filter((row) => row.competitor_id === historyTarget.id)
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [data, historyTarget]);

  return (
    <section className="space-y-5">
      <div className="relative overflow-hidden rounded-2xl border border-gold-500/30 bg-ink-900/70 px-5 py-5">
        <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-gold-700/0 via-gold-400 to-gold-700/0" />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-gold-500/40 bg-gold-500/10 text-gold-300">
              <Trophy className="h-6 w-6" />
            </span>
            <div>
              <p className="font-display text-[10px] uppercase tracking-[0.3em] text-gold-600">
                Dojo Kemono
              </p>
              <h2 className="gold-text font-display text-2xl font-bold uppercase leading-none tracking-[0.1em]">
                Ranking de Competidores
              </h2>
              <p className="mt-1 text-xs text-ink-400">
                Temporada {data?.year ?? new Date().getFullYear()}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load(data?.year ?? null)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/40 px-2.5 py-2 text-xs font-semibold uppercase tracking-wider text-gold-300 transition hover:bg-gold-500/10 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
            {isSenpai && (
              <button
                type="button"
                onClick={() => setAdminOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/40 px-2.5 py-2 text-xs font-semibold uppercase tracking-wider text-gold-300 transition hover:bg-gold-500/10"
              >
                <Lock className="h-3.5 w-3.5" />
                Panel del sensei
              </button>
            )}
          </div>
        </div>

        {data && data.years.length > 1 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-500">
              Año
            </span>
            {data.years.map((year) => (
              <button
                key={year}
                type="button"
                onClick={() => void load(year)}
                disabled={loading}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold tabular-nums transition ${
                  year === data.year
                    ? 'border-gold-500/70 bg-gold-500/10 text-gold-200 ring-1 ring-gold-500/40'
                    : 'border-ink-700 bg-ink-950/50 text-ink-300 hover:border-gold-500/40'
                }`}
              >
                {year}
              </button>
            ))}
          </div>
        )}

        {/* Filtros: 3 categorías x 2 ramas = seis rankings independientes. */}
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <div className="flex flex-wrap gap-1.5">
            {(data?.categories ?? []).map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setCategoryKey(option.key)}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold uppercase tracking-wider transition ${
                  option.key === categoryKey
                    ? 'border-gold-500/70 bg-gold-500/10 text-gold-200 ring-1 ring-gold-500/40'
                    : 'border-ink-700 bg-ink-950/50 text-ink-300 hover:border-gold-500/40'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5 sm:justify-end">
            {(category?.genders ?? []).map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setGenderKey(option.key)}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold uppercase tracking-wider transition ${
                  option.key === genderKey
                    ? 'border-gold-500/70 bg-gold-500/10 text-gold-200 ring-1 ring-gold-500/40'
                    : 'border-ink-700 bg-ink-950/50 text-ink-300 hover:border-gold-500/40'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {config && (
          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-500">
            <span className="inline-flex items-center gap-1 text-gold-400">
              <Crown className="h-3.5 w-3.5" />
              Puntuación:
            </span>
            <span>Torneo +{config.tournament}</span>
            <span>· Victoria +{config.win}</span>
            <span>· Derrota +{config.loss}</span>
            {config.extras.map((rule) => (
              <span key={rule.id}>· {rule.label} +{rule.points}</span>
            ))}
          </p>
        )}
      </div>

      {loading && (
        <div className="flex items-center justify-center gap-3 rounded-2xl border border-gold-500/25 bg-ink-900/70 py-16 text-ink-400">
          <Loader2 className="h-6 w-6 animate-spin text-gold-500" />
          Cargando ranking…
        </div>
      )}

      {!loading && error && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-gold-500/30 bg-ink-900/70 px-6 py-12 text-center">
          <CircleAlert className="h-8 w-8 text-gold-500" />
          <p className="text-sm text-ink-300">{error}</p>
          <button
            type="button"
            onClick={() => void load(data?.year ?? null)}
            className="rounded-lg bg-gradient-to-r from-gold-600 to-gold-400 px-4 py-2 text-sm font-bold uppercase tracking-wider text-ink-950 transition hover:brightness-110"
          >
            Reintentar
          </button>
        </div>
      )}

      {!loading && !error && data && (
        <>
          {rows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-ink-700 bg-ink-900/50 px-6 py-14 text-center text-sm text-ink-400">
              Aún no hay competidores registrados en {category?.label ?? 'esta categoría'} ·{' '}
              {genderGroup?.label ?? ''}.
              <span className="mt-1 block text-xs text-ink-500">
                El sensei puede agregarlos desde el panel.
              </span>
            </div>
          ) : (
            <>
              {/* Podio: TOP 1 al centro, TOP 2 a la izquierda y TOP 3 a la derecha. */}
              <div className="grid grid-cols-3 items-end gap-2 sm:gap-3">
                {[
                  { row: top3[1], slot: 2 },
                  { row: top3[0], slot: 1 },
                  { row: top3[2], slot: 3 },
                ].map(({ row, slot }) => {
                  const flavor =
                    slot === 1
                      ? {
                          border: 'border-gold-400/80',
                          glow: 'shadow-gold',
                          accent: 'text-gold-300',
                          chip: 'bg-gradient-to-r from-gold-600 to-gold-300 text-ink-950',
                          height: 'pt-6 pb-4',
                          avatar: 'h-20 w-20 sm:h-24 sm:w-24',
                          avatarText: 'text-2xl',
                        }
                      : slot === 2
                        ? {
                            border: 'border-ink-300/50',
                            glow: '',
                            accent: 'text-ink-200',
                            chip: 'bg-ink-300 text-ink-950',
                            height: 'pt-4 pb-3',
                            avatar: 'h-14 w-14 sm:h-16 sm:w-16',
                            avatarText: 'text-lg',
                          }
                        : {
                            border: 'border-gold-700/70',
                            glow: '',
                            accent: 'text-gold-400',
                            chip: 'bg-gradient-to-r from-gold-700 to-gold-500 text-ink-950',
                            height: 'pt-4 pb-3',
                            avatar: 'h-14 w-14 sm:h-16 sm:w-16',
                            avatarText: 'text-lg',
                          };
                  return (
                    <div
                      key={slot}
                      className={`relative rounded-2xl border bg-ink-900/80 ${flavor.border} ${flavor.glow} ${flavor.height} px-2 text-center sm:px-3`}
                    >
                      {slot === 1 && (
                        <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full border border-gold-400/60 bg-ink-950 px-2 py-0.5 text-gold-300">
                          <Crown className="h-4 w-4" />
                        </span>
                      )}
                      {row ? (
                        <button
                          type="button"
                          onClick={() => setHistoryTarget(row)}
                          className="flex w-full flex-col items-center gap-2 rounded-xl transition hover:brightness-110"
                          aria-label={`Ver historial de ${row.name}`}
                        >
                          <span
                            className={`rounded-full p-[2px] ${
                              slot === 1
                                ? 'bg-gradient-to-b from-gold-200 to-gold-600'
                                : slot === 2
                                  ? 'bg-gradient-to-b from-ink-200 to-ink-500'
                                  : 'bg-gradient-to-b from-gold-500 to-gold-800'
                            }`}
                          >
                            <Avatar
                              name={row.name}
                              avatar={row.avatar}
                              className={flavor.avatar}
                              textClassName={flavor.avatarText}
                            />
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 font-display text-[11px] font-bold uppercase tracking-[0.14em] ${flavor.chip}`}
                          >
                            {row.position_label}
                          </span>
                          <span className="line-clamp-2 min-h-[2.4em] text-sm font-semibold leading-tight text-ink-100">
                            {row.name}
                          </span>
                          <span className={`font-display text-2xl font-bold leading-none ${flavor.accent}`}>
                            {row.points}
                          </span>
                          <span className="text-[10px] uppercase tracking-[0.16em] text-ink-500">
                            puntos
                          </span>
                          <span className="mt-1 grid w-full grid-cols-3 gap-1 text-[10px] leading-tight text-ink-400">
                            <span>
                              <strong className="block text-xs text-ink-200 tabular-nums">
                                {row.tournaments}
                              </strong>
                              Torneos
                            </span>
                            <span>
                              <strong className="block text-xs text-gold-300 tabular-nums">
                                {row.wins}
                              </strong>
                              Ganados
                            </span>
                            <span>
                              <strong className="block text-xs text-ink-300 tabular-nums">
                                {row.losses}
                              </strong>
                              Perdidos
                            </span>
                          </span>
                        </button>
                      ) : (
                        <>
                          <span
                            className={`mx-auto flex items-center justify-center rounded-full border border-dashed border-ink-700 bg-ink-950/60 text-ink-600 ${flavor.avatar}`}
                          >
                            ?
                          </span>
                          <span className={`mt-2 block font-display text-[11px] font-bold uppercase tracking-[0.14em] ${flavor.accent}`}>
                            TOP {slot}
                          </span>
                          <span className="mt-1 block text-xs text-ink-600">Por definir</span>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Del TOP 4 en adelante. */}
              {rest.length > 0 && (
                <div className="overflow-hidden rounded-2xl border border-gold-500/25 bg-ink-900/70">
                  {rest.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => setHistoryTarget(row)}
                      className="flex w-full items-center gap-3 border-b border-ink-800/80 px-3 py-3 text-left transition last:border-b-0 hover:bg-gold-500/5"
                    >
                      <span className="w-14 shrink-0 font-display text-xs font-bold uppercase tracking-[0.12em] text-gold-400">
                        {row.position_label}
                      </span>
                      <Avatar name={row.name} avatar={row.avatar} className="h-10 w-10" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink-100">
                          {row.name}
                        </span>
                        <span className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-ink-400">
                          <span>{row.tournaments} torneos</span>
                          <span>· {row.wins} ganados</span>
                          <span>· {row.losses} perdidos</span>
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-display text-lg font-bold leading-none text-gold-300 tabular-nums">
                          {row.points}
                        </span>
                        <span className="text-[10px] uppercase tracking-[0.15em] text-ink-500">
                          pts
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          <p className="text-center text-[11px] text-ink-600">
            Toca un competidor para ver su historial del año. El ranking se ordena solo de mayor a
            menor puntuación.
          </p>
        </>
      )}

      {/* Historial de un competidor (solo lectura). */}
      {historyTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            onClick={() => setHistoryTarget(null)}
          />
          <div className="animate-fade-up relative max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-gold-500/30 bg-ink-900 p-5 shadow-2xl sm:rounded-2xl">
            <div className="absolute inset-x-0 top-0 h-[3px] rounded-t-2xl bg-gradient-to-r from-gold-700/0 via-gold-400 to-gold-700/0" />
            <button
              type="button"
              onClick={() => setHistoryTarget(null)}
              className="absolute right-4 top-4 rounded-full p-1.5 text-ink-400 transition hover:bg-ink-800 hover:text-gold-300"
              aria-label="Cerrar historial"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-3 pr-8">
              <Avatar
                name={historyTarget.name}
                avatar={historyTarget.avatar}
                className="h-14 w-14"
                textClassName="text-lg"
              />
              <div className="min-w-0">
                <p className="font-display text-xs font-bold uppercase tracking-[0.16em] text-gold-400">
                  {historyTarget.position_label}
                </p>
                <h3 className="truncate text-lg font-semibold text-ink-100">
                  {historyTarget.name}
                </h3>
                <p className="text-[11px] text-ink-400">
                  {historyTarget.tournaments} torneos · {historyTarget.wins} ganados ·{' '}
                  {historyTarget.losses} perdidos
                </p>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between rounded-xl border border-gold-500/30 bg-gold-500/10 px-4 py-3">
              <span className="text-xs font-semibold uppercase tracking-[0.16em] text-gold-300">
                Puntuación acumulada
              </span>
              <span className="font-display text-2xl font-bold text-gold-200 tabular-nums">
                {historyTarget.points} pts
              </span>
            </div>
            <h4 className="mt-5 text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-500">
              Historial {data?.year ?? ''}
            </h4>
            {history.length === 0 ? (
              <p className="mt-2 rounded-xl border border-dashed border-ink-700 px-4 py-6 text-center text-sm text-ink-400">
                Todavía no tiene resultados registrados este año.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {history.map((entry) => (
                  <li
                    key={entry.id}
                    className="rounded-xl border border-ink-800 bg-ink-950/60 px-4 py-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink-100">
                          {entry.kind_label}
                          {entry.tournament_name ? ` · ${entry.tournament_name}` : ''}
                        </p>
                        {(entry.kind === 'extra' || entry.label) && entry.label && (
                          <p className="text-xs text-gold-300">{entry.label}</p>
                        )}
                        <p className="mt-0.5 text-[11px] text-ink-400">
                          {formatRecordDate(entry.date)}
                        </p>
                        {entry.notes && (
                          <p className="mt-1 break-words text-xs text-ink-400">{entry.notes}</p>
                        )}
                      </div>
                      <span className="shrink-0 rounded-full bg-gold-500/15 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-gold-300">
                        +{entry.points} pts
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {isSenpai && adminOpen && (
        <RankingAdminModal
          savedPin={savedPin}
          onSavePin={onSavePin}
          onChanged={() => void load(data?.year ?? null)}
          onClose={() => setAdminOpen(false)}
        />
      )}
    </section>
  );
}

/** Descripción legible de un resultado del historial (para el panel). */
export function historyLabel(entry: RankingHistoryRow): string {
  const parts = [entry.kind_label];
  if (entry.tournament_name) parts.push(entry.tournament_name);
  else if (entry.label) parts.push(entry.label);
  return parts.join(' · ');
}
