'use client';

import {
  LayoutDashboard,
  ShoppingBag,
  MessagesSquare,
  Store,
  Settings,
  LogOut,
} from 'lucide-react';
import { Brand } from '@/components/brand';
import './workspace.css';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useSession } from '@/components/session';
import { ThemeToggle } from '@/components/theme-toggle';

const NAV = [
  { href: '/dashboard', icon: LayoutDashboard, label: 'Панель' },
  { href: '/orders', icon: ShoppingBag, label: 'Заказы' },
  { href: '/reviews', icon: MessagesSquare, label: 'Отзывы' },
  { href: '/shops', icon: Store, label: 'Магазины' },
  { href: '/settings', icon: Settings, label: 'Настройки' },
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

  return (
    <div className="workspace">
      <aside className="sidebar">
        <Brand href="/dashboard" />
        <nav aria-label="Разделы">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={
                pathname === href || pathname.startsWith(href + '/') ? 'page' : undefined
              }
            >
              <Icon size={21} /> {label}
            </Link>
          ))}
        </nav>
        <div className="account">
          <div className="email" title={session.user.email}>
            <span aria-hidden>{session.user.email[0]?.toUpperCase()}</span>
            <span className="truncate">{session.user.email}</span>
          </div>
          <ThemeToggle />
          <button
            type="button"
            aria-label="Выйти"
            title="Выйти"
            onClick={() => void logout().then(() => router.replace('/login'))}
          >
            <LogOut size={19} />
            <span>Выйти</span>
          </button>
        </div>
      </aside>
      <main>{children}</main>
    </div>
  );
}
