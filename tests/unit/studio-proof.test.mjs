import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const built = new URL('../../.vercel/output/static/', import.meta.url);
const read = path => readFileSync(new URL(path, built), 'utf8');
const page = (route = '') => read(route + 'index.html');
const afterBuild = { skip: existsSync(new URL('index.html', built)) ? false : 'run astro build first' };

test('the eight practice examples balance and match both pages', afterBuild, () => {
  const examples = route => JSON.parse(page(route).match(/id="scopeData"[^>]*>(.*?)<\/script>/s)[1]);
  const home = examples('');
  assert.deepEqual(examples('pricing/'), home);
  assert.equal(Object.keys(home).length, 8);
  for (const [task, fields] of Object.entries(home)) {
    const [name, , total, , done, , open] = fields;
    assert.equal(done + open, total, name);
    assert.ok(page().includes('data-example="' + task + '"'), name);
    assert.equal(fields.length, 14, name);
  }
});

test('the public rate applies to phone help and the default example multiplies hours by that rate', afterBuild, () => {
  const pricing = page('pricing/');
  const price = Number(pricing.match(/data-rate="(\d+)"/)[1]);
  const hours = Number(pricing.match(/id="weekHours"[^>]*>(\d+)/)[1]);
  const cost = Number(pricing.match(/id="weekCost"[^>]*>\$(\d+)/)[1]);
  assert.equal(price, 10);
  assert.equal(hours, 20);
  assert.equal(cost, price * hours);
  assert.match(pricing, /Phone help from\s*<em[^>]*>\$10 an hour/);
  assert.match(pricing, /minimum hours and setup fees/i);
  assert.match(page('optometry-practice-finances/'), /Phone coverage starts at \$10 an hour/);
  for (const id of ['operations', 'training']) {
    const row = pricing.split('<details id="' + id + '"')[1].split('</details>')[0];
    assert.doesNotMatch(row, /\$\d/);
  }
});

test('the named interview uses the captioned quote and does not inherit other practices’ metrics', afterBuild, () => {
  const captions = read('media/dittman.en.vtt')
    .replace(/^\d{2}:\d{2}.*$/gm, '')
    .replace(/\s+/g, ' ');
  const story = 'case-studies/dittman-eye-care/';
  for (const route of ['', 'case-studies/', story, 'industries/optometry/', 'solutions/optometry-virtual-assistant/']) {
    const interview = page(route).match(/<section id="interview"[^>]*>(.*?)<\/section>/s)?.[1];
    assert.ok(interview, route);
    const quote = interview.match(/<blockquote[^>]*>“([^”]+)”<\/blockquote>/)[1];
    assert.ok(captions.includes(quote.replace(/\.$/, '')), route);
    assert.match(interview, /kind="captions" src="\/media\/dittman.en.vtt"/);
    assert.match(interview, /Dr\. Michael Dittman/);
  }
  const html = page(story);
  assert.match(html, /Pennsylvania/);
  assert.doesNotMatch(html, /Ohio|(?:5|five) locations|4\.9\/5|40\+ hrs|from 71%|100% answer/i);
  assert.doesNotMatch(html, /class="metric-card"/);
});

test('reported fill percentages match both sets of appointment counts', afterBuild, () => {
  const html = page('case-studies/');
  const rows = [...html.matchAll(/<td>([\d,]+)<\/td>\s*<td>([\d,]+)<\/td>\s*<td>([\d.]+)%<\/td>/g)];
  assert.deepEqual(rows.map(row => row.slice(1, 3)), [['6,252', '7,034'], ['6,550', '7,199']]);
  for (const [, filled, offered, rate] of rows) {
    assert.equal((100 * Number(filled.replace(',', '')) / Number(offered.replace(',', ''))).toFixed(1), rate);
  }
  assert.match(html, /Both periods were with MyBCAT/);
});

test('the featured dates and reading times agree with the linked articles', afterBuild, () => {
  const cards = [...page().matchAll(/<a class="postlink" href="\/([^"]+)">([\s\S]+?)<\/a>/g)];
  assert.equal(cards.length, 3);
  for (const [, route, card] of cards) {
    const post = page(route);
    const date = card.match(/datetime="([^"]+)"/)[1];
    assert.ok(post.includes('datetime="' + date + 'T'), route);
    assert.equal(card.match(/\d+ min read/)[0], post.match(/post-reading-time"[^>]*>(\d+ min read)/)[1], route);
  }
});

test('quotes, comparisons and public data agree on the scope of the phone rate', afterBuild, () => {
  const amount = page('pricing/').match(/data-rate="(\d+)"/)[1];
  const rate = 'Phone coverage starts at $' + amount + ' an hour.';
  const feed = JSON.parse(read('api/public/truth-layer.json'));
  const prices = feed.claimsEvidenceMap.filter(row => row.evidenceUrls.includes('https://mybcat.com/pricing/'));
  assert.equal(prices.length, 1);
  assert.equal(prices[0].claim, rate);
  assert.match(prices[0].constraint, /minimum hours and setup fees/);
  const comparisons = JSON.parse(read('api/public/comparisons.json')).items;
  assert.ok(comparisons.length > 0);
  for (const route of ['faq/', 'truth-layer/', 'compare/', ...comparisons.map(x => 'compare/' + x.slug + '/')]) {
    const html = page(route);
    assert.ok(html.includes(rate), route);
    assert.doesNotMatch(html, /listed on Enterprise|tiered by scope|outcome-based pricing|pay for results|Starter plans/i);
  }
  assert.ok(read('llms.txt').includes(rate));
  assert.doesNotMatch(page('enterprise/'), /no setup fees|Live in 5-7 Days|100% HIPAA|95%\+ calls/i);
  for (const route of ['idoc/', 'ods-on-finance/']) {
    const html = page(route);
    assert.match(html, /\$250/);
    assert.doesNotMatch(html, /less than \$10/i);
    assert.match(html, /class="table-wrap" tabindex="0"/);
  }
});

test('the two service pages keep their booking placements and require separate quotes', afterBuild, () => {
  const services = JSON.parse(read('api/public/solutions.json')).items;
  for (const slug of ['virtual-medical-scribe', 'integrations']) {
    const html = page('solutions/' + slug + '/');
    for (const position of ['hero', 'cta']) {
      assert.ok(html.includes('/book/discovery?src=' + slug + '-' + position), slug + ' ' + position);
    }
    assert.ok(html.includes('id="how-it-works"'));
    assert.match(html, /Get a written quote/);
    const service = services.find(x => x.slug === slug);
    assert.ok(service);
    assert.doesNotMatch(html + JSON.stringify(service), /Enterprise tier|50\+ EHR|100% Integration|98% Provider|\$10\/hr/i);
  }
  const security = page('hipaa-compliance/');
  for (const id of ['access-control', 'audit-logs', 'mfa', 'device-policies', 'incident-response']) {
    assert.ok(security.includes('id="' + id + '"'));
  }
  assert.match(security, /www\.hhs\.gov\/hipaa\/for-professionals\/privacy\/guidance\/business-associates/);
});
