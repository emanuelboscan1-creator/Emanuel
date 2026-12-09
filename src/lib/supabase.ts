import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '') as string;
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '') as string;

/**
 * Si faltan las claves el cliente no puede hablar con Supabase.
 * La app lo detecta y funciona en modo demostración (ver `@/lib/store`).
 */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = createClient(
  isSupabaseConfigured ? supabaseUrl : 'https://not-configured.supabase.co',
  isSupabaseConfigured ? supabaseAnonKey : 'not-configured-anon-key',
  { auth: { persistSession: false } },
);

export interface DojoClass {
  id: string;
  title: string;
  instructor: string;
  starts_at: string;
  location: string;
  max_capacity: number;
}

export interface ClassConfirmation {
  id: string;
  class_id: string;
  student_name: string;
  created_at: string;
  /** Cuenta del alumno que confirmó (vacío si confirmó sin cuenta). */
  user_id?: string | null;
  /** Foto de perfil de quien confirmó, si tiene cuenta con foto. */
  avatar?: string;
  /** El servidor lo marca cuando la confirmación se hizo desde este dispositivo. */
  mine?: boolean;
}

/** Tipos de evento que el sensei puede publicar. */
export type EventKind = 'torneo' | 'examen' | 'convivencia';

export interface DojoEvent {
  id: string;
  kind: EventKind;
  /** Etiqueta lista para mostrar: Torneo, Examen de grado, Convivencia. */
  kind_label: string;
  title: string;
  /** Fecha del evento en formato YYYY-MM-DD. */
  date: string;
  hour: number;
  minute: number;
  /** Instante local armado a partir de la fecha y la hora. */
  starts_at: string;
  info: string;
  /** Foto del evento: enlace o imagen comprimida (data URL). Vacío si no tiene. */
  image_url: string;
  created_at: string;
  /** Postulados. Cupos libres: no hay límite de participantes. */
  signup_count: number;
  /** El servidor lo marca cuando el evento ya comenzó. */
  past: boolean;
}

export interface EventSignup {
  id: string;
  event_id: string;
  student_name: string;
  created_at: string;
  /** Cuenta del alumno postulado, cuando tiene perfil. */
  user_id?: string | null;
  /** Foto de perfil de quien se postuló. */
  avatar?: string;
  /** El servidor lo marca cuando la postulación se hizo desde este dispositivo. */
  mine?: boolean;
}
