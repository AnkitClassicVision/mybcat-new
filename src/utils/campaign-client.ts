import { inquiryPages } from './campaigns.mjs';

type Campaign = keyof typeof inquiryPages;
type Properties = Record<string, string | number>;
declare global {
  interface Window {
    MyBCATLeadSource?: {
      get(): unknown;
      flat(): Properties;
      push(event: string, props: Properties): void;
      claimBooking(receipt: string): Promise<boolean>;
      trackBookingStart(options: { placement: string; trigger: string; posthog: boolean }): void;
    };
    posthog?: { capture(event: string, props?: Record<string, unknown>): void };
  }
}

export const retryMessage =
  'We couldn’t confirm receipt. Your details are still here. Try again or email help@mybcat.com.';
export const offlineMessage = 'The sample passed the form checks. Nothing was saved or emailed.';

export function track(event: string, props: Properties, tag?: string) {
  const lead = window.MyBCATLeadSource;
  if (!lead) return;
  try {
    window.posthog?.capture(event, props);
  } catch {
    /* Optional analytics. */
  }
  try {
    if (tag) lead.push(tag, props);
  } catch {
    /* Optional analytics. */
  }
}

// One in-memory attempt per form. Retain its exact payload after a lost response.
export function createSubmission() {
  let attempt: { signature: string; body: string; key: string } | undefined;
  let pending = false;
  let saved = false;
  return async (campaign: Campaign, fields: Record<string, string>, props: Properties = {}) => {
    if (pending || saved) return false;
    pending = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const signature = JSON.stringify([campaign, fields]);
      if (attempt?.signature !== signature) {
        const key = crypto.randomUUID();
        let source;
        try {
          source = window.MyBCATLeadSource?.get();
        } catch {
          /* Consent or storage unavailable. */
        }
        attempt = { signature, key, body: JSON.stringify({ requestKey: key, fields, campaign, source }) };
      }
      const response = await fetch('/api/forms/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: attempt.body,
        signal: controller.signal,
        redirect: 'error',
        cache: 'no-store',
      });
      const result = await response.json();
      if (response.status === 503 && result?.reason === 'preview_offline') return 'offline';
      if (!response.ok) return false;
      if (
        result?.status !== 'saved' ||
        result.requestKey !== attempt.key ||
        typeof result.receipt !== 'string' ||
        !result.receipt.trim() ||
        result.error ||
        result.errors?.length
      )
        return false;
      saved = true;
      try {
        const event =
          campaign === 'roi-calculator' ? 'roi_calculator_email_submitted' : 'contact_form_submitted';
        track(event, { form_id: campaign, source: inquiryPages[campaign].source, ...props }, 'mybcat_' + event);
        if (result.ticket) watchBooking(result.ticket, campaign);
      } catch { /* Optional tracking must never invalidate a saved receipt. */ }
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      pending = false;
    }
  };
}

export function watchBooking(ticket: string, source: string) {
  if (!ticket || !window.MyBCATLeadSource) return;
  let checks = 0;
  async function check() {
    if (++checks > 20 || !window.MyBCATLeadSource) return;
    if (document.visibilityState === 'visible') {
      try {
        const reply = await fetch('/api/book/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ticket }),
          cache: 'no-store',
          redirect: 'error',
        });
        if (reply.status === 403) return;
        const body = await reply.json();
        if (reply.ok && body.confirmed === true && /^[a-f0-9]{64}$/.test(body.receipt)) {
          if (!(await window.MyBCATLeadSource.claimBooking(body.receipt))) return;
          track(
            'discovery_call_scheduled',
            { source, ...window.MyBCATLeadSource.flat() },
            'mybcat_booking_confirmed',
          );
          return;
        }
      } catch {
        /* A calendar timeout never changes the inquiry receipt. */
      }
    }
    setTimeout(check, 30000);
  }
  setTimeout(check, 30000);
}

export function bindCampaign() {
  const form = document.querySelector<HTMLFormElement>('form[data-campaign]');
  if (!form || form.dataset.bound) return;
  form.dataset.bound = 'true';
  const campaign = form.dataset.campaign as Campaign;
  const status = form.querySelector<HTMLElement>('[role="status"]')!;
  const submit = createSubmission();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (form.ariaBusy === 'true' || !form.reportValidity()) return;
    const fields: Record<string, string> = {};
    new FormData(form).forEach((value, name) => {
      fields[name] = String(value).trim();
    });
    status.hidden = false;
    if (!fields.firstname || !fields.lastname || !/^\d{10,15}$/.test(fields.mobilephone.replace(/\D/g, ''))) {
      status.textContent = 'Enter your first and last name and a mobile number with 10 to 15 digits.';
      status.focus();
      return;
    }
    const controls = form.querySelectorAll<HTMLInputElement>('input, textarea, button, select');
    form.ariaBusy = 'true';
    controls.forEach((el) => (el.disabled = true));
    status.textContent = form.dataset.checkSample ? 'Checking…' : 'Sending your request…';
    const received = await submit(campaign, fields);
    form.ariaBusy = 'false';
    if (received !== true) {
      controls.forEach((el) => (el.disabled = false));
      status.textContent = received === 'offline' ? offlineMessage : retryMessage;
      status.focus();
      return;
    }
    const kit = campaign.startsWith('idoc-');
    const next = document.getElementById(kit ? 'idoc-kit-thanks' : 'post-submit-state')!;
    (document.getElementById('form-content') || form).hidden = true;
    next.hidden = false;
    next.tabIndex = -1;
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'start' });
    const iframe = next.querySelector('iframe');
    if (iframe && iframe.dataset.schedule) {
      iframe.src = iframe.dataset.schedule;
      track('calendar_opened', { source: campaign });
      try {
        window.MyBCATLeadSource?.trackBookingStart({
          placement: campaign,
          trigger: 'calendar_embed',
          posthog: false,
        });
      } catch {
        /* Intent tracking is optional. */
      }
    }
  });
}
