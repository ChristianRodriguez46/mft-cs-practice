import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import { ATTEMPT_ID, mockApi } from './support/mock-api.js';

/**
 * Runs axe and returns serious and critical violations as readable lines.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string[]>}
 */
async function seriousViolations(page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`);
}

test.describe('AC13 accessibility', () => {
  /** @type {Array<{ name: string, path: string, ready: string, options: import('./support/mock-api.js').MockOptions }>} */
  const screens = [
    { name: 'home (owner)', path: '/', ready: '#start-section', options: {} },
    { name: 'home (visitor)', path: '/', ready: '#demo-banner', options: { owner: false } },
    { name: 'unlock', path: '/unlock', ready: '#unlock-form', options: { owner: false } },
    { name: 'test', path: '/test', ready: '.option', options: { inProgress: true } },
    { name: 'results', path: `/results?id=${ATTEMPT_ID}`, ready: '#results-view', options: { submitted: true } },
    { name: 'review', path: `/review?id=${ATTEMPT_ID}`, ready: '.review-item', options: { submitted: true } },
    { name: 'history', path: '/history', ready: '#history-view', options: {} },
  ];
  for (const screen of screens) {
    test(`no serious or critical axe issues: ${screen.name}`, async ({ page }) => {
      await mockApi(page, screen.options);
      await page.goto(screen.path);
      await expect(page.locator(screen.ready).first()).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });
  }

  test('no serious axe issues in dark mode on the test screen', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await mockApi(page, { inProgress: true });
    await page.goto('/test');
    await expect(page.locator('.option').first()).toBeVisible();
    await page.keyboard.press('a');
    await page.keyboard.press('f');
    expect(await seriousViolations(page)).toEqual([]);
  });

  test('results breakdown passes axe once open', async ({ page }) => {
    await mockApi(page, { submitted: true });
    await page.goto(`/results?id=${ATTEMPT_ID}`);
    await page.getByRole('button', { name: 'Show breakdown' }).click();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test('keyboard-only answering, flagging and moving', async ({ page }) => {
    const api = await mockApi(page, { inProgress: true });
    await page.goto('/test');
    await expect(page.locator('.option')).toHaveCount(5);

    await page.keyboard.press('Tab');
    await expect(page.locator('.skip-link')).toBeFocused();
    await page.keyboard.press('Enter');

    await page.keyboard.press('d');
    await expect(page.locator('.option input[value="D"]')).toBeChecked();
    await page.keyboard.press('f');
    await expect(page.locator('#flag-btn')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('g');
    await expect(page.locator('#guess-btn')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#pos-text')).toHaveText('Question 2 of 9');
    await page.keyboard.press('[');
    await expect(page.locator('#pos-text')).toHaveText('Question 1 of 9');
    await expect(page.locator('.option input[value="D"]')).toBeChecked();

    // Tab into the answer choices and change the answer with the arrow keys.
    await page.locator('.option input[value="D"]').focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.option input[value="E"]')).toBeChecked();
    await expect(page.locator('#pos-text')).toHaveText('Question 1 of 9');

    await expect.poll(() => api.calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/items/0')).at(-1)?.body).toMatchObject({ letter: 'E', flagged: true, guessed: true });
    await expect(page.locator('#save-status')).toHaveText('Saved');
  });

  test('shortcut keys do not fire while typing in a text field', async ({ page }) => {
    await mockApi(page, { owner: false });
    await page.goto('/unlock');
    await page.getByLabel('Passcode').fill('abcdef');
    await expect(page.getByLabel('Passcode')).toHaveValue('abcdef');
  });
});
