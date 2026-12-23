import { AuthProvider, useAuth } from '../features/auth/AuthProvider';
import { AuthPage } from '../features/auth/AuthPage';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { ServerCatalogPage } from '../pages/ServerCatalogPage';
import { ServerFavoritesPage, ServerMyRecipesPage } from '../pages/ServerAccountPages';
import { ServerRecipePage } from '../pages/ServerRecipePage';
import { ServerRecipeActions } from '../features/recipes/ServerRecipeActions';
import { Button } from '../components/Button';
import { ServerRecipeFormPage } from '../features/recipes/ServerRecipeFormPage';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { DisplaySettings } from '../features/accessibility/DisplaySettings';
import { getCatalogHref, getRecipeCatalogHref } from '../features/recipes/catalog-query';

const navigation = [
  { to: '/recipes', label: 'Каталог', end: true },
  { to: '/favorites', label: 'Избранное', end: false },
  { to: '/recipes/new', label: 'Создать рецепт', end: false },
  { to: '/profile', label: 'Мои рецепты', end: false },
];

export function App() {
  return <AuthProvider><ServerApp /></AuthProvider>;
}

function ServerApp() {
  const { pathname, search } = useLocation();
  const catalogHref = pathname === '/recipes' ? getCatalogHref(search) : getRecipeCatalogHref(search);
  useEffect(() => { document.getElementById('main-content')?.focus(); }, [pathname]);
  return (
    <>
      <a className="skip-link" href="#main-content">Перейти к содержимому</a>
      <header className="site-header">
        <div className="site-header__inner container">
          <NavLink className="brand" to={catalogHref} aria-label="SimpleCooking — каталог рецептов">
            <span className="brand__mark" aria-hidden="true">♥</span>
            <span className="brand__name">SimpleCooking</span>
          </NavLink>
          <nav aria-label="Основная навигация">
            <ul className="site-nav">
              {navigation.map(({ to, label, end }) => (
                <li key={to}>
                  <NavLink
                    className={({ isActive }) => `site-nav__link${isActive ? ' site-nav__link--active' : ''}`}
                    end={end}
                    to={to === '/recipes' ? catalogHref : to}
                  >
                    {label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <SessionMenu />
        </div>
      </header>
      <DisplaySettings />
      <main id="main-content" className="container main-content" tabIndex={-1}>
        <p className="form-notice">Теперь SimpleCooking использует общую серверную базу. Рецепты и избранное из прежней версии остались в этом браузере без изменений; они не перенесены в аккаунт и не отображаются в серверном каталоге.</p>
        <Routes>
          <Route path="/" element={<Navigate to="/recipes" replace />} />
          <Route path="/recipes" element={<ServerCatalogPage />} />
          <Route path="/recipes/new" element={<ServerRecipeFormPage />} />
          <Route path="/recipes/:id/edit" element={<ServerRecipeFormPage />} />
          <Route path="/recipes/:id" element={<ServerRecipePage renderActions={recipe => <ServerRecipeActions recipe={recipe} />} />} />
          <Route path="/login" element={<AuthPage key="login" />} />
          <Route path="/register" element={<AuthPage key="register" register />} />
          <Route path="/profile" element={<ServerMyRecipesPage />} />
          <Route path="/favorites" element={<ServerFavoritesPage />} />
          <Route path="*" element={<Navigate to="/recipes" replace />} />
        </Routes>
      </main>
    </>
  );
}

function SessionMenu() {
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function logout() {
    if (busy) return;
    setBusy(true); setError('');
    try { await auth.logout(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось выйти. Попробуйте ещё раз.'); }
    finally { setBusy(false); }
  }
  if (auth.status === 'loading') return <p role="status">Проверяем вход…</p>;
  if (auth.status === 'error') return <div><p role="alert">{auth.error}</p><Button variant="secondary" onClick={auth.retry}>Повторить проверку входа</Button></div>;
  return <div>
    {auth.user ? <><span>{auth.user.name}</span>{' '}<Button variant="secondary" disabled={busy} onClick={logout}>{busy ? 'Выходим…' : 'Выйти'}</Button></>
      : <NavLink className="site-nav__link" to="/login">Войти</NavLink>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
