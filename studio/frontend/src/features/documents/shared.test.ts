import {describe, expect, it} from 'vitest';
import {localDay, suggestNextVersion} from './shared';

describe('suggestNextVersion', () => {
  it('follows the scheme the document already uses', () => {
    expect(suggestNextVersion([])).toBe('v1');
    expect(suggestNextVersion(['v1', 'v2'])).toBe('v3');
    expect(suggestNextVersion(['v9', 'v2'])).toBe('v10');
    expect(suggestNextVersion(['001', '002'])).toBe('003');
    expect(suggestNextVersion(['2026-01', '2026-02'])).toBe('2026-03');
    expect(suggestNextVersion(['rev-4', 'v1', 'rev-7'])).toBe('rev-8');
  });
  it('never returns an existing label', () => {
    expect(suggestNextVersion(['draft', 'final'])).toBe('v3');
    expect(suggestNextVersion(['draft', 'v3'])).toBe('v4');
    expect(suggestNextVersion(['V1', 'v2'])).toBe('v3');
  });
});

describe('localDay', () => {
  it('uses the viewer\'s calendar day, not the UTC one', () => {
    const earlyMorning = new Date(2026, 11, 13, 1, 30);  // 01:30 local time; still 12 Dec in UTC east of Greenwich
    expect(localDay(earlyMorning.toISOString())).toBe('2026-12-13');
    const lateEvening = new Date(2026, 11, 13, 23, 30);  // already 14 Dec in UTC west of Greenwich
    expect(localDay(lateEvening.toISOString())).toBe('2026-12-13');
  });
  it('keeps unparseable values readable', () => {
    expect(localDay('not a date')).toBe('not a date');
  });
});
