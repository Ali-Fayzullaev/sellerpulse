'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useSession } from '@/components/session';
import { ThemeToggle } from '@/components/theme-toggle';

const NAV = [
  { href: '/dashboard', label: 'Панель' },
  { href: '/orders', label: 'Заказы' },
  { href: '/reviews', label: 'Отзывы' },
  { href: '/shops', label: 'Магазины' },
  { href: '/settings', label: 'Настройки' },
];

export default function AppLayout({ children }: { children: ReactNode }) {
  const { session, logout } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (session.status === 'anonymous') {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [session.status, pathname, router]);

  if (session.status !== 'authenticated') {
    return (
      <p role="status" className="p-6 text-sm text-zinc-500">
        Загрузка…
      </p>
    );
  }

  const nav = (
    <nav
      aria-label="Разделы"
      className="-mx-1 flex gap-1 overflow-x-auto px-1 whitespace-nowrap lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0"
    >
      {NAV.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={`rounded-md px-3 py-2 text-sm font-medium ${
              active
                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden w-60 shrink-0 flex-col gap-6 border-r border-zinc-200 p-4 lg:flex dark:border-zinc-800">
        <Link href="/dashboard" className="px-3 text-lg font-semibold tracking-tight">
          SellerPulse
        </Link>
        {nav}
        <div className="mt-auto flex flex-col gap-3 px-3 text-sm">
          <span className="truncate text-zinc-500" title={session.user.email}>
            {session.user.email}
          </span>
          <ThemeToggle />
          <button
            type="button"
            onClick={() => void logout().then(() => router.replace('/login'))}
            className="self-start text-zinc-700 underline underline-offset-4 dark:text-zinc-300"
          >
            Выйти
          </button>
        </div>
      </aside>

      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/95 px-4 pt-3 pb-2 backdrop-blur lg:hidden dark:border-zinc-800 dark:bg-zinc-950/95">
        <div className="mb-2 flex items-center justify-between gap-3">
          <Link href="/dashboard" className="font-semibold tracking-tight">
            SellerPulse
          </Link>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => void logout().then(() => router.replace('/login'))}
              className="text-sm underline underline-offset-4"
            >
              Выйти
            </button>
          </div>
        </div>
        {nav}
      </header>

      <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">{children}</main>
    </div>
  );
}
