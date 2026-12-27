import { adminClient, anonClient, getCaller, json, passwordProblem, preflight, readBody } from '../_shared/http.ts';

/** ტექნიკური მისამართი Supabase Auth-ისთვის; ამაზე წერილი არ იგზავნება. */
const loginEmail = (employeeId: string) => `${employeeId}@login.openhouse.internal`;

function randomInt(max: number): number {
  const limit = 256 - (256 % max);
  const buf = new Uint8Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % max;
}
const pick = (chars: string) => chars[randomInt(chars.length)];

/** დროებითი პაროლი: 12 სიმბოლო, ერთმანეთში ასარევი ნიშნების (0/O, 1/l/I) გარეშე. */
function temporaryPassword(): string {
  const sets = ['ABCDEFGHJKMNPQRSTUVWXYZ', 'abcdefghjkmnpqrstuvwxyz', '23456789', '#%+=?@'];
  const chars = sets.map(pick);
  while (chars.length < 12) chars.push(pick(sets[0] + sets[1] + sets[2]));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

Deno.serve(async (request: Request) => {
  const early = preflight(request);
  if (early) return early;

  const caller = await getCaller(request);
  if (!caller) return json({ error: 'საჭიროა შესვლა' }, 401);
  const body = await readBody(request);
  const admin = adminClient();

  // საკუთარი პაროლის შეცვლა (პირველი შესვლა ან პარამეტრები)
  if (body.action === 'set_password') {
    const password = typeof body.password === 'string' ? body.password : '';
    const problem = passwordProblem(password);
    if (problem) return json({ error: problem }, 400);

    const { data: me } = await admin.from('employees').select('auth_user_id').eq('id', caller.profile.id).single();
    if (!me?.auth_user_id) return json({ error: 'ანგარიში ვერ მოიძებნა' }, 404);

    const { data: attempt } = await admin.rpc('login_begin', { p_personal_number: caller.profile.personalNumber });
    if (!attempt || attempt.locked || !attempt.email) {
      return json({ error: 'ბევრი მცდელობა. სცადეთ მოგვიანებით' }, 429);
    }
    const tryPassword = async (value: string) => {
      const { data } = await anonClient().auth.signInWithPassword({ email: attempt.email, password: value });
      if (data.session) await admin.auth.admin.signOut(data.session.access_token, 'local');
      return !!data.session;
    };
    if (caller.profile.mustChangePassword) {
      if (await tryPassword(password)) return json({ error: 'ახალი პაროლი დროებითისგან უნდა განსხვავდებოდეს' }, 400);
    } else {
      const current = typeof body.currentPassword === 'string' ? body.currentPassword : '';
      if (!current || !(await tryPassword(current))) return json({ error: 'მიმდინარე პაროლი არასწორია' }, 400);
    }

    const { error } = await admin.auth.admin.updateUserById(me.auth_user_id, { password });
    if (error) return json({ error: 'პაროლი ვერ შეიცვალა' }, 500);
    const { error: flagError } = await admin.from('employees').update({ must_change_password: false }).eq('id', caller.profile.id);
    if (flagError) return json({ error: 'პაროლი ვერ შეიცვალა' }, 500);
    await admin.rpc('login_success', { p_personal_number: caller.profile.personalNumber });
    await admin.from('audit_log').insert({
      actor_pn: caller.profile.personalNumber, actor_role: caller.profile.role,
      action: 'change_password', entity: 'employees', entity_id: caller.profile.id,
    });
    return json({ ok: true });
  }

  // დროებითი პაროლის გაცემა სხვა თანამშრომელზე
  if (body.action === 'issue_password') {
    if (caller.profile.mustChangePassword) return json({ error: 'ჯერ თქვენი პაროლი შეცვალეთ' }, 403);
    const employeeId = typeof body.employeeId === 'string' ? body.employeeId : '';
    if (employeeId === caller.profile.id) return json({ error: 'საკუთარი პაროლი იცვლება პარამეტრებიდან' }, 400);
    const { data: allowed } = await caller.client.rpc('can_manage_employee', { p_id: employeeId });
    if (allowed !== true) return json({ error: 'ამ თანამშრომელზე უფლება არ გაქვთ' }, 403);

    const { data: employee } = await admin.from('employees')
      .select('id, auth_user_id').eq('id', employeeId).is('deleted_at', null).maybeSingle();
    if (!employee) return json({ error: 'თანამშრომელი ვერ მოიძებნა' }, 404);

    const password = temporaryPassword();
    // ჯერ იკეტება წვდომა, მერე იცვლება პაროლი: შუალედში ძველი სესია ვერაფერს ნახავს
    const { error: flagError } = await admin.from('employees').update({ must_change_password: true }).eq('id', employee.id);
    if (flagError) return json({ error: 'პაროლი ვერ შეიქმნა' }, 500);

    if (employee.auth_user_id) {
      const { error } = await admin.auth.admin.updateUserById(employee.auth_user_id, { password });
      if (error) return json({ error: 'პაროლი ვერ შეიქმნა' }, 500);
    } else {
      const { data: created, error } = await admin.auth.admin.createUser({
        email: loginEmail(employee.id), password, email_confirm: true,
      });
      if (error || !created.user) return json({ error: 'ანგარიში ვერ შეიქმნა' }, 500);
      const { error: linkError } = await admin.from('employees')
        .update({ auth_user_id: created.user.id }).eq('id', employee.id).is('auth_user_id', null);
      if (linkError) {
        await admin.auth.admin.deleteUser(created.user.id);
        return json({ error: 'ანგარიში ვერ დაუკავშირდა თანამშრომელს' }, 500);
      }
    }

    await admin.from('audit_log').insert({
      actor_pn: caller.profile.personalNumber, actor_role: caller.profile.role,
      action: 'issue_temporary_password', entity: 'employees', entity_id: employee.id,
    });
    return json({ temporaryPassword: password });
  }

  return json({ error: 'უცნობი მოქმედება' }, 400);
});
