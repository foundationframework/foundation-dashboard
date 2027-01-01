/**
 * PLT-W1-61 — record-page lifecycle + approval state machine.
 *
 * Node lane (no DOM, no React): the pure logic in `src/records/lifecycle.ts` is exercised
 * directly. The approval workflow state machine is UNVERIFIED policy (see
 * docs/gaps/PLT-W1-61.md, UNVERIFIED), so every assertion is over the *configurable shape*:
 * transitions are declared, never inferred, and decisions are routed through a callback.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  transitionsFrom,
  canTransition,
  nextState,
  stateLabel,
  stateMessageKey,
  stateColor,
  approvalForRecord,
  applyDecision,
  decisionCode,
  mayDecide,
  pendingApprovers,
} from '../../dist/records/lifecycle.js';

const CONFIG = {
  states: ['draft', 'pending', 'approved', 'rejected', 'requested_changes', 'cancelled'],
  transitions: [
    { from: 'draft', to: 'pending', labelKey: 'record.transition.submit' },
    { from: 'draft', to: 'cancelled', labelKey: 'record.transition.cancel' },
    { from: 'pending', to: 'approved', labelKey: 'record.transition.approve' },
    { from: 'pending', to: 'rejected', labelKey: 'record.transition.reject' },
    { from: 'pending', to: 'requested_changes', labelKey: 'record.transition.request_changes' },
    { from: 'requested_changes', to: 'draft', labelKey: 'record.transition.revise' },
  ],
  stateLabels: {
    draft: 'foundation.status.draft',
    pending: 'foundation.status.pending',
    approved: 'foundation.status.approved',
    rejected: 'foundation.status.rejected',
    requested_changes: 'record.state.requested_changes',
    cancelled: 'foundation.status.cancelled',
  },
  stateColors: {
    draft: 'neutral',
    pending: 'informative',
    approved: 'healthy',
    rejected: 'critical',
    requested_changes: 'warning',
    cancelled: 'disabled',
  },
};

const request = (over = {}) => ({
  id: 'apr_1',
  recordId: 'rec_1',
  state: 'pending',
  requesterId: 'usr_1',
  approverIds: ['usr_2', 'usr_3'],
  createdAt: '2026-10-16T00:00:00.000Z',
  ...over,
});

test('transitionsFrom returns only declared transitions out of a state, in declaration order', () => {
  assert.deepEqual(
    transitionsFrom(CONFIG, 'pending').map((t) => t.to),
    ['approved', 'rejected', 'requested_changes'],
  );
  assert.deepEqual(transitionsFrom(CONFIG, 'draft').map((t) => t.to), ['pending', 'cancelled']);
  assert.deepEqual(transitionsFrom(CONFIG, 'approved'), []);
});

test('canTransition / nextState are declared, never inferred', () => {
  assert.equal(canTransition(CONFIG, 'pending', 'approved'), true);
  assert.equal(canTransition(CONFIG, 'approved', 'pending'), false);
  assert.equal(nextState(CONFIG, 'pending', 'approved'), 'approved');
  assert.equal(nextState(CONFIG, 'approved', 'pending'), null);
});

test('stateLabel returns the declared catalogue key and falls back to the key of the state', () => {
  assert.equal(stateLabel(CONFIG, 'pending'), 'foundation.status.pending');
  // A state the config does not declare falls back to the catalogue key of the state — never
  // to the internal token, which a user would read as "archived" or "requested_changes".
  assert.equal(stateLabel(CONFIG, 'archived'), 'record.state.archived');
  assert.equal(stateLabel(CONFIG, 'submitted'), 'record.state.submitted');
  assert.equal(stateColor(CONFIG, 'pending'), 'informative');
  assert.equal(stateColor(CONFIG, 'archived'), 'neutral');
});

test('stateMessageKey names a catalogue key for every lifecycle state', () => {
  const states = [
    'draft',
    'pending',
    'submitted',
    'approved',
    'rejected',
    'requested_changes',
    'cancelled',
    'archived',
  ];
  for (const state of states) {
    const key = stateMessageKey(state);
    assert.notEqual(key, state, `${state} is announced with its internal token`);
    assert.ok(
      key.startsWith('foundation.') || key.startsWith('record.'),
      `${state} has no catalogue key (${key})`,
    );
  }
  assert.equal(stateMessageKey('approved'), 'foundation.status.approved');
  assert.equal(stateMessageKey('requested_changes'), 'record.state.requested_changes');
});

test('approvalForRecord finds the request bound to a record and null otherwise', () => {
  const a = request({ id: 'apr_1', recordId: 'rec_1' });
  const b = request({ id: 'apr_2', recordId: 'rec_2' });
  assert.equal(approvalForRecord([a, b], 'rec_2'), b);
  assert.equal(approvalForRecord([a, b], 'rec_3'), null);
});

test('applyDecision is idempotent: re-applying the resulting request is a no-op', () => {
  const onTransition = (r) => r;
  const first = applyDecision(request(), { requestId: 'apr_1', decision: 'approve' }, onTransition);
  assert.equal(first.ok, true);
  assert.equal(first.request.state, 'approved');
  // Re-applying to the already-final request is not legal.
  const second = applyDecision(first.request, { requestId: 'apr_1', decision: 'reject' }, onTransition);
  assert.equal(second.ok, false);
  assert.equal(second.code, 'approval.decision_already_final');
});

test('applyDecision rejects a decision aimed at the wrong request', () => {
  const r = applyDecision(request(), { requestId: 'WRONG', decision: 'approve' }, (x) => x);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'approval.decision_wrong_request');
  assert.equal(r.request.state, 'pending');
});

test('decisionCode is the one rule for what is legal, and it names the code', () => {
  assert.equal(decisionCode(request(), { requestId: 'apr_1', decision: 'approve' }), undefined);
  assert.equal(
    decisionCode(request(), { requestId: 'WRONG', decision: 'approve' }),
    'approval.decision_wrong_request',
  );
  assert.equal(
    decisionCode(request({ state: 'approved' }), { requestId: 'apr_1', decision: 'approve' }),
    'approval.decision_already_final',
  );
  // The state machine and the widget agree: the code of `applyDecision` is the code of
  // `decisionCode` for the same request and decision.
  const wrong = applyDecision(request(), { requestId: 'WRONG', decision: 'approve' }, (x) => x);
  assert.equal(wrong.code, decisionCode(request(), { requestId: 'WRONG', decision: 'approve' }));
});

test('applyDecision routes mutation through the callback and never mutates the input', () => {
  const input = request();
  const captured = [];
  const onTransition = (r) => {
    captured.push(r);
    return r;
  };
  const r = applyDecision(input, { requestId: 'apr_1', decision: 'request_changes', comment: 'needs more data' }, onTransition);
  assert.equal(r.ok, true);
  assert.equal(r.request.state, 'requested_changes');
  assert.equal(r.request.comment, 'needs more data');
  assert.deepEqual(captured, [r.request]);
  // The caller's original object is untouched.
  assert.equal(input.state, 'pending');
  assert.equal(input.comment, undefined);
});

test('mayDecide is true only for an open request', () => {
  assert.equal(mayDecide(request()), true);
  assert.equal(mayDecide(null), false);
  assert.equal(mayDecide(request({ state: 'approved' })), false);
});

test('pendingApprovers lists approvers who have not yet decided', () => {
  assert.deepEqual(pendingApprovers(request(), []), ['usr_2', 'usr_3']);
  assert.deepEqual(pendingApprovers(request(), ['usr_2']), ['usr_3']);
  assert.deepEqual(pendingApprovers(request(), ['usr_2', 'usr_3']), []);
});
