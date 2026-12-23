import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/Button';
import { useAuth } from './AuthProvider';

export function AccountGate({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (auth.status === 'loading') return <p role="status">Проверяем вход…</p>;
  if (auth.status === 'error') return <section className="message-panel">
    <h1>Не удалось проверить вход</h1><p role="alert">{auth.error}</p>
    <Button onClick={auth.retry}>Повторить</Button>
  </section>;
  if (!auth.user) return <section className="message-panel">
    <h1>Войдите в аккаунт</h1>
    <p>Публикация рецептов, личный список и избранное доступны после входа.</p>
    <Link className="button button--primary" to="/login">Войти</Link>{' '}
    <Link className="back-link" to="/register">Создать аккаунт</Link>
  </section>;
  return <>{children}</>;
}
