// @ottili/foundation-dashboard — subpath "./records/mentions"
//
// @-mention resolution for the comment composer. Pure, no DOM, no global state, so the same
// functions back both the browser composer and its node-lane tests.
//
// Mention resolution is UNVERIFIED (see docs/gaps/PLT-W1-61.md): the target domain, the
// notification contract and the rate/permission policy are all configurable data, never
// inferred here.

import type { MentionCandidate, RecordComment } from './types.js';

/** Filter the candidate list by what the user has typed after the last `@`. */
export function matchMentions(
  candidates: readonly MentionCandidate[],
  query: string,
): readonly MentionCandidate[] {
  const q = query.trim().toLowerCase();
  if (q.length === 0) return candidates;
  return candidates.filter((candidate) => candidate.name.toLowerCase().includes(q));
}

/** The text the composer should insert when a candidate is chosen, including the `@`. */
export function mentionInsertText(candidate: MentionCandidate): string {
  return `@${candidate.name}`;
}

/**
 * The punctuation that ends a sentence, not a name. It is never part of a mention: a mention
 * of `carol)` cannot be resolved to a user, so the mention would be lost silently.
 */
const TRAILING_PUNCTUATION = /[.,;:!?)\]}"'…]+$/;

/**
 * A character that binds the `@` to the word in front of it.
 *
 * A letter, a digit, a dot, a percent sign, a plus or an at-sign in front of the `@` means
 * the `@` belongs to an email address (`info@example.com`) or to a handle — not to a mention.
 */
const PART_OF_A_WORD = /[\w.%+@-]/;

/**
 * Parse `@name` tokens out of a comment body for storage.
 *
 * The `@` of an email address is not a mention. A comment that contains an address would
 * otherwise create a mention of a user who does not exist, and the host would notify them.
 */
export function extractMentions(text: string): readonly string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/@([^\s@]+)/g)) {
    const start = match.index ?? 0;
    const before = start > 0 ? (text[start - 1] ?? '') : '';
    if (before !== '' && PART_OF_A_WORD.test(before)) continue;
    const name = (match[1] ?? '').replace(TRAILING_PUNCTUATION, '');
    if (name.length > 0) found.push(name);
  }
  return found;
}

/**
 * Whether a comment mentions a given user id.
 *
 * The `mentions` of a comment are user ids (the host resolves the `@name` of the body to an id
 * when the comment is stored), so this compares ids — not names.
 */
export function commentMentionsUser(comment: RecordComment, userId: string): boolean {
  return comment.mentions.some((mention) => mention === userId);
}
