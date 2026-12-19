// Load the site's actual PostHog snippet with a disposable, offline receiver.
// Playwright blocks every other off-origin request in staging.mjs.
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';

const host = 'https://telemetry.example.test';
const headers = {
  'access-control-allow-origin': 'https://preview.example.org',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-allow-credentials': 'true',
};
export async function previewHtml(file) {
  const html = await readFile(file, 'utf8');
  const replaced = html
    .replace(/const apiKey = .*?;/, 'const apiKey = "phc_local_synthetic";')
    .replace(/const apiHost = .*?;/, 'const apiHost = "' + host + '";');
  assert.ok(replaced.includes(host));
  return replaced;
}

export async function localTelemetry(route, received) {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== host) return route.abort();
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  if (url.pathname === '/static/array.js')
    return route.fulfill({
      path: 'node_modules/posthog-js/dist/array.js',
      headers,
    });
  if (url.pathname === '/i/v0/e/' || url.pathname === '/e/') {
    let bytes = request.postDataBuffer();
    if (bytes?.[0] === 31 && bytes[1] === 139) bytes = gunzipSync(bytes);
    const raw = bytes.toString();
    const events = JSON.parse(
      raw.startsWith('data=') ? Buffer.from(new URLSearchParams(raw).get('data'), 'base64').toString() : raw,
    );
    received.push(...(Array.isArray(events) ? events : events.batch || [events]));
    return route.fulfill({ json: { status: 1 }, headers });
  }
  return route.fulfill({ json: {}, headers });
}
