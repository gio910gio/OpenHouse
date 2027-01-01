import { useId, useState } from 'react';
import { Check, Circle, X } from 'lucide-react';
import { changeOwnPassword, passwordProblem, passwordRules } from '../lib/api';
import { useStore } from '../store';
import { Button, Input } from '../ui/primitives';

export function PasswordForm({ requireCurrent }: { requireCurrent: boolean }) {
  const { profile, refreshSession } = useStore();
  const id = useId();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const problem = requireCurrent && !current ? 'შეიყვანეთ მიმდინარე პაროლი'
      : passwordProblem(next) ?? (next !== repeat ? 'პაროლები არ ემთხვევა' : null);
    if (problem) { setMessage({ ok: false, text: problem }); return; }
    setBusy(true);
    setMessage(null);
    try {
      await changeOwnPassword(profile.personalNumber, next, requireCurrent ? current : undefined);
      setCurrent(''); setNext(''); setRepeat('');
      setMessage({ ok: true, text: 'პაროლი შეიცვალა' });
      await refreshSession();
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'პაროლი ვერ შეიცვალა' });
    } finally {
      setBusy(false);
    }
  };

  const field = (key: string, label: string, value: string, onChange: (v: string) => void, autoComplete: string) => (
    <div>
      <label htmlFor={`${id}-${key}`} className="block text-sm font-medium text-slate-700 mb-1.5">{label}</label>
      <Input id={`${id}-${key}`} type="password" autoComplete={autoComplete} value={value}
        onChange={e => onChange(e.target.value)} className="w-full" />
    </div>
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      {requireCurrent && field('current', 'მიმდინარე პაროლი', current, setCurrent, 'current-password')}
      {field('next', 'ახალი პაროლი', next, setNext, 'new-password')}
      {field('repeat', 'გაიმეორეთ ახალი პაროლი', repeat, setRepeat, 'new-password')}
      <ul id={`${id}-rules`} aria-label="პაროლის პირობები" className="space-y-1 text-xs">
        {[...passwordRules, { label: 'ორივე ველში ერთი და იგივე პაროლია', ok: (p: string) => p === repeat }].map((rule, i) => {
          const waiting = !next || (i === passwordRules.length && !repeat);
          const ok = !waiting && rule.ok(next);
          const Icon = waiting ? Circle : ok ? Check : X;
          return (
            <li key={rule.label} className={`flex items-start gap-2 ${waiting ? 'text-slate-500' : ok ? 'text-emerald-700' : 'text-red-600'}`}>
              <Icon size={14} className="mt-0.5 shrink-0" aria-hidden />
              <span>{rule.label}<span className="sr-only">{waiting ? '' : ok ? ' — სრულდება' : ' — არ სრულდება'}</span></span>
            </li>
          );
        })}
      </ul>
      {message && <div role="alert" className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-red-600'}`}>{message.text}</div>}
      <Button type="submit" className="w-full justify-center" disabled={busy}>{busy ? 'ინახება...' : 'შენახვა'}</Button>
    </form>
  );
}
