'use client';

import { loginSchema } from '@sellerpulse/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { buttonClass, inputClass, Notice } from '@/components/auth-card';
import { useSession } from '@/components/session';
import { safeNext } from '@/lib/navigation';

export function LoginForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const { session, login } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (session.status === 'authenticated') router.replace(next);
  }, [session.status, next, router]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError('Введите email и пароль');
      return;
    }
    setError('');
    setBusy(true);
    const res = await login(parsed.data.email, parsed.data.password);
    setBusy(false);
    if (!res.ok) setError(res.message);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <label className="flex flex-col gap-1 text-sm">
        Email
        <input
          type="email"
          autoComplete="email"
          className={inputClass}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Пароль
        <input
          type="password"
          autoComplete="current-password"
          className={inputClass}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className={buttonClass} disabled={busy}>
        {busy ? 'Входим…' : 'Войти'}
      </button>
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <Link className="underline underline-offset-4" href="/register">
          Регистрация
        </Link>
        <Link className="underline underline-offset-4" href="/forgot-password">
          Забыли пароль?
        </Link>
      </div>
    </form>
  );
}
