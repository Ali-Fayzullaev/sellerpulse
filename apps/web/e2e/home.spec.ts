import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('guest can explore examples without a shop', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Смотреть демо' }).click();
  const demo = page.locator('#demo');
  await expect(demo.getByText('284 650 ₽')).toBeVisible();
  await demo.getByRole('button', { name: '30 дней' }).click();
  await expect(demo.getByText('1 058 510 ₽')).toBeVisible();
  await demo.getByRole('img', { name: /Выручка/ }).press('End');
  await expect(demo.getByRole('status')).toContainText('54 510 ₽');
  await page.locator('#features').getByText('Контроль остатков').click();
  await expect(demo.getByText('Нет в наличии')).toBeVisible();
  await demo.getByRole('button', { name: 'Отзывы с ИИ' }).click();
  await demo.getByRole('button', { name: 'Показать черновик' }).click();
  const draft = demo.getByLabel('Ответ покупателю');
  await draft.fill('');
  await draft.fill('Спасибо!');
  await demo.getByRole('button', { name: 'Telegram-бот' }).click();
  await expect(demo.getByText('Сообщения в Telegram')).toBeVisible();
  await page.getByRole('link', { name: 'Создать аккаунт' }).click();
  await expect(page).toHaveURL(/\/register$/);
});

test('mobile menu, FAQ and saved theme', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const themes = page.getByRole('button', { name: 'Тема', exact: true });
  await themes.click();
  await page.getByRole('button', { name: 'Тёмная' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await themes.click();
  await expect(page.getByRole('button', { name: 'Тёмная' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: 'Оформление' })).toBeHidden();
  const menu = page.getByRole('button', { name: 'Меню' });
  await menu.click();
  await page.getByRole('link', { name: 'Вопросы и ответы' }).click();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await page.getByText('Как начать работу?').click();
  await expect(page.getByText(/Зарегистрируйтесь, подтвердите/)).toBeVisible();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoHorizontalScroll(page);
  }
});
