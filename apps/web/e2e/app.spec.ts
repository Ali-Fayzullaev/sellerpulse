import { expect, test } from '@playwright/test';
import {
  createVerifiedUser,
  expectNoHorizontalScroll,
  linkFromMail,
  loginUi,
  newEmail,
  PASSWORD,
  removeShops,
  waitForOrders,
} from './helpers';

test('register, confirm email from the letter, log in', async ({ page }) => {
  const email = newEmail('signup');
  await page.goto('/register');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль').fill(PASSWORD);
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await expect(page.getByText('Откройте ссылку из письма')).toBeVisible();

  await page.goto(await linkFromMail(email));
  await expect(page.getByText('Email подтверждён')).toBeVisible();
  await page.getByRole('link', { name: 'войти' }).click();
  await loginUi(page, email);
});

test('pages need a login and come back after it', async ({ page }) => {
  const email = await createVerifiedUser('guard');
  await page.goto('/orders?status=BUYOUT');
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль').fill(PASSWORD);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.getByRole('heading', { name: 'Заказы' })).toBeVisible();
});

test('a bad password shows an error', async ({ page }) => {
  const email = await createVerifiedUser('badpass');
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль').fill('wrong-password');
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.locator('main').getByRole('alert')).toBeVisible();
});

test('connect a shop, see data, filter orders, stay logged in after reload, log out', async ({
  page,
}) => {
  const email = await createVerifiedUser('flow');
  await loginUi(page, email);
  await expect(page.getByText('Пока нет магазинов')).toBeVisible();

  await page.getByRole('link', { name: 'Магазины' }).first().click();
  await page.getByLabel('API-ключ').fill('wb-wrong-key-123');
  await page.getByRole('button', { name: 'Подключить' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('не принял ключ');

  await page.getByLabel('API-ключ').fill('wb-demo-key-1');
  await page.getByRole('button', { name: 'Подключить' }).click();
  await expect(page.getByText(/подключён/)).toBeVisible();
  await expect(page.getByLabel('API-ключ')).toHaveValue('');
  // Products, stocks and reviews finish fast; the first page of orders comes within a minute.
  await expect(
    page.getByRole('list', { name: 'Синхронизация' }).getByText('Готово').first(),
  ).toBeVisible({
    timeout: 60_000,
  });

  await page.getByRole('link', { name: 'Заказы' }).first().click();
  await expect(page).toHaveURL(/\/orders/);
  await waitForOrders(page);
  await page.getByLabel('Статус').selectOption('BUYOUT');
  await expect(page).toHaveURL(/status=BUYOUT/);
  const statuses = await page.locator('table tbody tr td:nth-child(4)').allInnerTexts();
  expect(statuses.length).toBeGreaterThan(0);
  expect(new Set(statuses)).toEqual(new Set(['Выкуплен']));

  // The access token lives in memory: after a reload the refresh cookie restores the session.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Заказы' })).toBeVisible();

  await page.getByRole('link', { name: 'Панель' }).first().click();
  await expect(page.getByText('Выручка по дням')).toBeVisible();
  await page.getByRole('button', { name: '30 дней' }).click();
  await page.getByRole('button', { name: 'Показать таблицей' }).click();
  await expect(page.locator('table tbody tr')).toHaveCount(30);

  await removeShops(email);
  await page.getByRole('button', { name: 'Выйти' }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
});

test.describe('layout at 390 and 1440 px, light and dark', () => {
  let email: string;

  test.afterAll(async () => {
    if (email) await removeShops(email);
  });

  test.beforeAll(async ({ browser }) => {
    email = await createVerifiedUser('layout');
    const page = await browser.newPage();
    await loginUi(page, email);
    await page.goto('/shops');
    await page.getByLabel('API-ключ').fill('wb-demo-key-2');
    await page.getByRole('button', { name: 'Подключить' }).click();
    await expect(page.getByText(/подключён/)).toBeVisible();
    await page.goto('/orders');
    // Wait for the first orders, so the screenshots show real data.
    await waitForOrders(page);
    await page.close();
  });

  for (const width of [390, 1440]) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`${width}px ${scheme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await loginUi(page, email);
        const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
        expect(dark).toBe(scheme === 'dark');

        for (const path of ['/dashboard', '/orders', '/reviews', '/shops', '/settings']) {
          await page.goto(path);
          await expect(page.getByText('Загрузка…')).toBeHidden();
          await page.waitForLoadState('networkidle');
          await expectNoHorizontalScroll(page);
          await page.screenshot({
            path: `test-results/screens/${path.slice(1)}-${width}-${scheme}.png`,
            fullPage: true,
          });
        }
      });
    }
  }
});

test('pages cannot be framed by other sites', async ({ request }) => {
  const res = await request.get('/login');
  expect(res.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(res.headers()['x-frame-options']).toBe('DENY');
  expect(res.headers()['x-powered-by']).toBeUndefined();
});
