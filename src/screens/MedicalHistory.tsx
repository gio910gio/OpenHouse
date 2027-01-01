import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useStore } from '../store';
import type { Child, RefItem } from '../types';
import { Button, Card, Empty, Table, Td, Th } from '../ui/primitives';
import { formatDateKa } from '../ui/DatePicker';

/**
 * ბავშვის სამედიცინო ისტორია. ვიზიტები ნამდვილი რეპორტებიდან ითვლება;
 * დანარჩენი ნაწილები ასაწყობია — აქ მხოლოდ შეთანხმებული ჩარჩოა, ველები ჯერ არ ინახება.
 * საფუძველი: ბავშვთა რეაბილიტაცია/აბილიტაციის მინიმალური სტანდარტი (12.01.2023 №1/ნ).
 */
const PLANNED: { key: string; title: string; about: string; fields: string[] }[] = [
  {
    key: 'file', title: 'პირადი საქმე', about: 'საბუთები, რომლებიც ბავშვის საქმეში უნდა იდოს, და მათი ვადები.',
    fields: ['ამბულატორიული ბარათი', 'დაბადების მოწმობის ასლი', 'კანონიერი წარმომადგენლის პირადობის ასლი', 'ცნობა ჯანმრთელობის შესახებ (IV-100/ა)', 'შშმ სტატუსის დამადასტურებელი საბუთი', 'ხელშეკრულება და ინფორმირებული თანხმობა', 'დიაგნოზი, ალერგია, მედიკამენტები, უკუჩვენებები'],
  },
  {
    key: 'assessment', title: 'შეფასება', about: 'საწყისი და განმეორებითი შეფასება, რომ შედეგი ერთმანეთს შევადაროთ.',
    fields: ['თარიღი და სპეციალისტი', 'ძლიერი მხარეები და საჭიროებები', 'მოტორიკა', 'მეტყველება და კომუნიკაცია', 'თვითმოვლა', 'ქცევა და ემოცია', 'სოციალური და შემეცნებითი უნარები', 'გამოყენებული ტესტი და ქულა'],
  },
  {
    key: 'plan', title: 'ინდივიდუალური გეგმა', about: 'მიზნები, რომლებზეც გუნდი მუშაობს. გადაიხედება 6 თვეში ერთხელ.',
    fields: ['გრძელვადიანი მიზანი', 'მოკლევადიანი გაზომვადი მიზნები და ვადა', 'პროგრამა, სიხშირე, პასუხისმგებელი სპეციალისტი', 'მიღწევის დონე თითო მიზანზე', 'გადახედვის თარიღი', 'კანონიერი წარმომადგენლის ხელმოწერა'],
  },
  {
    key: 'notes', title: 'სპეციალისტის ჩანაწერები', about: 'რა გაკეთდა და როგორ ვითარდება ბავშვი.',
    fields: ['თარიღი, პროგრამა, სპეციალისტი', 'რა გაკეთდა', 'ბავშვის რეაქცია და დაკვირვება', 'რომელ მიზანს ეხება და რა პროგრესია', 'დავალება სახლში', 'შემდეგი ნაბიჯი'],
  },
  {
    key: 'team', title: 'გუნდი და დასკვნა', about: 'გუნდის შეხვედრები, პერიოდული პროგრესი და მომსახურების დასრულება.',
    fields: ['შეხვედრის თარიღი და მონაწილეები', 'განხილული მიზნები და გადაწყვეტილება', 'პერიოდული პროგრესის რეპორტი მშობლისთვის', 'დასრულების მიზეზი, შედეგი და რეკომენდაცია'],
  },
];

const nameOf = (list: RefItem[], code?: string | null) => list.find(x => x.code === code)?.name || code || '—';

export function MedicalHistory({ child, age, onBack }: { child: Child; age: number | null; onBack: () => void }) {
  const [tab, setTab] = useState('visits');
  const planned = PLANNED.find(p => p.key === tab);

  return (
    <div>
      <Button variant="secondary" onClick={onBack} className="mb-4"><ArrowLeft size={14} /> ბავშვების სია</Button>
      <Card className="mb-4 p-5">
        <h1 className="text-xl font-semibold text-slate-900">{child.fullName}</h1>
        <p className="mt-1 text-sm text-slate-500">
          სამედიცინო ისტორია · პ/ნ {child.personalNumber}
          {child.birthDate && <> · დაბ. {formatDateKa(child.birthDate)}{age !== null && ` (${age} წ)`}</>}
        </p>
      </Card>
      <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
        {[{ key: 'visits', title: 'ვიზიტები' }, ...PLANNED].map(x => (
          <button key={x.key} role="tab" aria-selected={tab === x.key} onClick={() => setTab(x.key)}
            className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium ${tab === x.key ? 'border-teal-700 text-teal-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
            {x.title}
          </button>
        ))}
      </div>
      {planned ? (
        <Card className="max-w-3xl p-5">
          <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">ასაწყობია: ველები შესათანხმებელია, ჩაწერა ჯერ არ შეიძლება.</div>
          <h2 className="font-semibold text-slate-900">{planned.title}</h2>
          <p className="mt-1 text-sm text-slate-600">{planned.about}</p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">{planned.fields.map(f => <li key={f}>{f}</li>)}</ul>
        </Card>
      ) : <Visits childPn={child.personalNumber} />}
    </div>
  );
}

function Visits({ childPn }: { childPn: string }) {
  const { reports, employees, programs, funders, visitTimes } = useStore();
  // დრაფტი ჯერ არ ითვლება: სპეციალისტს რეპორტი გაგზავნილი უნდა ჰქონდეს
  const rows = reports.filter(r => r.state !== 'draft').flatMap(r => r.items.filter(i => i.childPn === childPn && i.visits > 0).map(i => ({
    id: i.id, period: `${r.year}-${String(r.month).padStart(2, '0')}`, program: nameOf(programs, i.programCode), funder: nameOf(funders, i.funderCode),
    duration: nameOf(visitTimes, i.visitTime), visits: i.visits,
    specialist: employees.find(e => e.personalNumber === r.employeePn)?.fullName ?? r.employeePn,
  }))).sort((a, b) => b.period.localeCompare(a.period) || a.program.localeCompare(b.program, 'ka'));
  if (rows.length === 0) return <Card><Empty text="გაგზავნილ რეპორტებში ამ ბავშვზე ვიზიტი არ არის" /></Card>;

  const byProgram = new Map<string, { visits: number; specialists: Set<string>; from: string; to: string }>();
  for (const r of rows) {
    const p = byProgram.get(r.program) ?? { visits: 0, specialists: new Set<string>(), from: r.period, to: r.period };
    p.visits += r.visits;
    p.specialists.add(r.specialist);
    if (r.period < p.from) p.from = r.period;
    if (r.period > p.to) p.to = r.period;
    byProgram.set(r.program, p);
  }
  const total = rows.reduce((sum, r) => sum + r.visits, 0);

  return (
    <div className="space-y-4">
      <Card>
        <h2 className="px-4 py-3 font-semibold text-slate-900">პროგრამების მიხედვით · სულ {total} ვიზიტი</h2>
        <Table>
          <thead><tr><Th>პროგრამა</Th><Th>ვიზიტები</Th><Th>სპეციალისტი</Th><Th>პერიოდი</Th></tr></thead>
          <tbody>{[...byProgram].map(([program, p]) => (
            <tr key={program}><Td className="font-medium">{program}</Td><Td>{p.visits}</Td><Td>{[...p.specialists].join(', ')}</Td><Td>{p.from === p.to ? p.from : `${p.from} – ${p.to}`}</Td></tr>
          ))}</tbody>
        </Table>
      </Card>
      <Card>
        <h2 className="px-4 py-3 font-semibold text-slate-900">თვეების მიხედვით</h2>
        <Table>
          <thead><tr><Th>თვე</Th><Th>პროგრამა</Th><Th>სპეციალისტი</Th><Th>დამფინანსებელი</Th><Th>ხანგრძლივობა</Th><Th>ვიზიტები</Th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.id}><Td>{r.period}</Td><Td>{r.program}</Td><Td>{r.specialist}</Td><Td>{r.funder}</Td><Td>{r.duration}</Td><Td className="font-medium">{r.visits}</Td></tr>
          ))}</tbody>
        </Table>
      </Card>
    </div>
  );
}
