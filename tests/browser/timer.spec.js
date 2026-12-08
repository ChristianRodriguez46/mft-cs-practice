import { test, expect } from '@playwright/test';
import { ATTEMPT_ID, collectProblems, mockApi } from './support/mock-api.js';

const START_MS = Date.parse('2026-12-08T15:00:00Z');
const MINUTE_MS = 60 * 1000;

/**
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').TestInfo} testInfo
 */
async function openSubmitDialog(page, testInfo) {
  if (testInfo.project.name === 'phone') {
    await page.getByRole('button', { name: 'Questions' }).click();
    await page.locator('#nav-dialog').getByRole('button', { name: 'Submit test' }).click();
  } else {
    await page.locator('#rail').getByRole('button', { name: 'Submit test' }).click();
  }
}

test.describe('AC2 timer', () => {
  test('starts at 2:00:00 and survives a reload', async ({ page }) => {
    const problems = collectProblems(page);
    await page.clock.install({ time: START_MS });
    const api = await mockApi(page, { inProgress: true, startedAtMs: START_MS });
    api.serverNowMs = START_MS;
    await page.goto('/test');
    await expect(page.locator('.option').first()).toBeVisible();
    await expect(page.locator('#timer-text')).toHaveText(/^(2:00:00|1:59:5\d)$/);

    await page.clock.fastForward(10 * MINUTE_MS);
    await expect(page.locator('#timer-text')).toHaveText(/^1:(50:00|49:5\d)$/);

    api.serverNowMs = START_MS + 10 * MINUTE_MS;
    await page.reload();
    await expect(page.locator('.option').first()).toBeVisible();
    await expect(page.locator('#timer-text')).toHaveText(/^1:(50:00|49:5\d|49:4\d)$/);
    expect(problems).toEqual([]);
  });

  test('corrects for a device clock that is off', async ({ page }) => {
    // The device clock runs 7 minutes fast; the timer must still follow the server.
    await page.clock.install({ time: START_MS + 7 * MINUTE_MS });
    const api = await mockApi(page, { inProgress: true, startedAtMs: START_MS });
    api.serverNowMs = START_MS;
    await page.goto('/test');
    await expect(page.locator('.option').first()).toBeVisible();
    await expect(page.locator('#timer-text')).toHaveText(/^(2:00:00|1:59:5\d)$/);
  });

  test('warns at 30, 10 and 5 minutes and auto-submits at 0:00', async ({ page }) => {
    const problems = collectProblems(page);
    await page.clock.install({ time: START_MS });
    const api = await mockApi(page, { inProgress: true, startedAtMs: START_MS });
    api.serverNowMs = START_MS;
    await page.goto('/test');
    await expect(page.locator('.option').first()).toBeVisible();
    await expect(page.locator('#timer-text')).toHaveText(/^(2:00:00|1:59:5\d)$/);
    await page.keyboard.press('a');

    const notice = page.locator('#time-notice');
    await expect(notice).toHaveAttribute('aria-live', 'polite');
    await page.clock.fastForward(90 * MINUTE_MS);
    await expect(notice).toContainText('30 minutes left');
    await expect(notice).toBeVisible();

    await page.clock.fastForward(20 * MINUTE_MS);
    await expect(notice).toContainText('10 minutes left');
    await expect(page.locator('#timer')).toHaveClass(/is-low/);
    await expect(page.locator('#timer-left')).toBeVisible();

    await page.clock.fastForward(5 * MINUTE_MS);
    await expect(notice).toContainText('5 minutes left');

    api.serverNowMs = START_MS + 120 * MINUTE_MS;
    await page.clock.fastForward(5 * MINUTE_MS + 2000);
    await expect(page).toHaveURL(new RegExp(`/results\\?id=${ATTEMPT_ID}$`));
    expect(api.callsTo(`/attempts/${ATTEMPT_ID}/submit`)).toHaveLength(1);
    const saves = api.calls.filter((call) => call.method === 'PUT');
    expect(saves.some((call) => call.body.letter === 'A')).toBe(true);
    await expect(page.locator('#score-correct')).toBeVisible();
    expect(api.rejectedWrites).toBe(0);
    expect(problems).toEqual([]);
  });

  test('early submit shows unanswered and flagged counts', async ({ page }, testInfo) => {
    const problems = collectProblems(page);
    const api = await mockApi(page, { inProgress: true });
    await page.goto('/test');
    await expect(page.locator('.option').first()).toBeVisible();
    await page.keyboard.press('b');
    await page.keyboard.press('f');
    await openSubmitDialog(page, testInfo);
    const dialog = page.getByRole('dialog', { name: 'Submit this test?' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('8 questions are unanswered.');
    await expect(dialog).toContainText('1 is flagged for review.');
    await dialog.getByRole('button', { name: 'Keep working' }).click();
    await expect(dialog).toBeHidden();

    await openSubmitDialog(page, testInfo);
    await dialog.getByRole('button', { name: 'Submit test' }).click();
    await expect(page).toHaveURL(/\/results\?id=/);
    const put = api.calls.find((call) => call.method === 'PUT' && call.path.endsWith('/items/0'));
    expect(put?.body).toMatchObject({ letter: 'B', flagged: true, guessed: false });
    expect(api.rejectedWrites).toBe(0);
    expect(problems).toEqual([]);
  });
});
