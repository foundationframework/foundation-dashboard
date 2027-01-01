/**
 * PLT-W1-61 — the page-level state machine every record page must implement.
 *
 * Node lane: loading / empty / error / forbidden / success.
 *
 * The copy of a state is never a literal in this package: `statusMessageKey` returns the key of
 * the shared message catalogue, so the assertions below are about keys, not about English words.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  loaded,
  empty,
  error,
  forbidden,
  loading,
  hasRecord,
  statusMessageKey,
} from '../../dist/records/page-state.js';

test('loaded/empty/error/forbidden/loading build the five states', () => {
  assert.equal(loaded({ id: 1 }).status, 'success');
  assert.equal(loaded({ id: 1 }).record?.id, 1);
  assert.equal(empty().status, 'empty');
  assert.equal(error('x.y', 'boom').status, 'error');
  assert.equal(error('x.y', 'boom').error?.code, 'x.y');
  assert.equal(error('x.y', 'boom').error?.message, 'boom');
  assert.equal(forbidden().status, 'forbidden');
  assert.equal(forbidden().error?.code, 'record.forbidden');
  assert.equal(loading().status, 'loading');
});

test('a state without a host message carries no copy of its own', () => {
  // The message is the copy of the host or the catalogue — never a literal of this package.
  assert.equal(forbidden().error?.message, undefined);
  assert.equal(error('x.y').error?.message, undefined);
  assert.equal(error('x.y').error?.code, 'x.y');
});

test('hasRecord narrows to a state that carries a record', () => {
  const s = loaded({ id: 1 });
  if (hasRecord(s)) assert.equal(s.record.id, 1);
  else assert.fail('expected success with record');
  assert.equal(hasRecord(empty()), false);
});

test('statusMessageKey announces every announceable state with a catalogue key', () => {
  assert.equal(statusMessageKey('loading'), 'foundation.state.loading.title');
  assert.equal(statusMessageKey('empty'), 'foundation.state.empty.title');
  assert.equal(statusMessageKey('error'), 'foundation.state.failed.title');
  assert.equal(statusMessageKey('forbidden'), 'foundation.state.permission_denied.title');
});
