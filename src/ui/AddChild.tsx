import { useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { useStore } from '../store';
import { Button, Input } from './primitives';
import { Field } from './shared';

/** ბავშვის მოძებნა სახელით ან პირადი ნომრით; Enter ირჩევს პირველს, მეორე Enter ამატებს. */
export function AddChild({ taken, onAdd, label = 'სიაში ჩამატება', inline = false, hint }: {
  taken: Set<string>; onAdd: (item: { childPn: string; name: string; visits: number }) => void; label?: string;
  /** ცხრილის შიგნით მცურავი სია იჭრება, ამიტომ ველის ქვემოთ იშლება */
  inline?: boolean;
  /** რა უნდა ჩანდეს არჩეულ ბავშვთან */
  hint?: (childPn: string) => string;
}) {
  const children = useStore(s => s.children);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<{ pn: string; name: string } | null>(null);
  const [visits, setVisits] = useState('');
  const [problem, setProblem] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const count = useRef<HTMLInputElement>(null);

  const needle = query.trim().toLowerCase();
  const found = !picked && needle ? children.filter(c => c.personalNumber.includes(needle) || c.fullName.toLowerCase().includes(needle)).slice(0, 8) : [];
  const pick = (pn: string, name: string) => {
    if (taken.has(pn)) { setProblem(`${name} სიაში უკვე არის`); return; }
    setPicked({ pn, name }); setQuery(name); setProblem(''); count.current?.focus();
  };
  const add = () => {
    if (!picked) { setProblem(p => p || 'აირჩიეთ ბავშვი სიიდან'); search.current?.focus(); return; }
    const n = Number(visits);
    if (!Number.isInteger(n) || n < 1 || n > 999) { setProblem('ჩაწერეთ ვიზიტების რაოდენობა, 1-დან 999-მდე'); count.current?.focus(); return; }
    onAdd({ childPn: picked.pn, name: picked.name, visits: n });
    setPicked(null); setQuery(''); setVisits(''); setProblem(''); search.current?.focus();
  };

  return (
    <div className="rounded-md bg-slate-50 p-3">
      <div className={`flex flex-wrap gap-3 ${inline ? 'items-start' : 'items-end'}`}>
        <div className="relative w-full sm:w-80">
          <Field label="ბავშვი">
            <Input ref={search} value={query} aria-label="ბავშვის ძებნა" autoComplete="off" placeholder="სახელი ან პირადი ნომერი" className="w-full"
              onChange={e => { setQuery(e.target.value); setPicked(null); setProblem(''); }}
              onKeyDown={e => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); pick(found[0].personalNumber, found[0].fullName); } }} />
          </Field>
          {!picked && needle && (
            <ul className={`${inline ? '' : 'absolute inset-x-0 top-full z-10 shadow-lg'} mt-1 overflow-hidden rounded-md border border-slate-200 bg-white`}>
              {found.length === 0 ? <li className="p-3 text-sm text-slate-500">ვერ მოიძებნა. ახალი ბავშვი ჯერ „ბავშვებში“ ემატება.</li>
                : found.map(c => (
                  <li key={c.id}><button type="button" className="flex w-full justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-teal-50" onClick={() => pick(c.personalNumber, c.fullName)}>
                    <span>{c.fullName}</span><span className="font-mono text-xs text-slate-500">{taken.has(c.personalNumber) ? 'უკვე სიაშია' : c.personalNumber}</span>
                  </button></li>
                ))}
            </ul>
          )}
        </div>
        <Field label="ვიზიტები">
          <Input ref={count} type="number" min={1} max={999} aria-label="ვიზიტების რაოდენობა" className="w-24" value={visits} onChange={e => setVisits(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        </Field>
        <Button className={inline ? 'sm:mt-6' : ''} onClick={add}><Plus size={16} /> {label}</Button>
      </div>
      {picked && hint && <p data-hint className="mt-2 text-sm font-medium text-slate-700">{hint(picked.pn)}</p>}
      {problem && <p role="alert" className="mt-2 text-sm text-red-600">{problem}</p>}
    </div>
  );
}
