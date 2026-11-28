/**
 * Ranking from swipe votes.
 *
 * Only participants vote, each on the cards of their ballot (never their own
 * entries), with a yes or a no. A raw yes rate rewards entries that happened to
 * meet generous voters and lets a participant sink rivals by saying no to
 * everything, so every vote is measured against its voter's own habit:
 *
 *   lean(voter)  = (yes + 1) / (votes + 2)          the voter's smoothed yes rate
 *   score(entry) = Σ (vote − lean(voter)) / (votes + PRIOR)
 *
 * with vote = 1 for yes and 0 for no. A voter who says yes (or no) to
 * everything moves no entry relative to the others; a yes from a picky voter
 * weighs more than one from a voter who likes everything. PRIOR pulls entries
 * with few votes towards zero, so two lucky yeses do not beat forty good ones.
 *
 * Ties are broken by more yeses, then fewer noes, then the earlier
 * submission, then the entry id, so the ranking is deterministic.
 */

export const SCORE_PRIOR = 3;

export interface Contender {
  id: string;
  /** When the work was submitted, in milliseconds since the epoch. */
  submittedAt: number;
}

export interface VoteRecord {
  voterId: string;
  entryId: string;
  yes: boolean;
}

export interface Standing {
  id: string;
  /** 1-based. */
  rank: number;
  yes: number;
  no: number;
  score: number;
}

/** Ranks `contenders` by their votes. Votes on entries that are not contenders still shape their voter's lean. */
export function rankEntries(
  contenders: readonly Contender[],
  votes: readonly VoteRecord[],
  prior = SCORE_PRIOR,
): Standing[] {
  // Summation order changes float results: fix it so the same votes always rank the same.
  const ordered = [...votes].sort(
    (a, b) => compareStrings(a.entryId, b.entryId) || compareStrings(a.voterId, b.voterId),
  );

  const voters = new Map<string, { yes: number; votes: number }>();
  for (const v of ordered) {
    const stats = voters.get(v.voterId) ?? { yes: 0, votes: 0 };
    stats.votes += 1;
    if (v.yes) stats.yes += 1;
    voters.set(v.voterId, stats);
  }

  const tally = new Map<string, { yes: number; no: number; sum: number }>();
  for (const c of contenders) tally.set(c.id, { yes: 0, no: 0, sum: 0 });
  for (const v of ordered) {
    const t = tally.get(v.entryId);
    if (!t) continue;
    const voter = voters.get(v.voterId)!;
    const lean = (voter.yes + 1) / (voter.votes + 2);
    if (v.yes) t.yes += 1;
    else t.no += 1;
    t.sum += (v.yes ? 1 : 0) - lean;
  }

  const rows = contenders.map((c) => {
    const t = tally.get(c.id)!;
    return {
      id: c.id,
      submittedAt: c.submittedAt,
      yes: t.yes,
      no: t.no,
      score: t.sum / (t.yes + t.no + prior),
    };
  });
  rows.sort(
    (a, b) =>
      b.score - a.score ||
      b.yes - a.yes ||
      a.no - b.no ||
      a.submittedAt - b.submittedAt ||
      compareStrings(a.id, b.id),
  );
  return rows.map((r, i) => ({ id: r.id, rank: i + 1, yes: r.yes, no: r.no, score: r.score }));
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
