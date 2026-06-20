type JsonRecord = Record<string, unknown>;

const EAPI_AUTH_URL = 'https://eapi.rs.ge/Users/Authenticate';
const EAPI_PERSON_URL = 'https://eapi.rs.ge/Employees/GetEmployeeInfoFromPublic';
const REQUEST_TIMEOUT_MS = 10_000;

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: JsonRecord, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] ?? '',
    lastName: parts.slice(1).join(' '),
  };
}

async function fetchJson(url: string, init: RequestInit): Promise<JsonRecord | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) return null;

    const body: unknown = await response.json();
    return isRecord(body) ? body : null;
  } finally {
    clearTimeout(timeout);
  }
}

async function getEapiToken(username: string, password: string): Promise<string> {
  const response = await fetchJson(EAPI_AUTH_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify({
      AUTH_TYPE: 0,
      DEVICE_CODE: null,
      PASSWORD: password,
      USERNAME: username,
    }),
  });

  const data = response && isRecord(response.DATA) ? response.DATA : null;
  return typeof data?.ACCESS_TOKEN === 'string' ? data.ACCESS_TOKEN.trim() : '';
}

async function getPersonFullName(token: string, personalNumber: string): Promise<string> {
  const response = await fetchJson(EAPI_PERSON_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=utf-8',
      Origin: 'https://eservices.rs.ge',
      Referer: 'https://eservices.rs.ge/',
    },
    body: JSON.stringify(personalNumber),
  });

  const data = response && isRecord(response.DATA) ? response.DATA : null;
  return typeof data?.FULLNAME === 'string' ? data.FULLNAME.trim() : '';
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let body: JsonRecord;
  try {
    const parsed: unknown = await request.json();
    body = isRecord(parsed) ? parsed : {};
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const personalNumber = typeof body.personalNumber === 'string' ? body.personalNumber.trim() : '';
  if (!/^\d{11}$/.test(personalNumber)) {
    return json({ error: 'პ/ნ უნდა იყოს 11 ციფრი' }, 400);
  }

  const username = Deno.env.get('EAPI_USER')?.trim() ?? '';
  const password = Deno.env.get('EAPI_PASS')?.trim() ?? '';
  if (!username || !password) {
    return json({ error: 'პირადი ნომრის ძებნა არ არის კონფიგურირებული' });
  }

  try {
    const token = await getEapiToken(username, password);
    if (!token) {
      return json({ error: 'RS.GE სერვისთან ავტორიზაცია ვერ მოხერხდა' });
    }

    const fullName = await getPersonFullName(token, personalNumber);
    if (!fullName) return json({ found: false, firstName: '', lastName: '' });

    const person = splitFullName(fullName);
    return json({ found: true, ...person });
  } catch {
    return json({ error: 'RS.GE სერვისთან დაკავშირება ვერ მოხერხდა' });
  }
});
