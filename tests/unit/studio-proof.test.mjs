import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const built = new URL('../../.vercel/output/static/', import.meta.url);
const read = path => readFileSync(new URL(path, built), 'utf8');
const page = (route = '') => read(route + 'index.html');
const afterBuild = { skip: existsSync(new URL('index.html', built)) ? false : 'run astro build first' };

test('the eight homepage examples balance and use the same topics on pricing and contact', afterBuild, () => {
  const { examples: home, problems } = JSON.parse(page().match(/id="scopeData"[^>]*>(.*?)<\/script>/s)[1]);
  const topics = JSON.parse(page('pricing/').match(/data-price-topics="([^"]+)"/)[1].replace(/&#34;|&quot;/g, '"'));
  assert.deepEqual(topics, Object.fromEntries(Object.entries(home).map(([id, [name]]) => [id, name])));
  assert.deepEqual(problems.map(item => item.id).sort(), Object.keys(home).sort());
  assert.equal(new Set(problems.map(item => item.goal)).size, 8);
  for (const { id, label, specialist, software, factors, href } of problems) {
    assert.ok(page().includes('data-example="' + id + '"'), id);
    assert.ok(page().includes(label), label);
    const workflow = page('contact/').split('id="workflow"')[1].split('</select>')[0];
    assert.ok(workflow.includes('<option value="' + id + '"'), id);
    assert.ok(existsSync(new URL(href.slice(1) + 'index.html', built)), href);
    assert.ok([specialist, software, factors].every(line => line.length > 25), id);
  }
  assert.equal(Object.keys(home).length, 8);
  for (const [task, fields] of Object.entries(home)) {
    const [name, , total, , done, , open] = fields;
    assert.equal(done + open, total, name);
    assert.ok(page().includes('value="' + task + '"'), name);
    assert.equal(fields.length, 14, name);
  }
});

test('the homepage shows who calls patients and who checks a pickup message', afterBuild, () => {
  const home = page().replace(/\s+/g, ' ');
  const hero = home.match(/<h1\b.*?<\/h1>\s*<p\b[^>]*>(.*?)<\/p>/)?.[1];
  assert.match(hero, /AI flags missed calls.*on your team or ours.*calls patients back/);
  const messaging = home.match(/<summary\b[^>]*>Who handles patient messages\?<\/summary>(.*?)<\/details>/)?.[1];
  assert.match(messaging, /AI can flag.*draft.*coordinator checks with the lab.*optician checks the glasses.*pickup/);
});

test('pricing distills the four homepage modes into three direct quotes with no hourly rates', afterBuild, () => {
  assert.match(page(), /How can we help\?/);
  const modes = [...page().matchAll(/<button [^>]*data-mode="([^"]+)"[^>]*>(.*?)<\/button>/gs)];
  assert.deepEqual(modes.map(([, mode, label]) => [mode, label.replace(/<[^>]*>/g, '').trim()]), [
    ['operations', 'Do it for me'],
    ['shared', 'Share the work'],
    ['implementation', 'Automate with AI'],
    ['training', 'Train my team'],
  ]);
  const pricing = page('pricing/').match(/<main\b[^>]*>(.*?)<\/main>/s)[1];
  assert.match(pricing, /Pricing for your practice/);
  assert.match(pricing, /Choose a service for a written quote/);
  assert.doesNotMatch(pricing, /<select\b|data-mode=|scopeData|data-rate=|type="range"|hourly rate/i);
  const links = [...pricing.matchAll(/<a [^>]*href="(\/contact\/[^"]+)"[^>]*>(.*?)<\/a>/gs)];
  assert.deepEqual(links.map(([, href]) => href), [
    '/contact/?interest=operations#form-content',
    '/contact/?interest=implementation#form-content',
    '/contact/?interest=training#form-content',
  ]);
  assert.match(links[0][2], /Remote team.*front desk coverage, a virtual assistant or a scribe.*hours and workload/s);
  assert.match(links[1][2], /Custom AI setup.*AI sorts patient messages.*your staff.*replies.*tasks and tools/s);
  assert.match(links[2][2], /AI training.*check AI drafts.*fewer interruptions.*team size and sessions/s);
  assert.match(page('contact/'), /id="form-content"/);
});

test('the savings example applies 50% to comparable labor only and keeps the full hiring cost separate', afterBuild, () => {
  const pricing = page('pricing/');
  const hiring = pricing.match(/<figure [^>]*aria-label="Remote team savings estimate"[^>]*>.*?<\/figure>/s)?.[0];
  assert.ok(hiring);
  const summary = hiring.split('<details')[0].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
  assert.match(summary, /A remote team could save you \$28,800 a year\./);
  assert.match(summary, /We estimate 50% lower labor costs for the work we cover\./);
  assert.match(summary, /\$4,800 a month in pay and benefits/);
  assert.doesNotMatch(summary, /typical|average|guarantee|\$68,400/i);
  assert.match(hiring, /Leave out backup, supervision and tools\./);
  assert.match(hiring, /Your MyBCAT quote is separate\./);
  assert.match(hiring, /ph-no-capture ph-mask inspectletIgnore/);
  assert.doesNotMatch(hiring, /<input [^>]*\bname=/);
  assert.doesNotMatch(pricing.replace(hiring, ''), /\$\d+/);
  const calculator = page('compare/build-vs-buy/');
  const amount = (html, id) => {
    const input = html.match(/<input [^>]+>/g)?.find(tag => tag.includes('id="' + id + '"'));
    assert.ok(input, id);
    return Number(input.match(/value="(\d+)"/)?.[1]);
  };
  const pay = amount(calculator, 'labor');
  assert.equal(amount(calculator, 'backup'), 900);
  assert.equal(amount(hiring, 'monthly-pay'), pay);
  assert.equal(hiring.match(/<input\b/g)?.length, 1);
  assert.match(hiring, /href="\/compare\/build-vs-buy\/"/);
  assert.doesNotMatch(hiring, /monthly-support|annual-cost/);
  const scripts = [...pricing.matchAll(/<script [^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)];
  assert.ok(scripts.map(([, json]) => JSON.parse(json)).some(item => item.url === 'https://mybcat.com/pricing/'));
  const money = n => '$' + n.toLocaleString('en-US');
  assert.deepEqual(hiring.match(/\$[\d,]+/g), [
    money(pay * 12 / 2), money(pay), money(pay), money(pay * 12 / 2),
  ]);
  const options = pricing.indexOf('id="options"');
  const call = pricing.indexOf('/book/discovery?src=pricing-hero');
  assert.ok(options >= 0 && options < call && call < pricing.indexOf(hiring));
  assert.match(hiring, /pricing-plans/);
});

test('the clinic scenes share the MyBCAT web typography, colors and accessible image priorities', afterBuild, () => {
  const html = page();
  assert.match(html, /inter-latin-700-normal.woff2/);
  assert.doesNotMatch(html, /newsreader|practiceLens|trial-lens/i);
  const photos = html.match(/<img\b[^>]+(?:after-the-last-exam|leaving-on-time)[^>]*>/g);
  assert.equal(photos.length, 2);
  assert.match(photos[0], /fetchpriority="high"/);
  assert.match(photos[1], /loading="lazy"/);
  const css = readFileSync(new URL('../../public/studio/optics.css', import.meta.url), 'utf8');
  for (const color of ['#006064', '#d3af5e', '#27343c', '#f4f6f8']) assert.ok(css.includes(color), color);
  assert.ok(css.includes('prefers-reduced-motion: reduce'));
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

test('featured photos offer small and high-density images without loading them at startup', afterBuild, () => {
  const photos = [...page().matchAll(/<a class="postlink"[^>]*>\s*(<img [^>]+>)/g)];
  assert.equal(photos.length, 3);
  for (const [, image] of photos) {
    assert.match(image, /loading="lazy"/);
    assert.match(image, /fetchpriority="low"/);
    assert.match(image, /sizes="[^"]+vw/);
    const sources = [...image.matchAll(/(\/[^\s",]+) (\d+)w\b/g)];
    assert.ok(sources.some(([, , width]) => Number(width) <= 360));
    assert.ok(sources.some(([, , width]) => Number(width) >= 960));
    for (const [, path] of sources) assert.ok(existsSync(new URL(path.slice(1), built)), path);
  }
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

test('quotes, comparisons and public data explain the same pricing factors', afterBuild, () => {
  const rate = 'Your quote depends on the work, the tools and the team your practice needs.';
  const feed = JSON.parse(read('api/public/truth-layer.json'));
  const prices = feed.claimsEvidenceMap.filter(row => row.evidenceUrls.includes('https://mybcat.com/pricing/'));
  assert.equal(prices.length, 1);
  assert.equal(prices[0].claim, rate);
  assert.match(prices[0].constraint, /setup fees, software and ongoing support/);
  const comparisons = JSON.parse(read('api/public/comparisons.json')).items;
  assert.ok(comparisons.length > 0);
  for (const route of ['faq/', 'optometry-practice-finances/', 'truth-layer/', 'compare/', ...comparisons.map(x => 'compare/' + x.slug + '/')]) {
    const html = page(route);
    assert.ok(html.includes(rate), route);
    assert.doesNotMatch(html, /listed on Enterprise|tiered by scope|outcome-based (pricing|model)|pay for results|Starter plans|weekly (?:cost )?example|\$10 (?:an hour|per hour)|hourly starting (?:rate|price)/i);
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
