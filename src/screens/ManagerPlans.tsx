import { useMemo, useRef, useState } from 'react';
import { Download, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { useStore } from '../store';
import { useT } from '../i18n';
import * as api from '../lib/api';
import { downloadPlanTemplate, parsePlanExcel, type PlanExcelResult } from '../lib/planExcel';
import { usePlan } from '../lib/usePlan';
import type { PlanLine, RefItem } from '../types';
import { Button, Card, Empty, Input, PageHeader, Select, Table, Td, Th } from '../ui/primitives';
import { Field, Modal } from './BasicScreens';
import { MonthPicker } from './PlanReport';

const nameOf = (list: RefItem[], code: string) => list.find(x => x.code === code)?.name || code;
const message = (error: unknown) => (error instanceof Error ? error.message : 'შეცდომა');

export function ManagerPlans() {
  const t = useT();
  const { children, programs, funders, visitTimes, previewRole } = useStore();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const { lines, closed, status, reload } = usePlan(year, month);
  const [search, setSearch] = useState('');
  const [programFilter, setProgramFilter] = useState('');
  const [funderFilter, setFunderFilter] = useState('');
  const [editing, setEditing] = useState<PlanLine | 'new' | null>(null);
  const [deleting, setDeleting] = useState<PlanLine | null>(null);
  const [upload, setUpload] = useState<(PlanExcelResult & { fileName: string; sha256: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const monthLabel = `${String(month).padStart(2, '0')}.${year}`;
  const canEdit = status === 'ready' && (previewRole === 'admin' || (!closed && (previewRole === 'manager' || previewRole === 'director')));
  const childByPn = useMemo(() => new Map(children.map(c => [c.personalNumber, c])), [children]);
  const childName = (pn: string) => childByPn.get(pn)?.fullName || pn;

  const needle = search.trim().toLowerCase();
  const shown = lines
    .filter(l => (!needle || l.childPn.includes(needle) || childName(l.childPn).toLowerCase().includes(needle))
      && (!programFilter || l.programCode === programFilter) && (!funderFilter || l.funderCode === funderFilter))
    .sort((a, b) => childName(a.childPn).localeCompare(childName(b.childPn), 'ka') || a.programCode.localeCompare(b.programCode));

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setNotice(null);
    try {
      const text = await action();
      setNotice({ ok: true, text });
      reload();
      return true;
    } catch (error) {
      setNotice({ ok: false, text: message(error) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const chooseFile = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    setNotice(null);
    const result = await parsePlanExcel(file, { children, programs, funders, visitTimes });
    setUpload({ ...result, fileName: file.name });
  };

  return (
    <div>
      <PageHeader title={t('plans')} actions={
        <>
          <Button variant="secondary" onClick={() => downloadPlanTemplate({ programs, funders, visitTimes })}><Download size={16} /> {t('download_template')}</Button>
          <Button variant="secondary" disabled={!canEdit} onClick={() => fileInput.current?.click()}><Upload size={16} /> {t('upload_excel')}</Button>
          <input ref={fileInput} type="file" accept=".xlsx" className="hidden" aria-label="გეგმის Excel ფაილი" onChange={e => chooseFile(e.target.files?.[0])} />
          <Button disabled={!canEdit} onClick={() => setEditing('new')}><Plus size={16} /> {t('add')}</Button>
        </>
      } />

      <Card className="p-4 mb-4 flex flex-wrap items-center gap-3">
        <MonthPicker year={year} month={month} setYear={setYear} setMonth={setMonth} />
        <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="ბავშვი ან პირადი ნომერი" aria-label="ძებნა" className="w-56" />
        <Select value={programFilter} onChange={e => setProgramFilter(e.target.value)} aria-label="პროგრამის ფილტრი">
          <option value="">ყველა პროგრამა</option>
          {programs.map(p => <option key={p.code} value={p.code}>{p.name || p.code}</option>)}
        </Select>
        <Select value={funderFilter} onChange={e => setFunderFilter(e.target.value)} aria-label="დამფინანსებლის ფილტრი">
          <option value="">ყველა დამფინანსებელი</option>
          {funders.map(f => <option key={f.code} value={f.code}>{f.name || f.code}</option>)}
        </Select>
      </Card>

      {closed && <Card className="p-4 mb-4 border-violet-200 bg-violet-50 text-sm text-violet-900">თვე დახურულია. გეგმას ცვლის მხოლოდ ადმინი.</Card>}
      {notice && !editing && !deleting && !upload && (
        <div role="status" className={`mb-4 rounded-lg border p-4 text-sm ${notice.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'}`}>{notice.text}</div>
      )}

      <Card>
        {status === 'loading' ? <Empty text="იტვირთება..." />
          : status === 'error' ? (
            <div className="p-10 text-center text-sm text-red-700">გეგმა ვერ ჩაიტვირთა. <button className="underline" onClick={reload}>სცადეთ თავიდან</button></div>
          ) : shown.length === 0 ? <Empty text={lines.length === 0 ? 'ამ თვეზე გეგმა ჯერ არ არის' : 'ფილტრით ვერაფერი მოიძებნა'} /> : (
            <Table>
              <thead><tr>
                <Th>{t('child')}</Th><Th>{t('program')}</Th><Th>{t('funder')}</Th><Th>ხანგრძლივობა</Th><Th>{t('visits')}</Th><Th>შენიშვნა</Th><Th>{' '}</Th>
              </tr></thead>
              <tbody>
                {shown.map(l => (
                  <tr key={l.id}>
                    <Td><div className="font-medium">{childName(l.childPn)}</div><div className="font-mono text-xs text-slate-500">{l.childPn}</div></Td>
                    <Td>{nameOf(programs, l.programCode)}</Td>
                    <Td>{nameOf(funders, l.funderCode)}</Td>
                    <Td className="whitespace-nowrap">{nameOf(visitTimes, l.visitTime)}</Td>
                    <Td className="font-medium">{l.visits}</Td>
                    <Td className="text-slate-600">{l.note || '—'}</Td>
                    <Td>
                      {canEdit && (
                        <div className="flex gap-1">
                          <button aria-label="რედაქტირება" className="rounded p-1.5 hover:bg-slate-100" onClick={() => { setNotice(null); setEditing(l); }}><Pencil size={14} /></button>
                          <button aria-label="წაშლა" className="rounded p-1.5 text-red-600 hover:bg-red-50" onClick={() => { setNotice(null); setDeleting(l); }}><Trash2 size={14} /></button>
                        </div>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="bg-slate-50 font-medium">
                <Td>სულ: {new Set(shown.map(l => l.childPn)).size} ბავშვი, {shown.length} სტრიქონი</Td><Td>{''}</Td><Td>{''}</Td><Td>{''}</Td>
                <Td>{shown.reduce((sum, l) => sum + l.visits, 0)}</Td><Td>{''}</Td><Td>{''}</Td>
              </tr></tfoot>
            </Table>
          )}
      </Card>

      {editing && (
        <PlanLineModal line={editing === 'new' ? null : editing} busy={busy} error={notice && !notice.ok ? notice.text : ''}
          onClose={() => { setEditing(null); setNotice(null); }}
          onSave={async input => {
            const id = editing === 'new' ? undefined : editing.id;
            if (await run(async () => { await api.savePlanLine(year, month, input, id); return 'შენახულია'; })) setEditing(null);
          }} />
      )}

      {deleting && (
        <Modal title="სტრიქონის წაშლა" onClose={() => { setDeleting(null); setNotice(null); }}>
          <div className="space-y-4 text-sm">
            <p>{childName(deleting.childPn)} · {nameOf(programs, deleting.programCode)} · {deleting.visits} ვიზიტი. წაიშალოს {monthLabel}-ის გეგმიდან?</p>
            {notice && !notice.ok && <div role="alert" className="text-red-600">{notice.text}</div>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => { setDeleting(null); setNotice(null); }}>{t('close')}</Button>
              <Button variant="danger" disabled={busy} onClick={async () => {
                if (await run(async () => { await api.deletePlanLine(deleting.id); return 'სტრიქონი წაიშალა'; })) setDeleting(null);
              }}>წაშლა</Button>
            </div>
          </div>
        </Modal>
      )}

      {upload && (
        <Modal title={`გეგმის ატვირთვა — ${monthLabel}`} onClose={() => { setUpload(null); setNotice(null); }}>
          <div className="space-y-4 text-sm">
            <div className="font-medium break-all">{upload.fileName}</div>
            {upload.errors.length > 0 ? (
              <>
                <p className="text-red-700">ნაპოვნია {upload.errors.length} შეცდომა. ფაილი არ აიტვირთა; გაასწორეთ და სცადეთ თავიდან.</p>
                <div className="max-h-80 overflow-auto rounded-md border border-slate-200">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-left"><tr><th className="p-2">სტრიქონი</th><th className="p-2">სვეტი</th><th className="p-2">შეცდომა</th></tr></thead>
                    <tbody>{upload.errors.slice(0, 200).map((e, i) => (
                      <tr key={i} className="border-t border-slate-100 align-top"><td className="p-2">{e.row || '—'}</td><td className="p-2">{e.column}</td><td className="p-2">{e.message}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
                {upload.errors.length > 200 && <p className="text-slate-500">ნაჩვენებია პირველი 200.</p>}
              </>
            ) : (
              <>
                <p>შეცდომა არ არის: {new Set(upload.items.map(i => i.childPn)).size} ბავშვი, {upload.items.length} სტრიქონი, სულ {upload.items.reduce((s, i) => s + i.visits, 0)} ვიზიტი.</p>
                {lines.length > 0 && <p className="rounded-md bg-amber-50 p-3 text-amber-900">ამ თვეზე უკვე არის {lines.length} სტრიქონი. ატვირთვა მათ მთლიანად ჩაანაცვლებს (ძველი გეგმა აუდიტში დარჩება).</p>}
              </>
            )}
            {notice && !notice.ok && <div role="alert" className="text-red-600">{notice.text}</div>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => { setUpload(null); setNotice(null); }}>{t('close')}</Button>
              {upload.errors.length === 0 && (
                <Button disabled={busy || !canEdit} onClick={async () => {
                  if (await run(async () => `აიტვირთა ${await api.replaceMonthPlan(year, month, upload.items, upload.fileName, upload.sha256)} სტრიქონი`)) setUpload(null);
                }}>{busy ? 'იტვირთება...' : lines.length > 0 ? 'ჩანაცვლება' : 'ატვირთვა'}</Button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function PlanLineModal({ line, busy, error, onClose, onSave }: {
  line: PlanLine | null; busy: boolean; error: string; onClose: () => void; onSave: (input: api.PlanInput) => void;
}) {
  const t = useT();
  const { children, programs, funders, visitTimes } = useStore();
  const [draft, setDraft] = useState<api.PlanInput>(line ?? { childPn: '', programCode: '', funderCode: '', visitTime: '', visits: 1, note: '' });
  const [filter, setFilter] = useState('');
  const [problem, setProblem] = useState('');
  const set = (patch: Partial<api.PlanInput>) => setDraft(d => ({ ...d, ...patch }));

  const needle = filter.trim().toLowerCase();
  const options = children.filter(c => c.personalNumber === draft.childPn || !needle
    || c.personalNumber.includes(needle) || c.fullName.toLowerCase().includes(needle));
  const refSelect = (label: string, list: RefItem[], value: string, onChange: (v: string) => void) => (
    <Field label={label}>
      <Select value={value} aria-label={label} className="w-full" onChange={e => onChange(e.target.value)}>
        <option value="">{t('dash_placeholder')}</option>
        {list.filter(x => x.state === 'active' || x.code === value).map(x => <option key={x.code} value={x.code}>{x.name || x.code}</option>)}
      </Select>
    </Field>
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.childPn || !draft.programCode || !draft.funderCode || !draft.visitTime) { setProblem('შეავსეთ ყველა სავალდებულო ველი'); return; }
    if (!Number.isInteger(draft.visits) || draft.visits < 1 || draft.visits > 999) { setProblem('ვიზიტების რაოდენობა უნდა იყოს 1-დან 999-მდე'); return; }
    setProblem('');
    onSave({ ...draft, note: draft.note.trim() });
  };

  return (
    <Modal title={line ? 'გეგმის სტრიქონის შეცვლა' : 'ახალი სტრიქონი გეგმაში'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label={t('child')}>
          <div className="space-y-2">
            <Input value={filter} onChange={e => setFilter(e.target.value)} placeholder="მოძებნეთ სახელით ან პირადი ნომრით" aria-label="ბავშვის ძებნა" className="w-full" />
            <Select value={draft.childPn} aria-label="ბავშვი" className="w-full" onChange={e => set({ childPn: e.target.value })}>
              <option value="">{t('dash_placeholder')}</option>
              {options.map(c => <option key={c.id} value={c.personalNumber}>{c.fullName} · {c.personalNumber}</option>)}
            </Select>
          </div>
        </Field>
        {refSelect('პროგრამა', programs, draft.programCode, v => set({ programCode: v }))}
        {refSelect('დამფინანსებელი', funders, draft.funderCode, v => set({ funderCode: v }))}
        {refSelect('ხანგრძლივობა', visitTimes, draft.visitTime, v => set({ visitTime: v }))}
        <Field label="ვიზიტების რაოდენობა">
          <Input type="number" min={1} max={999} aria-label="ვიზიტების რაოდენობა" value={draft.visits || ''} onChange={e => set({ visits: Number(e.target.value) })} className="w-32" />
        </Field>
        <Field label="შენიშვნა">
          <Input value={draft.note} aria-label="შენიშვნა" onChange={e => set({ note: e.target.value })} className="w-full" />
        </Field>
        {(problem || error) && <div role="alert" className="text-sm text-red-600">{problem || error}</div>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>{t('close')}</Button>
          <Button type="submit" disabled={busy}>{busy ? 'ინახება...' : t('save')}</Button>
        </div>
      </form>
    </Modal>
  );
}
