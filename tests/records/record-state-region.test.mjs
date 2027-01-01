/**
 * PLT-W1-61 — the record page state surface.
 *
 * Node lane: the region is rendered to static markup, so the semantics (live region, aria-busy,
 * aria-invalid, the retry affordance) are asserted without a browser.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  RecordStateRegion,
  invalidFieldErrorId,
  empty,
  error,
  forbidden,
  loading,
} from '../../dist/records/index.js';

const markup = (element) => renderToStaticMarkup(element);

test('loading is a polite live region that announces the catalogue text', () => {
  const html = markup(createElement(RecordStateRegion, { state: loading() }));
  assert.match(html, /role="status"/);
  assert.match(html, /aria-busy="true"/);
  // The message is the key of the shared catalogue, translated by the i18n runtime.
  assert.match(html, /Loading/);
  // The raw key must not reach the DOM: a missing catalogue entry would be read out loud.
  assert.ok(!html.includes('foundation.state.loading.title'), 'the raw key must not reach the DOM');
});

test('error and forbidden are assertive and carry the machine-readable code', () => {
  const failed = markup(createElement(RecordStateRegion, { state: error('record.validation_failed') }));
  assert.match(failed, /role="alert"/);
  assert.match(failed, /record\.validation_failed/);
  // Without a message of the host the surface announces the shared state title.
  assert.match(failed, /Something went wrong/);

  const denied = markup(createElement(RecordStateRegion, { state: forbidden() }));
  assert.match(denied, /role="alert"/);
  assert.match(denied, /You do not have access/);
});

test('empty is a polite live region, not an error', () => {
  const html = markup(createElement(RecordStateRegion, { state: empty() }));
  assert.match(html, /role="status"/);
  assert.ok(!html.includes('role="alert"'));
});

test('the retry affordance appears only when the host offers one', () => {
  const withRetry = markup(
    createElement(RecordStateRegion, { state: error('x.y'), onRetry: () => {} }),
  );
  assert.match(withRetry, /<button/);
  assert.match(withRetry, /Try again/);

  const withoutRetry = markup(createElement(RecordStateRegion, { state: error('x.y') }));
  assert.ok(!withoutRetry.includes('<button'));
});

test('an invalid field renders its message under the id the host points at', () => {
  const html = markup(
    createElement(RecordStateRegion, {
      state: error('record.validation_failed', 'The name is required.'),
      invalid: [{ id: 'name', label: 'Name', message: 'The name is required.' }],
    }),
  );
  assert.match(html, new RegExp(`id="${invalidFieldErrorId('name')}"`));
  assert.match(html, /The name is required\./);
  assert.match(html, />Name</);
  // The region owns the message, the host owns the control: a second, unbound input would
  // duplicate the id of the host's field and show a value the host never sees.
  assert.ok(!html.includes('<input'), 'the region must not render a control of its own');
});

test('invalidFieldErrorId is stable and names the field', () => {
  assert.equal(invalidFieldErrorId('name'), 'ottili-record-field-error-name');
  assert.equal(invalidFieldErrorId('amount'), 'ottili-record-field-error-amount');
});
