import { expect, test } from '@playwright/test';
import { createVerifiedUser, loginUi, removeShops } from './helpers';

/** A timezone where it is daytime now, so quiet hours do not hold the message back. */
function daytimeZone(): string {
  const candidates = [
    'Europe/Moscow',
    'Asia/Vladivostok',
    'America/New_York',
    'Asia/Tokyo',
    'Europe/London',
    'America/Los_Angeles',
  ];
  for (const zone of candidates) {
    const hour = Number(
      new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hour: 'numeric',
        hourCycle: 'h23',
      }).format(new Date()),
    );
    if (hour >= 9 && hour < 20) return zone;
  }
  throw new Error('no daytime zone found');
}

test('link Telegram with a one-time link and get a low-stock message', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const email = await createVerifiedUser('telegram');
  await loginUi(page, email);
  await page.getByRole('link', { name: 'Настройки' }).first().click();

  const zone = daytimeZone();
  await page.getByLabel('Часовой пояс').selectOption(zone);
  await expect(page.getByText('Сохранено')).toBeVisible();

  await page.getByRole('button', { name: 'Подключить Telegram' }).click();
  const botLink = page.getByRole('link', { name: 'Открыть бота' });
  await expect(botLink).toBeVisible();
  const url = new URL((await botLink.getAttribute('href'))!);
  expect(url.searchParams.get('start')).toMatch(/^[A-Za-z0-9_-]{43}$/);

  // The mock chat page plays the Telegram app.
  const chat = await context.newPage();
  await chat.goto(url.toString());
  await chat.getByRole('button', { name: 'Начать' }).click();
  await expect(chat.getByText('Готово. Уведомления SellerPulse')).toBeVisible({ timeout: 30_000 });

  await expect(page.getByText(/Подключён чат/)).toBeVisible({ timeout: 15_000 });

  // The same link a second time does not work.
  await chat.goto(url.toString());
  await chat.getByRole('button', { name: 'Начать' }).click();
  await expect(chat.getByText('Ссылка недействительна или устарела')).toBeVisible({
    timeout: 30_000,
  });

  // A shop connected after linking: its first stock sync reports low products.
  await page.getByRole('link', { name: 'Магазины' }).first().click();
  await page.getByLabel('API-ключ').fill('wb-demo-key-1');
  await page.getByRole('button', { name: 'Подключить' }).click();
  await expect(page.getByText(/подключён/)).toBeVisible();
  await expect(chat.getByText(/Заканчиваются товары: \d+/)).toBeVisible({ timeout: 90_000 });

  // Unlink from the site.
  await page.getByRole('link', { name: 'Настройки' }).first().click();
  await page.getByRole('button', { name: 'Отключить' }).click();
  await expect(page.getByRole('button', { name: 'Подключить Telegram' })).toBeVisible();
  await removeShops(email);
});
