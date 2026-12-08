import { test, expect } from '@playwright/test';

test('home page loads with no console errors or CSP violations', async ({ page }) => {
  /** @type {string[]} */
  const problems = [];
  page.on('console', (msg) => { if (msg.type() === 'error') problems.push(msg.text()); });
  page.on('pageerror', (err) => problems.push(err.message));
  const res = await page.goto('/');
  expect(res?.status()).toBe(200);
  expect(res?.headers()['content-security-policy']).toContain("default-src 'self'");
  await expect(page.locator('h1')).toBeVisible();
  expect(problems).toEqual([]);
});
