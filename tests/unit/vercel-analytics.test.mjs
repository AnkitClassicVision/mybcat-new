import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const component = readFileSync(new URL('../../src/components/GoogleTagManager.astro', import.meta.url), 'utf8');
const script = component.match(/<script is:inline define:vars=[^>]+>([\s\S]*?)<\/script>/)[1];
const base = 'https://mybcat.com/contact/';

// Exercise the shared inline script without a network or browser credentials.
function visit({ href = base, referrer = '', path = '/contact/', navigator = {} } = {}) {
  const inserted = [];
  const window = { addEventListener() {} };
  const document = {
    referrer,
    addEventListener() {},
    createElement: () => ({}),
    head: { appendChild: (node) => inserted.push(node) },
  };
  const location = new URL(href);
  runInNewContext(script, { URL, window, navigator, document, location, insightsPath: path });
  return { inserted, window, location };
}

test('Vercel counts a normal visit by path and rechecks privacy after navigation', () => {
  const { inserted, window, location } = visit({ href: base + '?utm_source=partner#work' });
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].src, '/_vercel/insights/script.js');
  assert.equal(inserted[0].referrerPolicy, 'no-referrer');
  const [[hook, filter]] = window.vaq;
  assert.equal(hook, 'beforeSend');
  const view = { type: 'pageview', url: location.href };
  assert.equal(filter(view).url, base);
  assert.equal(filter(view).type, 'pageview');
  location.search = '?email=fixture%40example.org';
  assert.equal(filter(view), null);
  location.href = 'https://mybcat.com/another-page/';
  assert.equal(filter(view), null);
});

test('no Vercel script on a preview, a private URL, a sensitive referrer or opt-out', () => {
  for (const input of [
    { path: '' },
    { href: 'https://preview.example.org/contact/' },
    { href: base + '?email=fixture%40example.org' },
    { href: base + '?utm_source=fixture%40example.org' },
    { href: base + '#fixture%40example.org' },
    { href: base + '?unrecognized=value' },
    { referrer: base + '?email=fixture%40example.org' },
    { navigator: { globalPrivacyControl: true } },
    { navigator: { doNotTrack: '1' } },
  ]) {
    const { inserted, window } = visit(input);
    assert.equal(inserted.length, 0);
    assert.equal(window.va, undefined);
  }
});

test('the built site has no second automatic loader and excludes untracked pages', (t) => {
  const out = new URL('../../.vercel/output/static/', import.meta.url);
  if (!existsSync(new URL('contact/index.html', out))) return t.skip('run astro build first');
  const html = (path) => readFileSync(new URL(path + '/index.html', out), 'utf8');
  const contact = html('contact');
  // BaseLayout also mentions this URL in a guard that prevents script injection.
  const loaders = (page) => page.match(/\bsrc\s*=\s*['"]\/_vercel\/insights\/script\.js['"]/g) || [];
  assert.equal(loaders(contact).length, 1);
  const expected = process.env.VERCEL_ENV === 'production' ? '/contact/' : '';
  assert.ok(contact.includes('const insightsPath = ' + JSON.stringify(expected) + ';'));
  assert.equal(loaders(html('optometry-practice-transitions')).length, 0);
});
