'use client';

import { useCallback, useEffect, useState } from 'react';
import { authFetch, withQuery, type Query } from './api';

interface State<T> {
  key?: string | null;
  data: T | null;
  error: string | null;
  loading: boolean;
}

/** GET with the session token. Refetches when the path or query changes; drops stale answers. */
export function useApi<T>(path: string | null, query: Query = {}) {
  const key = path ? withQuery(path, query) : null;
  const [state, setState] = useState<State<T>>({ data: null, error: null, loading: true });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!key) return;
    let current = true;
    setState((s) => ({ ...s, loading: true }));
    void authFetch<T>(key).then((res) => {
      if (!current) return;
      setState(
        res.ok
          ? { key, data: res.data, error: null, loading: false }
          : { key, data: null, error: res.message, loading: false },
      );
    });
    return () => {
      current = false;
    };
  }, [key, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return state.key === key
    ? { ...state, reload }
    : { data: null, error: null, loading: !!key, reload };
}
