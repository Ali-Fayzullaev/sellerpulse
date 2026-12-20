import { expect, test } from '@playwright/test';
import { createVerifiedUser, loginUi, removeShops, expectNoHorizontalScroll } from './helpers';

test('public demo supports dates, profit, stock and an XLSX download', async ({ page }) => {
  await page.goto('/demo');
  await page.getByRole('button', { name: 'Даты' }).click();
  await page.getByLabel('С даты').fill('2025-02-15');
  await page.getByLabel('По дату').fill('2025-02-16');
  await page.getByRole('button', { name: 'Применить' }).click();
  await page.getByRole('button', { name: 'Показать таблицей' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Сравнение' }).click();
  await expect(page.locator('.store-row')).toHaveCount(2);
  await page.getByLabel('Магазин', { exact: true }).selectOption('ozon');
  await expect(page.locator('.store-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Прибыль' }).click();
  await page.getByLabel('Себестоимость единицы').fill('200');
  await page.getByLabel('Комиссия от выручки').fill('10');
  await expect(page.getByText(/Расчёт действует/)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('SellerPulse-2025-02-15-2025-02-16.xlsx');
  await file.saveAs('test-results/report.xlsx');
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const name of ['Обзор', 'Сравнение', 'Прибыль', 'Остатки']) {
      await page.getByRole('button', { name, exact: true }).click();
      await expectNoHorizontalScroll(page);
    }
  }
  await page.getByLabel('Поиск по остаткам').fill('рюкзак');
  await expect(page.locator('.inventory-row')).toHaveCount(1);
});

test('a seller connects Ozon, reads events and asks for insights', async ({ page }) => {
  const email = await createVerifiedUser('ozon');
  try {
    await loginUi(page, email);
    await page.goto('/shops');
    await page.getByLabel('Ozon', { exact: true }).check();
    await page.getByLabel('Client-Id', { exact: true }).fill('123456');
    await page.getByLabel('API-ключ').fill('ozon-demo-key-0001');
    await page.getByRole('button', { name: 'Подключить', exact: true }).click();
    await expect(page.getByText(/подключён/)).toBeVisible();
    await expect(page.getByText('Готово', { exact: true })).toHaveCount(4, { timeout: 75000 });
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Свернуть меню' }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Развернуть меню' })).toBeVisible();
    await page.getByRole('button', { name: 'Получить разбор' }).click();
    await expect(page.getByText(/Тестовый разбор/)).toBeVisible();
    await page.getByRole('button', { name: /Уведомления, непрочитанных/ }).click();
    const inbox = page.getByRole('dialog', { name: 'Уведомления' });
    await expect(inbox.locator('.event .product-photo').first()).toBeVisible();
    const sound = inbox.getByRole('switch', { name: 'Звук новых заказов' });
    await sound.click();
    await expect(sound).toBeChecked();
    await inbox.getByRole('button', { name: 'Проверить' }).click();
    await sound.click();
    await expect(sound).not.toBeChecked();
    await inbox.getByRole('button', { name: 'Новые' }).click();
    await inbox.locator('.event').first().click();
    await page.getByRole('button', { name: 'Прочитать все' }).click();
    await expect(inbox.getByText('Все уведомления прочитаны')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.locator('main .metric').first()).toBeVisible();
    await expect(page.locator('.bell')).toHaveAccessibleName('Уведомления, непрочитанных 0');
    await page.getByRole('button', { name: 'План', exact: true }).click();
    await page.getByLabel('Цель по выкупам').fill('400');
    await page.getByRole('button', { name: 'Сохранить план' }).click();
    await expect(page.locator('progress')).toHaveAttribute('max', '400');
    await page.getByRole('button', { name: 'Цены', exact: true }).click();
    await page.getByLabel('Конкурент', { exact: true }).fill('Тест');
    await page.getByLabel('Моя цена, ₽').fill('1500');
    await page.getByLabel('Цена конкурента, ₽').fill('1200');
    await page.getByRole('button', { name: 'Добавить', exact: true }).click();
    await expect(page.locator('.quote-row')).toContainText('Тест');
    await page.reload();
    await page.getByRole('button', { name: 'План', exact: true }).click();
    await expect(page.locator('progress')).toHaveAttribute('max', '400');
    await page.goto('/orders');
    await expect(page.locator('tbody .product-photo').first()).toBeVisible();
  } finally {
    await removeShops(email);
  }
});
