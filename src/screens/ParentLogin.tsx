import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useLang, Lang } from '../i18n';
import { Button, Input } from '../ui/primitives';

interface ParentLoginProps {
  onBackToHome: () => void;
  onSuccess: () => void;
}

// Mock backend calls — replace with real fetch once endpoints exist.
async function mockRequestCode(payload: { child_personal_id: string; parent_phone: string }) {
  console.log('POST /api/v1/parent-auth/request-code', payload);
  await new Promise(r => setTimeout(r, 800));
  return { success: true };
}
async function mockVerifyCode(payload: { child_personal_id: string; code: string }) {
  console.log('POST /api/v1/parent-auth/verify-code', payload);
  await new Promise(r => setTimeout(r, 800));
  // Mock: any 6-digit code is accepted.
  return { success: /^\d{6}$/.test(payload.code) };
}

// "+995 555 12 34 56" → "+995 5** ** ** **"
function maskPhone(p: string): string {
  const digits = p.replace(/\D/g, '');
  if (digits.length < 4) return p;
  const tail = digits.startsWith('995') ? digits.slice(3) : digits;
  if (tail.length === 0) return '+995';
  return `+995 ${tail[0]}** ** ** **`;
}

export function ParentLogin({ onBackToHome, onSuccess }: ParentLoginProps) {
  const { lang, setLang } = useLang();
  const [step, setStep] = useState<1 | 2>(1);
  const [childPn, setChildPn] = useState('');
  const [parentPhone, setParentPhone] = useState('+995 ');
  const [code, setCode] = useState('');
  const [maskedPhone, setMaskedPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [cooldown, setCooldown] = useState(0);

  // 60s resend countdown
  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => setCooldown(c => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  const tr = (ka: string, en: string) => (lang === 'ka' ? ka : en);

  const requestCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErr('');
    if (!/^\d{11}$/.test(childPn)) {
      setErr(tr('ბავშვის პ/ნ უნდა იყოს 11 ციფრი', "Child's personal ID must be 11 digits"));
      return;
    }
    if (parentPhone.replace(/\D/g, '').length < 12) {
      setErr(tr('ტელეფონის ფორმატი არასწორია', 'Invalid phone format'));
      return;
    }
    setBusy(true);
    try {
      await mockRequestCode({ child_personal_id: childPn, parent_phone: parentPhone });
      setMaskedPhone(maskPhone(parentPhone));
      setStep(2);
      setCooldown(60);
    } catch {
      setErr(tr('კოდის გაგზავნა ვერ მოხერხდა', 'Failed to send code'));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (cooldown > 0 || busy) return;
    setBusy(true);
    try {
      await mockRequestCode({ child_personal_id: childPn, parent_phone: parentPhone });
      setCooldown(60);
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!/^\d{6}$/.test(code)) {
      setErr(tr('კოდი უნდა იყოს 6 ციფრი', 'Code must be 6 digits'));
      return;
    }
    setBusy(true);
    try {
      const res = await mockVerifyCode({ child_personal_id: childPn, code });
      if (res.success) onSuccess();
      else setErr(tr('კოდი არასწორია', 'Invalid code'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 to-teal-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          {/* Header strip with logo + lang selector — same shape as Login */}
          <div className="flex items-center gap-3 mb-6">
            <img src="/logo.png" alt="Open House" className="w-11 h-11 object-cover rounded-full" />
            <div>
              <div className="font-semibold text-slate-900">Open House</div>
              <div className="text-xs text-slate-500">{tr('მშობლის შესვლა', 'Parent sign-in')}</div>
            </div>
            <select value={lang} onChange={e => setLang(e.target.value as Lang)}
                    className="ml-auto text-xs px-2 py-1 border rounded">
              <option value="ka">ქართული</option>
              <option value="en">English</option>
            </select>
          </div>

          <h1 className="text-xl font-semibold text-slate-900">
            {tr('მშობლის შესვლა', 'Parent sign-in')}
          </h1>
          <p className="text-sm text-slate-500 mt-1 mb-6">
            {tr('ნახეთ თქვენი შვილის თვიური რეპორტები', "View your child's monthly reports")}
          </p>

          {step === 1 && (
            <form onSubmit={requestCode} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  {tr('ბავშვის პირადი ნომერი', "Child's personal ID")}
                </label>
                <Input value={childPn} maxLength={11} inputMode="numeric"
                       onChange={e => setChildPn(e.target.value.replace(/\D/g, '').slice(0, 11))}
                       className="w-full" placeholder={tr('11 ციფრი', '11 digits')} />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  {tr('მშობლის ტელეფონის ნომერი', "Parent's phone number")}
                </label>
                <Input type="tel" value={parentPhone} onChange={e => setParentPhone(e.target.value)}
                       className="w-full" placeholder="+995 5XX XX XX XX" />
              </div>
              {err && <div className="text-sm text-red-600">{err}</div>}
              <Button type="submit" className="w-full justify-center" disabled={busy}>
                {busy ? tr('იგზავნება...', 'Sending...') : tr('კოდის გამოგზავნა', 'Send code')}
              </Button>
            </form>
          )}

          {step === 2 && (
            <form onSubmit={verifyCode} className="space-y-4">
              <div className="bg-teal-50 border border-teal-200 text-teal-800 text-sm rounded-md px-3 py-2.5">
                {tr(`კოდი გამოგზავნილია ნომერზე ${maskedPhone}`, `Code sent to ${maskedPhone}`)}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5 text-center">
                  {tr('ერთჯერადი კოდი', 'One-time code')}
                </label>
                <Input value={code} maxLength={6} inputMode="numeric"
                       onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                       className="w-full text-center text-2xl tracking-[0.5em] font-mono"
                       placeholder="••••••" />
              </div>
              {err && <div className="text-sm text-red-600">{err}</div>}
              <Button type="submit" className="w-full justify-center" disabled={busy}>
                {busy ? tr('მოწმდება...', 'Verifying...') : tr('შესვლა', 'Sign in')}
              </Button>
              <div className="flex items-center justify-between text-sm">
                <button type="button"
                        onClick={() => { setStep(1); setErr(''); setCode(''); }}
                        className="text-slate-600 hover:text-slate-900 inline-flex items-center gap-1">
                  <ArrowLeft size={14} /> {tr('უკან დაბრუნება', 'Back')}
                </button>
                <button type="button" onClick={resend} disabled={cooldown > 0 || busy}
                        className="text-teal-700 hover:text-teal-800 disabled:text-slate-400 disabled:cursor-not-allowed">
                  {cooldown > 0
                    ? tr(`ხელახლა გაგზავნა (${cooldown}წ)`, `Resend (${cooldown}s)`)
                    : tr('კოდის ხელახლა გაგზავნა', 'Resend code')}
                </button>
              </div>
            </form>
          )}

          <div className="mt-6 pt-6 border-t text-center">
            <button onClick={onBackToHome} className="text-xs text-slate-500 hover:text-slate-700">
              ← {tr('მთავარ გვერდზე დაბრუნება', 'Back to home')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
