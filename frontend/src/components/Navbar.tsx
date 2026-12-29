import { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Layers3,
  LogIn,
  LogOut,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  TrendingUp,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useVariantCart } from '../context/VariantCartContext';

export function Navbar() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { activeSubject, getTasks } = useVariantCart();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const cartCount = getTasks(activeSubject).length;
  const isDark = theme === 'dark';

  useEffect(() => {
    if (!menuOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [menuOpen]);

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    navigate('/bank');
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `nav-link ${isActive ? 'nav-link-active' : ''}`;

  const mobileNavLinkClass = ({ isActive }: { isActive: boolean }) =>
    `mobile-nav-link ${isActive ? 'mobile-nav-link-active' : ''}`;

  const themeButton = (
    <button
      type="button"
      onClick={toggleTheme}
      className="theme-toggle-btn"
      aria-label="Переключить тему"
      aria-pressed={isDark}
      title={isDark ? 'Включить светлую тему' : 'Включить тёмную тему'}
    >
      {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </button>
  );

  return (
    <header className="site-header" data-subject={activeSubject}>
      <div className="site-header-inner">
        <div className="header-pill header-pill-brand">
          <Link to="/" className="site-brand" aria-label="ФИПИ Банк — на главную">
            <span className="site-brand-mark" aria-hidden="true">Ф</span>
            <span className="site-brand-copy">
              <strong>ФИПИ Банк</strong>
              <span>Подготовка к ЕГЭ · 2026</span>
            </span>
          </Link>
        </div>

        <nav className="header-pill header-pill-nav" aria-label="Основная навигация">
          <NavLink to="/bank" className={navLinkClass}>
            <BookOpen aria-hidden="true" />
            <span>Банк заданий</span>
          </NavLink>
          <NavLink to="/builder" className={navLinkClass}>
            <Layers3 aria-hidden="true" />
            <span>Конструктор</span>
            {cartCount > 0 && <span className="nav-cart-count">{cartCount}</span>}
          </NavLink>
          <NavLink to="/progress" className={navLinkClass}>
            <TrendingUp aria-hidden="true" />
            <span>Прогресс</span>
          </NavLink>
          {user && (
            <NavLink to="/profile" className={navLinkClass}>
              <UserIcon aria-hidden="true" />
              <span>Личный кабинет</span>
            </NavLink>
          )}
          {user?.role === 'admin' && (
            <NavLink to="/admin" className={navLinkClass}>
              <ShieldCheck aria-hidden="true" />
              <span>Админ-панель</span>
            </NavLink>
          )}
        </nav>

        <div className="header-pill header-pill-account">
          {themeButton}
          {user ? (
            <>
              <span className="account-name">
                <UserIcon aria-hidden="true" />
                <span>{user.username}</span>
              </span>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="account-logout"
                aria-label="Выйти"
              >
                <LogOut aria-hidden="true" />
                <span className="sr-only 2xl:not-sr-only">Выйти</span>
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="account-login">
                <LogIn aria-hidden="true" />
                <span>Войти</span>
              </Link>
              <Link to="/register" className="account-register">
                Регистрация
              </Link>
            </>
          )}
        </div>

        <div className="header-pill header-mobile-controls">
          {themeButton}
          <button
            type="button"
            className="mobile-menu-button"
            aria-label={menuOpen ? 'Закрыть меню' : 'Открыть меню'}
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            onClick={() => setMenuOpen((current) => !current)}
          >
            {menuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <div id="mobile-navigation" className="mobile-menu">
          <nav aria-label="Мобильная навигация">
            <NavLink to="/bank" onClick={() => setMenuOpen(false)} className={mobileNavLinkClass}>
              <BookOpen aria-hidden="true" /> Банк заданий
            </NavLink>
            <NavLink to="/builder" onClick={() => setMenuOpen(false)} className={mobileNavLinkClass}>
              <Layers3 aria-hidden="true" /> Конструктор
              {cartCount > 0 && <span className="nav-cart-count">{cartCount}</span>}
            </NavLink>
            <NavLink to="/progress" onClick={() => setMenuOpen(false)} className={mobileNavLinkClass}>
              <TrendingUp aria-hidden="true" /> Прогресс
            </NavLink>
            {user && (
              <NavLink to="/profile" onClick={() => setMenuOpen(false)} className={mobileNavLinkClass}>
                <UserIcon aria-hidden="true" /> Личный кабинет
              </NavLink>
            )}
            {user?.role === 'admin' && (
              <NavLink to="/admin" onClick={() => setMenuOpen(false)} className={mobileNavLinkClass}>
                <ShieldCheck aria-hidden="true" /> Админ-панель
              </NavLink>
            )}
          </nav>
          <div className="mobile-account">
            {user ? (
              <>
                <span className="account-name">
                  <UserIcon aria-hidden="true" />
                  <span>{user.username}</span>
                </span>
                <button type="button" onClick={() => void handleLogout()} className="account-logout">
                  <LogOut aria-hidden="true" /> Выйти
                </button>
              </>
            ) : (
              <>
                <Link to="/login" onClick={() => setMenuOpen(false)} className="account-login">
                  <LogIn aria-hidden="true" /> Войти
                </Link>
                <Link to="/register" onClick={() => setMenuOpen(false)} className="account-register">
                  Регистрация
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
