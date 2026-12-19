'use client';

import { emailSchema } from '@sellerpulse/shared';
import { useState, type FormEvent } from 'react';
import { buttonClass, inputClass, Notice } from '@/components/auth-card';
import { postJson, type ApiResult } from '@/lib/api';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<ApiResult | null>(null);
  const [busy, setBusy] = useState(false);

  if (result?.ok) {
    return <Notice kind="ok">{result.message}</Notice>;
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setError('Введите корректный email');
      return;
    }
    setError('');
    setBusy(true);
    setResult(await postJson('/auth/forgot-password', { email: parsed.data }));
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Пришлём ссылку для нового пароля, если такой адрес зарегистрирован.
      </p>
      <label className="flex flex-col gap-1 text-sm">
        Email
        <input
          type="email"
          autoComplete="email"
          className={inputClass}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={Boolean(error)}
        />
      </label>
      {error && <Notice kind="error">{error}</Notice>}
      {result && !result.ok && <Notice kind="error">{result.message}</Notice>}
      <button type="submit" className={buttonClass} disabled={busy}>
        {busy ? 'Отправляем…' : 'Отправить ссылку'}
      </button>
    </form>
  );
}
