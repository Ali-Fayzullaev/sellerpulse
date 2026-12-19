'use client';

import type { MeResponse } from '@sellerpulse/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  authFetch,
  login as apiLogin,
  logout as apiLogout,
  onSessionLost,
  refreshAccessToken,
  type ApiData,
} from '@/lib/api';

type Session =
  | { status: 'loading'; user: null }
  | { status: 'anonymous'; user: null }
  | { status: 'authenticated'; user: MeResponse };

interface SessionApi {
  session: Session;
  login(email: string, password: string): Promise<ApiData<unknown>>;
  logout(): Promise<void>;
}

const SessionContext = createContext<SessionApi | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ status: 'loading', user: null });

  const loadUser = useCallback(async () => {
    const me = await authFetch<MeResponse>('/me');
    setSession(
      me.ok && me.data
        ? { status: 'authenticated', user: me.data }
        : { status: 'anonymous', user: null },
    );
  }, []);

  useEffect(() => {
    let active = true;
    // After a reload the token in memory is gone: the refresh cookie brings it back.
    void refreshAccessToken().then((token) => {
      if (!active) return;
      if (token) void loadUser();
      else setSession({ status: 'anonymous', user: null });
    });
    const stop = onSessionLost(() => setSession({ status: 'anonymous', user: null }));
    return () => {
      active = false;
      stop();
    };
  }, [loadUser]);

  const api = useMemo<SessionApi>(
    () => ({
      session,
      async login(email, password) {
        const res = await apiLogin(email, password);
        if (res.ok) await loadUser();
        return res;
      },
      async logout() {
        await apiLogout();
        setSession({ status: 'anonymous', user: null });
      },
    }),
    [session, loadUser],
  );

  return <SessionContext.Provider value={api}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionApi {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession outside SessionProvider');
  return value;
}
