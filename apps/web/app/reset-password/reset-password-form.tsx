'use client';

import { emailLinkTokenSchema, passwordSchema } from '@sellerpulse/shared';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { buttonClass, inputClass, Notice } from '@/components/auth-card';
import { postJson, type ApiResult } from '@/lib/api';

export function ResetPasswordForm() {
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<ApiResult | null>(null);
  const [busy, setBusy] = useState(false);

  if (!emailLinkTokenSchema.safeParse(token).success) {
    return (
      <Notice kind="error">
        Ссылка неполная. Откройте её из письма целиком или{' '}
        <Link className="underline" href="/forgot-password">
          запросите новую
        </Link>
        .
      </Notice>
    );
  }

  if (result?.ok) {
    return <Notice kind="ok">{result.message}</Notice>;
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Неверный пароль');
      return;
    }
    setError('');
    setBusy(true);
    setResult(await postJson('/auth/reset-password', { token, password }));
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <label className="flex flex-col gap-1 text-sm">
        Новый пароль
        <input
          type="password"
          autoComplete="new-password"
          className={inputClass}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={Boolean(error)}
        />
      </label>
      {error && <Notice kind="error">{error}</Notice>}
      {result && !result.ok && <Notice kind="error">{result.message}</Notice>}
      <button type="submit" className={buttonClass} disabled={busy}>
        {busy ? 'Сохраняем…' : 'Сохранить пароль'}
      </button>
    </form>
  );
}
