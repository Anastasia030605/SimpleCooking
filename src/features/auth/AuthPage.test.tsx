import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthPage } from './AuthPage';
import { AuthProvider, useAuth } from './AuthProvider';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => vi.unstubAllGlobals());

describe('server account UI', () => {
  it('restores a session and preserves it when logout fails', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json({ user: { id: 'alice', name: 'Алиса' } }))
      .mockResolvedValueOnce(json({ error: { message: 'Сервер недоступен.' } }, 503));
    vi.stubGlobal('fetch', fetcher);
    function Probe() {
      const auth = useAuth();
      return <><p>{auth.user?.name ?? auth.status}</p><button onClick={() => { void auth.logout().catch(() => undefined); }}>Выход</button></>;
    }
    render(<AuthProvider><Probe /></AuthProvider>);
    expect(await screen.findByText('Алиса')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Выход'));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Алиса')).toBeInTheDocument();
    expect(fetcher.mock.calls[1][1]).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } });
  });

  it('shows a failed login without reporting success or clearing the form', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ user: null }))
      .mockResolvedValueOnce(json({ error: { message: 'Не удалось войти с этими данными.' } }, 401)));
    const user = userEvent.setup();
    render(<MemoryRouter><AuthProvider><AuthPage /></AuthProvider></MemoryRouter>);
    await user.type(screen.getByLabelText('Электронная почта *'), 'alice@example.test');
    await user.type(screen.getByLabelText('Пароль *'), 'a-valid-password');
    await user.click(screen.getByRole('button', { name: 'Войти' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось войти');
    expect(screen.getByLabelText('Электронная почта *')).toHaveValue('alice@example.test');
    expect(screen.getByRole('button', { name: 'Войти' })).toBeEnabled();
  });
});
