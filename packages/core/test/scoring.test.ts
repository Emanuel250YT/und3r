import { describe, expect, it } from 'vitest';
import { rankEntries, type VoteRecord } from '@/scoring';

const contenders = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, submittedAt: 1_000 + i }));

function votes(voterId: string, picks: Record<string, boolean>): VoteRecord[] {
  return Object.entries(picks).map(([entryId, yes]) => ({ voterId, entryId, yes }));
}

describe('rankEntries', () => {
  it('ranks by liked-ness relative to each voter', () => {
    const all = [
      ...votes('v1', { a: true, b: false, c: false, d: false }),
      ...votes('v2', { a: true, b: true, c: false, d: false }),
      ...votes('v3', { a: true, b: true, c: true, d: false }),
    ];
    expect(rankEntries(contenders, all).map((s) => s.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('gives no edge from a voter who says no to everything', () => {
    const base = [...votes('v1', { a: true, b: false }), ...votes('v2', { a: false, b: true })];
    const sink = votes('troll', { a: false, b: false, c: false, d: false });
    const without = rankEntries(contenders, base);
    const withTroll = rankEntries(contenders, [...base, ...sink]);
    const order = (s: ReturnType<typeof rankEntries>) => s.map((x) => x.id).slice(0, 2);
    // a and b stay tied with each other (broken by submission time either way)
    expect(order(without)).toEqual(['a', 'b']);
    expect(order(withTroll)).toEqual(['a', 'b']);
    const a = withTroll.find((s) => s.id === 'a')!;
    const b = withTroll.find((s) => s.id === 'b')!;
    expect(a.score).toBeCloseTo(b.score, 12);
  });

  it('does not let two lucky yeses beat a strong record', () => {
    const all: VoteRecord[] = [];
    for (let i = 0; i < 40; i++) {
      // forty voters: each likes 'a' and dislikes 'c'; 30 of them like 'b'
      all.push({ voterId: `v${i}`, entryId: 'a', yes: true });
      all.push({ voterId: `v${i}`, entryId: 'b', yes: i < 30 });
      all.push({ voterId: `v${i}`, entryId: 'c', yes: false });
    }
    all.push(
      { voterId: 'w1', entryId: 'd', yes: true },
      { voterId: 'w1', entryId: 'c', yes: false },
    );
    all.push(
      { voterId: 'w2', entryId: 'd', yes: true },
      { voterId: 'w2', entryId: 'c', yes: false },
    );
    const ranked = rankEntries(contenders, all).map((s) => s.id);
    expect(ranked.indexOf('a')).toBeLessThan(ranked.indexOf('d'));
  });

  it('is deterministic whatever the vote order, ties by submission time', () => {
    const all = [...votes('v1', { a: true, b: true }), ...votes('v2', { c: true, d: true })];
    const first = rankEntries(contenders, all);
    const second = rankEntries(contenders, [...all].reverse());
    expect(second).toEqual(first);
    expect(rankEntries(contenders, []).map((s) => s.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('counts yes and no per entry and ranks from 1', () => {
    const ranked = rankEntries(contenders, votes('v1', { a: true, b: false }));
    expect(ranked[0]).toMatchObject({ id: 'a', rank: 1, yes: 1, no: 0 });
    expect(ranked.find((s) => s.id === 'b')).toMatchObject({ yes: 0, no: 1 });
  });
});
