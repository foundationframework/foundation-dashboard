/**
 * PLT-W1-61 — the accessibility audit of the record pages.
 *
 * axe-core runs over the nine states a record page can be in: loading, empty, error,
 * disabled, invalid, selected, busy, forced colours and reduced motion. A state is only
 * audited when it is really in that state — the media states prove that the emulation is
 * active, and the invalid and busy states are rendered from the shipped components.
 *
 * The colour-contrast rule needs a real browser and stays "incomplete" in jsdom; Chromium
 * cannot start on this host (16 shared libraries are missing — see docs/gaps/PLT-W1-61.md,
 * GAP-BROWSER), so the contrast is verified by the rule that the components carry no inline
 * colour at all and leave the palette to the user agent.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { installDom, installMedia, repoRoot, resolveJsdom, SHELL } from './dom-harness.mjs';
import {
  ApprovalsWidgetView,
  RecordStateRegion,
  RecordView,
  empty,
  error,
  invalidFieldErrorId,
  loading,
  widgetState,
} from '../../dist/records/index.js';

const RECORD = { id: 'rec-1', name: 'Annual accounts 2026', status: 'approved' };
const COLUMNS = [
  { columnId: 'name', label: 'Name', visible: true, order: 0 },
  { columnId: 'status', label: 'Status', visible: true, order: 1 },
];
const COMMENTS = [
  { id: 'c-1', author: 'Ada Lovelace', text: 'Looks good to me.', at: '21.10.2026' },
];
const EVENTS = [
  { id: 'e-1', type: 'record.created', createdAt: '2026-10-21T09:00:00Z', actorId: 'u-1' },
];
const ATTACHMENTS = [
  { id: 'a-1', name: 'accounts.pdf', kind: 'pdf', size: '1.2 MB', uploadedAt: '21.10.2026' },
];
const RELATED = [{ id: 'rel-1', name: 'Related record', status: 'approved' }];
const REQUEST = {
  id: 'ap-1',
  recordId: 'rec-1',
  state: 'pending',
  requesterId: 'u-1',
  approverIds: ['u-2', 'u-3'],
  createdAt: '2026-10-21T09:00:00Z',
};
const CONFIG = {
  states: [
    'draft',
    'pending',
    'submitted',
    'approved',
    'rejected',
    'requested_changes',
    'cancelled',
    'archived',
  ],
  transitions: [],
  stateLabels: {
    draft: 'Draft',
    pending: 'Pending',
    submitted: 'Submitted',
    approved: 'Approved',
    rejected: 'Rejected',
    requested_changes: 'Changes requested',
    cancelled: 'Cancelled',
    archived: 'Archived',
  },
  stateColors: {
    draft: 'neutral',
    pending: 'informative',
    submitted: 'informative',
    approved: 'healthy',
    rejected: 'critical',
    requested_changes: 'warning',
    cancelled: 'neutral',
    archived: 'neutral',
  },
};

/** The states a record page can be in; the audit has to cover exactly these. */
const REQUIRED_STATES = [
  'loading',
  'empty',
  'error',
  'disabled',
  'invalid',
  'selected',
  'busy',
  'forced-colours',
  'reduced-motion',
];

const markup = (element) => renderToStaticMarkup(element);

/** The record page of the fixtures, with the given tab selected. */
function recordPage(defaultTab) {
  return createElement(RecordView, {
    record: RECORD,
    header: {
      title: { columnId: 'name', label: 'Name', visible: true, order: 0 },
      identifier: { columnId: 'id', label: 'Identifier', visible: true, order: 0 },
      status: { columnId: 'status', label: 'Status', visible: true, order: 0 },
    },
    summary: { record: RECORD, fields: COLUMNS, label: 'Details' },
    related: { rows: RELATED, columns: COLUMNS, label: 'Related' },
    activity: { events: EVENTS, label: 'Activity' },
    attachments: { attachments: ATTACHMENTS, label: 'Attachments' },
    comments: { comments: COMMENTS, label: 'Comments' },
    actions: [{ id: 'publish', label: 'Publish', permission: 'record.publish' }],
    permissions: [],
    defaultTab,
  });
}

/** The same page with a disabled composer and an action the actor may not use. */
function disabledRecordPage() {
  return createElement(RecordView, {
    record: RECORD,
    header: {
      title: { columnId: 'name', label: 'Name', visible: true, order: 0 },
      identifier: { columnId: 'id', label: 'Identifier', visible: true, order: 0 },
      status: { columnId: 'status', label: 'Status', visible: true, order: 0 },
    },
    summary: { record: RECORD, fields: COLUMNS, label: 'Details' },
    related: { rows: RELATED, columns: COLUMNS, label: 'Related' },
    activity: { events: EVENTS, label: 'Activity' },
    attachments: { attachments: ATTACHMENTS, label: 'Attachments' },
    comments: { comments: COMMENTS, label: 'Comments', disabled: true },
    actions: [{ id: 'publish', label: 'Publish', permission: 'record.publish' }],
    permissions: [],
    defaultTab: 'comments',
  });
}

/** The nine states of the record page. */
function buildStates() {
  return [
    {
      id: 'loading',
      html: markup(createElement(RecordStateRegion, { state: loading(), label: 'Loading the record…' })),
    },
    {
      id: 'empty',
      html: markup(createElement(RecordStateRegion, { state: empty(), label: 'This record has no content yet.' })),
    },
    {
      id: 'error',
      html: markup(
        createElement(RecordStateRegion, {
          state: error('record.load_failed', 'The record could not be loaded.'),
          label: 'The record could not be loaded.',
          onRetry: () => {},
          retryLabel: 'Try again',
        }),
      ),
    },
    {
      id: 'disabled',
      html: markup(disabledRecordPage()),
    },
    {
      id: 'invalid',
      // The host owns the control, the region owns the message: the control points at the
      // message through `aria-describedby` and marks itself with `aria-invalid`.
      html: markup(
        createElement(
          'div',
          null,
          createElement('label', { htmlFor: 'name' }, 'Name'),
          createElement('input', {
            id: 'name',
            type: 'text',
            'aria-invalid': true,
            'aria-describedby': invalidFieldErrorId('name'),
          }),
          createElement(RecordStateRegion, {
            state: error('record.validation_failed', 'The name is required.'),
            label: 'The record has an invalid field.',
            invalid: [{ id: 'name', label: 'Name', message: 'The name is required.' }],
          }),
        ),
      ),
    },
    {
      id: 'selected',
      html: markup(recordPage('comments')),
    },
    {
      id: 'busy',
      html: markup(
        createElement(ApprovalsWidgetView, {
          state: widgetState(REQUEST, CONFIG, [], true),
          label: 'Approvals',
        }),
      ),
    },
    {
      id: 'forced-colours',
      html: markup(recordPage('summary')),
      media: ['forced-colors'],
    },
    {
      id: 'reduced-motion',
      html: markup(recordPage('summary')),
      media: ['prefers-reduced-motion'],
    },
  ];
}

test('the audit covers exactly the nine states of a record page', () => {
  assert.deepEqual(
    buildStates().map((state) => state.id),
    REQUIRED_STATES,
    'the audit does not cover the nine states of a record page',
  );
});

test('every state of the record page is free of serious and critical findings', async (t) => {
  const JSDOM = await resolveJsdom();
  const dom = new JSDOM(SHELL, { pretendToBeVisual: true, url: 'https://ottili.test/record/rec-1' });
  const window = installDom(dom.window);
  const axe = (await import('axe-core')).default;
  const states = buildStates();

  const target = window.document.getElementById('record-page');
  const findings = [];

  for (const state of states) {
    target.innerHTML = state.html;
    if (state.media !== undefined) {
      installMedia(window, state.media);
    }
    const results = await axe.run(window.document, { resultTypes: ['violations', 'incomplete'] });
    const serious = results.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical',
    );
    findings.push(
      `${state.id}: ${results.violations.length} violation(s), ` +
        `${results.incomplete.length} incomplete (${results.incomplete.map((entry) => entry.id).join(', ') || 'none'})`,
    );
    assert.deepEqual(
      results.violations.map((violation) => `${violation.id} (${violation.impact})`),
      [],
      `the "${state.id}" state has findings: ${results.violations
        .map((violation) => `${violation.id} (${violation.impact}) — ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`)
        .join(' | ')}`,
    );
    assert.deepEqual(serious, [], `the "${state.id}" state has serious findings`);

    if (state.id === 'forced-colours') {
      assert.equal(
        window.matchMedia('(forced-colors: active)').matches,
        true,
        'the forced-colours emulation is not active — the state would be vacuous',
      );
      const inlineColours = Array.from(target.querySelectorAll('[style]')).filter((element) =>
        /color|background/i.test(element.getAttribute('style') ?? ''),
      );
      assert.deepEqual(
        inlineColours.map((element) => element.outerHTML.slice(0, 120)),
        [],
        'the components carry inline colours, so the forced-colours palette would be overridden',
      );
    }

    if (state.id === 'reduced-motion') {
      assert.equal(
        window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        true,
        'the reduced-motion emulation is not active — the state would be vacuous',
      );
      const inlineMotion = Array.from(target.querySelectorAll('[style]')).filter((element) =>
        /animation|transition/i.test(element.getAttribute('style') ?? ''),
      );
      assert.deepEqual(
        inlineMotion.map((element) => element.outerHTML.slice(0, 120)),
        [],
        'the components carry inline animations, so the reduced-motion rule would be overridden',
      );
      // The authored stylesheet of the atoms is the contract; the copy in `dist` is missing
      // because the build of that package fails (docs/gaps/PLT-W1-61.md, GAP-UI-BUILD).
      const stylesheet = path.join(repoRoot, 'packages', 'foundation-ui', 'src', 'styles.css');
      assert.ok(
        fs.existsSync(stylesheet),
        'the stylesheet of the atoms is missing — the reduced-motion rule cannot be checked',
      );
      assert.match(
        fs.readFileSync(stylesheet, 'utf8'),
        /@media\s*\(prefers-reduced-motion/,
        'the stylesheet of the atoms does not honour prefers-reduced-motion',
      );
      t.diagnostic(
        `built stylesheet: ${fs.existsSync(path.join(repoRoot, 'packages', 'foundation-ui', 'dist', 'styles.css')) ? 'present' : 'missing (GAP-UI-BUILD)'}`,
      );
    }
  }

  t.diagnostic(findings.join('\n'));
});