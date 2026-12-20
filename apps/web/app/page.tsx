'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  ChartNoAxesCombined,
  Menu,
  MessageSquareText,
  Package,
  Play,
  Plus,
  Send,
  X,
} from 'lucide-react';
import { Brand } from '@/components/brand';
import { useSession } from '@/components/session';
import { ThemeToggle } from '@/components/theme-toggle';
import { Parcel } from '@/components/parcel';
import { Demo, type Example } from '@/components/demo';
import './home.css';

const features = [
  {
    key: 'sales',
    icon: ChartNoAxesCombined,
    title: 'Аналитика продаж',
    text: 'Выручка, заказы и динамика продаж по дням.',
  },
  {
    key: 'stock',
    icon: Package,
    title: 'Контроль остатков',
    text: 'Узнайте, какие товары пора пополнить на складе.',
  },
  {
    key: 'reviews',
    icon: MessageSquareText,
    title: 'Отзывы с ИИ',
    text: 'Готовьте ответы покупателям с помощью ИИ.',
  },
  {
    key: 'telegram',
    icon: Send,
    title: 'Telegram-бот',
    text: 'Получайте уведомления о важных событиях.',
  },
] as const;

const questions = [
  [
    'Как начать работу?',
    'Зарегистрируйтесь, подтвердите почту и войдите в кабинет. В разделе «Магазины» выберите Wildberries и введите тестовый API-ключ. После первой синхронизации на панели появятся данные.',
  ],
  [
    'Нужен ли настоящий магазин?',
    'Нет. Это учебный проект с вымышленными заказами и отзывами. Используйте демонстрационный ключ, указанный в форме подключения. Не вводите ключ действующего магазина.',
  ],
  [
    'Какие маркетплейсы доступны?',
    'Доступны тестовые магазины Wildberries и Ozon. Для Ozon введите Client-Id и тестовый API-ключ из формы подключения.',
  ],
  [
    'Может ли ИИ сам опубликовать ответ?',
    'Нет. ИИ готовит черновик. Вы можете проверить текст, внести правки и скопировать его. На день доступно до 20 черновиков.',
  ],
];

export default function HomePage() {
  const { session } = useSession();
  const signedIn = session.status === 'authenticated';
  const [example, setExample] = useState<Example>('sales');
  const [menu, setMenu] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  return (
    <div className="home">
      <header
        className="site-header wrap"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && menu) {
            setMenu(false);
            menuButton.current?.focus();
          }
        }}
      >
        <Brand />
        <nav
          id="sections"
          className={menu ? 'is-open' : ''}
          aria-label="О сервисе"
          onClick={() => setMenu(false)}
        >
          <a href="#features">Возможности</a>
          <Link href="/demo">Демо-кабинет</Link>
          <a href="#faq">Вопросы и ответы</a>
          {!signedIn && (
            <Link className="mobile-register" href="/register">
              Регистрация
            </Link>
          )}
        </nav>
        <div className="head-actions">
          <ThemeToggle />
          {signedIn ? (
            <Link className="btn ink" href="/dashboard">
              Панель
            </Link>
          ) : (
            <>
              <Link href="/login">Войти</Link>
              <Link className="btn ink" href="/register">
                Регистрация
              </Link>
            </>
          )}
          <button
            ref={menuButton}
            className="menu-button"
            aria-label="Меню"
            aria-controls="sections"
            aria-expanded={menu}
            onClick={() => {
              setMenu(!menu);
              if (!menu)
                requestAnimationFrame(() =>
                  document.querySelector<HTMLElement>('#sections a')?.focus(),
                );
            }}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </div>
      </header>
      <main className="wrap">
        <section className="hero">
          <div className="hero-text">
            <div className="wb-label">
              <span>WB</span>Wildberries и Ozon
            </div>
            <h1>
              Все продажи
              <br />
              <em>под контролем</em>
            </h1>
            <p>
              Следите за выручкой, заказами и&nbsp;остатками. Отвечайте на отзывы с&nbsp;ИИ
              и&nbsp;получайте уведомления в&nbsp;Telegram.
            </p>
            <div className="hero-actions">
              <Link className="btn primary" href={signedIn ? '/dashboard' : '/register'}>
                {signedIn ? 'Открыть панель' : 'Создать аккаунт'} <ArrowRight size={20} />
              </Link>
              <a href="#demo" className="btn outline-btn" onClick={() => setExample('sales')}>
                <Play size={17} fill="currentColor" />
                Смотреть демо
              </a>
            </div>
          </div>
          <Parcel />
        </section>
        <section className="features" id="features" aria-label="Возможности">
          {features.map(({ key, icon: Icon, title, text }) => (
            <a
              key={key}
              href="#demo"
              onClick={() => setExample(key)}
              className="feature"
              data-example={key}
            >
              <span className="feature-icon">
                <Icon size={27} />
              </span>
              <ArrowUpRight className="feature-arrow" size={21} />
              <h2>{title}</h2>
              <p>{text}</p>
            </a>
          ))}
        </section>
        <section id="demo" className="home-section">
          <h2>Попробуйте SellerPulse</h2>
          <p>Интерактивное демо на вымышленных данных</p>
          <div className="demo-frame">
            <div className="demo-switch" role="group" aria-label="Примеры">
              {features.map(({ key, title, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={example === key}
                  onClick={() => setExample(key)}
                >
                  <Icon size={19} />
                  {title}
                </button>
              ))}
            </div>
            <Demo example={example} />
            <Link href="/demo" className="btn primary mt-6">
              Открыть демо-кабинет <ArrowRight size={18} />
            </Link>
          </div>
        </section>
        <section id="faq" className="home-section questions">
          <h2>Вопросы и ответы</h2>
          {questions.map(([question, answer]) => (
            <details key={question}>
              <summary>
                {question}
                <Plus size={22} />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </section>
      </main>
      <footer className="wrap">
        <Brand />
        <p>Учебный проект на вымышленных данных. SellerPulse не связан с Wildberries или Ozon.</p>
      </footer>
    </div>
  );
}
