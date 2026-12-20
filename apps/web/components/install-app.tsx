'use client';

import { useEffect, useState, createContext, useContext, type ReactNode } from 'react';
import { Download, CheckCircle2 } from 'lucide-react';

type PromptEvent = Event & {
  prompt: () => Promise<unknown>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};
const AppContext = createContext<{ installed: boolean; install: (() => Promise<void>) | null }>({
  installed: false,
  install: null,
});
export function AppInstallProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<PromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production')
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    setInstalled(
      matchMedia('(display-mode: standalone)').matches ||
        !!(navigator as Navigator & { standalone?: boolean }).standalone,
    );
    const ready = (event: Event) => {
      event.preventDefault();
      setPrompt(event as PromptEvent);
    };
    const done = () => {
      setPrompt(null);
      setInstalled(true);
    };
    window.addEventListener('beforeinstallprompt', ready);
    window.addEventListener('appinstalled', done);
    return () => {
      window.removeEventListener('beforeinstallprompt', ready);
      window.removeEventListener('appinstalled', done);
    };
  }, []);
  async function install() {
    if (!prompt) return;
    setPrompt(null);
    await prompt.prompt();
    if ((await prompt.userChoice).outcome === 'accepted') setInstalled(true);
  }
  return (
    <AppContext.Provider value={{ installed, install: prompt ? install : null }}>
      {children}
    </AppContext.Provider>
  );
}

export function InstallApp() {
  const { installed, install } = useContext(AppContext);
  const [help, setHelp] = useState(false);
  if (installed)
    return (
      <p className="flex items-center gap-2 text-sm">
        <CheckCircle2 size={18} />
        SellerPulse установлен
      </p>
    );
  return (
    <div className="text-sm">
      <p className="mb-4 text-zinc-500">
        Открывайте панель с главного экрана. Для загрузки данных нужен интернет.
      </p>
      <button
        className="btn primary"
        onClick={() => (install ? void install().catch(() => setHelp(true)) : setHelp(!help))}
      >
        <Download size={17} />
        {install ? 'Установить SellerPulse' : 'Как установить'}
      </button>
      {help && (
        <div className="mt-4 grid gap-2 leading-relaxed">
          <p>
            <b>iPhone и iPad.</b> Откройте сайт в Safari, нажмите «Поделиться» и выберите «На экран
            Домой».
          </p>
          <p>
            <b>Android и компьютер.</b> В меню браузера выберите установку приложения или добавление
            на главный экран. Если пункта нет, откройте сайт через HTTPS в браузере с поддержкой
            установки.
          </p>
        </div>
      )}
    </div>
  );
}
