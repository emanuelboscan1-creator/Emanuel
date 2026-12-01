import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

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
}
