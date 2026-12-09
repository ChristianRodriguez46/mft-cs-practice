import { test, expect } from '@playwright/test';
import { ATTEMPT_ID, collectProblems, fixtures, mockApi } from './support/mock-api.js';

const FIGURE_POS = fixtures.questions.findIndex((q) => Array.isArray(q.figures) && q.figures.length > 0);

test.describe('problem reports', () => {
  test('a figure that fails to load says so, and the report includes it', async ({ page }) => {
    const problems = collectProblems(page, { allow: [/404/] });
    const api = await mockApi(page, { inProgress: true, brokenFigures: true });
    await page.goto('/test');
    await expect(page.locator('#pos-text')).toHaveText(`Question 1 of ${fixtures.questions.length}`);
    for (let i = 0; i < FIGURE_POS; i += 1) await page.keyboard.press(']');
    await expect(page.locator('#pos-text')).toHaveText(`Question ${FIGURE_POS + 1} of ${fixtures.questions.length}`);
    await expect(page.locator('.q-figure__failed')).toBeVisible();

    await page.getByRole('button', { name: 'Report a problem' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    // A broken figure preselects the figure kind.
    await expect(dialog.getByLabel('A figure or graph is missing or broken')).toBeChecked();
    // Typing in the box must not trigger test shortcuts (F flags, A chooses).
    await dialog.getByLabel('What happened? (optional)').fill('The graph did not show at all. Fa');
    await dialog.getByRole('button', { name: 'Send report' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.report-btn')).toHaveText('Report sent');

    const [call] = api.callsTo('/reports');
    expect(call.body).toMatchObject({
      questionId: fixtures.questions[FIGURE_POS].id, attemptId: ATTEMPT_ID, page: 'test', kind: 'figure',
      message: 'The graph did not show at all. Fa', figures: ['failed'],
    });
    expect(call.body.viewport).toMatch(/^\d+x\d+$/);
    expect(api.calls.some((c) => c.method === 'PUT')).toBe(false);
    expect(problems).toEqual([]);
  });

  test('a kind must be chosen before sending', async ({ page }) => {
    const api = await mockApi(page, { inProgress: true });
    await page.goto('/test');
    await page.getByRole('button', { name: 'Report a problem' }).click();
    await page.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByRole('alert')).toHaveText('Choose what is wrong.');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Report a problem' })).toBeFocused();
    expect(api.callsTo('/reports')).toHaveLength(0);
  });

  test('demo visitors get no report button', async ({ page }) => {
    await mockApi(page, { owner: false });
    await page.goto('/');
    await page.locator('#demo-start').click();
    await expect(page.locator('.option').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Report a problem' })).toHaveCount(0);
  });

  test('history lists open reports, copies them and marks one fixed', async ({ page }) => {
    // Capture what the page copies; real clipboard access differs between emulated devices.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (/** @type {string} */ text) => { /** @type {any} */ (globalThis).copiedText = text; } },
      });
    });
    const api = await mockApi(page, {
      reports: [{
        id: '00000000-0000-4000-8000-000000000009', questionId: 'S2-Q32', attemptId: null, page: 'test', kind: 'figure',
        message: 'The graph did not show at all.', figures: ['blank'], viewport: '390x844', status: 'open', fixedAt: null,
        createdAt: '2026-12-08T20:31:00.000Z',
        question: { topic: 'Language of a three-state DFA', source: 'Practice Set 2', stem: 'Which of the following best describes the language accepted by the DFA shown?', figureFiles: ['figures/set2-q32-2.png'] },
      }],
    });
    await page.goto('/history');
    const section = page.locator('#reports-section');
    await expect(section).toBeVisible();
    await expect(section.locator('.report-item')).toHaveCount(1);
    await expect(section.locator('.report-item')).toContainText('1 figure: 1 blank');

    await page.getByRole('button', { name: 'Copy open reports' }).click();
    await expect(page.locator('#reports-status')).toHaveText(/Copied 1 report/);
    const copied = await page.evaluate(() => /** @type {any} */ (globalThis).copiedText);
    expect(copied).toContain('S2-Q32 — A figure or graph is missing or broken');
    expect(copied).toContain('Figure files: figures/set2-q32-2.png');

    await page.getByRole('button', { name: 'Mark the report on S2-Q32 fixed' }).click();
    await expect(section.locator('.report-item')).toHaveCount(0);
    await expect(page.locator('#reports-empty')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy open reports' })).toBeDisabled();
    expect(api.reports).toHaveLength(0);
  });
});
