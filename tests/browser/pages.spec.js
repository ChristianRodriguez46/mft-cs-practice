/* global document, window */
import { test, expect } from '@playwright/test';
import { ATTEMPT_ID, PASSCODE, collectProblems, mockApi } from './support/mock-api.js';

test.describe('every page loads without console errors or CSP violations', () => {
  const pages = [
    { path: '/', ready: '#start-section' },
    { path: '/unlock', ready: '#owner-on' },
    { path: '/test', ready: '.option' },
    { path: `/results?id=${ATTEMPT_ID}`, ready: '#results-view' },
    { path: `/review?id=${ATTEMPT_ID}`, ready: '.review-item' },
    { path: '/history', ready: '#history-view' },
    { path: '/notation', ready: 'h1' },
    { path: '/cheat-sheet', ready: '#cheat-content' },
  ];
  for (const entry of pages) {
    test(entry.path, async ({ page }) => {
      const problems = collectProblems(page);
      const options = entry.path === '/test' ? { inProgress: true } : { submitted: true };
      await mockApi(page, options);
      const response = await page.goto(entry.path);
      expect(response?.status()).toBe(200);
      await expect(page.locator(entry.ready).first()).toBeVisible();
      await expect(page.getByText('This site stores no personal data about visitors; demo answers stay in your browser.')).toBeVisible();
      expect(problems).toEqual([]);
    });
  }

  test('404 page', async ({ page }) => {
    const problems = collectProblems(page);
    await page.goto('/404');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    expect(problems).toEqual([]);
  });
});

test.describe('home page', () => {
  test('owner sees a resume banner and can abandon', async ({ page }) => {
    const api = await mockApi(page, { inProgress: true });
    await page.goto('/');
    const banner = page.locator('#resume-banner');
    await expect(banner).toBeVisible();
    await expect(banner.getByRole('link', { name: 'Resume test' })).toHaveAttribute('href', '/test');
    await banner.getByRole('button', { name: 'Abandon test' }).click();
    await expect(banner).toBeHidden();
    expect(api.callsTo(`/attempts/${ATTEMPT_ID}/abandon`)).toHaveLength(1);
    expect(api.callsTo(`/attempts/${ATTEMPT_ID}/abandon`)[0].body).toEqual({});
  });

  test('full exam starts in exam mode by default', async ({ page }) => {
    const api = await mockApi(page);
    await page.goto('/');
    await expect(page.locator('#start-section')).toBeVisible();
    await page.getByRole('button', { name: 'Start full exam' }).click();
    await expect(page).toHaveURL('/test');
    expect(api.callsTo('/attempts').find((c) => c.method === 'POST')?.body).toEqual({ kind: 'full', hintRound: 4 });
  });

  test('custom test validates count and areas before sending', async ({ page }) => {
    const api = await mockApi(page);
    await page.goto('/');
    await expect(page.locator('#start-section')).toBeVisible();
    const form = page.locator('form[data-kind="custom"]');
    await form.getByLabel('Number of questions').fill('3');
    await form.getByRole('button', { name: 'Start custom test' }).click();
    await expect(form.locator('#custom-count-error')).toHaveText('Enter a whole number from 5 to 66.');
    await expect(form.getByLabel('Number of questions')).toBeFocused();
    await expect(form.getByLabel('Number of questions')).toHaveAttribute('aria-invalid', 'true');

    await form.getByLabel('Number of questions').fill('12');
    for (const box of await form.locator('input[name="areas"]').all()) await box.uncheck();
    await form.getByRole('button', { name: 'Start custom test' }).click();
    await expect(form.locator('#custom-areas-error')).toHaveText('Choose at least one content area.');
    expect(api.callsTo('/attempts').filter((c) => c.method === 'POST')).toHaveLength(0);

    await form.getByLabel('Programming', { exact: true }).check();
    await form.getByLabel('Systems', { exact: true }).check();
    await form.getByRole('button', { name: 'Start custom test' }).click();
    await expect(page).toHaveURL('/test');
    expect(api.callsTo('/attempts').find((c) => c.method === 'POST')?.body).toEqual({ kind: 'custom', hintRound: 3, count: 12, areas: ['Programming', 'Systems'] });
  });

  test('visitor sees the demo banner and owner tests disabled', async ({ page }) => {
    await mockApi(page, { owner: false });
    await page.goto('/');
    await expect(page.locator('#demo-banner')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Unlock owner mode' })).toHaveAttribute('href', '/unlock');
    await expect(page.getByRole('button', { name: 'Start full exam' })).toBeDisabled();
  });

  test('server error shows a retry', async ({ page }) => {
    collectProblems(page);
    await page.route(/\/api\/v1\/session$/, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"unavailable"}' }));
    await page.goto('/');
    await expect(page.locator('#home-error')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

test.describe('unlock page', () => {
  test('wrong passcode, rate limit, then success', async ({ page }) => {
    await mockApi(page, { owner: false, rateLimitAfter: 1 });
    await page.goto('/unlock');
    const input = page.getByLabel('Passcode');
    await expect(input).toHaveAttribute('type', 'password');
    await input.fill('wrong');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.locator('#passcode-error')).toHaveText('That passcode is not right. Try again.');
    await input.fill('wrong again');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.locator('#passcode-error')).toHaveText('Too many tries. Wait 10 minutes, then try again.');
  });

  test('right passcode opens the practice page', async ({ page }) => {
    const api = await mockApi(page, { owner: false });
    await page.goto('/unlock');
    await page.getByLabel('Passcode').fill(PASSCODE);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.locator('#start-section')).toBeVisible();
    expect(api.owner).toBe(true);
  });

  test('owner can lock the device', async ({ page }) => {
    const api = await mockApi(page);
    await page.goto('/unlock');
    await page.getByRole('button', { name: 'Lock this device' }).click();
    await expect(page.locator('#unlock-form')).toBeVisible();
    expect(api.callsTo('/session').find((c) => c.method === 'DELETE')?.body).toEqual({});
  });
});

test.describe('cheat sheet', () => {
  test('is blocked while an exam-mode test is in progress', async ({ page }) => {
    await mockApi(page, { inProgress: true, hintRound: 4 });
    await page.goto('/test');
    await expect(page.locator('.option').first()).toBeVisible();
    await page.goto('/cheat-sheet');
    await expect(page.getByRole('heading', { name: 'The cheat sheet is closed during the exam' })).toBeVisible();
    await expect(page.locator('#cheat-content')).toBeHidden();
    await expect(page.getByRole('link', { name: 'Back to the test' })).toHaveAttribute('href', '/test');
  });

  test('is open when no exam is running, including practice tests with hints', async ({ page }) => {
    await mockApi(page, { inProgress: true, hintRound: 2, kind: 'custom' });
    await page.goto('/test');
    await expect(page.locator('.option').first()).toBeVisible();
    await page.goto('/cheat-sheet');
    await expect(page.locator('#cheat-content')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'MFT cheat sheet' })).toBeVisible();
  });
});

test.describe('history page', () => {
  test('shows attempts, trends with text values, pace and most-missed', async ({ page }) => {
    await mockApi(page);
    await page.goto('/history');
    await expect(page.locator('#attempts-body tr')).toHaveCount(4);
    await expect(page.locator('#trend-list li')).toHaveCount(7);
    await expect(page.locator('#trend-list li').first()).toContainText(/By test: \d+%/);
    await expect(page.locator('#pace-body tr')).toHaveCount(7);
    await expect(page.locator('#pace-body tr').last()).toContainText('No data yet');
    await expect(page.locator('#missed-list li').first()).toContainText('0 of 4 correct');
    // Wide tables scroll inside their own box; the page itself never scrolls sideways.
    const widths = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: window.innerWidth }));
    expect(widths.page).toBeLessThanOrEqual(widths.screen);
  });

  test('empty history', async ({ page }) => {
    await mockApi(page, { emptyHistory: true });
    await page.goto('/history');
    await expect(page.locator('#history-empty')).toBeVisible();
  });

  test('visitors see the owner-only notice', async ({ page }) => {
    await mockApi(page, { owner: false });
    await page.goto('/history');
    await expect(page.locator('#history-locked')).toBeVisible();
  });
});

test.describe('test page states', () => {
  test('no test in progress', async ({ page }) => {
    await mockApi(page);
    await page.goto('/test');
    await expect(page.getByRole('heading', { name: 'No test in progress' })).toBeVisible();
  });

  test('offline autosave shows a retrying status and recovers', async ({ page }) => {
    const api = await mockApi(page, { inProgress: true });
    await page.goto('/test');
    await expect(page.locator('.option').first()).toBeVisible();
    await page.route(/\/items\/\d+$/, (route) => route.abort('internetdisconnected'));
    await page.keyboard.press('a');
    await expect(page.locator('#save-status')).toHaveText('Offline, retrying');
    await page.unroute(/\/items\/\d+$/);
    await expect(page.locator('#save-status')).toHaveText('Saved', { timeout: 10000 });
    expect(api.calls.some((c) => c.method === 'PUT' && c.body.letter === 'A')).toBe(true);
  });

  test('hint round 2 shows a hint on H', async ({ page }) => {
    const api = await mockApi(page, { inProgress: true, hintRound: 2, kind: 'custom' });
    await page.goto('/test');
    await expect(page.getByRole('button', { name: 'Show hint' })).toBeVisible();
    await page.keyboard.press('h');
    await expect(page.locator('#hint-box')).toBeVisible();
    expect(api.callsTo(`/attempts/${ATTEMPT_ID}/items/0/hint`)).toHaveLength(1);
  });

  test('exam mode has no hint button', async ({ page }) => {
    await mockApi(page, { inProgress: true, hintRound: 4 });
    await page.goto('/test');
    await expect(page.locator('.option').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show hint' })).toBeHidden();
    await page.keyboard.press('h');
    await expect(page.locator('#hint-box')).toBeHidden();
  });

  test('navigator marks answered, flagged and current cells', async ({ page }, testInfo) => {
    await mockApi(page, { inProgress: true });
    await page.goto('/test');
    await expect(page.locator('.option').first()).toBeVisible();
    await page.keyboard.press('a');
    await page.keyboard.press('f');
    await page.keyboard.press(']');
    if (testInfo.project.name === 'phone') await page.getByRole('button', { name: 'Questions' }).click();
    const scope = testInfo.project.name === 'phone' ? page.locator('#nav-dialog') : page.locator('#rail');
    await expect(scope.getByRole('button', { name: 'Question 1, answered, flagged' })).toBeVisible();
    await expect(scope.getByRole('button', { name: 'Question 2, unanswered, current' })).toHaveAttribute('aria-current', 'step');
    await scope.getByRole('button', { name: 'Question 5, unanswered' }).click();
    await expect(page.locator('#pos-text')).toHaveText('Question 5 of 9');
  });
});
