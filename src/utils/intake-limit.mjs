import { createHmac, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';

// Per-instance backstop. No raw addresses in logs or memory keys. Apply
// edge limits as well to cover cold starts and multiple function instances.
export function windowLimit(maximum, duration) {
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

export function requester(req, env) {
  // Only trust Vercel's own header inside a Vercel function.
  const value = env.VERCEL === '1' ? req.headers['x-vercel-forwarded-for'] : req.socket?.remoteAddress;
  return typeof value === 'string' && isIP(value) ? value : 'unknown';
}
