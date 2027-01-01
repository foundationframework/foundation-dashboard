"use client";

/**
 * Approvals widget chrome — PLT-W1-61.
 *
 * The widget *shape* lives in `approvals-widget.ts` (the tally, the action list, the verdict
 * and the busy flag); this module renders that shape. The two are separated on purpose: the
 * shape is pure data and node-testable, the chrome is the accessible surface.
 *
 * Accessibility:
 * - the three actions are real buttons in the canonical order (approve / reject / request
 *   changes), so a keyboard user reaches them in the same order as a screen reader user
 *   reads them;
 * - a disabled action is *explained*, not hidden: the reason is rendered and referenced
 *   through `aria-describedby`, so the reason is announced with the button;
 * - the id of a reason is unique per widget instance, so a page with two widgets has no
 *   duplicated id and no broken description;
 * - the region is `aria-busy` while a decision is in flight.
 *
 * The workflow itself (who may approve, the quorum, the audit events) is UNVERIFIED policy —
 * see docs/gaps/PLT-W1-61.md. This component never decides; it renders the state it is given
 * and routes the decision to the host.
 */
import { createElement, useId, type ReactElement } from 'react';

import { useUi } from '@ottili/foundation-ui/theme';

import type { ApprovalAction, ApprovalsWidgetState } from './approvals-widget.js';

/** Props of the approvals widget chrome. */
export interface ApprovalsWidgetViewProps {
  /** The widget state; build it with `widgetState()`. */
  readonly state: ApprovalsWidgetState;
  /** Called with the action the user chose; a disabled action is never reported. */
  readonly onDecision?: (action: ApprovalAction) => void;
  /** The accessible name of the widget. */
  readonly labelKey?: string;
  /** The accessible name of the widget; wins over `labelKey`. */
  readonly label?: string;
  /** The label key of the pending line. */
  readonly pendingLabelKey?: string;
}

/**
 * The element id of the reason of an action.
 *
 * The id is derived from React's `useId`, so two widgets on one page never share the id of a
 * reason: a duplicated id would break the `aria-describedby` of both buttons.
 */
function reasonId(scope: string, action: ApprovalAction): string {
  return `${scope}-reason-${action}`;
}

/**
 * Render the approvals widget.
 *
 * Every decision leaves through `onDecision`; the component never mutates the request.
 */
export function ApprovalsWidgetView(props: ApprovalsWidgetViewProps): ReactElement {
  const { translate } = useUi();
  const { state } = props;
  const scope = useId();

  const label =
    props.label ??
    (props.labelKey !== undefined
      ? translate(props.labelKey)
      : translate('foundation.records.actions'));

  const actions = state.actions.map((action) => {
    const reason =
      action.reasonKey !== undefined ? translate(action.reasonKey) : undefined;
    return createElement(
      'div',
      { key: action.action, className: 'ottili-approvals-widget__action' },
      createElement(
        'button',
        {
          type: 'button',
          className: 'ottili-approvals-widget__button',
          disabled: action.disabled,
          'aria-describedby': reason === undefined ? undefined : reasonId(scope, action.action),
          onClick: () => {
            if (action.disabled) return;
            props.onDecision?.(action.action);
          },
        },
        translate(action.labelKey),
      ),
      reason === undefined
        ? null
        : createElement(
            'p',
            { id: reasonId(scope, action.action), className: 'ottili-approvals-widget__reason' },
            reason,
          ),
    );
  });

  // Without a request there is no tally: the widget says "0 of 0 approved, 0 open", which is
  // noise. The disabled actions already carry the reason ("no approval is pending").
  const pending =
    state.request === null
      ? null
      : createElement(
          'p',
          { className: 'ottili-approvals-widget__pending' },
          translate(props.pendingLabelKey ?? 'record.approval.pending', {
            decided: state.decidedCount,
            total: state.totalCount,
            pending: state.pendingCount,
          }),
        );

  const verdict =
    state.verdictKey === undefined
      ? null
      : createElement(
          'p',
          { className: 'ottili-approvals-widget__verdict' },
          translate(state.verdictKey),
        );

  return createElement(
    'section',
    {
      className: 'ottili-approvals-widget',
      'aria-label': label,
      'aria-busy': state.busy,
    },
    verdict,
    pending,
    createElement('div', { className: 'ottili-approvals-widget__actions' }, ...actions),
  );
}