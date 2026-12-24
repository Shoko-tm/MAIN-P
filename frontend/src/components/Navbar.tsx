import { Link, NavLink, useNavigate } from 'react-router-dom';
import { BookOpen, Layers, LogIn, LogOut, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useVariantCart } from '../context/VariantCartContext';

export function Navbar() {
  const { user, logout } = useAuth();
  const { activeSubject, getTasks } = useVariantCart();
  const navigate = useNavigate();

  const cartCount = getTasks(activeSubject).length;

  const handleLogout = async () => {
    await logout();
    navigate('/bank');
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      isActive
        ? 'bg-blue-50 text-blue-700'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <Link to="/bank" className="flex items-center gap-2.5 text-slate-900">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 font-bold text-white shadow-sm">
              ЕГЭ
            </div>
            <div className="leading-tight">
              <div className="text-base font-bold tracking-tight">ФИПИ Банк 2026</div>
              <div className="text-xs text-slate-500">Математика и Физика</div>
            </div>
          </Link>

          <nav className="flex flex-wrap items-center gap-1" aria-label="Основная навигация">
            <NavLink to="/bank" className={navLinkClass}>
              <BookOpen className="h-4 w-4" />
              <span>Банк заданий</span>
            </NavLink>

            <NavLink to="/builder" className={navLinkClass}>
              <Layers className="h-4 w-4" />
              <span>Конструктор</span>
              {cartCount > 0 && (
                <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1.5 text-xs font-semibold text-white">
                  {cartCount}
                </span>
              )}
            </NavLink>

            {user && (
              <NavLink to="/profile" className={navLinkClass}>
                <UserIcon className="h-4 w-4" />
                <span>Личный кабинет</span>
              </NavLink>
            )}

            {user?.role === 'admin' && (
              <NavLink to="/admin" className={navLinkClass}>
                <ShieldCheck className="h-4 w-4" />
                <span>Админ-панель</span>
              </NavLink>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {user ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-700">
                <UserIcon className="h-4 w-4 text-blue-600" />
                <span>{user.username}</span>
              </span>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <LogOut className="h-4 w-4" />
                <span>Выйти</span>
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                <LogIn className="h-4 w-4" />
                <span>Войти</span>
              </Link>
              <Link
                to="/register"
                className="inline-flex items-center rounded-lg bg-blue-600 px-3.5 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
              >
                Регистрация
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
