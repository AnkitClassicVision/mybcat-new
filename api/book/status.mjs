import { configured, verify, confirmed } from '../../src/utils/calendar-confirmation.mjs';
import { withPreviewOrigin } from '../../src/utils/preview-origin.mjs';

export function statusHandler(settings, fetcher = fetch) {
  const env = withPreviewOrigin(settings);
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const no = (code) => res.status(code).json({ confirmed: false });
    const origin = req.headers.origin;
    if (
      req.method !== 'POST' ||
      !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '') ||
      !['https://mybcat.com', 'https://www.mybcat.com', env.CONTACT_TEST_ORIGIN]
        .filter(Boolean)
        .includes(origin) ||
      origin !== 'https://' + req.headers.host ||
      !configured(env) ||
      (env.CONTACT_SINK !== 'twenty' && !['bridge', 'twenty'].includes(env.CAMPAIGN_SINK)) ||
      (env.VERCEL_ENV === 'preview' && origin !== env.CONTACT_TEST_ORIGIN)
    )
      return no(403);
    try {
      const auth = verify(req.body?.ticket, env.CONTACT_ID_SECRET);
      if (!auth) return no(403);
      const receipt = await confirmed(auth, env, fetcher);
      if (!receipt) return no(200);
      return res.status(200).json({ confirmed: true, receipt });
    } catch {
      return no(503);
    }
  };
}
export default statusHandler(process.env);
