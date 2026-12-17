import { test, expect } from '@playwright/test';

const issues = ['calls', 'coverage', 'recall', 'benefits', 'optical', 'billing', 'inventory', 'manager'];
const headings = {
  operations: 'Our team at work',
  shared: 'How we share the work',
  implementation: 'Custom AI setup',
  training: 'Hands-on AI training',
};
const modes = Object.keys(headings) as (keyof typeof headings)[];

test('each goal explains the specialists, tools and price before requesting a quote', async ({ page }) => {
  await page.goto('/pricing/');
  const goal = page.getByRole('combobox', { name: 'Pick your goal' });
  await expect(page.getByRole('link', { name: 'MyBCAT home' })).toHaveCount(2);
  await expect(goal).toHaveValue('calls');
  await expect(goal.locator('option')).toHaveCount(8);
  await expect(page.locator('[data-s-brief]')).toContainText('scheduling specialists find missed calls');
  await expect(page.locator('[data-s-tech]')).toContainText('Practice Intelligence dashboard');
  await expect(page.locator('main')).not.toContainText('$10');
  await expect(page.locator('h1')).toHaveText('Pricing for your practice');
  await expect(page.locator('label[for="practice-goal"]')).toBeVisible();
  await expect(page.locator('[data-s-quote]')).toBeInViewport({ ratio: 1 });
  const factors = new Set();
  for (const id of issues) {
    await goal.selectOption(id);
    await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=operations&workflow=' + id);
    await expect(page.locator('[data-s-kind]')).toHaveText('Our team at work');
    const details = await page.locator('#quoteDetails dd').allTextContents();
    expect(details).toHaveLength(3);
    expect(details.every(text => text.length > 25)).toBe(true);
    factors.add(details[2]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(factors.size).toBe(8);
  await page.getByRole('button', { name: 'Start over' }).press('Enter');
  await expect(goal).toBeFocused();
  await expect(goal).toHaveValue('calls');
  await expect(page).toHaveURL('/pricing/');
});

test('on a small phone each service shows the work and the right price context before the quote', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/pricing/');
  await expect(page.locator('label[for="practice-goal"]')).toBeInViewport({ ratio: 1 });
  const group = page.getByRole('group', { name: 'How can we help?' });
  await expect(group.getByRole('button')).toHaveText(['Do it for me', 'Share the work', 'Automate with AI', 'Train my team']);
  const examples = new Set();
  for (const mode of modes) {
    const button = group.locator('[data-mode="' + mode + '"]');
    await button.press('Enter');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(group.getByRole('button', { pressed: true })).toHaveCount(1);
    await expect(page.locator('[data-s-quote]')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.adPrice .actions .text')).toBeInViewport({ ratio: 1 });
    const work = page.locator('[data-s-brief]');
    examples.add(await work.innerText());
    const price = page.locator(mode === 'operations' ? '.hiring' : '.serviceCost');
    await expect(price).toBeVisible();
    if (mode === 'operations') {
      await expect(price).toContainText('Hiring your own employee could cost $68,400 a year.');
      await expect(price).toContainText('Your MyBCAT quote is separate.');
      await expect(page.locator('.serviceCost')).toBeHidden();
    } else {
      await expect(page.locator('.hiring')).toBeHidden();
      await expect(price).toContainText('What sets your price');
      await expect(price).toContainText({ shared: 'hours', implementation: 'tools', training: 'sessions' }[mode]);
    }
    expect(await work.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(
      await price.evaluate(el => el.getBoundingClientRect().top),
    );
    expect(await price.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(
      await page.locator('[data-s-quote]').evaluate(el => el.getBoundingClientRect().top),
    );
    expect(await page.locator('#quoteDetails').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
  }
  expect(examples.size).toBe(4);
  await page.getByRole('button', { name: 'Start over' }).press('Enter');
  await expect(group.getByRole('button', { pressed: true })).toHaveText('Do it for me');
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
  const annual = page.getByLabel('Annual in-house cost');
  const goal = page.getByRole('combobox', { name: 'Pick your goal' });
  const edit = page.locator('#edit-costs summary');
  const pay = page.getByLabel('Monthly pay and benefits');
  const support = page.getByLabel('Monthly backup, supervision and tools');
  await expect(annual).toHaveText('$68,400');
  await expect(goal).toHaveValue('billing');
  await expect(page.locator('.adPrice .actions .text')).toBeInViewport({ ratio: 1 });
  await edit.press('Enter');
  await pay.fill('$6,000');
  await expect(pay).toHaveValue('6,000');
  await support.fill('750');
  await expect(annual).toHaveText('$81,000');
  await expect(page.locator('#hiring-title')).toHaveText('Your hiring estimate');
  await expect(page.locator('.annual')).toContainText('Hiring your own employee could cost $81,000 a year.');
  await expect(page.locator('#monthly-cost')).toBeHidden();
  await expect(page).toHaveURL('/pricing/?issue=billing&mode=operations#scope');
  await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=operations&workflow=billing');
  await page.getByRole('button', { name: 'Automate with AI' }).click();
  await expect(annual).toBeHidden();
  await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=implementation&workflow=billing');
  await page.getByRole('button', { name: 'Do it for me' }).click();
  await expect(annual).toHaveText('$81,000');
  await expect(page.locator('.adPrice .actions .text')).toHaveAttribute('href', '/book/discovery?src=pricing-hero');
  const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  expect(stored).not.toMatch(/\b(?:6,?000|81,?000)\b/);
  const title = await page.locator('#hiring-title').evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().right;
  });
  expect(title).toBeLessThan(await edit.evaluate(el => el.getBoundingClientRect().left));
  for (const invalid of ['', '-1', '12.5', '1000000', '4,70', '1e3']) {
    await support.fill(invalid);
    await expect(support).toHaveAttribute('aria-invalid', 'true');
    await expect(annual).toHaveText('—');
    await expect(page.locator('.annual')).toBeHidden();
    await expect(page.locator('#cost-error')).toBeVisible();
    await expect(page.locator('#monthly-cost')).toBeHidden();
  }
  expect(await page.locator('#cost-error').evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(
    await pay.evaluate(el => el.getBoundingClientRect().top),
  );
  await edit.click();
  await expect(page.locator('#cost-error')).toBeVisible();
  await edit.click();
  await pay.fill('0');
  await support.fill('0');
  await expect(annual).toHaveText('$0');
  await expect(support).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('.annual')).toBeVisible();
  await expect(page.locator('#cost-error')).toBeHidden();
  await page.getByRole('button', { name: 'Reset example' }).click();
  await expect(annual).toHaveText('$68,400');
  await expect(goal).toHaveValue('billing');
  await pay.fill('5000');
  await goal.selectOption('inventory');
  await expect(annual).toHaveText('$70,800');
  await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=operations&workflow=inventory');
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(annual).toHaveText('$68,400');
  await expect(goal).toHaveValue('calls');
  await expect(pay).toBeHidden();
});

test('pricing still follows the selected goal if the browser limits history changes', async ({ page }) => {
  await page.goto('/pricing/?issue=optical&mode=shared');
  await page.evaluate(() => {
    history.replaceState = () => { throw new DOMException('Too many changes', 'SecurityError'); };
  });
  const goal = page.getByRole('combobox', { name: 'Pick your goal' });
  await goal.selectOption('billing');
  await expect(page.locator('[data-s-name]')).toHaveText('Billing and reconciliation');
  await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=shared&workflow=billing');
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(goal).toBeFocused();
  await expect(goal).toHaveValue('calls');
  await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=operations&workflow=calls');
});

test('the example, quote and contact form agree for every practice problem and way of working', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Exercise actual controls in each viewport, including touch-size native task selection.
  for (const mode of modes) {
    await page.goto('/?issue=calls&mode=' + mode + '#work');
    const way = page.locator('[data-mode="' + mode + '"]');
    await expect(way).toHaveAttribute('aria-pressed', 'true');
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
    }
    await page.locator('[data-scope-link]').click();
    const picker = page.locator('[data-task-choice]');
    await expect(picker).toHaveValue('manager');
    await expect(way).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-s-kind]')).toHaveText(headings[mode]);
    const automations = new Set();
    for (const id of issues) {
      await picker.selectOption(id);
      if (mode === 'implementation') {
        await expect(page.locator('[data-s-brief]')).toContainText('AI');
        await expect(page.locator('[data-s-brief]')).toContainText('Your ');
        await expect(page.locator('[data-s-detail]')).toHaveText('What your team decides');
        automations.add(await page.locator('[data-s-brief]').innerText());
      }
      await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=' + mode + '&workflow=' + id);
      await expect(page.locator('[data-s-request]')).toHaveAttribute('href', '/contact/?interest=' + mode + '&workflow=' + id);
      await expect(page.locator('[data-s-change]')).toHaveAttribute('href', '/?issue=' + id + '&mode=' + mode + '#work');
      await page.locator('[data-s-quote]').click();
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
      await expect(picker).toHaveValue(id);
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
  const shared = page.locator('[data-mode="shared"]');
  await shared.click();
  await expect(shared).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-r-owner]')).toContainText('Your front desk answers first');
  await expect(page.locator('[data-scope-link]')).toHaveAttribute('href', '/pricing/?issue=calls&mode=shared#scope');
  await page.locator('[data-scope-link]').click();
  await expect(page.locator('[data-s-name]')).toHaveText('Phones and scheduling');
  await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=shared&workflow=calls');
  await page.locator('[data-reset]').click();
  await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=operations&workflow=calls');
  await expect(page.locator('[data-reset]')).toBeHidden();
  expect(await page.evaluate(() => sessionStorage.getItem('mybcat.task.v1'))).toBeNull();
});

test('a privacy preference prevents remembering a workflow and an invalid link falls back safely', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }));
  await page.goto('/pricing/?issue=optical&mode=training#scope');
  await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=training&workflow=optical');
  await page.locator('[data-task-choice]').selectOption('recall');
  expect(await page.evaluate(() => sessionStorage.getItem('mybcat.task.v1'))).toBeNull();
  await page.goto('/pricing/?issue=constructor&mode=toString');
  await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=operations&workflow=calls');
  await expect(page.locator('[data-reset]')).toBeHidden();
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

test('a phone loads a responsive clinic photo and leaves the partner logos at low priority', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 375, height: 667 }, deviceScaleFactor: 2 });
  try {
    await page.goto('/');
    const photo = page.locator('.hero > img');
    await expect(photo).toHaveAttribute('loading', 'eager');
    await expect(photo).toHaveAttribute('fetchpriority', 'high');
    const size = await photo.evaluate(async (image: HTMLImageElement) => {
      await image.decode();
      const source = new Image();
      source.src = image.currentSrc;
      await source.decode();
      return source.naturalWidth;
    });
    expect(size).toBeGreaterThanOrEqual(640);
    expect(size).toBeLessThanOrEqual(800);
    await expect(page.locator('.partners img[loading=lazy][fetchpriority=low]')).toHaveCount(6);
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
    await expect(page.locator('#annual-cost')).toHaveText('$68,400');
    await expect(page.locator('.adPrice [data-task-choice]')).toBeHidden();
    await expect(page.locator('.adPrice .ownershipModes')).toBeHidden();
    const costs = page.locator('#edit-costs summary');
    await expect(costs).toHaveText('See costs');
    await costs.click();
    await expect(page.locator('#monthly-cost')).toBeVisible();
    await expect(page.locator('#monthly-cost')).toContainText('$4,800');
    await expect(page.locator('#monthly-cost')).toContainText('$900');
    await expect(page.locator('#monthly-pay')).toBeHidden();
    await expect(page.locator('#edit-costs button')).toBeHidden();
    await expect(page.locator('#quoteDetails')).toContainText('scheduling specialist');
    await expect(page.locator('[data-s-basis]')).toContainText('how many offices');
    await page.locator('#operations summary').click();
    await expect(page.locator('#shared')).toBeVisible();
    await expect(page.locator('[data-s-quote]')).toHaveAttribute('href', '/contact/?interest=operations&workflow=calls');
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
  await expect(page.locator('[data-s-quote]')).toBeVisible();
});
