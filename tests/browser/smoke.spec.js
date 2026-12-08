import { test, expect } from '@playwright/test';
import { collectProblems, mockApi } from './support/mock-api.js';

// The home page's API calls are mocked so this check covers the built page and
// the real server's headers, independent of the API routes.
test('home page loads with no console errors or CSP violations', async ({ page }) => {
  await mockApi(page, { owner: false });
  const problems = collectProblems(page);
  const res = await page.goto('/');
  expect(res?.status()).toBe(200);
  expect(res?.headers()['content-security-policy']).toContain("default-src 'self'");
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('#demo-banner')).toBeVisible();
  expect(problems).toEqual([]);
});

test('home page footer states the privacy promise', async ({ page }) => {
  await mockApi(page, { owner: false });
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByText('This site stores no personal data about visitors; demo answers stay in your browser.', { exact: true })).toBeVisible();
});
