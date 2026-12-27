import { useStore } from '../store';
import { Button } from '../ui/primitives';
import { PasswordForm } from './PasswordForm';

/** პირველი შესვლა დროებითი პაროლით: სანამ პაროლი არ შეიცვლება, ბაზა მონაცემებს არ აძლევს. */
export function FirstLogin() {
  const { profile, logout } = useStore();
  if (!profile) return null;
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 to-teal-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-8">
        <h1 className="text-lg font-semibold text-slate-900">დააყენეთ ახალი პაროლი</h1>
        <p className="mt-1 mb-6 text-sm text-slate-500">
          {profile.fullName}, დროებითი პაროლი მხოლოდ პირველი შესვლისთვისაა.
        </p>
        <PasswordForm requireCurrent={false} />
        <Button variant="secondary" className="mt-3 w-full justify-center" onClick={() => logout()}>გასვლა</Button>
      </div>
    </div>
  );
}
