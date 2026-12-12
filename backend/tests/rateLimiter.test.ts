import { describe, expect, it } from 'vitest';
import { getUtcHourWindow } from '../src/utils/time';

describe('getUtcHourWindow', () => {
  it('uses the UTC hour boundary and returns the following window', () => {
    const result = getUtcHourWindow(new Date('2026-12-12T08:47:12.961Z'));

    expect(result.keySuffix).toBe('2026-12-12T08:00:00.000Z');
    expect(result.nextAvailableAt.toISOString()).toBe('2026-12-12T09:00:00.000Z');
  });

  it('advances to the next UTC hour at an exact hour boundary', () => {
    const result = getUtcHourWindow(new Date('2026-12-12T09:00:00.000Z'));

    expect(result.keySuffix).toBe('2026-12-12T09:00:00.000Z');
    expect(result.nextAvailableAt.toISOString()).toBe('2026-12-12T10:00:00.000Z');
  });
});