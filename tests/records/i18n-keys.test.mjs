/**
 * PLT-W1-61 — the guard against an unannounced key.
 *
 * A message key that the catalogue does not carry is not a small defect: the translator returns
 * the key itself, so the user reads "record.approval.pending" where a sentence belongs. This
 * test proves that every key the record pages use is either
 *
 *   - a key of the shared catalogue (`@ottili/foundation-design/messages`, German and English),
 *     or
 *   - a key of the record catalogue (`docs/records/i18n/de.json` and `.../en.json`), which is
 *     the request to the owner of the shared catalogue with a German and an English text (see
 *     docs/gaps/PLT-W1-61.md, GAP-I18N-RECORD-KEYS), or
 *   - a machine-readable code, which is never rendered as copy.
 *
 * The list is a ratchet in the safe direction: a key that leaves the source has to leave the
 * list as well, and the catalogue owner can retire an entry the moment the catalogue carries it.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { repoRoot } from './dom-harness.mjs';

const sourceDir = path.join(repoRoot, 'packages', 'foundation-dashboard', 'src', 'records');
const catalogueFile = path.join(repoRoot, 'packages', 'foundation-design', 'src', 'messages.ts');
const recordCatalogueDir = path.join(repoRoot, 'packages', 'foundation-dashboard', 'docs', 'records', 'i18n');

/**
 * The machine-readable codes of the module. A code is never copy: it is logged, mapped to a
 * catalogue entry by the host and shown to a service desk, so it is not a message key.
 */
const KNOWN_CODES = ['record.forbidden'];

/** The key set of one block of the shared catalogue. */
function catalogueKeys(text, from, to) {
  const block = text.slice(text.indexOf(from), to === undefined ? undefined : text.indexOf(to));
  const keys = new Set();
  for (const match of block.matchAll(/^\s*'([^']+)':/gm)) keys.add(match[1]);
  return keys;
}

const catalogueText = fs.readFileSync(catalogueFile, 'utf8');
const en = catalogueKeys(catalogueText, 'export const EN = Object.freeze({', 'export const DE = Object.freeze({');
const de = catalogueKeys(catalogueText, 'export const DE = Object.freeze({');
const recordCatalogueDe = JSON.parse(fs.readFileSync(path.join(recordCatalogueDir, 'de.json'), 'utf8'));
const recordCatalogueEn = JSON.parse(fs.readFileSync(path.join(recordCatalogueDir, 'en.json'), 'utf8'));

/** Every message-key literal of the record pages. */
function sourceKeys() {
  const found = new Map();
  for (const file of fs.readdirSync(sourceDir).filter((f) => f.endsWith('.ts'))) {
    const text = fs.readFileSync(path.join(sourceDir, file), 'utf8');
    for (const match of text.matchAll(/'((?:foundation|record)\.[a-z0-9_.]+)'/g)) {
      if (!found.has(match[1])) found.set(match[1], file);
    }
  }
  return found;
}

test('every key the record pages use is announced in German and in English', () => {
  const unannounced = [];
  for (const [key, file] of sourceKeys()) {
    if (en.has(key) && de.has(key)) continue;
    if (key in recordCatalogueDe && key in recordCatalogueEn) continue;
    if (KNOWN_CODES.includes(key)) continue;
    unannounced.push(`${key} (${file})`);
  }
  assert.deepEqual(unannounced, [], `keys without a catalogue entry: ${unannounced.join(', ')}`);
});

test('the record catalogue carries a German and an English text for every key', () => {
  const deKeys = Object.keys(recordCatalogueDe).filter((key) => key !== '$comment');
  const enKeys = Object.keys(recordCatalogueEn).filter((key) => key !== '$comment');
  assert.deepEqual(deKeys, enKeys, 'the German and the English catalogue name different keys');
  for (const key of deKeys) {
    assert.ok(recordCatalogueDe[key].trim().length > 0, `${key} has an empty German text`);
    assert.ok(recordCatalogueEn[key].trim().length > 0, `${key} has an empty English text`);
  }
});

test('the record catalogue names only keys the source really uses', () => {
  const used = sourceKeys();
  const stale = Object.keys(recordCatalogueDe).filter((key) => key !== '$comment' && !used.has(key));
  assert.deepEqual(stale, [], `keys that left the source: ${stale.join(', ')}`);
});

test('every machine-readable code of the module is known', () => {
  const used = sourceKeys();
  const stale = KNOWN_CODES.filter((key) => !used.has(key));
  assert.deepEqual(stale, [], `codes that left the source: ${stale.join(', ')}`);
});
