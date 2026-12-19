// Operator-side only. Reconcile one assigned task against a complete mailbox
// search after the delivery window. No provider credentials, sends or retries.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { campaigns, inquiryPages } from '../src/utils/campaigns.mjs';
import { interests } from '../src/utils/contact-intake.mjs';

export function checkDelivery({ tasks, messages, events = [], complete, qa = false }) {
  const check = (value) => {
    if (!value) throw Error('Incomplete or mismatched delivery evidence');
  };
  check(complete === true && typeof qa === 'boolean' && Array.isArray(tasks) && tasks.length === 1);
  check(tasks[0]?.assigned === true && Array.isArray(messages) && Array.isArray(events));
  const match = /^Website follow-up · (.+) · ([a-f0-9]{8}-[a-f0-9]{4})$/.exec(tasks[0].title);
  check(match);
  const [, label, ref] = match;
  const campaign = Object.values(interests).includes(label) ? 'contact' : label;
  check(campaign === 'contact' || Object.hasOwn(inquiryPages, campaign));
  const expected = { sales: 'Website follow-up - ' + campaign };
  if (campaigns[campaign]?.variant) expected.kit = 'IDOC Connections practice kit';

  const ids = new Map();
  for (const message of messages) {
    // The private reader checks the destination, body and any attachment hashes.
    // Do not pass those fields here. One physical message may have two labels.
    check(typeof message.id === 'string' && message.id.trim() && message.verified === true);
    const kind = Object.keys(expected).find(
      (key) => message.subject === (qa ? '[QA] ' : '') + expected[key] + ' [' + ref + ']',
    );
    check(kind && (!ids.has(message.id) || ids.get(message.id) === kind));
    ids.set(message.id, kind);
  }
  for (const event of events) {
    check(event.event === 'inquiry_mail' && event.ref === ref && Object.hasOwn(expected, event.kind));
    check(['accepted', 'verify'].includes(event.status));
  }

  const status = {};
  for (const kind of Object.keys(expected)) {
    const count = [...ids.values()].filter((x) => x === kind).length;
    const attempts = events.filter((x) => x.kind === kind);
    if (count > 1) status[kind] = 'duplicate';
    else if (attempts.length > 1) status[kind] = 'multiple attempts';
    else if (count === 1) status[kind] = 'verified';
    else status[kind] = attempts.length ? 'unconfirmed' : 'missing';
  }
  return { ok: Object.values(status).every((s) => s === 'verified'), status };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = checkDelivery(JSON.parse(readFileSync(0, 'utf8')));
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 2;
  } catch {
    console.error('Incomplete or mismatched delivery evidence.');
    process.exitCode = 1;
  }
}
