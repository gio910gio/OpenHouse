import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/** OPTIONS / არა-POST მოთხოვნაზე აბრუნებს პასუხს, დანარჩენზე null-ს. */
export function preflight(request: Request): Response | null {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  return null;
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await request.json();
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? body as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

const url = Deno.env.get('SUPABASE_URL') ?? '';
const options = { auth: { persistSession: false, autoRefreshToken: false } };

/** სრული უფლების კლიენტი — მხოლოდ სერვერზე. */
export const adminClient = () => createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', options);
export const anonClient = () => createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', options);

export type Profile = {
  id: string;
  personalNumber: string;
  role: string;
  accessOk: boolean;
  mustChangePassword: boolean;
};

/** ვინ იძახებს. ტოკენს, სესიას და წვდომას ბაზა ამოწმებს (session_profile). */
export async function getCaller(request: Request) {
  const authorization = request.headers.get('Authorization') ?? '';
  if (!authorization) return null;
  const client = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    ...options, global: { headers: { Authorization: authorization } },
  });
  const { data, error } = await client.rpc('session_profile');
  if (error || !data) return null;
  const profile = data as Profile;
  return profile.accessOk ? { profile, client } : null;
}

export function passwordProblem(password: string): string | null {
  if (password.length < 6) return 'პაროლი უნდა იყოს მინიმუმ 6 სიმბოლო';
  if (password.length > 72) return 'პაროლი ძალიან გრძელია';
  if (!/^[!-~]+$/.test(password)) return 'პაროლში მხოლოდ ინგლისური ასოები, ციფრები და ნიშნებია დასაშვები';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return 'პაროლში უნდა იყოს დიდი და პატარა ლათინური ასო, ციფრი და სპეციალური სიმბოლო';
  }
  return null;
}
