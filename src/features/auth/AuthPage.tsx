import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { useAuth } from './AuthProvider';

export function AuthPage({ register = false }: { register?: boolean }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (auth.user) return <Navigate to="/profile" replace />;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (register) await auth.register(name.trim(), email.trim(), password);
      else await auth.login(email.trim(), password);
      setPassword('');
      navigate('/profile', { replace: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось войти. Попробуйте ещё раз.');
    } finally { setBusy(false); }
  }
  return <section className="create-recipe-page">
    <header className="page-intro"><h1>{register ? 'Создать аккаунт' : 'Войти'}</h1>
      <p>Ваши рецепты и избранное будут доступны на всех устройствах.</p></header>
    <form className="form-panel" onSubmit={submit}>
      {error && <p role="alert">{error}</p>}
      {register && <Input label="Имя *" name="name" autoComplete="name" required maxLength={100} value={name} onChange={event => setName(event.target.value)} />}
      <Input label="Электронная почта *" name="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} />
      <Input label="Пароль *" name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
        required minLength={register ? 12 : undefined} maxLength={128} value={password} onChange={event => setPassword(event.target.value)}
        aria-describedby={register ? 'password-hint' : undefined} />
      {register && <p id="password-hint">От 12 до 128 символов.</p>}
      <Button type="submit" disabled={busy}>{busy ? 'Подождите…' : register ? 'Создать аккаунт' : 'Войти'}</Button>
      <Link to={register ? '/login' : '/register'}>{register ? 'Уже есть аккаунт? Войти' : 'Создать аккаунт'}</Link>
    </form>
  </section>;
}
