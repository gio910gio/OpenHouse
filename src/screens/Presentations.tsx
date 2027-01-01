import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { useStore } from '../store';
import { useT } from '../i18n';
import * as api from '../lib/api';
import type { Presentation, PresentationItem, RefItem } from '../types';
import { Badge, Button, Card, Empty, Input, PageHeader, Select, Table, Td, Th } from '../ui/primitives';
import { Field, Modal, ToastBar, useToast } from '../ui/shared';
import { MonthPicker, YEARS } from '../ui/MonthPicker';
import { MONTHS_FULL } from '../ui/DatePicker';
import { errorText, formatDateTime } from '../lib/common';
import { downloadPresentationTemplate, readPresentationExcel } from '../lib/presentationExcel';

const STATE: Record<Presentation['state'], { label: string; tone: 'amber' | 'blue' | 'green' | 'slate' | 'red' }> = {
  draft: { label: 'დრაფტი', tone: 'amber' },
  pending: { label: 'დირექტორს ელოდება', tone: 'blue' },
  submitted: { label: 'გადაგზავნილი', tone: 'green' },
  replaced: { label: 'შეცვლილია ახლით', tone: 'slate' },
  cancelled: { label: 'გაუქმებული', tone: 'red' },
};
const nameOf = (list: RefItem[], code: string) => list.find(x => x.code === code)?.name || code || '—';
const CLOSED = 'თვე დახურულია. ცვლილებისთვის დირექტორმა ჯერ უნდა გახსნას („თვის დახურვა“)';

export function Presentations() {
  const t = useT();
  const { funders, visitTimes, employees } = useStore();
  const { toast, notify } = useToast();
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(0);
  const [funder, setFunder] = useState('');
  const [history, setHistory] = useState(false);
  const [list, setList] = useState<Presentation[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | 'new' | null>(null);

  const load = useCallback(() => {
    setError('');
    api.getPresentations(year).then(setList).catch(e => setError(errorText(e)));
  }, [year]);
  useEffect(() => { setList(null); load(); }, [load]);

  const rows = (list ?? []).filter(p => (!month || p.month === month) && (!funder || p.funderCode === funder)
    && (history || (p.state !== 'replaced' && p.state !== 'cancelled')));
  const who = (pn: string | null) => employees.find(e => e.personalNumber === pn)?.fullName ?? pn ?? '';

  return (
    <div>
      <PageHeader title={t('plans')} subtitle="თვის სიები დამფინანსებლების მიხედვით." actions={<Button onClick={() => setOpen('new')}><Plus size={16} /> {t('add')}</Button>} />
      <Card className="mb-4 flex flex-wrap items-center gap-3 p-4">
        <Select value={year} aria-label="წელი" onChange={e => setYear(+e.target.value)}>{YEARS.map(y => <option key={y} value={y}>{y}</option>)}</Select>
        <Select value={month} aria-label="თვე" onChange={e => setMonth(+e.target.value)}>
          <option value={0}>ყველა თვე</option>
          {MONTHS_FULL.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </Select>
        <Select value={funder} aria-label="დამფინანსებლის ფილტრი" onChange={e => setFunder(e.target.value)}>
          <option value="">ყველა დამფინანსებელი</option>
          {funders.map(f => <option key={f.code} value={f.code}>{f.name || f.code}</option>)}
        </Select>
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={history} onChange={e => setHistory(e.target.checked)} /> ძველი ვერსიები და გაუქმებული</label>
      </Card>
      <Card>
        {error ? <div className="p-10 text-center text-sm text-red-700">{error}. <button className="underline" onClick={load}>სცადეთ თავიდან</button></div>
          : list === null ? <Empty text="იტვირთება..." />
          : rows.length === 0 ? <Empty text="წარდგენილი სია ჯერ არ არის" /> : (
          <Table>
            <thead><tr><Th>თვე</Th><Th>{t('funder')}</Th><Th>ვიზიტის დრო</Th><Th>ბავშვები</Th><Th>ვიზიტები</Th><Th>{t('state')}</Th><Th>ბოლო ცვლილება</Th></tr></thead>
            <tbody>
              {rows.map(p => (
                <tr key={p.id} tabIndex={0} role="button" className="cursor-pointer hover:bg-slate-50 focus:bg-slate-50" onClick={() => setOpen(p.id)}
                  onKeyDown={e => { if (e.key === 'Enter') setOpen(p.id); }}>
                  <Td className="whitespace-nowrap font-medium">{MONTHS_FULL[p.month - 1]} {p.year}</Td>
                  <Td>{p.funderCode ? nameOf(funders, p.funderCode) : <span className="text-slate-400">არ არის არჩეული</span>}</Td>
                  <Td className="whitespace-nowrap">{nameOf(visitTimes, p.visitTime)}</Td>
                  <Td>{p.childrenCount}</Td>
                  <Td>{p.visitsSum}</Td>
                  <Td><Badge tone={STATE[p.state].tone}>{STATE[p.state].label}</Badge>{p.replacesId && (p.state === 'draft' || p.state === 'pending') && <div className="mt-1 text-xs text-slate-500">ჩასწორება</div>}</Td>
                  <Td className="text-xs text-slate-600"><div>{who(p.submittedBy ?? p.createdBy)}</div><div>{formatDateTime(p.updatedAt)}</div></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {open && (
        <PresentationWindow key={open} id={open === 'new' ? null : open} all={list ?? []}
          onOpen={setOpen} onClose={message => { setOpen(null); load(); if (message) notify('ok', message); }} />
      )}
      <ToastBar toast={toast} />
    </div>
  );
}

type Draft = api.PresentationDraft;
type Ask = 'cancel' | 'submit' | 'approve' | 'reject' | null;

function PresentationWindow({ id, all, onOpen, onClose }: {
  id: string | null; all: Presentation[]; onOpen: (id: string) => void; onClose: (message?: string) => void;
}) {
  const { children, funders, visitTimes, previewRole } = useStore();
  const now = new Date();
  const [draft, setDraft] = useState<Draft>({ year: now.getFullYear(), month: now.getMonth() + 1, funderCode: '', visitTime: '', fileName: null, items: [] });
  const [head, setHead] = useState<Presentation | null>(null);
  const [before, setBefore] = useState<PresentationItem[] | null>(null);
  const [ready, setReady] = useState(id === null);
  const [problem, setProblem] = useState('');
  const [closed, setClosed] = useState(false);
  const [ask, setAsk] = useState<Ask>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const isBoss = previewRole === 'director' || previewRole === 'admin';
  const state = head?.state ?? 'draft';
  const correcting = !!head?.replacesId;
  const editable = ready && state === 'draft' && !closed;
  const childByPn = useMemo(() => new Map(children.map(c => [c.personalNumber, c])), [children]);

  const save = useAutosave(draft);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    (async () => {
      const { head: h, items } = await api.getPresentation(id);
      const old = h.replacesId ? (await api.getPresentation(h.replacesId)).items : null;
      if (!alive) return;
      const loaded = { year: h.year, month: h.month, funderCode: h.funderCode, visitTime: h.visitTime, fileName: h.fileName, items };
      save.start({ id: h.id, version: h.version }, loaded);
      setHead(h); setDraft(loaded); setBefore(old); setReady(true);
    })().catch(e => { if (alive) setProblem(errorText(e)); });
    return () => { alive = false; };
    // ფანჯარა ერთ სიაზე იხსნება (key={id}); save-ის ფუნქციები არ იცვლება
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true;
    api.isMonthClosed(draft.year, draft.month).then(x => { if (alive) setClosed(x); }).catch(() => undefined);
    return () => { alive = false; };
  }, [draft.year, draft.month]);

  const edit = (patch: Partial<Draft>) => { setProblem(''); setDraft(d => { const next = { ...d, ...patch }; save.change(next); return next; }); };
  const setItems = (items: PresentationItem[]) => edit({ items });

  const rowProblem = (item: PresentationItem, index: number): string => {
    if (!childByPn.has(item.childPn)) return 'ბავშვი ბაზაში არ არის. ჯერ „ბავშვებში“ დაამატეთ ან წაშალეთ სტრიქონი';
    if (draft.items.findIndex(x => x.childPn === item.childPn) !== index) return 'ბავშვი სიაში ორჯერ წერია';
    if (!Number.isInteger(item.visits) || (item.visits ?? 0) < 1 || (item.visits ?? 0) > 999) return 'ვიზიტების რაოდენობა უნდა იყოს 1-დან 999-მდე';
    return '';
  };
  const problems = draft.items.map(rowProblem);
  const badCount = problems.filter(Boolean).length;
  // იგივე თვე, დამფინანსებელი და დრო უკვე სიაშია
  const twin = id === null || (head?.state === 'draft' && !correcting)
    ? all.find(p => p.id !== save.id() && p.year === draft.year && p.month === draft.month && p.funderCode === draft.funderCode && p.visitTime === draft.visitTime
      && !!p.funderCode && !!p.visitTime && ['draft', 'pending', 'submitted'].includes(p.state)) : undefined;
  const title = `${MONTHS_FULL[draft.month - 1]} ${draft.year}${draft.funderCode ? ` · ${nameOf(funders, draft.funderCode)}` : ''}${draft.visitTime ? ` · ${nameOf(visitTimes, draft.visitTime)}` : ''}`;
  const visits = draft.items.reduce((sum, i) => sum + (i.visits ?? 0), 0);

  const close = async (message?: string) => {
    if (state !== 'draft') { onClose(message); return; }
    setBusy(true);
    const failed = await save.flush();
    setBusy(false);
    if (failed) setProblem(failed); else onClose(message);
  };
  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    try { onClose(await action()); } catch (e) { setProblem(errorText(e)); setAsk(null); } finally { setBusy(false); }
  };
  const askSubmit = () => {
    const stop = !draft.funderCode ? 'აირჩიეთ დამფინანსებელი' : !draft.visitTime ? 'აირჩიეთ ვიზიტის დრო'
      : !draft.items.length ? 'დაამატეთ ბავშვი' : badCount ? `გაასწორეთ წითელი სტრიქონები: ${badCount}` : '';
    if (stop) setProblem(stop); else setAsk('submit');
  };
  const chooseFile = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    try {
      const items = await readPresentationExcel(file, children);
      if (draft.items.length && !window.confirm(`სიაში უკვე არის ${draft.items.length} ბავშვი. ფაილი მათ ჩაანაცვლებს. გავაგრძელოთ?`)) return;
      edit({ items, fileName: file.name });
    } catch (e) { setProblem(errorText(e)); }
  };

  const doSubmit = () => run(async () => {
    const failed = await save.flush();
    const saved = save.current();
    if (failed || !saved) throw new Error(failed || 'სია ვერ შეინახა');
    return await api.submitPresentation(saved.id, saved.version) === 'pending' ? 'გაიგზავნა დირექტორთან თანხმობაზე' : 'გადაიგზავნა';
  });
  const doCancel = () => run(async () => {
    save.pause(true);
    await save.idle();
    const target = save.id() ?? head?.id;
    try {
      if (target) await api.cancelPresentation(target);
    } catch (e) { save.pause(false); throw e; }
    return 'გაუქმდა';
  });
  const correct = async () => {
    if (!head) return;
    setBusy(true);
    try { onOpen(await api.correctPresentation(head.id)); } catch (e) { setProblem(errorText(e)); setBusy(false); }
  };

  return (
    <Modal wide="full" title={`${head ? (correcting ? 'ჩასწორება' : 'წარდგენილი') : 'ახალი წარდგენილი'} — ${title}`} onClose={() => { if (!busy && !ask) void close(); }}>
      {!ready ? (problem ? <div role="alert" className="text-sm text-red-600">{problem}</div> : <Empty text="იტვირთება..." />) : (
        <div className="space-y-4">
          {head && state !== 'draft' && <Badge tone={STATE[state].tone}>{STATE[state].label}</Badge>}
          {head?.decisionNote && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">დირექტორის კომენტარი: {head.decisionNote}</p>}
          <div className="flex flex-wrap items-end gap-3">
            <Field label="წელი და თვე">{editable && !correcting || (state === 'draft' && closed && !correcting)
              ? <MonthPicker year={draft.year} month={draft.month} setYear={y => edit({ year: y })} setMonth={m => edit({ month: m })} />
              : <div className="py-2 text-sm font-medium">{MONTHS_FULL[draft.month - 1]} {draft.year}</div>}</Field>
            <Field label="დამფინანსებელი">{editable && !correcting ? (
              <Select value={draft.funderCode} aria-label="დამფინანსებელი" className="max-w-xs" onChange={e => edit({ funderCode: e.target.value })}>
                <option value="">აირჩიეთ</option>
                {funders.filter(f => f.state === 'active' || f.code === draft.funderCode).map(f => <option key={f.code} value={f.code}>{f.name || f.code}</option>)}
              </Select>) : <div className="py-2 text-sm font-medium">{nameOf(funders, draft.funderCode)}</div>}</Field>
            <Field label="ვიზიტის დრო">{editable && !correcting ? (
              <Select value={draft.visitTime} aria-label="ვიზიტის დრო" onChange={e => edit({ visitTime: e.target.value })}>
                <option value="">აირჩიეთ</option>
                {visitTimes.filter(v => v.state === 'active' || v.code === draft.visitTime).map(v => <option key={v.code} value={v.code}>{v.name || v.code}</option>)}
              </Select>) : <div className="py-2 text-sm font-medium">{nameOf(visitTimes, draft.visitTime)}</div>}</Field>
            {editable && (
              <div className="flex flex-wrap gap-2 sm:ml-auto">
                <Button variant="secondary" onClick={() => fileInput.current?.click()}><Upload size={16} /> Excel-ის ატვირთვა</Button>
                <Button variant="secondary" onClick={downloadPresentationTemplate}><Download size={16} /> შაბლონი</Button>
                <input ref={fileInput} type="file" accept=".xlsx" className="hidden" aria-label="წარდგენილის Excel ფაილი" onChange={e => void chooseFile(e.target.files?.[0])} />
              </div>
            )}
          </div>

          {closed && <p className="rounded-md bg-violet-50 p-3 text-sm text-violet-900">{CLOSED}.</p>}
          {twin && (
            <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
              ასეთი სია უკვე არის: {STATE[twin.state].label}, {twin.childrenCount} ბავშვი. <button className="font-medium underline" onClick={() => onOpen(twin.id)}>გახსნა</button>
            </p>
          )}
          {correcting && before && <Changes before={before} after={draft.items} nameFor={i => childByPn.get(i.childPn)?.fullName ?? (i.name || i.childPn)} />}
          {editable && <AddChild taken={new Set(draft.items.map(i => i.childPn))} onAdd={item => setItems([item, ...draft.items])} />}

          <div className="max-h-[45vh] overflow-y-auto rounded-md border border-slate-200">
            {draft.items.length === 0 ? <Empty text="სიაში ბავშვი ჯერ არ არის" /> : (
              <Table>
                <thead><tr><Th>№</Th><Th>პ/ნ</Th><Th>სახელი, გვარი</Th><Th>ვიზიტები</Th>{editable && <Th>{' '}</Th>}</tr></thead>
                <tbody>
                  {draft.items.map((item, index) => (
                    <tr key={`${item.childPn}-${index}`} className={problems[index] ? 'bg-red-50' : ''}>
                      <Td className="text-slate-500">{index + 1}</Td>
                      <Td className="font-mono text-xs">{item.childPn || '—'}</Td>
                      <Td>{childByPn.get(item.childPn)?.fullName ?? (item.name || '—')}{problems[index] && <div className="text-xs text-red-700">{problems[index]}</div>}</Td>
                      <Td>{editable
                        ? <Input type="number" min={1} max={999} aria-label={`ვიზიტები: ${item.name || item.childPn}`} className="w-20 !py-1" value={item.visits ?? ''}
                            onChange={e => setItems(draft.items.map((x, i) => i === index ? { ...x, visits: e.target.value === '' ? null : +e.target.value } : x))} />
                        : item.visits}</Td>
                      {editable && <Td><button aria-label={`წაშლა: ${item.name || item.childPn}`} className="rounded p-1.5 text-red-600 hover:bg-red-50" onClick={() => setItems(draft.items.filter((_, i) => i !== index))}><Trash2 size={14} /></button></Td>}
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-medium">სულ: {draft.items.length} ბავშვი, {visits} ვიზიტი{badCount > 0 && <span className="text-red-700"> · გასასწორებელია {badCount}</span>}</span>
            {state === 'draft' && <span role="status" className={save.status.error ? 'text-red-700' : 'text-slate-500'}>{save.status.text}</span>}
          </div>
          {problem && <div role="alert" className="text-sm text-red-600">{problem}</div>}

          <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
            {state === 'draft' && <Button variant="secondary" className="mr-auto !text-red-700" disabled={busy} onClick={() => setAsk('cancel')}>გაუქმება</Button>}
            {(state === 'pending' || (state === 'submitted' && isBoss && !closed)) && <Button variant="secondary" className="mr-auto !text-red-700" disabled={busy} onClick={() => setAsk('cancel')}>გაუქმება</Button>}
            {state === 'draft' ? (
              <>
                <Button variant="secondary" disabled={busy} onClick={() => void close('დრაფტი შენახულია')}>შენახვა</Button>
                <Button disabled={busy || !editable} onClick={askSubmit}>გადაგზავნა</Button>
              </>
            ) : <Button variant="secondary" onClick={() => onClose()}>დახურვა</Button>}
            {state === 'submitted' && !closed && <Button disabled={busy} onClick={() => void correct()}>ჩასწორება</Button>}
            {state === 'pending' && isBoss && (
              <>
                <Button variant="secondary" className="!text-red-700" disabled={busy} onClick={() => setAsk('reject')}>უარი</Button>
                <Button disabled={busy} onClick={() => setAsk('approve')}>თანხმობა</Button>
              </>
            )}
          </div>
        </div>
      )}

      {ask && (
        <Modal title={{ cancel: 'გაუქმება', submit: 'გადაგზავნა', approve: 'თანხმობა ჩასწორებაზე', reject: 'უარი ჩასწორებაზე' }[ask]} onClose={() => setAsk(null)}>
          <div className="space-y-4 text-sm">
            <p>{{
              cancel: state === 'submitted' ? 'ნამდვილად გინდათ გაუქმება? ეს სია შედარებაში აღარ მიიღება.' : 'ნამდვილად გინდათ გაუქმება? ეს სია აღარ გაგრძელდება.',
              submit: correcting && previewRole === 'manager' ? 'ნამდვილად გადავგზავნოთ? ჩასწორება ძალაში დირექტორის თანხმობის შემდეგ შევა.' : 'ნამდვილად გადავგზავნოთ?',
              approve: 'ნამდვილად ეთანხმებით? ახალი სია ძველს ჩაანაცვლებს.',
              reject: 'სია დრაფტად დაბრუნდება მენეჯერთან, ძველი კი ძალაში დარჩება.',
            }[ask]}</p>
            <p className="font-medium">{title}: {draft.items.length} ბავშვი, {visits} ვიზიტი</p>
            {(ask === 'approve' || ask === 'reject') && <Field label="კომენტარი (არ არის სავალდებულო)"><Input value={note} aria-label="კომენტარი" maxLength={500} className="w-full" onChange={e => setNote(e.target.value)} /></Field>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => setAsk(null)}>არა</Button>
              <Button variant={ask === 'cancel' || ask === 'reject' ? 'danger' : 'primary'} disabled={busy} onClick={() => {
                if (ask === 'submit') void doSubmit();
                else if (ask === 'cancel') void doCancel();
                else if (head) void run(async () => {
                  await api.decidePresentation(head.id, head.version, ask === 'approve', note.trim());
                  return ask === 'approve' ? 'ჩასწორება ძალაში შევიდა' : 'დაბრუნდა მენეჯერთან';
                });
              }}>{{ cancel: 'დიახ, გავაუქმოთ', submit: 'დიახ, გადავგზავნოთ', approve: 'ვეთანხმები', reject: 'უარის ჩაწერა' }[ask]}</Button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
}

/** ბავშვის მოძებნა სახელით ან პირადი ნომრით; Enter ირჩევს პირველს, მეორე Enter ამატებს. */
function AddChild({ taken, onAdd }: { taken: Set<string>; onAdd: (item: PresentationItem) => void }) {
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
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative w-full sm:w-80">
          <Field label="ბავშვი">
            <Input ref={search} value={query} aria-label="ბავშვის ძებნა" autoComplete="off" placeholder="სახელი ან პირადი ნომერი" className="w-full"
              onChange={e => { setQuery(e.target.value); setPicked(null); setProblem(''); }}
              onKeyDown={e => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); pick(found[0].personalNumber, found[0].fullName); } }} />
          </Field>
          {!picked && needle && (
            <ul className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-md border border-slate-200 bg-white shadow-lg">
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
        <Button onClick={add}><Plus size={16} /> სიაში ჩამატება</Button>
      </div>
      {problem && <p role="alert" className="mt-2 text-sm text-red-600">{problem}</p>}
    </div>
  );
}

/** რა იცვლება მოქმედ სიასთან შედარებით. */
function Changes({ before, after, nameFor }: { before: PresentationItem[]; after: PresentationItem[]; nameFor: (i: PresentationItem) => string }) {
  const old = new Map(before.map(i => [i.childPn, i]));
  const next = new Map(after.map(i => [i.childPn, i]));
  const lines = [
    ...after.filter(i => !old.has(i.childPn)).map(i => `დაემატა: ${nameFor(i)} — ${i.visits ?? 0}`),
    ...before.filter(i => !next.has(i.childPn)).map(i => `ამოვიდა: ${nameFor(i)} — ${i.visits ?? 0}`),
    ...after.filter(i => old.has(i.childPn) && old.get(i.childPn)?.visits !== i.visits).map(i => `შეიცვალა: ${nameFor(i)} — იყო ${old.get(i.childPn)?.visits}, გახდა ${i.visits ?? 0}`),
  ];
  return (
    <div className="max-h-40 overflow-y-auto rounded-md bg-blue-50 p-3 text-sm text-blue-900">
      {lines.length === 0 ? 'მოქმედ სიასთან განსხვავება ჯერ არ არის.' : <><div className="font-medium">ცვლილებები: {lines.length}</div><ul className="mt-1 list-disc pl-5">{lines.map(l => <li key={l}>{l}</li>)}</ul></>}
    </div>
  );
}

/**
 * დრაფტის ავტომატური შენახვა ბაზაში: ცვლილებიდან 0.7 წამში, ერთდროულად მხოლოდ ერთი მოთხოვნა.
 * ინტერნეტი თუ გაითიშა, 5 წამში ერთხელ თავიდან ცდის.
 */
function useAutosave(initial: Draft) {
  const [status, setStatus] = useState<{ text: string; error: boolean }>({ text: '', error: false });
  const [controls] = useState(() => {
    const session = crypto.randomUUID();
    let at = { id: crypto.randomUUID() as string, version: 0 };
    let stored = false;
    let latest = initial;
    let savedJson = JSON.stringify(initial);
    let timer = 0;
    let paused = false;
    let queue = Promise.resolve(''); // შენახვები ერთმანეთს ელოდება, რომ ძველმა ახალი არ გადაფაროს

    // ცარიელი ახალი სია ბაზაში არ იქმნება
    const dirty = () => JSON.stringify(latest) !== savedJson && (stored || !!latest.funderCode || latest.items.length > 0);
    const wait = (ms: number) => { window.clearTimeout(timer); timer = window.setTimeout(() => void push(), ms); };

    const push = (): Promise<string> => {
      window.clearTimeout(timer);
      queue = queue.then(drain);
      return queue;
    };
    const drain = async (): Promise<string> => {
      while (dirty() && !paused) {
        const draft = latest;
        setStatus({ text: 'ინახება...', error: false });
        const message = await api.savePresentation(draft, { ...at, session }).then(version => {
          at = { ...at, version };
          stored = true;
          savedJson = JSON.stringify(draft);
          return '';
        }).catch(errorText);
        if (message) {
          setStatus({ text: `ვერ შეინახა: ${message}`, error: true });
          if (!paused) wait(5000);
          return message;
        }
        setStatus({ text: `დრაფტი შენახულია, ${new Date().toLocaleTimeString('en-GB')}`, error: false });
      }
      return '';
    };

    return {
      start: (head: { id: string; version: number }, draft: Draft) => { at = head; stored = true; latest = draft; savedJson = JSON.stringify(draft); },
      change: (draft: Draft) => { latest = draft; wait(700); },
      /** ინახავს დარჩენილს; აბრუნებს შეცდომის ტექსტს ან ''. */
      flush: push,
      pause: (on: boolean) => { paused = on; window.clearTimeout(timer); },
      idle: () => queue,
      current: () => (stored ? at : null),
      id: () => (stored ? at.id : null),
      dirty,
    };
  });

  useEffect(() => {
    controls.pause(false);
    const warn = (e: BeforeUnloadEvent) => { if (controls.dirty()) { void controls.flush(); e.preventDefault(); } };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); controls.pause(true); };
  }, [controls]);

  return { ...controls, status };
}
