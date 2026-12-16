import { test, expect } from '@playwright/test';

test.describe('Homepage', () => {
  test('renders a named homepage', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/MyBCAT/);
  });

  test('main navigation is available on both layouts', async ({ page }) => {
    await page.goto('/');
    const toggle = page.getByRole('button', { name: 'Menu', exact: true });
    if (await toggle.isVisible()) await toggle.click();
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  });

  test('the first screen has a headline and clinic photo', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('main .hero');
    await expect(hero.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(hero.locator('p')).toContainText('optometry experts with software we build');
    for (const [section, photo] of [['.hero', 'after-the-last-exam'], ['#closing-time', 'leaving-on-time']]) {
      const image = page.locator(section + ' > img');
      await image.scrollIntoViewIfNeeded();
      await expect(image).toHaveAttribute('src', new RegExp(photo));
      await expect(image).toHaveJSProperty('complete', true);
      expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
  });

  test('the first action leads to the discovery schedule', async ({ page }) => {
    await page.goto('/');
    const book = page.locator('main .hero .actions a').first();
    await expect(book).toBeVisible();
    await expect(book).toHaveText('Book a Discovery Call');
    await expect(book).toHaveAttribute('href', '/book/discovery?src=home-hero');
  });

  test('the final callout offers both booking and a written inquiry', async ({ page }) => {
    await page.goto('/');
    const close = page.locator('#closing-time');
    await expect(close.getByRole('link', { name: 'Book Your Discovery Call' })).toHaveAttribute(
      'href',
      '/book/discovery?src=home-cta',
    );
    await expect(close.getByRole('link', { name: 'Talk to our team' })).toHaveAttribute(
      'href',
      '/contact/?interest=operations',
    );
    const calls = page.locator('#work button[data-example="calls"]');
    if (await calls.isVisible()) await calls.click();
    else await page.locator('#work select').selectOption('calls');
    await expect(close.getByRole('link', { name: 'Talk to our team' })).toHaveAttribute(
      'href',
      '/contact/?interest=operations&workflow=calls',
    );
    await expect(close.getByRole('link', { name: 'Book Your Discovery Call' })).toHaveAttribute(
      'href',
      '/book/discovery?src=home-cta',
    );
  });

  test('the headline leads into the task picker and contact form', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('main .hero');
    await expect(hero.locator('h1')).toHaveText('The last exam is over. Why are you still here?');
    await hero.getByRole('link', { name: 'See how it works' }).click();
    await expect(page).toHaveURL('/#work');
    await page.locator('#work').getByRole('link', { name: 'Discuss another workflow' }).click();
    await expect(page).toHaveURL('/contact/?interest=operations&workflow=other');
    await expect(page.locator('#contact-form')).toBeVisible();
  });

  for (const [width, height] of [
    [360, 640],
    [375, 667],
    [390, 664],
    [414, 736],
    [390, 844],
  ]) {
    test(`booking button is fully on the first screen at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      const hero = page.locator('main .hero');
      await expect(hero.locator('a[href="/book/discovery?src=home-hero"]')).toBeInViewport({ ratio: 1 });
      await expect(hero.locator('h1')).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }

  test('the footer is reachable', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('contentinfo')).toBeVisible();
  });
});
