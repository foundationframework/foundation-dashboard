"use client";

/**
 * Record page state surface — PLT-W1-61.
 *
 * Every record page has to render five states (loading / empty / error / forbidden /
 * success) and the contract (section 0) makes that a hard rule. Until now the package
 * shipped the *state data* (`page-state.ts`) but no surface that renders it, so the
 * accessibility contract of the states could not be checked by any test — the states were
 * only reachable as data. This module is that surface.
 *
 * Accessibility:
 * - loading is a polite live region (`role="status"`) with `aria-busy`, so a screen reader
   announces that the record is on its way without interrupting the user;
 * - empty is a polite live region as well — an empty record is not an error;
 * - error and forbidden are assertive (`role="alert"`), because the user asked for a record
 * that is not there and needs to know now;
 * - a field that failed validation renders its error text under a stable id; the host points
 *   its control at that id with `aria-describedby` and marks it with `aria-invalid`, so the
 *   message is read with the field and not on its own.
 *
 * Every string comes from the i18n runtime (`useUi().translate`) or from a `label` /
 * `labelKey` prop. The fallback of the state is the key of the shared message catalogue
 * (`statusMessageKey`), so this package ships no English text of its own.
 */
import { createElement, type ReactElement, type ReactNode } from 'react';

import { useUi } from '@ottili/foundation-ui/theme';

import { statusMessageKey } from './page-state.js';
import type { RecordPageState } from './types.js';

/**
 * A field of the record that failed validation.
 *
 * The region owns the *message*, the host owns the *control*: the region renders the message
 * under a stable id and the host points its control at that id with `aria-describedby` and marks
 * it with `aria-invalid`. A region that also rendered a control would ship a second, unbound
 * input for every invalid field — with a duplicate id and a value the host never sees.
 */
export interface RecordInvalidField {
  /** The field id; the error message gets the id `invalidFieldErrorId(id)`. */
  readonly id: string;
  /** The visible label of the field. */
  readonly label: string;
  /** The validation message, read with the field through `aria-describedby`. */
  readonly message: string;
}

/** Props of the record page state surface. */
export interface RecordStateRegionProps {
  /** The page state; `success` renders `children`. */
  readonly state: RecordPageState;
  /** The message key of the state. */
  readonly labelKey?: string;
  /** The message of the state; wins over `labelKey`. */
  readonly label?: string;
  /** The fields that failed validation; they are rendered inside the error state. */
  readonly invalid?: readonly RecordInvalidField[];
  /** Called when the user asks to retry; without it no retry button is rendered. */
  readonly onRetry?: () => void;
  /** The label key of the retry button. */
  readonly retryLabelKey?: string;
  /** The label of the retry button; wins over `retryLabelKey`. */
  readonly retryLabel?: string;
  /** The record itself; rendered when the state is `success`. */
  readonly children?: ReactNode;
}

/**
 * The element id of the error text of an invalid field.
 *
 * The host binds the same id on its control through `aria-describedby`, so the message is read
 * with the field and not on its own.
 */
export function invalidFieldErrorId(fieldId: string): string {
  return `ottili-record-field-error-${fieldId}`;
}

/**
 * Render the state of a record page.
 *
 * The component owns the semantics of the states (live region, `aria-busy`, `aria-invalid`),
 * never the policy: what a state means for a product is decided by the host that builds the
 * `RecordPageState`.
 */
export function RecordStateRegion(props: RecordStateRegionProps): ReactElement {
  const { translate } = useUi();
  const { state } = props;

  if (state.status === 'success') {
    return createElement('div', { className: 'ottili-record-state is-success' }, props.children);
  }

  const message =
    props.label ??
    (props.labelKey !== undefined
      ? translate(props.labelKey)
      : (state.error?.message ?? translate(statusMessageKey(state.status))));
  const assertive = state.status === 'error' || state.status === 'forbidden';

  const invalidFields = (props.invalid ?? []).map((field) =>
    createElement(
      'div',
      { key: field.id, className: 'ottili-record-state__field' },
      createElement('span', { className: 'ottili-record-state__field-label' }, field.label),
      createElement(
        'p',
        { id: invalidFieldErrorId(field.id), className: 'ottili-record-state__field-error' },
        field.message,
      ),
    ),
  );

  const retry =
    props.onRetry === undefined
      ? null
      : createElement(
          'button',
          {
            type: 'button',
            className: 'ottili-record-state__retry',
            onClick: props.onRetry,
          },
          props.retryLabel ??
            (props.retryLabelKey !== undefined
              ? translate(props.retryLabelKey)
              : translate('foundation.action.retry')),
        );

  return createElement(
    'div',
    {
      className: `ottili-record-state is-${state.status}`,
      role: assertive ? 'alert' : 'status',
      'aria-busy': state.status === 'loading' ? true : undefined,
    },
    createElement('p', { className: 'ottili-record-state__message' }, message),
    state.status === 'error' && state.error !== undefined
      ? createElement(
          'p',
          { className: 'ottili-record-state__code' },
          state.error.code,
        )
      : null,
    ...invalidFields,
    retry,
  );
}