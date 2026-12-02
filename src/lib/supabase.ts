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
  /** El servidor lo marca cuando la confirmación se hizo desde este dispositivo. */
  mine?: boolean;
}
