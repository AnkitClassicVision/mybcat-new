import { Buffer } from 'node:buffer';
import { URL, URLSearchParams } from 'node:url';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { campaigns, inquiryPages } from './campaigns.mjs';

const sendScope = 'https://www.googleapis.com/auth/gmail.send';
const sender = /^[a-z0-9][a-z0-9._+-]{0,63}@mybcat\.com$/;
const subject = 'IDOC Connections practice kit';

export function mailbox(value) {
  if (typeof value !== 'string' || value.length > 254 || /[\s,;<>"\\]/.test(value)) return false;
  const [local, domain, extra] = value.split('@');
  return (
    extra === undefined &&
    local.length <= 64 &&
    /^[\w!#$%&'*+/=?^{}|~-]+(?:\.[\w!#$%&'*+/=?^{}|~-]+)*$/.test(local) &&
    !!domain &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain)
  );
}

async function attachments() {
  const [deck, book] = await Promise.all([
    readFile(
      new URL('../../public/presentations/ai-in-optometry-idoc-connections-2026.pdf', import.meta.url),
    ),
    readFile(new URL('../../files/idoc/IDOC-Connections-Practice-Workbook.xlsx', import.meta.url)),
  ]);
  return [
    ['ai-in-optometry-idoc-connections-2026.pdf', 'application/pdf', deck],
    [
      'IDOC-Connections-Practice-Workbook.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      book,
    ],
  ];
}

function mime({ from, to, title, text, files = [] }) {
  const boundary = 'mybcat-' + randomUUID();
  const lines = [
    'From: MyBCAT <' + from + '>',
    'To: ' + to,
    'Subject: ' + title,
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="' + boundary + '"',
    '',
    '--' + boundary,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 7bit',
    '',
    text,
    '',
  ];
  for (const [name, type, data] of files)
    lines.push(
      '--' + boundary,
      'Content-Type: ' + type + '; name="' + name + '"',
      'Content-Disposition: attachment; filename="' + name + '"',
      'Content-Transfer-Encoding: base64',
      '',
      data
        .toString('base64')
        .match(/.{1,76}/g)
        .join('\r\n'),
      '',
    );
  lines.push('--' + boundary + '--', '');
  return Buffer.from(lines.join('\r\n')).toString('base64url');
}

// Opt in only with a dedicated Gmail send-only identity. The preview routes
// both messages back to that QA mailbox. No form field selects the sender,
// alert recipient, attachment path, subject or message text.
export function inquiryMailer(env, contact, fetcher, signal) {
  if (!env.MAIL_SINK || env.MAIL_SINK === 'workflow') return undefined;
  const qa = env.VERCEL_ENV === 'preview';
  const prefix = qa ? 'GMAIL_QA_' : 'GMAIL_';
  const from = env[prefix + 'FROM'];
  const sales = qa ? from : env.LEAD_SALES_INBOX;
  const params = {
    client_id: env[prefix + 'CLIENT_ID'],
    client_secret: env[prefix + 'CLIENT_SECRET'],
    refresh_token: env[prefix + 'REFRESH_TOKEN'],
    grant_type: 'refresh_token',
  };
  const campaign = contact.campaign || 'contact';
  const kit = Boolean(campaigns[campaign]?.variant);
  const planOnly = campaign === 'optometry-analysis' && !contact.email;
  if (
    env.MAIL_SINK !== 'gmail' ||
    !env.TWENTY_FOLLOWUP_ASSIGNEE_ID ||
    (campaign !== 'contact' && !Object.hasOwn(inquiryPages, campaign)) ||
    !Object.values(params).every((value) => typeof value === 'string' && value.trim()) ||
    !sender.test(from) ||
    !sender.test(sales) ||
    !mailbox(from) ||
    !mailbox(sales) ||
    (!planOnly && !mailbox(contact.email)) ||
    (qa
      ? !env.TWENTY_QA_REST_KEY ||
        !/^qa[-.]/.test(from) ||
        env.LEAD_SALES_INBOX ||
        (!planOnly && !/^synthetic-[a-f0-9]{8}-[a-z-]+-(390|1366)@example\.org$/.test(contact.email))
      : env.VERCEL_ENV !== 'production' ||
        !env.TWENTY_REST_KEY ||
        /@(?:example\.(?:com|org|net)|[^@]+\.(?:invalid|test|example))$/i.test(contact.email))
  )
    throw Error('mail configuration');

  return async (receipt) => {
    const ref = receipt.slice(0, 13);
    // Never retry an uncertain send. The assigned task exists even if Gmail
    // times out. Only its opaque reference and delivery state may be logged.
    const report = (kind, status) =>
      globalThis.console.info(JSON.stringify({ event: 'inquiry_mail', ref, kind, status }));
    const send = async (access, kind, to, title, text) => {
      try {
        const raw = mime({
          from,
          to,
          title: (qa ? '[QA] ' : '') + title + ' [' + ref + ']',
          text,
          files: kind === 'kit' ? await attachments() : [],
        });
        const response = await fetcher('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + access },
          redirect: 'error',
          cache: 'no-store',
          signal,
          body: JSON.stringify({ raw }),
        });
        if (!response.ok || !/^[a-zA-Z0-9_-]+$/.test((await response.json())?.id || '')) throw Error('mail');
        report(kind, 'accepted');
      } catch {
        report(kind, 'verify');
      }
    };
    try {
      const token = await fetcher('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams(params),
        redirect: 'error',
        cache: 'no-store',
        signal,
      });
      if (!token.ok) throw Error('mail');
      const { access_token: access, scope } = await token.json();
      if (!access || scope !== sendScope) throw Error('mail');
      const jobs = [
        send(
          access,
          'sales',
          sales,
          'Website follow-up - ' + campaign,
          'A website inquiry is ready in Twenty. Open the assigned task with reference ' + ref + '.',
        ),
      ];
      if (kit)
        jobs.push(
          send(
            access,
            'kit',
            qa ? from : contact.email,
            subject,
            'Your IDOC Connections slides and practice workbook are attached.\r\n' +
              'Start with Snapshot for missed calls, then open Pilot for the 30-day plan.\r\n\r\nMyBCAT',
          ),
        );
      await Promise.all(jobs);
    } catch {
      report('sales', 'verify');
      if (kit) report('kit', 'verify');
    }
  };
}
