import { expect, it } from 'vitest';
import { isRateLimit, retryDeadline } from '../../../shared/rate-limit';

it('separates explicit throttling from plan and login failures', () => {
  for (const s of ['Rate limited','rate_limit_exceeded','rate_limit_error', 'status code: 429', 'HTTP 429','Too Many Requests','Grok is limiting requests.']) expect(isRateLimit(s)).toBe(true);
  for (const s of ['Quota exceeded', 'sign in', 'File 429 missing', 'unlimited', 'Connection reset']) expect(isRateLimit(s)).toBe(false);
  expect(isRateLimit('busy',429)).toBe(true);
});
it('uses server retry times without inventing a deadline', () => {
  expect(retryDeadline('Rate limited')).toBeUndefined();
  expect(retryDeadline('Try again in 2 minutes',{},1000)).toBe(121000);
  expect(retryDeadline('Retry-After: 15',{},0)).toBe(15000);
  expect(retryDeadline('',{retry_after_ms:250},1000)).toBe(1250);
  expect(retryDeadline('',{retryAfter:'Thu, 01 Jan 1970 00:00:45 GMT'},0)).toBe(45000);
  expect(retryDeadline('', { headers: { 'retry-after': '20' } }, 0)).toBe(20000);
  expect(retryDeadline('Try again in 1 hour', {}, 0)).toBe(3600000);
  expect(retryDeadline('',{retryAfter:-1})).toBeUndefined();
});
