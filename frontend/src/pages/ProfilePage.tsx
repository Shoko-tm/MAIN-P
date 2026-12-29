import { Link } from 'react-router-dom';
import { StudyDashboard } from '../components/StudyDashboard';
import { useAuth } from '../context/AuthContext';

export function ProfilePage() {
  const { user, loading: authLoading } = useAuth();
  if (authLoading) {
    return <div className="p-10 text-center text-sm text-slate-500">Проверка авторизации...</div>;
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="text-xl font-extrabold text-slate-900">Требуется вход в личный кабинет</h1>
          <p className="mt-2 text-sm text-slate-500">
            Авторизуйтесь, чтобы отслеживать статистику по номерам КИМ и сохранять созданные варианты.
          </p>
          <Link
            to="/login"
            className="mt-5 inline-block rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white"
          >
            Войти в аккаунт
          </Link>
        </div>
      </div>
    );
  }

  return <StudyDashboard user={user} />;
}
