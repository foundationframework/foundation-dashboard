// @ottili/foundation-dashboard — subpath "./records/page-state"
//
// The page-level state machine every record page must implement: loading / empty / error /
// forbidden / success. Pure, no DOM, no global state, so the same transitions drive both the
// browser page and its node-lane tests.
//
// The copy of a state is never a literal in this module: `statusMessageKey` returns the key of
// the shared message catalogue (`@ottili/foundation-design/messages`), and the surface renders it
// through `useUi().translate`. A state therefore speaks German and English without this package
// knowing a word of either language.

import type { RecordPageState, RecordPageStatus } from './types.js';

/** Build a success state from a loaded record. */
export function loaded<T>(record: T): RecordPageState<T> {
  return { status: 'success', record };
}

/** Build an empty state (the record exists but has no content to show). */
export function empty<T = Record<string, unknown>>(): RecordPageState<T> {
  return { status: 'empty' };
}

/**
 * Build an error state from a machine-readable code and an optional human message.
 *
 * The message is the copy of the *host*; without it the surface announces the state through the
 * catalogue, so this package ships no English text.
 */
export function error(code: string, message?: string): RecordPageState {
  return { status: 'error', error: message === undefined ? { code } : { code, message } };
}

/** Build a forbidden state (the caller lacks the permission to view this record). */
export function forbidden(code = 'record.forbidden'): RecordPageState {
  return { status: 'forbidden', error: { code } };
}

/** Build a loading state. */
export function loading<T = Record<string, unknown>>(): RecordPageState<T> {
  return { status: 'loading' };
}

/** Whether the page has a record to render. */
export function hasRecord<T>(state: RecordPageState<T>): state is RecordPageState<T> & { readonly record: T } {
  return state.status === 'success' && state.record !== undefined;
}

/**
 * The catalogue key that announces a page status in the live region.
 *
 * The four announceable states map onto the shared feature states of the Foundation catalogue, so
 * a record page says the same thing as every other surface of the product. `success` has no
 * message: the record itself is the message.
 */
const STATUS_MESSAGE_KEYS: Readonly<Record<Exclude<RecordPageStatus, 'success'>, string>> = {
  loading: 'foundation.state.loading.title',
  empty: 'foundation.state.empty.title',
  error: 'foundation.state.failed.title',
  forbidden: 'foundation.state.permission_denied.title',
};

/** The catalogue key of the message that announces a page status. */
export function statusMessageKey(status: Exclude<RecordPageStatus, 'success'>): string {
  return STATUS_MESSAGE_KEYS[status];
}
