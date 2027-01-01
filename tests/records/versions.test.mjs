/**
 * PLT-W1-61 — version/diff logic for the record version viewer.
 *
 * Node lane. Diffing is a shallow field-by-field comparison over the caller's snapshot
 * shapes; the caller owns what "equal" means for nested objects.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  sortVersions,
  latestVersion,
  diffSnapshots,
  diffVersions,
  versionLabel,
} from '../../dist/records/versions.js';

const V = (number, by) => ({
  id: `v${number}`,
  recordId: 'rec_1',
  number,
  snapshot: { name: `n${number}`, amount: number },
  createdAt: `2026-10-1${number}T00:00:00.000Z`,
  createdBy: by,
});

const VERSIONS = [V(1, 'usr_1'), V(3, 'usr_2'), V(2, 'usr_1')];

test('sortVersions returns newest-first', () => {
  assert.deepEqual(sortVersions(VERSIONS).map((v) => v.number), [3, 2, 1]);
});

test('latestVersion is the highest number, null for an empty list', () => {
  assert.equal(latestVersion(VERSIONS)?.number, 3);
  assert.equal(latestVersion([]), null);
});

test('diffSnapshots reports only changed fields, JSON-normalised', () => {
  const diffs = diffSnapshots({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 });
  assert.deepEqual(diffs.map((d) => d.field), ['b', 'c']);
  assert.equal(diffs[0].before, 2);
  assert.equal(diffs[0].after, 3);
  assert.deepEqual(diffSnapshots({ a: 1 }, { a: 1 }), []);
});

test('diffSnapshots does not report a field that only changed its order', () => {
  // The server may write the fields of a snapshot in another order. A diff that reported
  // that as a change would show the user a difference between fields that never moved.
  assert.deepEqual(diffSnapshots({ a: 1, b: 2 }, { b: 2, a: 1 }), []);
  assert.deepEqual(diffSnapshots({ a: { x: 1, y: 2 } }, { a: { y: 2, x: 1 } }), []);
  // A real change inside a nested object is still reported.
  assert.deepEqual(
    diffSnapshots({ a: { x: 1 } }, { a: { x: 2 } }).map((d) => d.field),
    ['a'],
  );
});

test('diffVersions returns null when either id is unknown', () => {
  assert.equal(diffVersions(VERSIONS, 'v99', 'v1'), null);
});

test('diffVersions diffs the named snapshots', () => {
  const diffs = diffVersions(VERSIONS, 'v1', 'v2');
  assert.deepEqual(diffs.map((d) => d.field), ['name', 'amount']);
});

test('versionLabel formats a stable dropdown label', () => {
  assert.equal(versionLabel(V(3, 'usr_2')), 'v3 · 2026-10-13 · usr_2');
});
