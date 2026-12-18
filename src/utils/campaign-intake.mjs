import { URL } from 'node:url';
import { campaigns, growthForms } from './campaigns.mjs';
import { cleanToken } from './attribution.mjs';
import { parseInquiry } from './contact-intake.mjs';

const metrics = [
  'monthly_call_volume',
  'missed_call_rate',
  'avg_appointment_value',
  'conversion_rate',
  'monthly_lost_revenue',
  'annual_lost_revenue',
  'monthly_recovery',
  'annual_recovery',
  'monthly_conversion_gain',
  'missed_calls_per_month',
  'lost_patients_per_month',
];

function parseGrowth({ campaign, fields, requestKey, fax, source }) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return null;
  const analysis = campaign === 'optometry-analysis';
  const { practice, website, email, mobilephone, firstname, lastname, number_of_locations, city_state, message } = fields;
  const input = parseInquiry({
    requestKey, fax, source,
    fields: analysis ? { practice, website, email, mobilephone }
      : { practice, website, firstname, lastname, email, number_of_locations, city_state, message },
  }, campaign);
  if (!input?.contact.practice) return null;
  const contact = input.contact;
  if (analysis && !contact.website) return null;
  if (contact.website) {
    try {
      const site = new URL(/^https?:\/\//i.test(contact.website) ? contact.website : 'https://' + contact.website);
      if (!site.hostname.includes('.') || site.username || site.password || site.href.length > 300) return null;
      contact.website = site.href;
    } catch {
      return null;
    }
  }
  if (analysis) {
    contact.message = 'Growth plan request: wants a growth plan for their local market (optometry analysis page)';
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) {
      const value = cleanToken(fields[key]);
      if (value) contact[key] = value;
    }
  } else {
    if (!contact.city_state || !/^[1-9]\d?$/.test(contact.number_of_locations) ||
        !['Social', 'Convert', 'Grow'].includes(fields.package)) return null;
    contact.package = fields.package;
  }
  contact.campaign = campaign;
  contact.source = growthForms[campaign].source;
  contact.page = growthForms[campaign].path;
  contact.utm_source ||= contact.source;
  contact.requested_meeting = 'Discovery';
  return input;
}

// Only public, reserved examples may be sent to a connected test receiver.
export function growthSample(contact) {
  if (contact.practice !== 'Example Practice' || contact.website !== 'https://example.org/') return false;
  if (contact.campaign === 'optometry-analysis')
    return (!contact.mobilephone || contact.mobilephone === '2025550101') &&
      !contact.utm_content && !contact.utm_campaign &&
      ((contact.utm_source === 'optometry-analysis' && !contact.utm_medium) ||
       (contact.utm_source === 'partner' && contact.utm_medium === 'email'));
  return contact.firstname === 'Fixture' && contact.lastname === 'Synthetic' &&
    contact.city_state === 'Example, NY' && !contact.message;
}

export function parseCampaign(raw) {
  if (typeof raw.campaign !== 'string') return null;
  if (Object.hasOwn(growthForms, raw.campaign)) return parseGrowth(raw);
  if (!Object.hasOwn(campaigns, raw.campaign)) return null;
  const route = campaigns[raw.campaign];
  const fields = raw.fields;
  if (!fields || typeof fields !== 'object') return null;
  const { firstname, lastname, email, mobilephone, website, message, number_of_locations } = fields;
  const input = parseInquiry({
    requestKey: raw.requestKey,
    fax: raw.fax,
    source: raw.source,
    fields: {
      firstname,
      lastname,
      email,
      mobilephone,
      ...(route.promo && { website, message, number_of_locations }),
      ...(raw.campaign === 'roi-calculator' && { practice: fields.company, number_of_locations }),
    },
  });
  if (!input?.contact.lastname || !input.contact.mobilephone) return null;
  const contact = input.contact;
  if (route.promo) {
    contact.promo_code = route.promo;
    contact.requested_meeting = 'Discovery';
    const utm = fields.utm_source;
    contact.utm_source =
      route.source === 'idoc' && typeof utm === 'string' && /^[a-z0-9_-]{1,64}$/i.test(utm)
        ? utm
        : route.source;
  } else if (route.variant) {
    contact.requested_meeting = 'IDOC kit';
    contact.variant = route.variant;
  } else {
    if (
      !contact.practice ||
      !['general', 'optometry', 'dental', 'veterinary', 'medspa', 'dermatology', 'urgent-care'].includes(
        fields.roi_calc_industry,
      )
    )
      return null;
    contact.company = contact.practice;
    delete contact.practice;
    contact.roi_calc_industry = fields.roi_calc_industry;
    for (const metric of metrics) {
      const key = 'roi_calc_' + metric;
      if (typeof fields[key] !== 'string' || !/^\d{1,10}$/.test(fields[key])) return null;
      contact[key] = fields[key];
    }
  }
  contact.campaign = raw.campaign;
  contact.source = route.source;
  contact.page = route.path;
  return input;
}

// Enable only for a bridge which durably deduplicates requestKey and returns a receipt.
export async function forwardCampaign(input, env, fetcher) {
  const { requestKey, contact, source } = input;
  const url = new URL(env.CAMPAIGN_BRIDGE_URL);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !env.CAMPAIGN_BRIDGE_TOKEN ||
    (env.VERCEL_ENV === 'preview' && url.hostname === 'estate-form-bridge.mybcat-estate.workers.dev')
  )
    throw Error('configuration');
  const response = await fetcher(url, {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal: globalThis.AbortSignal.timeout(8500),
    headers: {
      'Content-Type': 'application/json',
      'X-Forms-Token': env.CAMPAIGN_BRIDGE_TOKEN,
      'Idempotency-Key': requestKey,
    },
    body: JSON.stringify({
      requestKey,
      fields: Object.entries(contact).map(([name, value]) => ({ name, value })),
      context: {
        source: contact.source,
        pageName: contact.campaign,
        pageUri: new URL(contact.page, env.CONTACT_TEST_ORIGIN || 'https://mybcat.com').href,
        ...source,
      },
    }),
  });
  if (!response.ok) throw Error('receiver');
  const body = await response.json();
  if (
    body?.status !== 'saved' ||
    body.requestKey !== requestKey ||
    typeof body.receipt !== 'string' ||
    !body.receipt.trim() ||
    body.errors?.length ||
    body.error
  )
    throw Error('unconfirmed');
  return { status: 'saved', requestKey, receipt: body.receipt };
}
