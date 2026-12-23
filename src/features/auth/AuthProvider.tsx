import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { apiRequest } from '../../data/apiRequest';
import type { User } from '../../domain/recipe';

interface AuthState {
  user: User | null;
  status: 'loading' | 'ready' | 'error';
  error: string | null;
}
interface AuthContextValue extends AuthState {
  retry: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ user: null, status: 'loading', error: null });
  const [revision, setRevision] = useState(0);
  // An old /me result must not replace a more recent login or logout.
  const generation = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    const version = ++generation.current;
    setState({ user: null, status: 'loading', error: null });
    apiRequest<{ user: User | null }>('/api/auth/me', { signal: controller.signal }).then(({ user }) => {
      if (!controller.signal.aborted && version === generation.current) setState({ user, status: 'ready', error: null });
    }).catch((error: Error) => {
      if (!controller.signal.aborted && version === generation.current) setState({ user: null, status: 'error', error: error.message });
    });
    return () => controller.abort();
  }, [revision]);
  const retry = useCallback(() => setRevision(value => value + 1), []);
  async function authenticate(path: string, values: object) {
    ++generation.current;
    try {
      const { user } = await apiRequest<{ user: User }>(path, { method: 'POST', body: JSON.stringify(values) });
      setState({ user, status: 'ready', error: null });
    } catch (error) {
      setState(current => ({ ...current, status: 'ready' }));
      throw error;
    }
  }
  async function logout() {
    ++generation.current;
    await apiRequest<void>('/api/auth/logout', { method: 'POST' });
    setState({ user: null, status: 'ready', error: null });
  }
  return <AuthContext.Provider value={{ ...state, retry,
    login: (email, password) => authenticate('/api/auth/login', { email, password }),
    register: (name, email, password) => authenticate('/api/auth/register', { name, email, password }), logout,
  }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('AuthProvider is required.');
  return auth;
}
