import { test, expect, type Page } from '@playwright/test';

async function openMenu(page: Page) {
  const burger = page.locator('header button[aria-controls="menu"]');
  if (await burger.isVisible()) {
    await burger.click();
    await expect(burger).toHaveAttribute('aria-expanded', 'true');
  }
  const menu = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(menu).toBeVisible();
  return menu;
}

test.describe('Navigation', () => {
  test('opens Services and follows the Solutions link', async ({ page }) => {
    await page.goto('/');
    const menu = await openMenu(page);
    await menu.locator('button[aria-controls="menu-services"]').click();
    await menu.locator('#menu-services a[href="/solutions/"]').click();
    await expect(page).toHaveURL('/solutions/');
  });

  for (const section of ['pricing', 'blog']) {
    test(`opens ${section} from the main menu`, async ({ page }) => {
      await page.goto('/');
      const menu = await openMenu(page);
      await menu.locator(`a[href="/${section}/"]`).click();
      await expect(page).toHaveURL(`/${section}/`);
    });
  }

  for (const section of ['industries', 'contact']) {
    test(`opens ${section} from the footer`, async ({ page }) => {
      await page.goto('/');
      await page.locator(`footer a[href="/${section}/"]`).click();
      await expect(page).toHaveURL(`/${section}/`);
    });
  }

  test('header booking works without opening the menu', async ({ page }) => {
    await page.goto('/');
    const book = page.locator('header').getByRole('link', { name: 'Book a call' });
    await expect(book).toBeInViewport({ ratio: 1 });
    await expect(book).toHaveAttribute('href', '/book/discovery?src=header');
    await expect(book).toHaveAttribute('target', '_blank');
    await expect(book).toHaveAttribute('rel', /noopener/);
  });

  test("More offers Ankit's Book and supports keyboard dismissal", async ({ page }) => {
    await page.goto('/');
    const menu = await openMenu(page);
    const more = menu.locator('button[aria-controls="menu-more"]');
    await more.press('Enter');
    const book = menu.locator('a[href="/resources/book/"]');
    await expect(book).toBeVisible();
    await expect(book).toHaveText("Ankit's Book");
    await book.press('Escape');
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(book).toBeHidden();
    await more.click();
    await book.click();
    await expect(page).toHaveURL('/resources/book/');
  });

  test('logo links to homepage', async ({ page }) => {
    await page.goto('/solutions/');
    await page.locator('header a[href="/"]').click();
    await expect(page).toHaveURL('/');
  });
});

test.describe('Footer links', () => {
  for (const section of ['about', 'contact', 'privacy-policy', 'terms']) {
    test(`shows a link to ${section}`, async ({ page }) => {
      await page.goto('/');
      await expect(page.locator(`footer a[href="/${section}/"]`)).toBeVisible();
    });
  }
});
