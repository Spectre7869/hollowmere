import { describe, expect, it } from 'vitest';
import {
  isReactionIcon,
  isTrickOrTreatChoice,
  parseTrickOrTreatReceived,
  parseKnockHeard,
  parseKnockResult,
  parseReactionShown,
  parseRingReceived,
  parseWaveReceived,
  parseWaveShown,
} from './quick-actions-wire';

const junk: unknown[] = [null, undefined, 3, 'wave', [], {}];

describe('trickortreat:received parser (Req 59.7)', () => {
  it('keeps the name and a known choice only', () => {
    expect(parseTrickOrTreatReceived({ fromName: 'Bo', choice: 'treat', extra: 1 })).toEqual({
      fromName: 'Bo',
      choice: 'treat',
    });
    expect(parseTrickOrTreatReceived({ fromName: '', choice: 'trick' })).toEqual({
      fromName: '',
      choice: 'trick',
    });
    for (const p of [
      ...junk,
      { fromName: 'Bo' },
      { fromName: 'Bo', choice: 'boo' },
      { choice: 'treat' },
    ]) {
      expect(parseTrickOrTreatReceived(p)).toBeNull();
    }
    expect(isTrickOrTreatChoice('treat')).toBe(true);
    expect(isTrickOrTreatChoice('candy')).toBe(false);
  });
});

describe('quick-interaction parsers (Req 44 to 47)', () => {
  it('keep well-formed payloads and only their protocol fields', () => {
    expect(parseWaveReceived({ fromId: 'ada', fromName: 'Ada', extra: 1 })).toEqual({
      fromId: 'ada',
      fromName: 'Ada',
    });
    expect(parseWaveShown({ userId: 'ada', at: 5 })).toEqual({ userId: 'ada', at: 5 });
    expect(parseKnockHeard({ userId: 'bo', name: 'Bo', areaId: 'The Library', at: 9 })).toEqual({
      userId: 'bo',
      name: 'Bo',
      areaId: 'The Library',
      at: 9,
    });
    expect(parseKnockResult({ areaId: 'The Library', delivered: 0 })).toEqual({
      areaId: 'The Library',
      delivered: 0,
    });
    expect(parseRingReceived({ fromId: 'ada', fromName: 'Ada', areaName: '' })).toEqual({
      fromId: 'ada',
      fromName: 'Ada',
      areaName: '',
    });
    expect(parseReactionShown({ id: 'r1', userId: 'ada', icon: 'clap', at: 2 })).toEqual({
      id: 'r1',
      userId: 'ada',
      icon: 'clap',
      at: 2,
    });
  });

  it('drop malformed payloads', () => {
    for (const p of junk) {
      expect(parseWaveReceived(p)).toBeNull();
      expect(parseWaveShown(p)).toBeNull();
      expect(parseKnockHeard(p)).toBeNull();
      expect(parseKnockResult(p)).toBeNull();
      expect(parseRingReceived(p)).toBeNull();
      expect(parseReactionShown(p)).toBeNull();
    }
    expect(parseWaveReceived({ fromId: '', fromName: 'Ada' })).toBeNull();
    expect(parseWaveReceived({ fromId: 'ada' })).toBeNull();
    expect(parseWaveShown({ userId: 'ada', at: Number.NaN })).toBeNull();
    expect(parseKnockHeard({ userId: 'bo', name: 'Bo', areaId: '', at: 1 })).toBeNull();
    expect(parseKnockResult({ areaId: 'The Library', delivered: -1 })).toBeNull();
    expect(parseKnockResult({ areaId: 'The Library', delivered: 1.5 })).toBeNull();
    expect(parseKnockResult({ areaId: 'The Library', delivered: '2' })).toBeNull();
    expect(parseRingReceived({ fromId: 'ada', fromName: 'Ada' })).toBeNull();
    expect(parseReactionShown({ id: 'r1', userId: 'ada', icon: 'skull', at: 2 })).toBeNull();
    expect(parseReactionShown({ id: '', userId: 'ada', icon: 'clap', at: 2 })).toBeNull();
  });

  it('accepts exactly the six Reaction icons', () => {
    for (const icon of ['heart', 'thumbs-up', 'laugh', 'clap', 'party', 'ghost']) {
      expect(isReactionIcon(icon)).toBe(true);
    }
    for (const icon of ['', 'Heart', 'skull', 1, null]) expect(isReactionIcon(icon)).toBe(false);
  });
});
