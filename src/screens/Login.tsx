import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { useStore } from '../store';
import { useT, useLang, Lang } from '../i18n';
import { Button, Input } from '../ui/primitives';

export function Login() {
  const t = useT();
  const { lang, setLang } = useLang();
  const login = useStore(s => s.login);
  const [pn, setPn] = useState('44444444444');
  const [pw, setPw] = useState('demo');
  const [err, setErr] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw) { setErr(t('required')); return; }
    if (!login(pn)) setErr(t('user_not_found'));
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 to-teal-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-11 h-11 bg-teal-700 rounded-lg flex items-center justify-center">
              <Building2 className="text-white" size={22} />
            </div>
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
              <Input value={pn} onChange={e => setPn(e.target.value)} className="w-full" placeholder={t('pn_placeholder')} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">{t('password')}</label>
              <Input type="password" value={pw} onChange={e => setPw(e.target.value)} className="w-full" />
            </div>
            {err && <div className="text-sm text-red-600">{err}</div>}
            <Button type="submit" className="w-full justify-center">{t('sign_in')}</Button>
          </form>

          <div className="mt-6 pt-6 border-t">
            <div className="text-xs text-slate-500 mb-2">{t('demo_accounts')}</div>
            <div className="grid grid-cols-1 gap-1 text-xs text-slate-600">
              <div><code className="bg-slate-100 px-1.5 py-0.5 rounded">11111111111</code> {t('admin')}</div>
              <div><code className="bg-slate-100 px-1.5 py-0.5 rounded">33333333333</code> {t('director')}</div>
              <div><code className="bg-slate-100 px-1.5 py-0.5 rounded">44444444444</code> {t('manager')}</div>
              <div><code className="bg-slate-100 px-1.5 py-0.5 rounded">55555555555</code> {t('specialist')}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
