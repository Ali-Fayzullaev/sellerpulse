import Link from 'next/link';
import { Brand } from '@/components/brand';
import { ThemeToggle } from '@/components/theme-toggle';
import { Report } from '@/components/report';
import '../(app)/workspace.css';

export const metadata = { title: 'Демо-кабинет · SellerPulse' };
export default function DemoPage() {
  return (
    <div className="workspace demo-workspace">
      <header>
        <Brand />
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/login" className="btn primary">
            Войти
          </Link>
        </div>
      </header>
      <main>
        <p className="mb-2 text-sm text-zinc-500">Два магазина · Вымышленные данные</p>
        <Report demo />
      </main>
    </div>
  );
}
