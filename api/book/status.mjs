import { configured, verify, confirmed } from '../../src/utils/calendar-confirmation.mjs';
import { requester, windowLimit } from '../../src/utils/intake-limit.mjs';
import { withPreviewOrigin } from '../../src/utils/preview-origin.mjs';

export function statusHandler(settings, fetcher = fetch) {
  const requests = windowLimit(90, 60000);
  const polls = windowLimit(6, 60000);
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const no = (code) => res.status(code).json({ confirmed: false });
    const origin = req.headers.origin;
    const env = withPreviewOrigin(settings, origin);
    if (
      req.method !== 'POST' ||
      !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '') ||
      !['https://mybcat.com', 'https://www.mybcat.com', env.CONTACT_TEST_ORIGIN]
        .filter(Boolean)
        .includes(origin) ||
      origin !== 'https://' + req.headers.host ||
      (env.VERCEL_ENV === 'production' && origin === env.CONTACT_TEST_ORIGIN) ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
      !configured(env) ||
      (env.CONTACT_SINK !== 'twenty' && !['bridge', 'twenty'].includes(env.CAMPAIGN_SINK)) ||
      (env.VERCEL_ENV === 'preview' && origin !== env.CONTACT_TEST_ORIGIN)
    )
      return no(403);
    try {
      if (
        Number(req.headers['content-length']) > 1024 ||
        Buffer.byteLength(JSON.stringify(req.body || {})) > 1024
      )
        return no(413);
      const auth = verify(req.body?.ticket, env.CONTACT_ID_SECRET);
      if (!auth) return no(403);
      const wait = requests(requester(req, env)) || polls(req.body.ticket);
      if (wait) {
        res.setHeader('Retry-After', String(wait));
        return no(429);
      }
      const receipt = await confirmed(auth, env, fetcher, req.headers['x-vercel-oidc-token']);
      if (!receipt) return no(200);
      return res.status(200).json({ confirmed: true, receipt });
    } catch {
      return no(503);
    }
  };
}
export default statusHandler(process.env);
