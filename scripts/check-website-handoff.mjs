// Run after astro build. Static verification cannot prove account-side receipt.
import { existsSync, readFileSync as read, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { strict as assert } from 'node:assert';
import { BOOKING_PLACEMENTS } from '../src/utils/booking.mjs';
import { analyticsSettings, isLeadPage } from '../src/utils/analytics-settings.mjs';
const tracking = analyticsSettings(process.env);
const placements = new Set();
let transcripts = 0;
const output = '.vercel/output/static';
const pages = new Set();
const sitemap = read(join(output, 'sitemap-0.xml'), 'utf8');
const expectedExclusions = ['/optometry-practice-transitions/', '/r/', '/resources/podcast/share/'];
let tagged = 0;
function walk(sub = '') {
  for (const child of readdirSync(join(output, sub), { withFileTypes: true })) {
    if (child.isDirectory()) {
      walk(join(sub, child.name));
      continue;
    }
    if (child.name !== 'index.html') continue;
    const path = '/' + (sub ? sub + '/' : '');
    const html = read(join(output, sub, child.name), 'utf8');
    pages.add(path);
    assert.ok(!html.includes('/site-plan/') && !html.includes('failTest'), 'Private review on ' + path);
    if (path === '/') {
      // Astro fingerprints the two responsive photos. Check rendered images, not social metadata.
      const images = html.match(/<img\b[^>]*>/g) || [];
      for (const asset of ['after-the-last-exam', 'leaving-on-time']) {
        const tag = images.find(item => item.includes('/' + asset + '.'));
        assert.ok(tag, 'Missing home image ' + asset);
        const src = tag.match(/\ssrc="([^"]+)"/)?.[1];
        assert.ok(src?.endsWith('.webp') && existsSync(join(output, src)), 'Missing source ' + asset);
        const variants = tag.match(/\ssrcset="([^"]+)"/)?.[1].split(',') || [];
        assert.ok(variants.length >= 3 && tag.includes(' sizes='), 'Responsive sizes for ' + asset);
        for (const variant of variants) {
          assert.ok(existsSync(join(output, variant.trim().split(' ')[0])), 'Missing variant ' + asset);
        }
      }
    }
    if (html.includes('id="transcript"') && html.includes('class="ob-text"')) transcripts++;
    for (const [, href] of html.matchAll(/<a\b[^>]*?href="([^"]*book\/discovery[^"]*)"/g)) {
      const url = new URL(href.replaceAll('&amp;', '&'), 'https://mybcat.com');
      const src = url.searchParams.get('src');
      assert.ok(BOOKING_PLACEMENTS.includes(src), 'Missing or unknown booking src on ' + path + ' ' + href);
      placements.add(src);
    }
    const excluded = expectedExclusions.some((prefix) => path.startsWith(prefix));
    const count = (needle) => html.split(needle).length - 1;
    if (process.env.VERCEL_ENV === 'preview') {
      for (const value of ['GTM-MFK3VKPN', 'G-J779GKEPNJ', process.env.PUBLIC_POSTHOG_PROJECT_TOKEN]) {
        if (value) assert.ok(!html.includes(value), 'Business destination in preview ' + path);
      }
    }
    if (tracking.container) {
      assert.equal(count(tracking.container), excluded ? 0 : 2, 'GTM loader + noscript ' + path);
      assert.equal(count(tracking.measurement), excluded ? 0 : 1, 'Lead measurement ' + path);
    } else {
      assert.equal(count('googletagmanager.com/ns.html'), 0, 'Unexpected fallback tag ' + path);
      if (!excluded) assert.ok(html.includes('const GTM_ID = "";'), 'Preview must stay offline ' + path);
    }
    assert.equal(count('name="mybcat-attribution"'), excluded ? 0 : 1, 'attribution ' + path);
    assert.equal(count('posthog.init'), excluded ? 0 : 1, 'PostHog ' + path);
    if (!excluded) tagged++;
    if (isLeadPage(path)) {
      assert.ok(html.includes('const protectLead = true;'), 'Missing lead protection ' + path);
      assert.ok(html.includes('const leadPage = true;'), 'Form autocapture enabled ' + path);
      assert.ok(
        html.includes('const contact = ' + (path === '/contact/') + ';'),
        'Contact page-view guard ' + path,
      );
    }
    if (
      path === '/contact/' ||
      path === '/resources/podcast/' ||
      /^\/resources\/podcast\/(episode-\d+|trailer)\/$/.test(path)
    ) {
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, 'single visible heading ' + path);
    }
    if (path.startsWith('/resources/podcast/share/'))
      assert.ok(!sitemap.includes('mybcat.com' + path + '</loc>'));
    if (/^\/resources\/podcast\/(episode-\d+|trailer)\/$/.test(path)) {
      assert.ok(sitemap.includes('mybcat.com' + path + '</loc>'), path);
      assert.ok(html.includes('rel="canonical" href="https://mybcat.com' + path + '"'), path);
      assert.ok(html.includes('"@type":"PodcastEpisode"') && html.includes('preload="none"'), path);
    }
    if (path === '/contact/') {
      assert.ok(html.includes('/api/forms/contact') && !html.includes('estate-form-bridge.'));
      assert.ok(html.includes('mybcat_contact_form_submitted') && html.includes('mybcat_booking_confirmed'));
    }
  }
}
walk();
const rules = JSON.parse(read('vercel.json', 'utf8'));
for (const path of ['/book/discovery', '/book/discovery/', '/forms/intake', '/mcp', '/mcp/']) {
  assert.ok(
    rules.rewrites.some((r) => r.source === path),
    path,
  );
}
for (const r of rules.redirects) {
  if (!r.has && pages.has(r.source) && !r.source.startsWith('/blog/archive/'))
    throw Error('Page masked by redirect ' + r.source);
}
assert.ok(!pages.has('/site-plan/'));
if (process.argv[2]) {
  const old = read(process.argv[2], 'utf8');
  const urls = Array.from(old.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => new URL(m[1]).pathname);
  assert.ok(urls.length > 0);
  for (const path of urls) assert.ok(pages.has(path), 'Missing baseline ' + path);
  console.log(urls.length + ' baseline routes preserved');
}
assert.ok(transcripts >= 28, 'Missing reviewed podcast transcripts');
for (const src of [
  'home-hero',
  'home-cta',
  'blog-body',
  'idoc-qr',
  'idoc-booth',
  'idoc-followup',
  'idoc-direct',
  'idoc-calendar',
  'odof-direct',
  'odof-calendar',
  'growth-hero',
  'growth-social',
  'growth-convert',
  'growth-grow',
  'growth-close',
  'onboard-hero',
  'onboard-summary',
]) {
  assert.ok(placements.has(src), 'Missing booking placement ' + src);
}
console.log({
  transcripts,
  bookingPlacements: placements.size,
  pages: pages.size,
  tagged,
  excluded: pages.size - tagged,
  redirects: rules.redirects.length,
  rewrites: rules.rewrites.length,
});
