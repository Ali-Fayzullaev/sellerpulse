import { AppInstallProvider } from '@/components/install-app';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { SessionProvider } from '@/components/session';
import { themeScript } from '@/lib/theme';
import '@fontsource-variable/manrope';
import './globals.css';

export const metadata: Metadata = {
  title: 'SellerPulse',
  icons: { apple: '/pulse-180.png' },
  appleWebApp: { capable: true, title: 'SellerPulse', statusBarStyle: 'default' },
  description:
    'SellerPulse — аналитика продаж, заказов, остатков и отзывов для продавцов Wildberries и Ozon.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#12111b' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme script changes the class before React hydrates.
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen antialiased">
        <AppInstallProvider>
          <SessionProvider>{children}</SessionProvider>
        </AppInstallProvider>
      </body>
    </html>
  );
}
