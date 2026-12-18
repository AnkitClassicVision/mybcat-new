import { test, expect } from '@playwright/test';

const issues = ['calls', 'coverage', 'recall', 'benefits', 'optical', 'billing', 'inventory', 'manager'];
const modes = ['operations', 'shared', 'implementation', 'training'];
const services = [
  ['operations', 'Remote team', 'hours and workload'],
  ['implementation', 'Custom AI setup', 'tasks and tools'],
  ['training', 'AI training', 'team size and sessions'],
];
const quoteHref = (mode: string, task = '') =>
  '/contact/?interest=' + mode + (task ? '&workflow=' + task : '') + '#form-content';

test('three quotes open the right form without making the visitor choose a task', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [mode, name, factors] of services) {
    await page.goto('/pricing/');
    await expect(page.getByRole('link', { name: 'MyBCAT home' })).toHaveCount(2);
    await expect(page.locator('h1')).toHaveText('Pricing for your practice');
    const options = page.getByRole('list', { name: 'Services' });
    await expect(options.getByRole('link')).toHaveCount(3);
    await expect(page.locator('main select, main [data-mode], main [data-chosen]')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('$10');
    const choice = options.getByRole('link', { name });
    // Speech input should match the entire tappable row, including the quote factors.
    const visible = (await choice.innerText()).trim().replace(/\s+/g, ' ');
    expect(visible).toContain(factors);
    await expect(choice).toHaveAccessibleName(visible);
    await expect(choice).toHaveAttribute('href', quoteHref(mode));
    await choice.press('Enter');
    await expect(page).toHaveURL(quoteHref(mode));
    await expect(page.locator('#topic')).toHaveText('Request a written quote');
    await expect(page.locator('#topic')).toBeInViewport();
    await expect(page.locator('#cf-interest')).toHaveValue(mode);
    await expect(page.locator('#workflow')).toHaveValue('');
    await expect(page.locator('#teamField')).toBeVisible({ visible: mode === 'training' });
  }
});

test('all services and price factors fit the first screen of a small phone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/pricing/');
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [[320, 568], [360, 640], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('#options')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.call a')).toBeInViewport();
    for (const [mode, name, factors] of services) {
      const row = page.locator('#' + mode);
      await expect(row.locator('.name')).toHaveText(name);
      await expect(row.locator('.basis')).toContainText(factors);
      await expect(row.locator('.basis')).toBeInViewport({ ratio: 1 });
      expect(await row.evaluate(el => el.clientHeight)).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await expect(page.locator('#hiring-title')).toContainText('A remote team could save you $28,800 a year.');
  await expect(page.locator('#hiring-title')).toContainText('We estimate 50% lower labor costs for the work we cover.');
  await expect(page.locator('#labor-savings')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#edit-costs summary')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#compare input')).toHaveCount(1);
  expect(await page.locator('#options').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
  await page.locator('#training .basis').click();
  await expect(page.locator('#cf-interest')).toHaveValue('training');
});

test('pricing keeps booking and navigation in reach with double-size text', async ({ page }) => {
  await page.goto('/pricing/');
  await page.addStyleTag({ content: 'html { font-size: 32px; }' });
  const header = page.locator('header');
  const toggle = header.getByRole('button', { name: 'Menu', exact: true });
  const nav = header.getByRole('navigation');
  for (const width of [320, 821, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(header.getByRole('link', { name: 'MyBCAT home' })).toBeInViewport({ ratio: 1 });
    await expect(header.getByRole('link', { name: 'Book a call' })).toBeInViewport({ ratio: 1 });
    await expect(toggle).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await toggle.click();
    await nav.locator('[aria-controls="menu-ai-amp-training"]').click();
    await expect(nav.getByRole('link', { name: 'AI implementation' })).toBeVisible();
    expect(await nav.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await toggle.click();
    await expect(nav).toBeHidden();
  }
});

test('changing hiring costs keeps the same quote and booking, even on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/pricing/?issue=billing&mode=operations#scope');
  const savings = page.getByLabel('Estimated annual labor savings');
  const monthly = page.locator('#pay-example');
  const context = page.locator('[data-price-context]');
  const edit = page.locator('#edit-costs summary');
  const pay = page.getByLabel('Monthly in-house pay and benefits');
  await expect(savings).toHaveText('$28,800');
  await expect(monthly).toHaveText('$4,800');
  await expect(context).toContainText('Billing and reconciliation');
  await expect(page.locator('.call a')).toHaveAttribute('href', '/book/discovery?src=pricing-hero');
  await edit.press('Enter');
  await expect(page.locator('#edit-costs')).toContainText('Leave out backup, supervision and tools.');
  await expect(page.locator('#edit-costs')).toContainText('Your MyBCAT quote is separate.');
  await expect(page.getByRole('link', { name: 'Compare full hiring costs' })).toHaveAttribute('href', '/compare/build-vs-buy/');
  await pay.fill('$6,000');
  await expect(pay).toHaveValue('6,000');
  await expect(monthly).toHaveText('$6,000');
  await expect(savings).toHaveText('$36,000');
  await expect(page.getByRole('status', { name: 'Estimated annual labor savings' })).toHaveText('$36,000');
  await expect(page.locator('#monthly-cost')).toBeHidden();
  await expect(page).toHaveURL('/pricing/?issue=billing&mode=operations#scope');
  for (const [mode] of services) {
    await expect(page.locator('#' + mode)).toHaveAttribute('href', quoteHref(mode, 'billing'));
  }
  await expect(page.locator('.call a')).toHaveAttribute('href', '/book/discovery?src=pricing-hero');
  await expect(page.getByRole('link', { name: 'Discuss pricing' })).toHaveAttribute('href', '/book/discovery?src=pricing-plans');
  const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  expect(stored).not.toMatch(/\b(?:6,?000|36,?000)\b/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const position = () => pay.evaluate(el => Math.round(el.getBoundingClientRect().top + window.scrollY));
  const start = await position();
  for (const partial of ['', '5,', '5,2', '5,20']) {
    await pay.fill(partial);
    await expect(pay).toHaveAttribute('aria-invalid', 'false');
    await expect(page.locator('#cost-error')).toBeEmpty();
    await expect(page.locator('#cost-prompt')).toBeVisible();
    await expect(savings).toBeHidden();
    expect(Math.abs((await position()) - start)).toBeLessThanOrEqual(1);
  }
  await pay.fill('5,200');
  await expect(savings).toHaveText('$31,200');
  await expect(page.locator('#cost-prompt')).toBeHidden();
  expect(Math.abs((await position()) - start)).toBeLessThanOrEqual(1);
  for (const invalid of ['', '-1', '12.5', '1000000', '4,70', 'abc', '1e3', '1,000,000']) {
    await pay.fill(invalid);
    await pay.blur();
    await expect(pay).toHaveAttribute('aria-invalid', 'true');
    await expect(monthly).toHaveText('—');
    await expect(savings).toHaveText('—');
    await expect(page.locator('#hiring-title')).toBeHidden();
    await expect(page.locator('.annual')).toBeHidden();
    await expect(page.locator('#cost-error')).toBeVisible();
    await expect(page.locator('#monthly-cost')).toBeHidden();
  }
  // Compare both edges in one frame, even while the phone scrolls to the focused field.
  const errorGap = await pay.evaluate(el =>
    el.getBoundingClientRect().top - document.getElementById('cost-error')!.getBoundingClientRect().bottom,
  );
  expect(errorGap).toBeGreaterThan(0);
  await edit.click();
  await expect(page.locator('#cost-error')).toBeVisible();
  await edit.click();
  await pay.fill('0');
  await expect(savings).toHaveText('$0');
  await expect(page.locator('.annual')).toContainText('With no labor cost, you’d save $0 a year.');
  await expect(pay).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('#cost-error')).toBeHidden();
  await pay.fill('999,999');
  await expect(savings).toHaveText('$5,999,994');
  await expect(page.locator('.annual')).toContainText('A remote team could save you');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: 'Reset example' }).click();
  await expect(savings).toHaveText('$28,800');
  await expect(context).toContainText('Billing and reconciliation');
  await pay.fill('5000');
  await page.locator('[data-reset]').click();
  await expect(context).toBeHidden();
  await expect(page.locator('#operations')).toHaveAttribute('href', quoteHref('operations'));
  await expect(savings).toHaveText('$30,000');
  await page.getByRole('button', { name: 'Reset example' }).click();
  await expect(savings).toHaveText('$28,800');
  await expect(monthly).toHaveText('$4,800');
});

test('quote clicks count once per service without including private hiring amounts', async ({ page }) => {
  await page.goto('/pricing/?issue=recall&mode=shared');
  await page.locator('#edit-costs summary').click();
  await page.locator('#monthly-pay').fill('6790');
  const events = await page.evaluate(() => {
    const seen: unknown[] = [];
    // Keep the browser here and collect only the page's own click events.
    Object.assign(window, {
      MyBCATLeadSource: {},
      posthog: { capture: (event: string, props: unknown) => seen.push({ event, props }) },
    });
    document.addEventListener('click', event => event.preventDefault());
    document.querySelectorAll<HTMLElement>('[data-quote-service] .basis').forEach(el => el.click());
    return seen;
  });
  expect(events).toEqual(services.map(([mode, name]) => {
    const interest = mode === 'operations' ? 'shared' : mode;
    return {
      event: 'pricing_cta_clicked',
      props: { plan_name: interest, cta_text: name, cta_href: quoteHref(interest, 'recall') },
    };
  }));
});

test('clearing the task still works when the browser limits history changes', async ({ page }) => {
  await page.goto('/pricing/?issue=optical&mode=shared');
  await page.evaluate(() => {
    history.replaceState = () => { throw new DOMException('Too many changes', 'SecurityError'); };
  });
  const remote = page.locator('#operations');
  await expect(remote).toHaveAttribute('href', quoteHref('shared', 'optical'));
  await page.locator('[data-reset]').press('Enter');
  await expect(remote).toBeFocused();
  await expect(remote).toHaveAttribute('href', quoteHref('operations'));
  await page.evaluate(() => { location.hash = 'compare'; });
  await expect(page.locator('[data-price-context]')).toBeHidden();
  await expect(page.locator('[data-chosen]')).toHaveCount(0);
  await expect(remote).toHaveAttribute('href', quoteHref('operations'));
});

test('the example, quote and contact form agree for every practice problem and way of working', async ({ page }) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Exercise actual controls in each viewport, including touch-size native task selection.
  for (const mode of modes) {
    await page.goto('/?issue=calls&mode=' + mode + '#work');
    const way = page.locator('[data-mode="' + mode + '"]');
    await expect(way).toHaveAttribute('aria-pressed', 'true');
    const automations = new Set();
    for (const id of issues) {
      const button = page.locator('[data-example="' + id + '"]');
      if (await button.isVisible()) await button.click();
      else await page.locator('[data-task-choice]').selectOption(id);
      await expect(page.locator('#sample-report')).toHaveAttribute('data-task', id);
      await expect(page.locator('[data-scope-link]')).toHaveAttribute('href', '/pricing/?issue=' + id + '&mode=' + mode + '#scope');
      const counts = (await page.locator('.adTotals dd').allTextContents()).map(Number);
      expect(counts[1] + counts[2]).toBe(counts[0]);
      const bar = await page.locator('.progressLine span').evaluate(el => parseFloat((el as HTMLElement).style.width));
      expect(bar).toBeCloseTo(100 * counts[1] / counts[0], 2);
      if (mode === 'implementation') {
        const action = page.locator('[data-r-owner]');
        await expect(action).toContainText('AI');
        await expect(action).toContainText('Your ');
        automations.add(await action.innerText());
      }
      await page.locator('[data-scope-link]').click();
      const choice = page.locator('[data-quote-service][data-chosen]');
      await expect(choice).toHaveAttribute('id', mode === 'shared' ? 'operations' : mode);
      await expect(choice).toHaveAttribute('href', quoteHref(mode, id));
      await expect(page.locator('[data-price-context]')).toBeVisible();
      await choice.click();
      await expect(page.locator('#cf-interest')).toHaveValue(mode);
      await expect(page.locator('#workflow')).toHaveValue(id);
      await expect(page.locator('#workflowField')).toBeVisible();
      await expect(page.locator('#topic')).toHaveText('Request a written quote');
      if (mode === 'implementation') {
        await expect(page.locator('[data-agenda]')).toContainText('Set up custom AI');
        await expect(page.locator('.contact h1 + p')).toContainText('what your staff will check');
        await expect(page.locator('#teamField')).toBeHidden();
      }
      // WebKit can let the selected option extend beyond a narrow phone.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.goBack();
      await expect(choice).toHaveAttribute('href', quoteHref(mode, id));
      await page.goBack();
      await expect(page.locator('#sample-report')).toHaveAttribute('data-task', id);
      await expect(way).toHaveAttribute('aria-pressed', 'true');
    }
    if (mode === 'implementation') expect(automations.size).toBe(issues.length);
  }
});

test('optional practice details fit a narrow phone and stay in the form after closing', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/contact/?interest=shared&workflow=manager');
  const details = page.locator('#practice-details');
  await expect(page.locator('#workflow')).toHaveValue('manager');
  await expect(page.locator('#cf-practice')).toBeHidden();
  await details.locator('summary').click();
  await page.locator('#cf-practice').fill('Example Practice');
  await page.locator('#cf-locations').selectOption('2-4 Locations');
  await page.locator('#frequency').selectOption('Every week');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await details.locator('summary').press('Enter');
  await expect(page.locator('#cf-practice')).toBeHidden();
  const fields = await page.locator('#contact-form').evaluate(form => Object.fromEntries(new FormData(form as HTMLFormElement)));
  expect(fields).toMatchObject({ practice: 'Example Practice', number_of_locations: '2-4 Locations', frequency: 'Every week' });
  await expect(page.locator('#cf-submit')).toBeVisible();
});

test('a manual change of ownership follows the visitor, then resets cleanly', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-scope-link]')).toHaveAttribute('href', '/pricing/');
  const shared = page.locator('[data-mode="shared"]');
  await shared.click();
  await expect(shared).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-r-owner]')).toContainText('Your front desk answers first');
  await expect(page.locator('[data-scope-link]')).toHaveAttribute('href', '/pricing/?issue=calls&mode=shared#scope');
  await page.locator('[data-scope-link]').click();
  const remote = page.locator('#operations');
  await expect(page.locator('[data-price-context]')).toContainText('Shared coverage · Phones and scheduling');
  await expect(remote).toHaveAttribute('href', quoteHref('shared', 'calls'));
  await expect(page.locator('#implementation')).toHaveAttribute('href', quoteHref('implementation', 'calls'));
  await page.goto('/pricing/');
  await expect(remote).toHaveAttribute('href', quoteHref('shared', 'calls'));
  await page.locator('[data-reset]').click();
  await expect(page).toHaveURL('/pricing/');
  await expect(remote).toHaveAttribute('href', quoteHref('operations'));
  await expect(page.locator('[data-reset]')).toBeHidden();
  expect(await page.evaluate(() => sessionStorage.getItem('mybcat.task.v1'))).toBeNull();
  await page.reload();
  await expect(remote).toHaveAttribute('href', quoteHref('operations'));
});

test('a privacy preference prevents remembering a workflow and an invalid link falls back safely', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }));
  await page.goto('/?issue=optical&mode=training#work');
  await page.locator('[data-scope-link]').click();
  await expect(page.locator('#training')).toHaveAttribute('href', quoteHref('training', 'optical'));
  expect(await page.evaluate(() => sessionStorage.getItem('mybcat.task.v1'))).toBeNull();
  await page.goto('/pricing/?issue=constructor&mode=toString');
  await expect(page.locator('#operations')).toHaveAttribute('href', quoteHref('operations'));
  await expect(page.locator('[data-reset]')).toBeHidden();
  await expect(page.locator('[data-chosen]')).toHaveCount(0);
});

test('old bookmarks lead to the relevant quote and override remembered tasks', async ({ page }) => {
  await page.goto('/?issue=recall&mode=shared');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [anchor, row, mode, task] of [
    ['shared', 'operations', 'shared', ''],
    ['consulting', 'implementation', 'implementation', ''],
    ['phone', 'operations', 'operations', 'calls'],
    ['operations', 'operations', 'operations', ''],
    ['training', 'training', 'training', ''],
    ['implementation', 'implementation', 'implementation', ''],
  ]) {
    await page.goto('/pricing/#' + anchor);
    const selected = page.locator('[data-chosen]');
    await expect(selected).toHaveAttribute('id', row);
    await expect(selected).toHaveAttribute('href', quoteHref(mode, task));
    await expect(selected).toBeInViewport();
  }
});

test('a phone loads responsive clinic photos and leaves the partner logos at low priority', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 375, height: 667 }, deviceScaleFactor: 2 });
  try {
    await page.goto('/');
    const photo = page.locator('.hero > img');
    await expect(photo).toHaveAttribute('loading', 'eager');
    await expect(photo).toHaveAttribute('fetchpriority', 'high');
    const sourceWidth = async (image: HTMLImageElement) => {
      await image.decode();
      const source = new Image();
      source.src = image.currentSrc;
      await source.decode();
      return source.naturalWidth;
    };
    const size = await photo.evaluate(sourceWidth);
    expect(size).toBeGreaterThanOrEqual(640);
    expect(size).toBeLessThanOrEqual(800);
    await expect(page.locator('.partners img[loading=lazy][fetchpriority=low]')).toHaveCount(6);
    await page.goto('/pricing/');
    const team = page.locator('main .comparison img');
    const pixels = await team.evaluate(el => el.clientWidth * devicePixelRatio);
    const downloaded = await team.evaluate(sourceWidth);
    expect(downloaded).toBeGreaterThanOrEqual(pixels);
    expect(downloaded).toBeLessThanOrEqual(pixels * 1.1);
  } finally {
    await page.close();
  }
});

test('reduced motion keeps examples and the captioned interview usable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto');
  await expect(page.locator('.hero > img')).toHaveCSS('animation-name', 'none');
  await page.locator('[data-mode="training"]').press('Enter');
  await expect(page.locator('[data-r-owner]')).toContainText('Our trainer');
  await expect(page.locator('[data-another]')).toHaveAttribute('href', '/optometry-staff-training/?role=calls#practice');
  expect(await page.locator('#sample-report').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
  await page.locator('#interview video').scrollIntoViewIfNeeded();
  await expect(page.locator('#interview video')).toBeInViewport();
  await expect(page.locator('#interview track[kind=captions]')).toHaveCount(1);
});

test('the example, inquiry links and service details work without JavaScript', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    await page.goto('/');
    await expect(page.locator('#sample-report')).toContainText('Practice Intelligence');
    await page.locator('[data-scope-link]').click();
    await expect(page).toHaveURL('/pricing/');
    await expect(page.locator('#labor-savings')).toBeVisible();
    await expect(page.locator('#labor-savings')).toHaveText('$28,800');
    await expect(page.locator('#hiring-title')).toContainText('50% lower labor costs');
    await expect(page.locator('#options a')).toHaveCount(3);
    for (const [mode, name, factors] of services) {
      const choice = page.getByRole('main').getByRole('link', { name });
      await expect(choice).toBeVisible();
      await expect(choice).toContainText(factors);
      await expect(choice).toHaveAttribute('href', quoteHref(mode));
    }
    const costs = page.locator('#edit-costs summary');
    await expect(costs).toHaveText('See the breakdown');
    await costs.click();
    await expect(page.getByRole('link', { name: 'Compare full hiring costs' })).toHaveAttribute('href', '/compare/build-vs-buy/');
    await expect(page.locator('#monthly-cost')).toBeVisible();
    await expect(page.locator('#monthly-cost')).toContainText('$4,800 a month × 12 months × 50% = $28,800 a year.');
    await expect(page.locator('#monthly-pay')).toBeHidden();
    await expect(page.locator('#edit-costs button')).toBeHidden();
    await page.locator('#implementation').click();
    await expect(page).toHaveURL(quoteHref('implementation'));
    await expect(page.locator('.form-noscript')).toBeVisible();
  } finally {
    await page.close();
  }
});

test('a visitor can compare services, expand the details and get a scoped quote', async ({ page, isMobile }) => {
  await page.goto('/compare/');
  await page.getByRole('link', { name: 'MyBCAT and Hello Rache' }).click();
  const prices = page.locator('.rates');
  await expect(prices).toContainText('Your quote depends on the work, the tools and the team your practice needs.');
  await expect(prices.getByRole('link', { name: 'Check the provider’s price' })).toHaveAttribute(
    'href', 'https://hellorache.com/pricing/',
  );
  const group = page.locator('#comparison details').first();
  const summary = group.locator('summary');
  if (isMobile) await summary.tap();
  else await summary.press('Enter');
  await expect(group.getByRole('table')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const quote = prices.getByRole('link', { name: 'See what shapes your quote' });
  if (isMobile) await quote.tap();
  else await quote.click();
  await expect(page).toHaveURL(/\/pricing\/$/);
  await expect(page.locator('#operations')).toHaveAttribute('href', quoteHref('operations'));
});
