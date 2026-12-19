'use client';

import { emailLinkTokenSchema } from '@sellerpulse/shared';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Notice } from '@/components/auth-card';
import { postJson } from '@/lib/api';

type State = { kind: 'info' | 'ok' | 'error'; text: string };

export function VerifyEmail() {
  const token = useSearchParams().get('token') ?? '';
  const valid = emailLinkTokenSchema.safeParse(token).success;
  const [state, setState] = useState<State>({ kind: 'info', text: 'Проверяем ссылку…' });
  // The token works once; React dev mode runs effects twice, so send it only once.
  const sent = useRef(false);

  useEffect(() => {
    if (!valid || sent.current) return;
    sent.current = true;
    void postJson('/auth/verify-email', { token }).then((result) =>
      setState({ kind: result.ok ? 'ok' : 'error', text: result.message }),
    );
  }, [token, valid]);

  if (!valid) {
    return <Notice kind="error">Ссылка неполная. Откройте её из письма целиком.</Notice>;
  }
  return (
    <>
      <Notice kind={state.kind}>{state.text}</Notice>
      {state.kind === 'ok' && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Теперь можно{' '}
          <Link className="underline" href="/login">
            войти
          </Link>
          .
        </p>
      )}
    </>
  );
}
