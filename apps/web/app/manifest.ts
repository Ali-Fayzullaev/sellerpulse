import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'SellerPulse · Панель продавца',
    short_name: 'SellerPulse',
    description: 'Аналитика Wildberries и Ozon, цели и цены конкурентов.',
    lang: 'ru',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    background_color: '#f7f7fc',
    theme_color: '#7037f5',
    icons: [192, 512].map((size) => ({
      src: '/pulse-' + size + '.png',
      sizes: size + 'x' + size,
      type: 'image/png',
    })),
    shortcuts: [
      { name: 'Заказы', url: '/orders' },
      { name: 'Отзывы', url: '/reviews' },
    ],
  };
}
