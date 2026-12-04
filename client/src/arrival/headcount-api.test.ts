import { describe, expect, it, vi } from 'vitest';
import { countPath, fetchHeadcount, headcountText, parseHeadcount } from './headcount-api';

const answer = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('arrival headcount (Req 61.8)', () => {
  it('reads the count from the Invite_Code endpoint', async () => {
    const doFetch = answer(200, { online: 3 });
    expect(await fetchHeadcount('abc/def', doFetch)).toBe(3);
    expect(doFetch).toHaveBeenCalledWith(
      countPath('abc/def'),
      expect.objectContaining({ method: 'GET' }),
    );
    expect(countPath('abc/def')).toBe('/api/spaces/abc%2Fdef/count');
  });

  it('gives no count on an error answer, a bad body, or a network failure', async () => {
    expect(await fetchHeadcount('x', answer(404, { error: {} }))).toBeNull();
    expect(await fetchHeadcount('x', answer(200, { online: -1 }))).toBeNull();
    expect(await fetchHeadcount('x', answer(200, { online: '3' }))).toBeNull();
    const down = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await fetchHeadcount('x', down)).toBeNull();
    expect(parseHeadcount(null)).toBeNull();
    expect(parseHeadcount({ online: 2.5 })).toBeNull();
  });

  it('words the line, and shows nothing for 0 or no count', () => {
    expect(headcountText(5)).toBe('5 spirits are haunting the office right now');
    expect(headcountText(1)).toBe('1 spirit is haunting the office right now');
    expect(headcountText(0)).toBeNull();
    expect(headcountText(null)).toBeNull();
  });
});
