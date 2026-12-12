import { redis } from '../config/redis';
import { env } from '../config/env';
import { getUtcHourWindow } from '../utils/time';

export { getUtcHourWindow } from '../utils/time';

const reserveScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], 172800) end
if count <= tonumber(ARGV[1]) then return 1 end
redis.call('DECR', KEYS[1])
return 0
`;

export async function reserveSenderCapacity(senderId: string, hourlyLimit: number, now = new Date()) {
  const window = getUtcHourWindow(now);
  const key = `email-rate:${senderId}:${window.keySuffix}`;
  const allowed = await redis.eval(reserveScript, 1, key, Math.min(hourlyLimit, env.MAX_EMAILS_PER_HOUR_PER_SENDER));
  return {
    allowed: Number(allowed) === 1,
    nextAvailableAt: window.nextAvailableAt,
  };
}