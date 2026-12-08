/* global document */
import { test, expect } from '@playwright/test';
import { ATTEMPT_ID, collectProblems, mockApi } from './support/mock-api.js';

test.describe('AC6 and AC15 results and review', () => {
  test('results open score-first, breakdown on request with 7 areas and 3 indicators', async ({ page }) => {
    const problems = collectProblems(page);
    await mockApi(page, { submitted: true });
    await page.goto(`/results?id=${ATTEMPT_ID}`);
    await expect(page.locator('.score-total')).toContainText('of 9 correct');
    await expect(page.locator('#score-percent')).toHaveText(/%$/);
    await expect(page.locator('#fact-time')).toHaveText('1:23:00');
    await expect(page.locator('#breakdown')).toBeHidden();

    const toggle = page.getByRole('button', { name: 'Show breakdown' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(page.getByRole('button', { name: 'Hide breakdown' })).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#area-bars li')).toHaveCount(7);
    await expect(page.locator('#indicator-bars li')).toHaveCount(3);
    await expect(page.locator('#area-bars li').first()).toContainText(/Discrete Structures\s*\d+ of \d+/);
    await expect(page.locator('#area-bars .bar__pct').first()).toHaveText(/%$/);

    await page.getByRole('link', { name: 'Review answers' }).click();
    await expect(page).toHaveURL(`/review?id=${ATTEMPT_ID}`);
    await expect(page.locator('.review-item')).toHaveCount(9);
    expect(problems).toEqual([]);
  });

  test('review shows answers, hint, explanation, key idea and trap; filters work', async ({ page }) => {
    const problems = collectProblems(page);
    await mockApi(page, { submitted: true, hintRound: 3 });
    await page.goto(`/review?id=${ATTEMPT_ID}`);
    const first = page.locator('.review-item').first();
    await expect(first.getByText('Correct', { exact: true })).toBeVisible();
    await expect(first.getByText('Your answer')).toBeVisible();
    await expect(first.getByText('Correct answer')).toBeVisible();
    await expect(first.locator('.hint-box__title')).toHaveText('Ask yourself first');
    await expect(first.getByRole('heading', { name: 'Explanation' })).toBeVisible();
    await expect(first.getByRole('heading', { name: 'Key idea' })).toBeVisible();
    await expect(first.getByRole('heading', { name: 'Trap' })).toBeVisible();
    await expect(first.locator('.review-item__meta')).toContainText('Time spent 0:45');

    const second = page.locator('.review-item').nth(1);
    await expect(second.getByText('Wrong', { exact: true })).toBeVisible();
    await expect(second.locator('.tag')).toContainText(['Flagged']);

    await page.getByRole('radio', { name: /^Missed \(/ }).check();
    await expect(page.locator('#filter-status')).toHaveText('Showing 2 of 9 questions');
    await page.getByRole('radio', { name: /^Flagged \(/ }).check();
    await expect(page.locator('#filter-status')).toHaveText('Showing 1 of 9 questions');
    await page.getByRole('radio', { name: /^Guessed \(/ }).check();
    await expect(page.locator('#filter-status')).toHaveText('Showing 1 of 9 questions');
    await page.getByRole('radio', { name: /^Hinted \(/ }).check();
    await expect(page.locator('#filter-status')).toHaveText('Showing 1 of 9 questions');
    await page.getByRole('radio', { name: /^All \(/ }).check();
    await expect(page.locator('#filter-status')).toHaveText('Showing 9 of 9 questions');
    expect(problems).toEqual([]);
  });

  test('practice this topic starts a topic test', async ({ page }) => {
    const api = await mockApi(page, { submitted: true });
    await page.goto(`/review?id=${ATTEMPT_ID}`);
    await page.locator('.review-item').nth(2).getByRole('button', { name: 'Practice this topic' }).click();
    await expect(page).toHaveURL('/test');
    const start = api.calls.find((call) => call.method === 'POST' && call.path === '/attempts');
    expect(start?.body).toEqual({ kind: 'topic', topicOf: 'S2-Q54' });
  });

  test('demo flow: start, hint, submit, results and review from this tab', async ({ page, context }) => {
    const problems = collectProblems(page);
    /** @type {string[]} */
    const foreign = [];
    page.on('request', (request) => {
      if (new URL(request.url()).origin !== 'http://127.0.0.1:4173') foreign.push(request.url());
    });
    const api = await mockApi(page, { owner: false });
    await page.goto('/');
    await expect(page.locator('#demo-banner')).toBeVisible();
    await page.getByRole('button', { name: 'Start demo test' }).click();
    await expect(page).toHaveURL('/test?demo=1');
    await expect(page.locator('.option').first()).toBeVisible();
    await page.keyboard.press('c');
    await page.keyboard.press('h');
    await expect(page.locator('#hint-box')).toBeVisible();
    await expect(page.locator('#hint-text')).not.toBeEmpty();

    await page.reload();
    await expect(page.locator('.option input[value="C"]')).toBeChecked();
    await expect(page.locator('#hint-box')).toBeVisible();

    const storage = await page.evaluate(() => ({ local: localStorage.length, cookies: document.cookie, session: Object.keys(sessionStorage) }));
    expect(storage.local).toBe(0);
    expect(storage.cookies).toBe('');
    expect(storage.session).toContain('mft.demo.attempt');
    expect(await context.cookies()).toEqual([]);

    await page.locator('[data-submit-open]').first().evaluate((button) => /** @type {HTMLButtonElement} */ (button).click());
    await page.getByRole('dialog', { name: 'Submit this test?' }).getByRole('button', { name: 'Submit test' }).click();
    await expect(page).toHaveURL('/results?demo=1');
    await expect(page.locator('#demo-note')).toBeVisible();
    const submit = api.callsTo('/demo/submit')[0];
    expect(submit.body.token).toBe('fake-demo-token');
    expect(submit.body.answers).toHaveLength(9);
    expect(submit.body.answers[0]).toMatchObject({ pos: 0, letter: 'C', hinted: true });

    await page.getByRole('link', { name: 'Review answers' }).click();
    await expect(page.locator('.review-item')).toHaveCount(9);
    await expect(page.locator('.review-item').first().locator('.hint-box__title')).toHaveText('Hint');
    await expect(page.locator('.review-item').first().getByRole('button', { name: 'Practice this topic' })).toBeDisabled();
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    expect(foreign).toEqual([]);
    expect(api.rejectedWrites).toBe(0);
    expect(problems).toEqual([]);
  });
});
