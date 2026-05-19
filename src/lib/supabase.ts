import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

type SupabaseClient = ReturnType<typeof createClient>;

const unconfiguredSupabase = {
  from() {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.');
  },
} as unknown as SupabaseClient;

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : unconfiguredSupabase;

export async function testConnection(): Promise<{ ok: boolean; table: string; count: number | null; error?: string }> {
  const { count, error } = await supabase
    .from('employees')
    .select('*', { count: 'exact', head: true });
  if (error) return { ok: false, table: 'employees', count: null, error: error.message };
  return { ok: true, table: 'employees', count: count ?? 0 };
}
