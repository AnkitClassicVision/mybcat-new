import { test, expect } from '@playwright/test';

const discoveryHref = (src: string) => `/book/discovery?src=${src}`;

test.describe('Discovery booking CTAs', () => {
  test('how-it-works leads to discovery booking', async ({ page }) => {
    await page.goto('/how-it-works/');
    await expect(page.getByRole('main').getByRole('link', { name: 'Book a Discovery Call' })).toHaveAttribute(
      'href',
      discoveryHref('how-it-works'),
    );
  });

  test('pricing actions keep distinct placement labels and preserve the written quote option', async ({
    page,
  }) => {
    await page.goto('/pricing/');
    const main = page.getByRole('main');
    await expect(main.locator('a[href^="/book/discovery"]')).toHaveCount(2);
    await expect(main.getByRole('link', { name: 'Book a Discovery Call' })).toHaveAttribute(
      'href',
      discoveryHref('pricing-hero'),
    );
    await main.locator('#edit-costs summary').click();
    const plans = main.getByRole('link', { name: 'Discuss pricing' });
    await expect(plans).toHaveAttribute('href', discoveryHref('pricing-plans'));
    await expect(plans).toHaveAttribute('rel', /noopener/);
    await expect(main.getByRole('link', { name: 'Remote team', exact: true })).toHaveAttribute(
      'href',
      '/contact/?interest=operations#form-content',
    );
  });

  test('contact offers a separate schedule before the form', async ({ page }) => {
    await page.goto('/contact/');
    const book = page.getByRole('main').getByRole('link', { name: 'Book a discovery call', exact: true });
    const form = page.locator('#contact-form');
    await expect(book).toBeVisible();
    await expect(book).toHaveAttribute('href', discoveryHref('contact'));
    await expect(book).toHaveAttribute('target', '_blank');
    await expect(book).toHaveAttribute('rel', /noopener/);
    await expect(page.getByText('You can also send a request using this form.')).toBeVisible();
    await expect(form).toBeVisible();
    const a = await book.boundingBox();
    const b = await form.boundingBox();
    expect(a && b && (a.y + a.height <= b.y || a.x + a.width <= b.x)).toBeTruthy();
    await expect(page.locator('#meetings-iframe')).toBeHidden();
  });
});
