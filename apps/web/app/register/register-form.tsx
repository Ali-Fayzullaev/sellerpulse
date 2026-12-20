'use client';

import { registerSchema } from '@sellerpulse/shared';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { buttonClass, inputClass, Notice } from '@/components/auth-card';
import { postJson } from '@/lib/api';

export function RegisterForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Awaited<ReturnType<typeof postJson>> | null>(null);
  const [busy, setBusy] = useState(false);

  // Demo deploy: the API confirms the account at once, there is no letter to wait for.
  if (result?.ok && (result.data as { ready?: boolean } | null)?.ready) {
    return (
      <Notice kind="ok">
        {result.message}.{' '}
        <Link className="underline" href="/login">
          Войти
        </Link>
      </Notice>
    );
  }

  if (result?.ok) {
    return (
      <Notice kind="ok">
        {result.message}. Откройте ссылку из письма, чтобы подтвердить адрес, затем{' '}
        <Link className="underline" href="/login">
          войдите
        </Link>
        .
      </Notice>
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = registerSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Проверьте поля');
      return;
    }
    setError('');
    setBusy(true);
    setResult(await postJson('/auth/register', parsed.data));
    setBusy(false);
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
          autoComplete="new-password"
          className={inputClass}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-describedby="password-hint"
        />
        <span id="password-hint" className="text-zinc-500">
          Не короче 8 символов
        </span>
      </label>
      {error && <Notice kind="error">{error}</Notice>}
      {result && !result.ok && <Notice kind="error">{result.message}</Notice>}
      <button type="submit" className={buttonClass} disabled={busy}>
        {busy ? 'Создаём…' : 'Создать аккаунт'}
      </button>
      <p className="text-sm">
        Уже есть аккаунт?{' '}
        <Link className="underline underline-offset-4" href="/login">
          Войти
        </Link>
      </p>
    </form>
  );
}
