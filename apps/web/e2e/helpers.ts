import { expect, type Page } from '@playwright/test';

export const API_URL = process.env.E2E_API_URL ?? 'http://localhost:3101';
export const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';
export const PASSWORD = 'demo-password-123';

/** Fictional address, unique per run. */
export const newEmail = (tag: string) =>
  `e2e-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;

/** Waits for the newest Mailpit message to this address and returns the token link in it. */
export async function linkFromMail(to: string): Promise<string> {
  for (let i = 0; i < 30; i++) {
    const search = await fetch(
      `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`,
    );
    const { messages } = (await search.json()) as { messages: { ID: string }[] };
    if (messages[0]) {
      const message = (await (
        await fetch(`${MAILPIT_URL}/api/v1/message/${messages[0].ID}`)
      ).json()) as {
        Text: string;
      };
      const link = /https?:\/\/\S+token=[A-Za-z0-9_-]{43}/.exec(message.Text)?.[0];
      if (link) return link;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no email to ${to}`);
}

/** Registered and verified user, made through the API to keep UI tests short. */
export async function createVerifiedUser(tag: string): Promise<string> {
  const email = newEmail(tag);
  const res = await fetch(`${API_URL}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  expect(res.status).toBe(202);
  const token = new URL(await linkFromMail(email)).searchParams.get('token');
  const verify = await fetch(`${API_URL}/auth/verify-email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  expect(verify.status).toBe(200);
  return email;
}

export async function loginUi(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль').fill(PASSWORD);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.getByRole('heading', { name: 'Панель' })).toBeVisible();
}

/** Nothing on the page should scroll sideways. */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'page is wider than the screen').toBeLessThanOrEqual(0);
}

/** The first sync takes up to a minute; the order list does not poll, so reload until rows come. */
export async function waitForOrders(page: Page): Promise<void> {
  await expect(async () => {
    await page.reload();
    await expect(page.getByText('Загрузка…')).toBeHidden();
    await expect(page.locator('table tbody tr').first()).toBeAttached({ timeout: 2_000 });
  }).toPass({ timeout: 100_000, intervals: [5_000] });
}

/**
 * Removes the user's shops through the API. Shops with the same demo key share WB rate
 * limits, so leftovers from earlier runs would slow the next run's first sync.
 */
export async function removeShops(email: string): Promise<void> {
  const login = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const { accessToken } = (await login.json()) as { accessToken: string };
  const auth = { authorization: `Bearer ${accessToken}` };
  const shops = (await (await fetch(`${API_URL}/shops`, { headers: auth })).json()) as {
    id: string;
  }[];
  for (const shop of shops) {
    await fetch(`${API_URL}/shops/${shop.id}`, { method: 'DELETE', headers: auth });
  }
}
