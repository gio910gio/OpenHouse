import { adminClient, anonClient, json, preflight, readBody } from '../_shared/http.ts';

const WRONG = 'პირადი ნომერი ან პაროლი არასწორია';

Deno.serve(async (request: Request) => {
  const early = preflight(request);
  if (early) return early;

  const body = await readBody(request);
  const personalNumber = typeof body.personalNumber === 'string' ? body.personalNumber.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!/^\d{11}$/.test(personalNumber) || !password) return json({ error: WRONG }, 401);

  const admin = adminClient();
  const { data: attempt, error: attemptError } = await admin.rpc('login_begin', { p_personal_number: personalNumber });
  if (attemptError || !attempt) return json({ error: 'შესვლა დროებით მიუწვდომელია' }, 500);
  if (attempt.locked) {
    return json({ error: `ბევრი არასწორი მცდელობა. სცადეთ ${attempt.minutes} წუთში` }, 429);
  }
  if (!attempt.email) return json({ error: WRONG }, 401);

  const { data, error } = await anonClient().auth.signInWithPassword({ email: attempt.email, password });
  if (error || !data.session) return json({ error: WRONG }, 401);

  // პაროლი სწორია: მცდელობების მთვლელი ნულდება, სხვა სესიები უქმდება
  if (!attempt.accessOk) {
    await admin.auth.admin.signOut(data.session.access_token, 'global');
    return json({ error: 'თქვენი წვდომა გათიშულია. მიმართეთ მენეჯერს' }, 403);
  }
  await admin.rpc('login_success', { p_personal_number: personalNumber });
  await admin.auth.admin.signOut(data.session.access_token, 'others');

  return json({
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
  });
});
