/**
 * Ranking de competidores: capa de datos.
 *
 * Todo pasa por el servidor del dojo (`/api/ranking`), así que los puntos y
 * las posiciones son los mismos en todos los teléfonos y sobreviven aunque se
 * cierre la app o se cambie de dispositivo.
 *
 * Cualquiera puede CONSULTAR el ranking. Solo la cuenta SENPAI con su sesión
 * abierta y el código del sensei (`x-teacher-pin`) puede registrar
 * competidores, torneos, resultados o cambiar la puntuación.
 */

import { getAccountToken } from '@/lib/account';

export interface RankingConfig {
  tournament: number;
  win: number;
  loss: number;
  extras: { id: string; label: string; points: number }[];
}

export interface RankingCompetitorRow {
  id: string;
  name: string;
  avatar: string;
  category: string;
  gender: string;
  tournaments: number;
  wins: number;
  losses: number;
  points: number;
  position: number;
  position_label: string;
}

export interface RankingGenderGroup {
  key: string;
  label: string;
  competitors: RankingCompetitorRow[];
}

export interface RankingCategoryGroup {
  key: string;
  label: string;
  genders: RankingGenderGroup[];
}

export interface RankingHistoryRow {
  id: string;
  competitor_id: string;
  competitor_name: string;
  tournament_id: string | null;
  tournament_name: string;
  kind: string;
  kind_label: string;
  extra_rule_id: string;
  label: string;
  notes: string;
  date: string;
  points: number;
}

export interface RankingKindOption {
  key: string;
  label: string;
}

export interface RankingPublicData {
  time_zone: string;
  year: number;
  years: number[];
  config: RankingConfig;
  kinds: RankingKindOption[];
  categories: RankingCategoryGroup[];
  history: RankingHistoryRow[];
}

export interface RankingCompetitorAdmin {
  id: string;
  name: string;
  category: string;
  gender: string;
  avatar: string;
}

export interface RankingTournament {
  id: string;
  name: string;
  date: string;
}

export interface RankingAdminData {
  time_zone: string;
  year: number;
  years: number[];
  config: RankingConfig;
  defaults: RankingConfig;
  kinds: RankingKindOption[];
  categories: { key: string; label: string }[];
  genders: { key: string; label: string }[];
  competitors: RankingCompetitorAdmin[];
  tournaments: RankingTournament[];
  records: RankingHistoryRow[];
}

export interface RankingAdminPayload extends RankingAdminData {
  ok?: boolean;
  id?: string;
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return '';
  }
}

function rankingQuery(year?: number | null): string {
  const params = new URLSearchParams();
  const tz = browserTimeZone();
  if (tz) params.set('tz', tz);
  if (year) params.set('year', String(year));
  const query = params.toString();
  return query ? `?${query}` : '';
}

async function request<T>(path: string, init?: RequestInit, pin?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        // La sesión va en todas las peticiones: el servidor comprueba aquí que
        // la cuenta sea SENPAI y además valida el código del sensei.
        ...(getAccountToken() ? { 'x-user-token': String(getAccountToken()) } : {}),
        ...(pin ? { 'x-teacher-pin': pin } : {}),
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

/** Ranking público del año (solo lectura). */
export async function loadRanking(year?: number | null): Promise<RankingPublicData> {
  return request<RankingPublicData>(`/api/ranking${rankingQuery(year)}`, { cache: 'no-store' });
}

/** Panel del sensei: incluye competidores, torneos y resultados sin calcular. */
export async function loadRankingAdmin(
  pin: string,
  year?: number | null,
): Promise<RankingAdminPayload> {
  return request<RankingAdminPayload>(
    `/api/ranking/admin${rankingQuery(year)}`,
    { cache: 'no-store' },
    pin,
  );
}

export async function saveRankingConfig(
  pin: string,
  config: RankingConfig,
  year?: number | null,
): Promise<RankingAdminPayload> {
  return request<RankingAdminPayload>(
    `/api/ranking/config${rankingQuery(year)}`,
    { method: 'PUT', body: JSON.stringify(config) },
    pin,
  );
}

export interface CompetitorInput {
  name: string;
  category: string;
  gender: string;
  avatar: string;
}

export async function addCompetitor(
  pin: string,
  input: CompetitorInput,
  year?: number | null,
): Promise<RankingAdminPayload> {
  return request<RankingAdminPayload>(
    `/api/ranking/competitors${rankingQuery(year)}`,
    { method: 'POST', body: JSON.stringify(input) },
    pin,
  );
}

export async function updateCompetitor(
  pin: string,
  id: string,
  input: Partial<CompetitorInput>,
  year?: number | null,
): Promise<RankingAdminPayload> {
  return request<RankingAdminPayload>(
    `/api/ranking/competitors/${encodeURIComponent(id)}${rankingQuery(year)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
    pin,
  );
}

export async function removeCompetitor(
  pin: string,
  id: string,
  year?: number | null,
): Promise<RankingAdminPayload> {
  return request<RankingAdminPayload>(
    `/api/ranking/competitors/${encodeURIComponent(id)}${rankingQuery(year)}`,
    { method: 'DELETE' },
    pin,
  );
}

export interface TournamentInput {
  name: string;
  date: string;
}

export async function addTournament(
  pin: string,
  input: TournamentInput,
  year?: number | null,
): Promise<RankingAdminPayload> {
  return request<RankingAdminPayload>(
    `/api/ranking/tournaments${rankingQuery(year)}`,
    { method: 'POST', body: JSON.stringify(input) },
    pin,
  );
}

export async function updateTournament(
  pin: string,
  id: string,
  input: Partial<TournamentInput>,
  year?: number | null,
): Promise<RankingAdminPayload> {
  return request<RankingAdminPayload>(
    `/api/ranking/tournaments/${encodeURIComponent(id)}${rankingQuery(year)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
    pin,
  );
}

export async function removeTournament(
  pin: string,
  id: string,
  year?: number | null,
): Promise<RankingAdminPayload> {
  return request<RankingAdminPayload>(
    `/api/ranking/tournaments/${encodeURIComponent(id)}${rankingQuery(year)}`,
    { method: 'DELETE' },
    pin,
  );
}

export interface RecordInput {
  competitor_id: string;
  kind: string;
  tournament_id: string | null;
  extra_rule_id: string;
  label: string;
  notes: string;
  date: string;
}

export async function addRankingRecord(
  pin: string,
  input: RecordInput,
  year?: number | null,
): Promise<RankingAdminPayload> {
  return request<RankingAdminPayload>(
    `/api/ranking/records${rankingQuery(year)}`,
    { method: 'POST', body: JSON.stringify(input) },
    pin,
  );
}

export async function updateRankingRecord(
  pin: string,
  id: string,
  input: Partial<Omit<RecordInput, 'competitor_id'>>,
  year?: number | null,
): Promise<RankingAdminPayload> {
  return request<RankingAdminPayload>(
    `/api/ranking/records/${encodeURIComponent(id)}${rankingQuery(year)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
    pin,
  );
}

export async function removeRankingRecord(
  pin: string,
  id: string,
  year?: number | null,
): Promise<RankingAdminPayload> {
  return request<RankingAdminPayload>(
    `/api/ranking/records/${encodeURIComponent(id)}${rankingQuery(year)}`,
    { method: 'DELETE' },
    pin,
  );
}

/** Fecha YYYY-MM-DD del teléfono (para valores por defecto). */
export function todayLocalDate(): string {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Fecha corta legible: "16 dic 2026". */
export function formatRecordDate(value: string): string {
  const [year, month, day] = String(value ?? '').split('-').map(Number);
  if (!year || !month || !day) return value;
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString('es-VE', { day: '2-digit', month: 'short', year: 'numeric' });
}
