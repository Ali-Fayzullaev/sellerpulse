import { Brand } from './brand';
import { ThemeToggle } from './theme-toggle';
import type { ReactNode } from 'react';

export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="auth-layout">
      <header>
        <Brand />
        <ThemeToggle />
      </header>
      <section className="panel">
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}

export function Notice({ kind, children }: { kind: 'ok' | 'error' | 'info'; children: ReactNode }) {
  const styles = {
    ok: 'border-emerald-600/30 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200',
    error: 'border-red-600/30 bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200',
    info: 'border-transparent bg-[var(--tint)] text-[var(--ink)]',
  }[kind];
  return (
    <p
      role={kind === 'error' ? 'alert' : 'status'}
      className={`rounded-xl border px-4 py-3 text-sm leading-relaxed break-words ${styles}`}
    >
      {children}
    </p>
  );
}

export const inputClass = 'field';
export const buttonClass = 'btn primary w-full';
