/**
 * PLT-W1-61 — the chrome of the approvals widget.
 *
 * Node lane: the component is rendered to static markup, so the semantics (the buttons, the
 * explanation of a disabled action, the tally line and the ids of the reasons) are asserted
 * without a browser.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { ApprovalsWidgetView, widgetState } from '../../dist/records/index.js';

const CONFIG = {
  states: ['draft', 'pending', 'approved', 'rejected', 'requested_changes'],
  transitions: [],
  stateLabels: { pending: 'Pending', approved: 'Approved' },
  stateColors: { pending: 'informative', approved: 'healthy' },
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

const markup = (element) => renderToStaticMarkup(element);
const idsOf = (html) => [...html.matchAll(/id="([^"]+)"/g)].map((match) => match[1]);

test('without a request the widget explains itself and announces no tally of zeros', () => {
  const html = markup(createElement(ApprovalsWidgetView, { state: widgetState(null, CONFIG, []) }));
  assert.ok(
    !html.includes('ottili-approvals-widget__pending'),
    'a widget without a request must not announce "0 of 0 approved"',
  );
  assert.match(html, /disabled=""/, 'the actions of a request that does not exist are disabled');
  assert.match(html, /ottili-approvals-widget__reason/, 'the reason of a disabled action is missing');
});

test('with a request the widget announces the tally and the shared action labels', () => {
  const html = markup(
    createElement(ApprovalsWidgetView, { state: widgetState(request(), CONFIG, ['usr_2']) }),
  );
  assert.match(html, /ottili-approvals-widget__pending/);
  // The labels of the approve/reject actions are keys of the shared catalogue, so the chrome
  // renders the translated text and not the key.
  assert.match(html, />Approve</);
  assert.match(html, />Deny</);
});

test('two widgets on one page never share the id of a reason', () => {
  const html = markup(
    createElement(
      'div',
      null,
      createElement(ApprovalsWidgetView, { state: widgetState(request(), CONFIG, ['usr_2']) }),
      createElement(ApprovalsWidgetView, { state: widgetState(request(), CONFIG, ['usr_2']) }),
    ),
  );
  const ids = idsOf(html);
  assert.ok(ids.length > 0, 'the widget renders no id at all');
  assert.equal(ids.length, new Set(ids).size, `the ids are used twice: ${ids.join(', ')}`);
});

test('a disabled action points at the reason that explains it', () => {
  const html = markup(
    createElement(ApprovalsWidgetView, {
      state: widgetState(request({ state: 'approved' }), CONFIG, ['usr_2']),
    }),
  );
  const describedBy = /aria-describedby="([^"]+)"/.exec(html);
  assert.ok(describedBy !== null, 'the disabled button has no aria-describedby');
  assert.ok(
    idsOf(html).includes(describedBy[1]),
    `the described element ${describedBy[1]} does not exist`,
  );
});
