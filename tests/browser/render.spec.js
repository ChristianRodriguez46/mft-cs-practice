/* global document */
import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { collectProblems, fixtures, mockApi } from './support/mock-api.js';

const SCREENS_DIR = 'test-results/screens';

/**
 * Opens the test page and moves to a position with the "]" key.
 * @param {import('@playwright/test').Page} page
 * @param {number} pos
 */
async function openQuestion(page, pos) {
  await page.goto('/test');
  await expect(page.locator('#pos-text')).toHaveText(`Question 1 of ${fixtures.questions.length}`);
  for (let i = 0; i < pos; i += 1) await page.keyboard.press(']');
  await expect(page.locator('#pos-text')).toHaveText(`Question ${pos + 1} of ${fixtures.questions.length}`);
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').TestInfo} testInfo
 * @param {string} name
 */
async function saveScreen(page, testInfo, name) {
  mkdirSync(SCREENS_DIR, { recursive: true });
  await page.screenshot({ path: `${SCREENS_DIR}/${name}-${testInfo.project.name}.png`, fullPage: true });
}

test.describe('AC5 question rendering', () => {
  /** @type {string[]} */
  let problems = [];
  test.beforeEach(async ({ page }) => {
    problems = collectProblems(page);
    await mockApi(page, { inProgress: true, hintRound: 4 });
  });
  test.afterEach(() => {
    expect(problems).toEqual([]);
  });

  test('code with line numbers, inline code and 5 options', async ({ page }, testInfo) => {
    await openQuestion(page, 0);
    const code = page.locator('.code-block').first();
    await expect(code.locator('.code-block__lang')).toHaveText('Java code');
    await expect(code.locator('.code-block__gutter')).toHaveText(/^1\n2\n3\n4$/);
    await expect(code.locator('.code-block__gutter')).toHaveAttribute('aria-hidden', 'true');
    await expect(code.locator('code')).toContainText('long q = (long) a * a;');
    await expect(page.locator('.q-stem code.ic')).toHaveText('int');
    await expect(page.locator('.option')).toHaveCount(5);
    const box = await page.locator('.option').first().boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
    await saveScreen(page, testInfo, 'code-line-numbers');
  });

  test('group intro with shared table exhibit and code without line numbers', async ({ page }, testInfo) => {
    await openQuestion(page, 1);
    const group = page.locator('.group-exhibit');
    await expect(group.locator('.group-exhibit__lede')).toHaveText('Questions 2 to 3 are based on the following.');
    await expect(group.locator('.group-exhibit__intro')).toContainText('The table Shipment below');
    await expect(group.locator('table caption')).toHaveText('Shipment');
    await expect(group.locator('th[scope="col"]')).toHaveCount(4);
    await expect(page.locator('.code-block')).toHaveCount(1);
    await expect(page.locator('.code-block__gutter')).toHaveCount(0);
    await expect(page.locator('.code-block code')).toContainText('GROUP BY depot');
    await saveScreen(page, testInfo, 'group-table-exhibit');

    await page.keyboard.press(']');
    await expect(page.locator('.group-exhibit__lede')).toHaveText('Questions 2 to 3 are based on the following.');
    await expect(page.locator('.group-exhibit table caption')).toHaveText('Shipment');
    await expect(page.locator('.q-stem code.ic')).toContainText('SELECT AVG(qty)');
    await saveScreen(page, testInfo, 'group-second-member');
  });

  test('figure with caption that fits the screen', async ({ page }, testInfo) => {
    await openQuestion(page, 3);
    const img = page.locator('.q-figure img');
    await expect(img).toHaveAttribute('alt', 'An undirected graph on vertices 1 to 6.');
    await expect(page.locator('.q-figure figcaption')).toContainText('An undirected graph on vertices 1 to 6.');
    await expect.poll(() => img.evaluate((node) => /** @type {HTMLImageElement} */ (node).naturalWidth)).toBeGreaterThan(0);
    const viewport = page.viewportSize();
    const imgBox = await img.boundingBox();
    expect(imgBox?.height ?? 0).toBeLessThanOrEqual((viewport?.height ?? 800) * 0.5);
    await saveScreen(page, testInfo, 'figure-group');
  });

  test('I, II, III statements', async ({ page }, testInfo) => {
    await openQuestion(page, 5);
    const items = page.locator('.statements li');
    await expect(items).toHaveCount(3);
    await expect(page.locator('.statements__numeral')).toHaveText(['I.', 'II.', 'III.']);
    await saveScreen(page, testInfo, 'roman-statements');
  });

  test('data table in a labeled scroll region', async ({ page }, testInfo) => {
    await openQuestion(page, 6);
    const region = page.locator('.q-body .table-wrap');
    await expect(region).toHaveAttribute('role', 'region');
    await expect(region).toHaveAttribute('tabindex', '0');
    await expect(region.locator('thead th').first()).toBeVisible();
    await saveScreen(page, testInfo, 'table');
  });

  test('four options and inline code', async ({ page }, testInfo) => {
    await openQuestion(page, 7);
    await expect(page.locator('.option')).toHaveCount(4);
    await expect(page.locator('.option__letter')).toHaveText(['A', 'B', 'C', 'D']);
    await expect(page.locator('#q-body code.ic').first()).toBeVisible();
    await saveScreen(page, testInfo, 'four-options-inline-code');
  });

  test('figure together with code', async ({ page }, testInfo) => {
    await openQuestion(page, 8);
    await expect(page.locator('.q-figure img')).toBeVisible();
    await expect(page.locator('.code-block')).toBeVisible();
    await saveScreen(page, testInfo, 'figure-code');
  });

  test('code scrolls inside its own region on narrow screens', async ({ page }) => {
    await openQuestion(page, 0);
    const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(pageOverflow).toBeLessThanOrEqual(0);
  });
});
