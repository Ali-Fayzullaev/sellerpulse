'use client';

import {
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  ShoppingBag,
  MessagesSquare,
  Store,
  Settings,
  LogOut,
} from 'lucide-react';
import { Inbox } from '@/components/inbox';
import { Brand } from '@/components/brand';
import './workspace.css';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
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
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    try {
      setFolded(localStorage.getItem('sp-nav') === 'folded');
    } catch {
      /* Storage unavailable. Keep navigation state in memory. */
    }
  }, []);
  function fold() {
    setFolded(!folded);
    try {
      localStorage.setItem('sp-nav', folded ? 'open' : 'folded');
    } catch {
      /* Storage unavailable. Keep navigation state in memory. */
    }
  }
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
    <div className={folded ? 'workspace folded' : 'workspace'}>
      <aside className="sidebar">
        <Brand href="/dashboard" />
        <nav aria-label="Разделы">
          <button
            className="fold"
            aria-label={folded ? 'Развернуть меню' : 'Свернуть меню'}
            onClick={fold}
          >
            {folded ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}{' '}
            <span>Свернуть меню</span>
          </button>
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              title={label}
              aria-label={label}
              href={href}
              aria-current={
                pathname === href || pathname.startsWith(href + '/') ? 'page' : undefined
              }
            >
              <Icon size={21} /> <span>{label}</span>
            </Link>
          ))}
        </nav>
        <div className="account">
          <div className="email" title={session.user.email}>
            <span aria-hidden>{session.user.email[0]?.toUpperCase()}</span>
            <span className="truncate">{session.user.email}</span>
          </div>
          <Inbox key={session.user.id} userId={session.user.id} timezone={session.user.timezone} />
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
