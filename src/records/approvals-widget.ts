// @ottili/foundation-dashboard — subpath "./records/approvals-widget"
//
// Approvals widget (approve / reject / request-changes) for record pages. Pure, no DOM at
// import time, no global state, tree-shakeable named exports — importable from both the node
// test lane and the browser bundle.
//
// The approval workflow state machine is UNVERIFIED policy (see docs/gaps/PLT-W1-61.md,
// UNVERIFIED): who may approve/deny/request changes, the quorum rule and the audit events emitted
// on each transition are all configurable data. This module therefore owns only the *shape*
// of the widget — the vote tally, the "N people have not voted" line and the disabled/enabled
// state of each action — and never the policy. Every mutation is routed through the caller's
// `onDecision` callback so a tax adviser or lawyer can sign the policy off without a code change.

import type {
  ApprovalDecision,
  ApprovalDecisionResult,
  ApprovalRequest,
  RecordLifecycleConfig,
} from './types.js';
import { decisionCode, mayDecide, pendingApprovers } from './lifecycle.js';

/** The three actions the widget chrome offers, in canonical order. */
export type ApprovalAction = 'approve' | 'reject' | 'request_changes';

/** A labelled, possibly-disabled action the widget renders for one decision. */
export interface ApprovalActionState {
  readonly action: ApprovalAction;
  readonly labelKey: string;
  readonly disabled: boolean;
  readonly reasonKey?: string;
}

/** The full visual state of the approvals widget for one request. */
export interface ApprovalsWidgetState {
  readonly request: ApprovalRequest | null;
  readonly decidedCount: number;
  readonly totalCount: number;
  readonly pendingCount: number;
  readonly actions: readonly ApprovalActionState[];
  readonly verdictKey?: string;
  readonly busy: boolean;
}

/** Whether the caller may act on a request right now (request exists and is still open). */
export function widgetMayAct(request: ApprovalRequest | null): boolean {
  return mayDecide(request);
}

/** The catalogue key of each action, used when the config does not name one. */
const DEFAULT_ACTION_LABELS: Readonly<Record<ApprovalAction, string>> = {
  approve: 'foundation.platform.approval.approve',
  reject: 'foundation.platform.approval.deny',
  request_changes: 'record.approval.action.request_changes',
};

/**
 * The catalogue key of the label of an action.
 *
 * A product that names its actions differently declares them in `approvalActionLabels`; an
 * action the config does not name keeps the key of the shared catalogue.
 */
function actionLabelKey(config: RecordLifecycleConfig, action: ApprovalAction): string {
  return config.approvalActionLabels?.[action] ?? DEFAULT_ACTION_LABELS[action];
}

/** The number of approvers who have already recorded a decision. */
export function decidedCount(request: ApprovalRequest, decided: readonly string[]): number {
  return request.approverIds.filter((id) => decided.includes(id)).length;
}

/** Build the canonical action list for the widget chrome. */
export function actionStates(
  request: ApprovalRequest | null,
  config: RecordLifecycleConfig,
  decided: readonly string[],
  busy = false,
): readonly ApprovalActionState[] {
  const canAct = widgetMayAct(request);
  const pending = request ? pendingApprovers(request, decided) : [];
  const busyReason = busy ? 'record.approval.busy' : undefined;
  const base = (action: ApprovalAction, labelKey: string, reasonKey?: string): ApprovalActionState => {
    const resolvedReason = reasonKey !== undefined ? reasonKey : busyReason;
    return {
      action,
      labelKey,
      disabled: !canAct || busy,
      ...(resolvedReason !== undefined ? { reasonKey: resolvedReason } : {}),
    };
  };
  if (request === null) {
    return [
      base('approve', actionLabelKey(config, 'approve'), 'record.approval.none_pending'),
      base('reject', actionLabelKey(config, 'reject'), 'record.approval.none_pending'),
      base('request_changes', actionLabelKey(config, 'request_changes'), 'record.approval.none_pending'),
    ];
  }
  // A finalised request explains itself through its verdict: the button is disabled and the
  // reason says why ("Approved", "Rejected"), never a silent dead control.
  const finalReason = verdictKey(request);
  return [
    base('approve', actionLabelKey(config, 'approve'), finalReason),
    base('reject', actionLabelKey(config, 'reject'), finalReason),
    base(
      'request_changes',
      actionLabelKey(config, 'request_changes'),
      finalReason ?? (pending.length > 0 ? 'record.approval.others_pending' : undefined),
    ),
  ];
}

/** The visible verdict label for a finalised request, or undefined while still open. */
export function verdictKey(request: ApprovalRequest | null): string | undefined {
  if (request === null) return undefined;
  switch (request.state) {
    case 'approved':
      return 'foundation.status.approved';
    case 'rejected':
      return 'foundation.status.rejected';
    case 'requested_changes':
      return 'record.approval.verdict.requested_changes';
    default:
      return undefined;
  }
}

/** Compose the full widget state from the caller's data. Pure over its inputs. */
export function widgetState(
  request: ApprovalRequest | null,
  config: RecordLifecycleConfig,
  decided: readonly string[],
  busy = false,
): ApprovalsWidgetState {
  const totalCount = request ? request.approverIds.length : 0;
  const vk = verdictKey(request);
  return {
    request,
    decidedCount: request ? decidedCount(request, decided) : 0,
    totalCount,
    pendingCount: request ? pendingApprovers(request, decided).length : 0,
    actions: actionStates(request, config, decided, busy),
    ...(vk !== undefined ? { verdictKey: vk } : {}),
    busy,
  };
}

/** The outcome of submitting a decision through the widget; `ok` false carries a code. */
export interface WidgetDecisionOutcome {
  readonly ok: boolean;
  readonly result: ApprovalDecisionResult;
  readonly code?: string;
}

/** Submit a decision: validate the action is legal for the request, then route through callback. */
export function submitDecision(
  request: ApprovalRequest | null,
  decision: ApprovalDecision,
  onDecision: (req: ApprovalRequest, dec: ApprovalDecision) => ApprovalDecisionResult,
): WidgetDecisionOutcome {
  if (request === null) {
    // There is no request, so there is no request in the result either: a placeholder object
    // would let a caller read `result.request.state` and get `undefined` instead of a proof.
    return {
      ok: false,
      result: { ok: false, request: null, code: 'approval.no_request' },
      code: 'approval.no_request',
    };
  }
  // The widget fails closed: a decision for another request, or for a request that was
  // decided in the meantime, is refused here and never reaches the host. The rule is the one
  // of the state machine (`decisionCode`), so the widget and the state machine agree.
  const code = decisionCode(request, decision);
  if (code !== undefined) {
    return {
      ok: false,
      result: { ok: false, request, code },
      code,
    };
  }
  const result = onDecision(request, decision);
  return {
    ok: result.ok,
    result,
    ...(result.code !== undefined ? { code: result.code } : {}),
  };
}
