import { test, expect } from '@playwright/test';

test('the weekly example follows the hours by pointer and keyboard', async ({ page, hasTouch }) => {
  await page.goto('/pricing/');
  const slider = page.getByRole('slider', { name: 'Pick your hours per week' });
  const cost = page.locator('#weekCost');
  await expect(cost).toHaveText('$200');
  await expect(page.locator('#scope')).toBeHidden();
  await expect(page.locator('#priceNote')).toBeVisible();
  await slider.scrollIntoViewIfNeeded();
  for (const hours of [5, 10, 15, 20, 25, 30, 35, 40]) {
    // Touch the printed number, not just the thumb. Labels sit under the native control.
    const tick = page.locator('.ticks').getByText(String(hours), { exact: true });
    const rect = await tick.boundingBox();
    if (!rect) throw Error('Missing tick ' + hours);
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    if (hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await expect(slider).toHaveValue(String(hours));
    await expect(slider).toHaveAttribute('aria-valuetext', hours + ' hours per week');
    await expect(cost).toHaveText('$' + hours * 10);
    await expect(page.locator('#weekHours')).toHaveText(String(hours));
  }
  await slider.press('Home');
  await expect(cost).toHaveText('$50');
  await slider.press('ArrowRight');
  await expect(cost).toHaveText('$100');
  await slider.press('End');
  await expect(cost).toHaveText('$400');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a task quote keeps its service and the hourly quote stays on phones', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-example="calls"]').click();
  const shared = page.locator('#job-calls [data-mode="shared"]');
  await shared.click();
  await expect(shared).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-scope-link]')).toHaveAttribute('href', '/pricing/?issue=calls&mode=shared#scope');
  await page.locator('[data-scope-link]').click();
  await expect(page.locator('#scope')).toBeVisible();
  await expect(page.locator('[data-s-name]')).toHaveText('Phones and scheduling');
  await expect(page.locator('[data-price-contact]')).toHaveAttribute('href', '/contact/?interest=live');
  await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=shared&workflow=calls');
  await expect(page.locator('[data-s-quote]')).toBeInViewport();
  await page.locator('[data-s-quote]').click();
  await expect(page.locator('#cf-interest')).toHaveValue('shared');
  await expect(page.locator('#workflow')).toHaveValue('calls');
  await page.goto('/pricing/');
  await page.locator('[data-reset]').click();
  await expect(page.locator('#scope')).toBeHidden();
  await page.locator('[data-price-contact]').click();
  await expect(page.locator('#cf-interest')).toHaveValue('live');
});

test('existing bookmarks reveal the right price details and keep written quote links', async ({ page }) => {
  for (const [anchor, group] of [['shared', 'operations'], ['consulting', 'training'], ['phone', 'phone']]) {
    await page.goto('/pricing/#' + anchor);
    const row = page.locator('details#' + group);
    await expect(row.locator('.choiceBody')).toBeVisible();
    await expect(row.getByRole('link').first()).toBeVisible();
    await row.locator('summary').press('Enter');
    await expect(row.locator('.choiceBody')).toBeHidden();
  }
});

test('a phone loads a small lens and leaves the partner logos at low priority', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 375, height: 667 }, deviceScaleFactor: 2 });
  try {
    await page.goto('/');
    const rim = page.locator('.practiceLens .rim');
    await expect(rim).toHaveAttribute('loading', 'eager');
    await expect(rim).toHaveAttribute('fetchpriority', 'high');
    const size = await rim.evaluate(async (image: HTMLImageElement) => {
      await image.decode();
      const source = new Image();
      source.src = image.currentSrc;
      await source.decode();
      return source.naturalWidth;
    });
    expect(size).toBeGreaterThanOrEqual(540);
    expect(size).toBeLessThanOrEqual(640);
    await expect(page.locator('.partners img[loading=lazy][fetchpriority=low]')).toHaveCount(6);
  } finally {
    await page.close();
  }
});

test('the lens changes scenes without animation when reduced motion is on', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const scenes = page.locator('.practiceLens');
  await expect(scenes.getByRole('radio', { name: 'Heading home' })).toBeChecked();
  await expect(scenes.locator('.instrument')).toHaveCSS('animation-name', 'none');
  await scenes.getByRole('radio', { name: 'Staying late' }).check();
  await expect(scenes.locator('.late')).toHaveCSS('opacity', '1');
  await scenes.getByRole('radio', { name: 'Staying late' }).press('ArrowRight');
  await expect(scenes.locator('.late')).toHaveCSS('opacity', '0');
  await page.locator('.hero .trust a').click();
  await expect(page.locator('#interview video')).toBeInViewport();
  await expect(page.locator('#interview track[kind=captions]')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('the starting rate and written quote remain available without JavaScript', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    await page.goto('/pricing/');
    await expect(page.locator('h1')).toContainText('$10 an hour');
    await expect(page.locator('#weekCost')).toHaveText('$200');
    await expect(page.locator('.hourPicker')).toBeHidden();
    await page.locator('#operations summary').click();
    await expect(page.locator('#shared')).toBeVisible();
    await expect(page.locator('[data-price-contact]')).toHaveAttribute('href', '/contact/?interest=live');
  } finally {
    await page.close();
  }
});

test('a visitor can compare rates, expand the details and try a weekly cost', async ({ page }) => {
  await page.goto('/compare/');
  await page.getByRole('link', { name: 'MyBCAT and Hello Rache' }).click();
  const prices = page.locator('.rates');
  await expect(prices).toContainText('Phone coverage starts at $10 an hour.');
  await expect(prices.getByRole('link', { name: 'Check the provider’s price' })).toHaveAttribute(
    'href', 'https://hellorache.com/pricing/',
  );
  const group = page.locator('#comparison details').first();
  await group.locator('summary').press('Enter');
  await expect(group.getByRole('table')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await prices.getByRole('link', { name: 'Try a weekly example' }).click();
  await expect(page.locator('#weekCost')).toHaveText('$200');
});
