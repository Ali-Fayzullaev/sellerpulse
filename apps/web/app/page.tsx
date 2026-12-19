'use client';

import Link from 'next/link';
import { useSession } from '@/components/session';
import { ThemeToggle } from '@/components/theme-toggle';

const primary =
  'rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300';
const secondary =
  'rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800';

export default function HomePage() {
  const { session } = useSession();
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-6 px-6 py-16">
      <div className="flex items-center justify-between gap-4">
        <span className="text-lg font-semibold tracking-tight">SellerPulse</span>
        <ThemeToggle />
      </div>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        Товары, остатки, заказы и продажи из нескольких маркетплейсов в одном месте
      </h1>
      <p className="text-zinc-600 dark:text-zinc-400">
        Подключите магазин по API-ключу: сервис сам загрузит данные, покажет выручку по дням,
        лидеров продаж и товары, которые заканчиваются.
      </p>
      <div className="flex flex-wrap gap-3">
        {session.status === 'authenticated' ? (
          <Link href="/dashboard" className={primary}>
            Открыть панель
          </Link>
        ) : (
          <>
            <Link href="/login" className={primary}>
              Войти
            </Link>
            <Link href="/register" className={secondary}>
              Регистрация
            </Link>
          </>
        )}
      </div>
      <p className="text-sm text-zinc-500">
        Учебный проект. Сервис не связан с маркетплейсами и работает на вымышленных данных.
      </p>
    </main>
  );
}
