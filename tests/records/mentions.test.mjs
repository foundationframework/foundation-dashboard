/**
 * PLT-W1-61 — @-mention resolution for the comment composer.
 *
 * Node lane. Mention resolution is UNVERIFIED policy (see docs/gaps/PLT-W1-61.md), so every
 * assertion is over the configurable candidate list, never over a fixed domain.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  matchMentions,
  mentionInsertText,
  extractMentions,
  commentMentionsUser,
} from '../../dist/records/mentions.js';

const CANDIDATES = [
  { id: 'usr_1', name: 'Ada Lovelace' },
  { id: 'usr_2', name: 'Alan Turing' },
  { id: 'usr_3', name: 'Grace Hopper' },
];

test('matchMentions returns the full list for an empty query', () => {
  assert.deepEqual(matchMentions(CANDIDATES, ''), CANDIDATES);
});

test('matchMentions filters case-insensitively by substring', () => {
  assert.deepEqual(matchMentions(CANDIDATES, 'ada').map((c) => c.id), ['usr_1']);
  assert.deepEqual(matchMentions(CANDIDATES, 'AN').map((c) => c.id), ['usr_2']);
  assert.deepEqual(matchMentions(CANDIDATES, 'xyz'), []);
});

test('mentionInsertText prefixes the name with @', () => {
  assert.equal(mentionInsertText(CANDIDATES[0]), '@Ada Lovelace');
});

test('extractMentions pulls @name tokens and ignores punctuation', () => {
  assert.deepEqual(extractMentions('Hi @Ada, please review @Grace.'), ['Ada', 'Grace']);
  assert.deepEqual(extractMentions('no mentions here'), []);
});

test('extractMentions does not read the @ of an email address as a mention', () => {
  assert.deepEqual(extractMentions('write to info@example.com'), []);
  assert.deepEqual(extractMentions('first.last@example.com and @Ada'), ['Ada']);
  assert.deepEqual(extractMentions('a@b@c'), []);
});

test('extractMentions trims the punctuation of the sentence from the name', () => {
  assert.deepEqual(extractMentions('(@carol)'), ['carol']);
  assert.deepEqual(extractMentions('cc @bob, @dave.'), ['bob', 'dave']);
  // Two mentions separated by a single character are both found.
  assert.deepEqual(extractMentions('@a,@b'), ['a', 'b']);
});

test('commentMentionsUser matches by stored mention id', () => {
  const comment = { id: 'c1', mentions: ['usr_2'] };
  assert.equal(commentMentionsUser(comment, 'usr_2'), true);
  assert.equal(commentMentionsUser(comment, 'usr_1'), false);
});
