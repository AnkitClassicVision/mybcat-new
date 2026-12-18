import { inquiryPages } from './campaigns.mjs';

const liveContainer = 'GTM-MFK3VKPN';
const liveMeasurement = 'G-J779GKEPNJ';

export function isLeadPage(pathname) {
  const path = pathname.replace(/\/?$/, '/');
  return path === '/contact/' || Object.values(inquiryPages).some((route) => route.path === path);
}

// Build-time selection for Astro and runtime selection for the booking redirect.
// A preview must never fall back to an inherited business destination.
export function analyticsSettings(env) {
  const preview = env.VERCEL_ENV === 'preview';
  if (!preview) {
    return {
      container: liveContainer,
      measurement: liveMeasurement,
      token: env.PUBLIC_POSTHOG_PROJECT_TOKEN,
      host: env.PUBLIC_POSTHOG_HOST,
    };
  }
  const container = env.PUBLIC_QA_GTM_ID;
  const measurement = env.PUBLIC_QA_GA4_ID;
  const google =
    /^GTM-[A-Z0-9]{6,12}$/.test(container) &&
    container !== liveContainer &&
    /^G-[A-Z0-9]{6,16}$/.test(measurement) &&
    measurement !== liveMeasurement;
  const token = env.PUBLIC_QA_POSTHOG_PROJECT_TOKEN;
  const host = env.PUBLIC_QA_POSTHOG_HOST || 'https://us.i.posthog.com';
  const posthog =
    /^phc_[a-zA-Z0-9_-]+$/.test(token) &&
    token !== env.PUBLIC_POSTHOG_PROJECT_TOKEN &&
    /^https:\/\/(us|eu)\.i\.posthog\.com$/.test(host);
  return {
    container: google ? container : '',
    measurement: google ? measurement : '',
    token: posthog ? token : '',
    host: posthog ? host : '',
  };
}
