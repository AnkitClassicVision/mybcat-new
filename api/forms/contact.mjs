import { requester, windowLimit } from '../../src/utils/intake-limit.mjs';
import { parseCampaign, forwardCampaign, growthSample } from '../../src/utils/campaign-intake.mjs';
import { growthForms } from '../../src/utils/campaigns.mjs';
import { configured, ticket } from '../../src/utils/calendar-confirmation.mjs';
import { parseInquiry, saveInquiry, twentyTransport } from '../../src/utils/contact-intake.mjs';
import { inquiryMailer, mailbox } from '../../src/utils/inquiry-mail.mjs';
import { isInquiryPreview, sampleAddress, withPreviewOrigin } from '../../src/utils/preview-origin.mjs';

// This route has one writer. Never fan out to both the old bridge and the CRM.
export function contactHandler(settings, fetcher = fetch) {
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
    const env = withPreviewOrigin(settings, origin);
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
    const growth = Object.hasOwn(growthForms, input.contact.campaign);
    const planOnly = input.contact.campaign === 'optometry-analysis' && !input.contact.email;
    const sink = input.contact.campaign ? env.CAMPAIGN_SINK : env.CONTACT_SINK;
    if (env.VERCEL_ENV === 'preview' && origin !== env.CONTACT_TEST_ORIGIN) return fail(503);
    if (env.VERCEL_ENV === 'production' && origin === env.CONTACT_TEST_ORIGIN) return fail(503);
    if (isInquiryPreview(env) || (growth && env.VERCEL_ENV === 'preview')) {
      if (!planOnly && !sampleAddress.test(input.contact.email)) return fail(400);
      if (growth && !growthSample(input.contact)) return fail(400);
      const { firstname, lastname, mobilephone, practice, website, message, company, promo_code } = input.contact;
      if (!growth && env.TWENTY_QA_REST_KEY?.startsWith('pr182.') &&
          (firstname !== 'Fixture' || lastname !== 'Synthetic' || mobilephone !== '2025550101' ||
           practice || website || (message && message !== promo_code) || (company && company !== 'Example Practice')))
        return fail(400);
      // A valid sample with no destination is never a receipt, even on the protected PR.
      if (!sink)
        return res.status(503).json({ status: 'unconfirmed', reason: 'preview_offline' });
    }
    const delay = inquiries(
      input.contact.email || 'analysis:' + requester(req, env),
      JSON.stringify([input.requestKey, input.contact, input.interest, input.workflow]),
    );
    if (delay) return slowDown(delay);
    try {
      let result;
      let issued = Date.now();
      if (sink === 'twenty') {
        if (growth && (!env.TWENTY_FOLLOWUP_ASSIGNEE_ID || !env.MAIL_SINK)) return fail(503);
        if (env.VERCEL_ENV === 'production' && env.TWENTY_REST_URL) {
          if (!planOnly && !mailbox(input.contact.email)) return fail(400);
          // Both direct mail and the website workflow need an assigned task.
          // A saved note alone has no receiver in the sales workspace.
          if (!env.MAIL_SINK || !env.TWENTY_FOLLOWUP_ASSIGNEE_ID) return fail(503);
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
      } else if (!growth && input.contact.campaign && sink === 'bridge') {
        result = await forwardCampaign(input, env, fetcher);
      } else return fail(503);
      if (!planOnly && configured(env) && input.source.first_touch && issued <= Date.now() && Date.now() - issued < 900000)
        result.ticket = ticket(input.contact.email, env.CONTACT_ID_SECRET, issued);
      return res.status(200).json(result);
    } catch {
      return fail(503);
    }
  };
}
export default contactHandler(process.env);
