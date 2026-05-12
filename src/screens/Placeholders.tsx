import { Card, PageHeader } from '../ui/primitives';

function Placeholder({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} />
      <Card className="p-10 text-center text-slate-500 text-sm">ეს ეკრანი მზადდება.</Card>
    </div>
  );
}

export const DiscrepancyApproval = () => <Placeholder title="აცდენების დამტკიცება" />;
export const MonthlyGeneralReport = () => <Placeholder title="საერთო თვის რეპორტი" />;
export const PensionReport = () => <Placeholder title="საპენსიო რეპორტი" />;
export const IncomeTaxReport = () => <Placeholder title="საშემოსავლო რეპორტი" />;
export const NetPayoutReport = () => <Placeholder title="ხელზე ასაღები რეპორტი" />;
export const MonthCloseHistory = () => <Placeholder title="თვის დახურვის ისტორია" />;
export const FilesHistory = () => <Placeholder title="ატვირთული ფაილების ისტორია" />;
export const Packages = () => <Placeholder title="კერძო/საგარანტიო პაკეტები" />;
export const ChildrenBalances = () => <Placeholder title="ბავშვების ბალანსი" />;
export const MyPayroll = () => <Placeholder title="ჩემი ხელფასი" />;
