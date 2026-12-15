import { createHmac, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { parseCampaign, forwardCampaign } from '../../src/utils/campaign-intake.mjs';
import { configured, ticket } from '../../src/utils/calendar-confirmation.mjs';
import { parseInquiry, saveInquiry, twentyTransport } from '../../src/utils/contact-intake.mjs';
import { inquiryMailer, mailbox } from '../../src/utils/inquiry-mail.mjs';
import { withPreviewOrigin } from '../../src/utils/preview-origin.mjs';

// Per-instance backstop. No raw addresses in logs or memory keys. Apply
// edge limits as well to cover cold starts and multiple function instances.
function windowLimit(maximum, duration) {
  const key = randomBytes(32);
  const buckets = new Map();
  const hash = (value) => createHmac('sha256', key).update(value).digest('hex');
  return (value, attempt, now = Date.now()) => {
    // Windows have fixed lifetimes, so insertion order is expiry order.
    for (const [id, row] of buckets) {
      if (row.expires > now) break;
      buckets.delete(id);
    }
    const id = hash(value);
    let bucket = buckets.get(id);
    if (!bucket) {
      if (buckets.size >= 4096)
        return Math.max(1, Math.ceil((buckets.values().next().value.expires - now) / 1000));
      bucket = { expires: now + duration, count: 0, attempts: new Set() };
      buckets.set(id, bucket);
    }
    const signature = attempt && hash(attempt);
    if (signature && bucket.attempts.has(signature)) return 0;
    if (bucket.count >= maximum) return Math.max(1, Math.ceil((bucket.expires - now) / 1000));
    if (signature) bucket.attempts.add(signature);
    bucket.count++;
    return 0;
  };
}

function requester(req, env) {
  // Only trust Vercel's own header inside a Vercel function.
  const value = env.VERCEL === '1' ? req.headers['x-vercel-forwarded-for'] : req.socket?.remoteAddress;
  return typeof value === 'string' && isIP(value) ? value : 'unknown';
}

// This route has one writer. Never fan out to both the old bridge and the CRM.
export function contactHandler(settings, fetcher = fetch) {
  const env = withPreviewOrigin(settings);
  const requests = windowLimit(30, 60000);
  const inquiries = windowLimit(4, 15 * 60000);
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const fail = (code) => res.status(code).json({ status: code === 400 ? 'invalid' : 'unconfirmed' });
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return fail(405);
    }
    const slowDown = (seconds) => {
      res.setHeader('Retry-After', String(seconds));
      return fail(429);
    };
    const origin = req.headers.origin;
    if (
      !['https://mybcat.com', 'https://www.mybcat.com', env.CONTACT_TEST_ORIGIN]
        .filter(Boolean)
        .includes(origin) ||
      origin !== 'https://' + req.headers.host ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
    )
      return fail(403);
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return fail(415);
    const wait = requests(requester(req, env));
    if (wait) return slowDown(wait);
    if (Number(req.headers['content-length']) > 16384) return fail(413);
    let input;
    try {
      const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
      if (Buffer.byteLength(raw) > 16384) return fail(413);
      const submission = JSON.parse(raw);
      if (submission.fields?.fax) return fail(400);
      input = Object.hasOwn(submission, 'campaign') ? parseCampaign(submission) : parseInquiry(submission);
    } catch {
      return fail(400);
    }
    if (!input) return fail(400);
    const sink = input.contact.campaign ? env.CAMPAIGN_SINK : env.CONTACT_SINK;
    if (env.VERCEL_ENV === 'preview' && origin !== env.CONTACT_TEST_ORIGIN) return fail(503);
    if (env.VERCEL_ENV === 'production' && origin === env.CONTACT_TEST_ORIGIN) return fail(503);
    const delay = inquiries(
      input.contact.email,
      JSON.stringify([input.requestKey, input.contact, input.interest, input.workflow]),
    );
    if (delay) return slowDown(delay);
    try {
      let result;
      let issued = Date.now();
      if (sink === 'twenty') {
        if (env.VERCEL_ENV === 'production' && env.TWENTY_REST_URL) {
          if (!mailbox(input.contact.email)) return fail(400);
          if (!env.MAIL_SINK) return fail(503);
        }
        const notify = inquiryMailer(env, input.contact, fetcher, AbortSignal.timeout(10500));
        result = await saveInquiry(
          input,
          env.CONTACT_ID_SECRET,
          twentyTransport(env, AbortSignal.timeout(8500), fetcher),
          env.TWENTY_FOLLOWUP_ASSIGNEE_ID,
          {
            notify,
            linked(created) {
              if (created) issued = Date.parse(created);
            },
          },
        );
      } else if (input.contact.campaign && sink === 'bridge') {
        result = await forwardCampaign(input, env, fetcher);
      } else return fail(503);
      if (configured(env) && input.source.first_touch && issued <= Date.now() && Date.now() - issued < 900000)
        result.ticket = ticket(input.contact.email, env.CONTACT_ID_SECRET, issued);
      return res.status(200).json(result);
    } catch {
      return fail(503);
    }
  };
}
export default contactHandler(process.env);
