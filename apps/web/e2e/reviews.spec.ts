import { expect, test } from '@playwright/test';
import { createVerifiedUser, expectNoHorizontalScroll, loginUi, removeShops } from './helpers';

test('write an AI reply draft, edit and copy it; nothing is sent', async ({ page, context }) => {
  test.setTimeout(180_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const email = await createVerifiedUser('reviews');
  await loginUi(page, email);

  await page.goto('/shops');
  await page.getByLabel('API-ключ').fill('wb-demo-key-1');
  await page.getByRole('button', { name: 'Подключить' }).click();
  await expect(page.getByText(/подключён/)).toBeVisible();

  await page.getByRole('link', { name: 'Отзывы' }).first().click();
  await expect(page).toHaveURL(/\/reviews/);
  await page.getByLabel('Ответ продавца').selectOption('no');
  await expect(page).toHaveURL(/answered=no/);

  // Reviews come with the first sync; the list does not poll.
  const draftButton = page.getByRole('button', { name: 'Черновик ответа' }).first();
  await expect(async () => {
    await page.reload();
    await expect(page.getByText('Загрузка…')).toBeHidden();
    await expect(draftButton).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 100_000, intervals: [5_000] });

  const quota = page.getByTestId('ai-quota');
  await expect(quota).toContainText('осталось 20 из 20');

  // With answered=no every card can get a draft; take the first one and keep it.
  const card = page.locator('main ul > li').first();
  await card.getByRole('button', { name: 'Черновик ответа' }).click();
  const draft = card.getByLabel('Черновик ответа (можно править)');
  await expect(draft).toHaveValue(/Спасибо/);
  await expect(quota).toContainText('осталось 19 из 20');

  await draft.fill('Спасибо за отзыв! Мы проверим партию.');
  await card.getByRole('button', { name: 'Скопировать' }).click();
  await expect(card.getByText('Скопировано')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'Спасибо за отзыв! Мы проверим партию.',
  );

  await card.getByRole('button', { name: 'Другой вариант' }).click();
  await expect(draft).toHaveValue(/Спасибо/);
  await expect(quota).toContainText('осталось 18 из 20');

  // The saved draft is still there after a reload, and the review is still unanswered.
  await page.reload();
  await expect(page.getByText('Загрузка…')).toBeHidden();
  await expect(page.getByLabel('Черновик ответа (можно править)').first()).toBeVisible();
  await expect(quota).toContainText('осталось 18 из 20');

  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalScroll(page);
  await removeShops(email);
});
