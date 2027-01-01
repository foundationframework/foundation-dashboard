/**
 * PLT-W1-61 — approvals widget (approve / reject / request-changes).
 *
 * Node lane: the pure helpers in `src/records/approvals-widget.ts` are exercised directly.
 * The approval workflow state machine is UNVERIFIED policy (see docs/gaps/PLT-W1-61.md,
 * UNVERIFIED), so every assertion is over the *configurable shape*: the vote tally, the
 * disabled/enabled state of each action and the "N people have not voted" line are derived
 * from the caller's data, never from an inferred policy.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  widgetMayAct,
  decidedCount,
  actionStates,
  verdictKey,
  widgetState,
  submitDecision,
} from '../../dist/records/approvals-widget.js';
import { applyDecision } from '../../dist/records/lifecycle.js';

const CONFIG = {
  states: ['draft', 'pending', 'approved', 'rejected', 'requested_changes'],
  transitions: [
    { from: 'pending', to: 'approved', labelKey: 'record.transition.approve' },
    { from: 'pending', to: 'rejected', labelKey: 'record.transition.reject' },
    { from: 'pending', to: 'requested_changes', labelKey: 'record.transition.request_changes' },
  ],
  stateLabels: { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', requested_changes: 'Changes requested' },
  stateColors: { pending: 'informative', approved: 'healthy', rejected: 'critical', requested_changes: 'warning' },
};

const request = (over = {}) => ({
  id: 'apr_1',
  recordId: 'rec_1',
  state: 'pending',
  requesterId: 'usr_1',
  approverIds: ['usr_2', 'usr_3', 'usr_4'],
  createdAt: '2026-10-16T00:00:00.000Z',
  ...over,
});

test('widgetMayAct mirrors mayDecide: true only for an open request', () => {
  assert.equal(widgetMayAct(request()), true);
  assert.equal(widgetMayAct(null), false);
  assert.equal(widgetMayAct(request({ state: 'approved' })), false);
});

test('decidedCount counts approvers who have recorded a decision', () => {
  assert.equal(decidedCount(request(), ['usr_2']), 1);
  assert.equal(decidedCount(request(), ['usr_2', 'usr_3']), 2);
  assert.equal(decidedCount(request(), ['usr_9']), 0);
});

test('actionStates enable actions only for an open, non-busy request', () => {
  const actions = actionStates(request(), CONFIG, ['usr_2']);
  assert.equal(actions.length, 3);
  assert.equal(actions[0].action, 'approve');
  assert.equal(actions[0].disabled, false);
  assert.equal(actions[1].action, 'reject');
  assert.equal(actions[2].action, 'request_changes');
  // The action labels are keys of the shared catalogue, so the chrome never renders a literal.
  assert.equal(actions[0].labelKey, 'foundation.platform.approval.approve');
  assert.equal(actions[1].labelKey, 'foundation.platform.approval.deny');
  // request-changes carries the "others still pending" hint while approvers remain.
  assert.equal(actions[2].reasonKey, 'record.approval.others_pending');

  const none = actionStates(null, CONFIG, []);
  assert.equal(none[0].disabled, true);
  assert.equal(none[0].reasonKey, 'record.approval.none_pending');

  const busy = actionStates(request(), CONFIG, [], true);
  assert.equal(busy[0].disabled, true);
  assert.equal(busy[0].reasonKey, 'record.approval.busy');
});

test('a finalised request disables its actions and explains why', () => {
  const decided = actionStates(request({ state: 'approved' }), CONFIG, ['usr_2', 'usr_3', 'usr_4']);
  for (const action of decided) {
    assert.equal(action.disabled, true);
    // A disabled action is explained, never hidden: the reason is the verdict of the request.
    assert.equal(action.reasonKey, 'foundation.status.approved');
  }
});

test('actionStates uses the label of the config when the product names its actions', () => {
  const config = { ...CONFIG, approvalActionLabels: { request_changes: 'record.approval.action.rework' } };
  const actions = actionStates(request(), config, []);
  assert.equal(actions[2].labelKey, 'record.approval.action.rework');
  // An action the config does not name keeps the key of the shared catalogue.
  assert.equal(actions[0].labelKey, 'foundation.platform.approval.approve');
  assert.equal(actions[1].labelKey, 'foundation.platform.approval.deny');
});

test('verdictKey maps a finalised request to a catalogue key and is undefined while open', () => {
  assert.equal(verdictKey(request({ state: 'approved' })), 'foundation.status.approved');
  assert.equal(verdictKey(request({ state: 'rejected' })), 'foundation.status.rejected');
  assert.equal(verdictKey(request({ state: 'requested_changes' })), 'record.approval.verdict.requested_changes');
  assert.equal(verdictKey(request()), undefined);
  assert.equal(verdictKey(null), undefined);
});

test('widgetState composes tally, actions and verdict from the caller data', () => {
  const state = widgetState(request(), CONFIG, ['usr_2']);
  assert.equal(state.decidedCount, 1);
  assert.equal(state.totalCount, 3);
  assert.equal(state.pendingCount, 2);
  assert.equal(state.verdictKey, undefined);
  assert.equal(state.busy, false);
  assert.equal(state.actions.length, 3);

  const finalised = widgetState(request({ state: 'approved' }), CONFIG, ['usr_2', 'usr_3']);
  assert.equal(finalised.verdictKey, 'foundation.status.approved');
  assert.equal(finalised.actions[0].disabled, true);
  assert.equal(finalised.actions[0].reasonKey, 'foundation.status.approved');
});

test('submitDecision rejects when there is no request to decide on, without faking one', () => {
  const out = submitDecision(null, { requestId: 'apr_1', decision: 'approve' }, () => ({ ok: true, request: request() }));
  assert.equal(out.ok, false);
  assert.equal(out.code, 'approval.no_request');
  // There is no request, so the result carries none: a placeholder would let a caller read
  // `result.request.state` and get `undefined` instead of a proof.
  assert.equal(out.result.request, null);
  assert.equal(out.result.ok, false);
});

test('submitDecision routes a legal decision through the callback and carries the result code', () => {
  const onDecision = (req, dec) => applyDecision(req, dec, (r) => r);
  const out = submitDecision(request(), { requestId: 'apr_1', decision: 'approve' }, onDecision);
  assert.equal(out.ok, true);
  assert.equal(out.result.request.state, 'approved');

  const wrong = submitDecision(request(), { requestId: 'WRONG', decision: 'approve' }, onDecision);
  assert.equal(wrong.ok, false);
  assert.equal(wrong.code, 'approval.decision_wrong_request');
});

test('submitDecision fails closed on a request that was decided in the meantime', () => {
  let called = false;
  const onDecision = (req, dec) => {
    called = true;
    return applyDecision(req, dec, (r) => r);
  };
  // The request was approved by somebody else while the widget was open: the widget refuses
  // the decision itself and never routes it to the host.
  const out = submitDecision(
    request({ state: 'approved' }),
    { requestId: 'apr_1', decision: 'approve' },
    onDecision,
  );
  assert.equal(out.ok, false);
  assert.equal(out.code, 'approval.decision_already_final');
  assert.equal(out.result.ok, false);
  assert.equal(out.result.request.state, 'approved');
  assert.equal(called, false, 'the refused decision reached the host');
});
