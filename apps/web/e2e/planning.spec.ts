import { test, expect } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';
import { csvHeader } from '../lib/planning';

test('monthly plan, price history and profit ranking in the demo', async ({ page }) => {
  await page.goto('/demo');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('План').click();
  await button('Изменить цель').click();
  await page.getByLabel('Цель по выручке').fill('1000');
  await button('Сохранить план').click();
  await expect(page.getByText(/Сверх плана/).first()).toBeVisible();
  await button('Выкупы').click();
  await page.reload();
  await button('План').click();
  await expect(page.locator('progress').first()).toHaveAttribute('max', '1000');
  await button('Цены').click();
  await page.getByLabel('Загрузить CSV').setInputFiles({
    name: 'prices.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csvHeader + '\n2025-01-01;Пилот;100;150'),
  });
  await button('Импортировать').click();
  await expect(page.locator('.quote-row').filter({ hasText: 'Пилот' })).toContainText('устарело');
  await button('Прибыль').click();
  await page.getByLabel('Себестоимость единицы').fill('900');
  await page.locator('summary').filter({ hasText: 'Себестоимость по артикулам' }).click();
  await page.getByLabel('Своя себестоимость').fill('1250');
  await expect(page.getByText(/Себестоимость по артикулам/)).toContainText('(1)');
  await button('Показать ещё').click();
  await expect(page.locator('.rank-row')).toHaveCount(12);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light' });
    for (const name of ['План', 'Цены', 'Прибыль']) {
      await button(name).click();
      await expectNoHorizontalScroll(page);
    }
  }
});

test('installable assets and offline fallback without private data', async ({ page, context }) => {
  await page.goto('/demo');
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).status()).toBe(200);
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, undefined, {
    timeout: 15000,
  });
  await context.setOffline(true);
  await page.goto('/dashboard');
  await expect(page.getByText('Нет подключения')).toBeVisible();
  await context.setOffline(false);
});
