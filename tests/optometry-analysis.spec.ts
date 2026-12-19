import { test, expect, type Page } from '@playwright/test';

async function stubIntakeAndPosthog(page: Page) {
  const posthog = {
    events: [] as { event: string; props?: Record<string, unknown> }[],
    identifies: [] as string[],
  };

  await page.exposeFunction('__oaPhCapture', (event: string, props: Record<string, unknown>) => {
    posthog.events.push({ event, props });
  });
  await page.exposeFunction('__oaPhIdentify', (id: string) => {
    posthog.identifies.push(id);
  });
  await page.addInitScript(() => {
    const w = window as Window & {
      posthog?: {
        capture: (event: string, props?: Record<string, unknown>) => void;
        identify: (id: string) => void;
      };
      __oaPhCapture: (event: string, props?: Record<string, unknown>) => void;
      __oaPhIdentify: (id: string) => void;
    };
    w.posthog = {
      capture(event, props) {
        w.__oaPhCapture(event, props);
      },
      identify(id) {
        w.__oaPhIdentify(id);
      },
    };
  });

  return posthog;
}

test.describe('Optometry Analysis landing page', () => {
  test('renders the research page with title, H1, viewer, and CTA', async ({ page }) => {
    await page.goto('/optometry-analysis/');

    await expect(page).toHaveTitle(/What Drives Optometry Practice Growth\? 2026 Study \| MyBCAT/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /How to grow an optometry practice/);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /What Drives Optometry Practice Growth/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/optometry-analysis\/$/);
    await expect(page.locator('h1')).toHaveText('What drives optometry practice growth');
    await expect(page.locator('[data-optometry-analysis-form]')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Get a plan built for your market' })).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Get a plan built for your market' })).toBeVisible();
    await expect(page.locator('[data-oa-deck]')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Get my plan ↓' })).toBeVisible();

    const deckBox = await page.locator('[data-oa-deck]').boundingBox();
    const formBox = await page.locator('#book').boundingBox();
    expect(deckBox).toBeTruthy();
    expect(formBox).toBeTruthy();
    expect(deckBox!.y).toBeLessThan(formBox!.y);
  });

  test('shows the research slide viewer and advances with next', async ({ page }) => {
    await page.goto('/optometry-analysis/');
    const deck = page.locator('[data-oa-deck]');

    await expect(deck).toBeVisible();
    await expect(page.locator('#oa-deck-title')).toHaveText('Research slides');
    await expect(deck.locator('[data-oa-slide]')).toHaveCount(5);
    await expect(deck.locator('[data-oa-thumb]')).toHaveCount(5);
    await expect(deck.locator('[data-oa-counter]')).toHaveText('1 / 5');
    await expect(deck.locator('[data-oa-slide]').nth(0)).toBeVisible();
    await expect(deck.locator('[data-oa-slide]').nth(1)).toBeHidden();

    await deck.getByRole('button', { name: 'Next slide' }).click();
    await expect(deck.locator('[data-oa-counter]')).toHaveText('2 / 5');
    await expect(deck.locator('[data-oa-slide]').nth(1)).toBeVisible();
    await expect(deck.locator('[data-oa-slide]').nth(0)).toBeHidden();
  });

  test('CTA slide button scrolls to the form and focuses the first field', async ({ page }) => {
    await page.goto('/optometry-analysis/');
    const deck = page.locator('[data-oa-deck]');
    const field = page.locator('#oa-top-practice-name');

    await deck.getByRole('button', { name: 'Go to slide 5 of 5' }).click();
    await expect(deck.locator('[data-oa-counter]')).toHaveText('5 / 5');
    await expect(deck.locator('[data-oa-slide]').nth(4)).toBeVisible();
    await expect(deck.getByRole('heading', { name: 'Get a plan built for your market' })).toBeVisible();

    await deck.getByRole('button', { name: 'Get my plan' }).click();
    await expect(field).toBeFocused();
    await expect(page.locator('#book')).toBeInViewport();
  });

  test('requires practice name and a valid website', async ({ page }) => {
    await page.goto('/optometry-analysis/');
    const form = page.locator('[data-optometry-analysis-form]').first();

    await form.getByRole('button', { name: 'Get a plan built for your market' }).click();
    await expect(form.locator('[data-error-for="practice_name"]')).toHaveText('Practice name is required.');
    await expect(form.locator('[data-error-for="website"]')).toHaveText('Practice website is required.');

    await form.locator('#oa-top-practice-name').fill('Test Vision');
    await form.locator('#oa-top-website').fill('not-a-url');
    await form.getByRole('button', { name: 'Get a plan built for your market' }).click();
    await expect(form.locator('[data-error-for="website"]')).toContainText('valid website URL');
  });

  test('keeps phone and email optional, and validates them only when filled', async ({ page }) => {
    await page.goto('/optometry-analysis/');
    const form = page.locator('[data-optometry-analysis-form]').first();

    await form.locator('#oa-top-practice-name').fill('Test Vision');
    await form.locator('#oa-top-website').fill('https://example.com');
    await form.locator('#oa-top-phone').fill('123');
    await form.locator('#oa-top-email').fill('not-an-email');
    await form.getByRole('button', { name: 'Get a plan built for your market' }).click();

    await expect(form.locator('[data-error-for="mobilephone"]')).toContainText('10 digits');
    await expect(form.locator('[data-error-for="email"]')).toContainText('valid email');
  });

  test('redirects to discovery booking after a successful intake post', async ({ page }) => {
    const posthog = await stubIntakeAndPosthog(page);
    await page.route('**/api/forms/contact', async (route) => {
      const body = route.request().postDataJSON();
      expect(body.campaign).toBe('optometry-analysis');
      expect(body.context).toBeUndefined();
      const fields = body.fields;
      expect(fields.utm_source).toBe('optometry-analysis');
      expect(fields.utm_medium).toBeUndefined();
      expect(fields.utm_campaign).toBeUndefined();
      expect(fields.utm_content).toBeUndefined();
      expect(fields.practice).toBe('Preview Test Practice');
      expect(fields.email).toBe('preview-test@example.com');
      expect(body.requestKey).toMatch(/^[a-f0-9-]{36}$/);
      await route.fulfill({ json: { status: 'saved', receipt: 'fixture-receipt', requestKey: body.requestKey } });
    });

    await page.goto('/optometry-analysis/');
    const form = page.locator('[data-optometry-analysis-form]').first();
    await form.locator('#oa-top-practice-name').fill('Preview Test Practice');
    await form.locator('#oa-top-website').fill('https://example.com');
    await form.locator('#oa-top-email').fill('preview-test@example.com');

    const requestPromise = page.waitForRequest('**/api/forms/contact');
    await form.getByRole('button', { name: 'Get a plan built for your market' }).click();
    const request = await requestPromise;
    expect(request.headers()['x-forms-token']).toBeUndefined();
    await page.waitForURL(/\/book\/discovery\/$/);
    expect(page.url()).not.toContain('firstName=');
    expect(page.url()).not.toContain('email=');
    expect(posthog.events.map((item) => item.event)).toContain('growth_plan_requested');
    expect(posthog.events.map((item) => item.event)).not.toContain('discovery_call_scheduled');
    expect(posthog.identifies).toEqual([]);
    const growth = posthog.events.find((item) => item.event === 'growth_plan_requested');
    expect(growth?.props).toMatchObject({
      source: 'optometry-analysis',
      utm_source: 'optometry-analysis',
    });
  });

  test('sends approved UTM fields without forwarding the original URL', async ({ page }) => {
    const posthog = await stubIntakeAndPosthog(page);
    await page.route('**/api/forms/contact', async (route) => {
      const body = route.request().postDataJSON();
      expect(body.campaign).toBe('optometry-analysis');
      expect(body.context).toBeUndefined();
      const fields = body.fields;
      expect(fields.utm_source).toBe('linkedin');
      expect(fields.utm_medium).toBe('social');
      expect(fields.utm_campaign).toBe('oa-2026');
      expect(fields.utm_content).toBe('hero-cta');
      expect(fields.practice).toBe('Preview Test Practice');
      expect(fields.email).toBe('preview-test@example.com');
      expect(body.requestKey).toMatch(/^[a-f0-9-]{36}$/);
      await route.fulfill({ json: { status: 'saved', receipt: 'fixture-receipt', requestKey: body.requestKey } });
    });

    const utmUrl =
      '/optometry-analysis/?utm_source=linkedin&utm_medium=social&utm_campaign=oa-2026&utm_content=hero-cta';
    await page.goto(utmUrl);
    const stored = await page.evaluate(() => sessionStorage.getItem('mybcat_oa_utm'));
    expect(JSON.parse(stored || '{}')).toEqual({
      utm_source: 'linkedin',
      utm_medium: 'social',
      utm_campaign: 'oa-2026',
      utm_content: 'hero-cta',
    });

    const form = page.locator('[data-optometry-analysis-form]').first();
    await form.locator('#oa-top-practice-name').fill('Preview Test Practice');
    await form.locator('#oa-top-website').fill('https://example.com');
    await form.locator('#oa-top-email').fill('preview-test@example.com');

    const requestPromise = page.waitForRequest('**/api/forms/contact');
    await form.getByRole('button', { name: 'Get a plan built for your market' }).click();
    const request = await requestPromise;
    expect(request.headers()['x-forms-token']).toBeUndefined();
    await page.waitForURL(/\/book\/discovery\/$/);
    expect(page.url()).not.toContain('firstName=');
    expect(page.url()).not.toContain('email=');
    const growth = posthog.events.find((item) => item.event === 'growth_plan_requested');
    expect(growth).toBeTruthy();
    expect(posthog.events.map((item) => item.event)).not.toContain('discovery_call_scheduled');
    expect(growth?.props).toMatchObject({
      source: 'optometry-analysis',
      utm_source: 'linkedin',
      utm_medium: 'social',
      utm_campaign: 'oa-2026',
      utm_content: 'hero-cta',
    });
  });

  for (const campaign of ['optometry-analysis', 'practice-growth-onboard']) {
    test(campaign + ' waits for a matching receipt and retries the original request after a lost response', async ({ page }) => {
      const analysis = campaign === 'optometry-analysis';
      const posthog = await stubIntakeAndPosthog(page);
      const bodies: string[] = [];
      let bookings = 0;
      await page.route('**/book/discovery/', async route => {
        bookings++;
        expect(new URL(route.request().url()).search).toBe('');
        await route.fulfill({ status: 200, body: '<p>Booking destination</p>', contentType: 'text/html' });
      });
      await page.route('**/api/forms/contact', async route => {
        const req = route.request();
        expect(req.headers()['x-forms-token']).toBeUndefined();
        expect(req.method()).toBe('POST');
        expect(new URL(req.url()).origin).toBe(new URL(page.url()).origin);
        const body = req.postDataJSON();
        expect(body.campaign).toBe(campaign);
        expect(body.requestKey).toMatch(/^[a-f0-9-]{36}$/);
        expect(body.context).toBeUndefined();
        expect(body.fields.practice).toBe('Example Practice');
        expect(body.fields.website).toBe('https://example.org/');
        if (analysis) {
          expect(body.fields.email).toBe('');
          expect(body.fields.utm_source).toBe('optometry-analysis');
        } else {
          expect(body.fields).toMatchObject({
            firstname: 'Fixture', lastname: 'Synthetic', package: 'Grow',
            number_of_locations: '2', city_state: 'Example, NY', message: 'Review our website.',
          });
        }
        bodies.push(req.postData()!);
        expect(bodies.at(-1)).toBe(bodies[0]);
        if (bodies.length === 1) return route.abort();
        if (bodies.length === 2) return route.fulfill({ json: { ok: true } });
        const requestKey = bodies.length === 3 ? 'different' : body.requestKey;
        await route.fulfill({ json: { status: 'saved', requestKey, receipt: 'fixture-receipt' } });
      });
      await page.addInitScript(() => {
        Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('blocked'); } });
      });
      await page.goto(analysis ? '/optometry-analysis/' : '/practice-growth/onboard/?package=Grow');
      const form = page.locator(analysis ? '[data-optometry-analysis-form]' : '#onboard-form');
      await form.locator('[name=practice_name]').fill('Example Practice');
      await form.locator('[name=website]').fill('https://example.org/');
      if (!analysis) {
        await form.locator('[name=city_state]').fill('Example, NY');
        await form.locator('[name=owner_name]').fill('Fixture Synthetic');
        await form.locator('[name=owner_email]').fill('fixture@example.org');
        await form.locator('[name=office_count]').fill('2');
        await form.locator('[name=notes]').fill('Review our website.');
        await expect(form.locator('input[value=Grow]')).toBeChecked();
      }
      for (let i = 1; i <= 4; i++) {
        await form.evaluate(el => {
          (el as HTMLFormElement).requestSubmit();
          (el as HTMLFormElement).requestSubmit();
        });
        if (i < 4) {
          await expect(form.getByRole('status')).toContainText('couldn’t confirm');
          await expect(form.locator('button[type=submit]')).toBeEnabled();
          expect(bodies).toHaveLength(i);
          expect(bookings).toBe(0);
          expect(posthog.events.some(e => e.event === 'contact_form_submitted')).toBe(false);
          await expect(form.locator('[name=practice_name]')).toHaveValue('Example Practice');
        }
      }
      if (analysis) {
        await page.waitForURL(/\/book\/discovery\/$/);
        expect(bookings).toBe(1);
      } else {
        await expect(page.locator('#post-submit-state')).toBeVisible();
        await expect(page.locator('#brief-summary')).toContainText('Review our website.');
        expect(bookings).toBe(0);
      }
      expect(bodies).toHaveLength(4);
      expect(posthog.events.filter(e => e.event === 'contact_form_submitted')).toHaveLength(1);
      expect(posthog.identifies).toEqual([]);
      expect(JSON.stringify(posthog.events)).not.toMatch(/Synthetic|fixture@example|Example Practice|Review our website|fixture-receipt/);
    });
  }

  test('exposes SEO metadata and structured data', async ({ page }) => {
    await page.goto('/optometry-analysis/');

    await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'article');
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/images\/optometry-analysis\/og-optometry-analysis\.jpg$/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^index, follow/);

    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const types = blocks
      .flatMap((block) => {
        const data = JSON.parse(block);
        return data['@graph'] ?? [data];
      })
      .flatMap((node) => [node['@type']].flat());
    expect(types).toEqual(expect.arrayContaining(['WebPage', 'Report', 'BreadcrumbList']));
  });

  test('keeps every slide crawlable with src, alt, and a text version', async ({ page }) => {
    await page.goto('/optometry-analysis/');

    const imgs = page.locator('[data-oa-slide] img');
    await expect(imgs).toHaveCount(4);
    for (const img of await imgs.all()) {
      await expect(img).toHaveAttribute('src', /\/images\/optometry-analysis\/.+\.webp$/);
      await expect(img).toHaveAttribute('alt', /.{20,}/);
      await expect(img).toHaveAttribute('width', '1600');
      await expect(img).toHaveAttribute('height', '901');
    }
    await expect(imgs.nth(0)).toHaveAttribute('loading', 'eager');
    await expect(imgs.nth(1)).toHaveAttribute('loading', 'lazy');

    const transcript = page.locator('.oa-transcript');
    await expect(transcript.locator('li')).toHaveCount(4);
    await expect(transcript).toContainText('Growers sit in older markets with more Medicare and Medicaid patients.');
    await expect(page.locator('.hero-notes .source')).toContainText('n=19 (13 Up / 6 not-Up)');
  });

  test('links to related MyBCAT pages', async ({ page }) => {
    await page.goto('/optometry-analysis/');
    const links = page.locator('.oa-links');

    await expect(links.locator('a[href="/ods-on-finance/"]')).toHaveCount(1);
    await expect(links.locator('a[href="/idoc/"]')).toHaveCount(1);
    await expect(links.locator('a[href="/"]')).toHaveCount(1);
  });

  test('does not name Classic Vision Care or other practices', async ({ page }) => {
    await page.goto('/optometry-analysis/');
    const body = await page.locator('.oa-page').textContent();
    expect(body).not.toMatch(/\bP\d{2}\b/);
    expect(body).not.toMatch(/private-only|self-pay|uninsured/i);
    expect(body).not.toMatch(/Classic Vision Care|\bCVC\b|East Cobb|Kennesaw|Marietta/i);
    expect(body).not.toMatch(/Golden Triangle|Winchester Optical|RLK/i);

    const html = await page.locator('.oa-page').evaluate((el) => el.innerHTML);
    expect(html).not.toMatch(/Classic Vision Care|\bCVC\b|East Cobb|Kennesaw|Marietta/i);

    const slideAlts = await page.locator('[data-oa-slide] img').evaluateAll((imgs) => (
      imgs.map((img) => img.getAttribute('alt') || '').join(' ')
    ));
    expect(slideAlts).not.toMatch(/Classic Vision Care|\bCVC\b|East Cobb|Kennesaw|Marietta/i);
    expect(slideAlts).not.toMatch(/Golden Triangle|Winchester Optical|RLK/i);
    expect(slideAlts).not.toMatch(/\bP\d{2}\b|private-only/i);
  });
});
