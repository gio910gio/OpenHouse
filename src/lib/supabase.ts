import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase environment variables');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export async function testConnection(): Promise<{ ok: boolean; table: string; count: number | null; error?: string }> {
  const { count, error } = await supabase
    .from('employees')
    .select('*', { count: 'exact', head: true });
  if (error) return { ok: false, table: 'employees', count: null, error: error.message };
  return { ok: true, table: 'employees', count: count ?? 0 };
}
