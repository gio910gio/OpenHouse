import { useState } from 'react';
import { useStore } from '../store';
import { useT, useLang, Lang } from '../i18n';
import { Button, Input } from '../ui/primitives';

export function Login({ onBackToHome }: { onBackToHome?: () => void }) {
  const t = useT();
  const { lang, setLang } = useLang();
  const login = useStore(s => s.login);
  const authMessage = useStore(s => s.authMessage);
  const [busy, setBusy] = useState(false);
  const [pn, setPn] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');

  const handlePnChange = (value: string) => {
    setPn(value.replace(/\D/g, '').slice(0, 11));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw) { setErr(t('required')); return; }
    setErr('');
    setBusy(true);
    try {
      await login(pn, pw);
    } catch (error) {
      setPw('');
      setErr(error instanceof Error ? error.message : 'შესვლა ვერ მოხერხდა');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 to-teal-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <div className="flex items-center gap-3 mb-8">
            <img src="/logo.png" alt="Open House" className="w-11 h-11 object-cover rounded-full" />
            <div>
              <div className="font-semibold text-slate-900">Open House</div>
              <div className="text-xs text-slate-500">{t('app_title')}</div>
            </div>
            <select value={lang} onChange={e => setLang(e.target.value as Lang)} className="ml-auto text-xs px-2 py-1 border rounded">
              <option value="ka">ქართული</option>
              <option value="en">English</option>
            </select>
          </div>

          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">{t('personal_number')}</label>
              <Input
                value={pn}
                onChange={e => handlePnChange(e.target.value)}
                className="w-full"
                placeholder={t('pn_placeholder')}
                autoComplete="username"
                aria-label={t('personal_number')}
                maxLength={11}
                inputMode="numeric"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">{t('password')}</label>
              <Input type="password" autoComplete="current-password" aria-label={t('password')} value={pw} onChange={e => setPw(e.target.value)} className="w-full" />
            </div>
            {(err || authMessage) && <div role="alert" className="text-sm text-red-600">{err || authMessage}</div>}
            <Button type="submit" className="w-full justify-center" disabled={busy}>
              {busy ? 'მოწმდება...' : t('sign_in')}
            </Button>
          </form>
        </div>
        {onBackToHome && (
          <button
            type="button"
            onClick={onBackToHome}
            className="mx-auto mt-8 block text-sm font-medium text-slate-300 transition-colors hover:text-white"
          >
            ← მთავარ გვერდზე დაბრუნება
          </button>
        )}
      </div>
    </div>
  );
}
