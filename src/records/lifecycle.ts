// @ottili/foundation-dashboard — subpath "./records/lifecycle"
//
// Pure lifecycle + approval logic for record pages. No React, no DOM, no global state —
// importable from both the node test lane and the browser bundle, and tree-shakeable.
//
// The approval workflow state machine is UNVERIFIED policy (see docs/gaps/PLT-W1-61.md,
// UNVERIFIED). Everything here is therefore a *configurable shape*: transitions are declared
// by the caller's `RecordLifecycleConfig` and never inferred, and every decision is routed
// through a callback so the policy can be signed off by a tax adviser or lawyer without a
// code change.

import type {
  ApprovalDecision,
  ApprovalDecisionResult,
  ApprovalRequest,
  RecordLifecycleConfig,
  RecordLifecycleState,
  RecordLifecycleTransition,
} from './types.js';

/** The transitions that apply at a given state, in declaration order. */
export function transitionsFrom(
  config: RecordLifecycleConfig,
  state: RecordLifecycleState,
): readonly RecordLifecycleTransition[] {
  return config.transitions.filter((transition) => transition.from === state);
}

/** Whether a transition is declared by the config (declared, not inferred). */
export function canTransition(
  config: RecordLifecycleConfig,
  from: RecordLifecycleState,
  to: RecordLifecycleState,
): boolean {
  return config.transitions.some((transition) => transition.from === from && transition.to === to);
}

/** The next state, or null when the config declares no transition out of `from`. */
export function nextState(
  config: RecordLifecycleConfig,
  from: RecordLifecycleState,
  to: RecordLifecycleState,
): RecordLifecycleState | null {
  return canTransition(config, from, to) ? to : null;
}

/**
 * The catalogue key that announces a lifecycle state.
 *
 * A state is never announced with its internal token: the translator would read
 * `requested_changes` out loud, in every language. The key is the one of the shared catalogue
 * where the shared catalogue carries the state, and the one of the record catalogue
 * otherwise.
 */
const STATE_MESSAGE_KEYS: Readonly<Record<RecordLifecycleState, string>> = {
  draft: 'foundation.status.draft',
  pending: 'foundation.status.pending',
  submitted: 'record.state.submitted',
  approved: 'foundation.status.approved',
  rejected: 'foundation.status.rejected',
  requested_changes: 'record.state.requested_changes',
  cancelled: 'foundation.status.cancelled',
  archived: 'record.state.archived',
};

/** The catalogue key that announces a lifecycle state. */
export function stateMessageKey(state: RecordLifecycleState): string {
  return STATE_MESSAGE_KEYS[state];
}

/**
 * The catalogue key of the label of a state.
 *
 * The key the config declares wins; the key of the state is the fallback. The internal token
 * of the state is never returned — a chip that reads "requested_changes" shows a machine
 * name where a word belongs.
 */
export function stateLabel(
  config: RecordLifecycleConfig,
  state: RecordLifecycleState,
): string {
  return config.stateLabels[state] ?? stateMessageKey(state);
}

/** The chip colour class for a state, falling back to `neutral`. */
export function stateColor(
  config: RecordLifecycleConfig,
  state: RecordLifecycleState,
): string {
  return config.stateColors[state] ?? 'neutral';
}

/**
 * Resolve the approval request that should be shown for a record, or null when the record has
 * no pending approval. The lookup is a plain array scan over the caller's data — this module
 * owns no store, no fetch and no side effect.
 */
export function approvalForRecord(
  requests: readonly ApprovalRequest[],
  recordId: string,
): ApprovalRequest | null {
  return requests.find((request) => request.recordId === recordId) ?? null;
}

/**
 * Apply a decision to a request and return the outcome.
 *
 * `onTransition` is the only hook that can mutate state; this function is pure over the
 * request and the decision, so the same call is idempotent when the caller re-applies the
 * resulting request. `code` is set when the decision is not legal for the request's current
 * state (the caller renders it through the i18n catalogue rather than throwing).
 */
export function applyDecision(
  request: ApprovalRequest,
  decision: ApprovalDecision,
  onTransition: (request: ApprovalRequest) => ApprovalRequest,
): ApprovalDecisionResult {
  const code = decisionCode(request, decision);
  if (code !== undefined) return { ok: false, request, code };
  const nextStateByDecision: Record<ApprovalDecision['decision'], ApprovalRequest['state']> = {
    approve: 'approved',
    reject: 'rejected',
    request_changes: 'requested_changes',
  };
  const updated: ApprovalRequest = {
    ...request,
    state: nextStateByDecision[decision.decision],
    ...(decision.comment === undefined ? {} : { comment: decision.comment }),
  };
  return { ok: true, request: onTransition(updated) };
}

/**
 * The machine-readable code of a decision that is not legal for the request, or `undefined`
 * when the decision may be applied.
 *
 * One rule for the two modules that decide: the state machine (`applyDecision`) and the
 * widget (`submitDecision`) have to agree on what is legal, or the widget reports a decision
 * that the state machine refuses.
 */
export function decisionCode(
  request: ApprovalRequest,
  decision: ApprovalDecision,
): string | undefined {
  if (decision.requestId !== request.id) return 'approval.decision_wrong_request';
  if (request.state !== 'pending') return 'approval.decision_already_final';
  return undefined;
}

/** Whether the caller may act on a request (the request exists and is still open). */
export function mayDecide(request: ApprovalRequest | null): boolean {
  return request !== null && request.state === 'pending';
}

/** The set of approvers still owed a decision, for the widget's "N people have not voted" line. */
export function pendingApprovers(request: ApprovalRequest, decided: readonly string[]): readonly string[] {
  return request.approverIds.filter((id) => !decided.includes(id));
}
