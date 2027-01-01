/**
 * PLT-W1-61 — document viewer (PDF/image) and print layout.
 *
 * Node lane: the pure helpers in `src/records/document-viewer.ts` are exercised directly.
 * The print layout is a description consumed by the host's print stylesheet; the actual
 * `window.print()` call and CSS are host-owned and out of scope for this module.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isInlineViewable,
  viewerKind,
  defaultPrintLayout,
  printActions,
  viewerDiffRows,
} from '../../dist/records/document-viewer.js';

const pdf = { id: 'att_1', name: 'spec.pdf', kind: 'pdf', size: 1024, mimeType: 'application/pdf', uploadedAt: '2026-10-16T00:00:00.000Z' };
const sheet = { id: 'att_2', name: 'budget.xlsx', kind: 'spreadsheet', size: 2048, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', uploadedAt: '2026-10-16T00:00:00.000Z' };
const img = { id: 'att_3', name: 'screenshot.png', kind: 'image', size: 512, mimeType: 'image/png', uploadedAt: '2026-10-16T00:00:00.000Z' };

test('isInlineViewable is true for pdf/image and false for download-only kinds', () => {
  assert.equal(isInlineViewable(pdf), true);
  assert.equal(isInlineViewable(img), true);
  assert.equal(isInlineViewable(sheet), false);
});

test('viewerKind mirrors the attachment kind', () => {
  assert.equal(viewerKind(pdf), 'pdf');
  assert.equal(viewerKind(sheet), 'spreadsheet');
});

test('defaultPrintLayout builds one section with header and timestamp on', () => {
  const layout = defaultPrintLayout('record.print.title', ['name', 'amount', 'status']);
  assert.equal(layout.titleKey, 'record.print.title');
  assert.equal(layout.sections.length, 1);
  assert.deepEqual(layout.sections[0].fields, ['name', 'amount', 'status']);
  assert.equal(layout.showHeader, true);
  assert.equal(layout.showTimestamp, true);
  assert.equal(layout.footerKeys[0], 'record.print.footer.generated');
  // The heading is a key of the shared catalogue.
  assert.equal(layout.sections[0].headingKey, 'foundation.records.details');
});

test('printActions are emitted in canonical open/download/print order', () => {
  const actions = printActions(pdf);
  assert.equal(actions.length, 3);
  assert.equal(actions[0].kind, 'open');
  assert.equal(actions[1].kind, 'download');
  assert.equal(actions[2].kind, 'print');
  assert.equal(actions[2].attachment.id, 'att_1');
  // The download action reuses the shared catalogue key of the attachments panel.
  assert.equal(actions[1].labelKey, 'foundation.records.download');
});

test('viewerDiffRows tag the rows that changed and leave the unchanged ones untagged', () => {
  const rows = viewerDiffRows([
    { field: 'name', before: 'a', after: 'b' },
    { field: 'status', before: 'draft', after: 'approved' },
    { field: 'owner', before: 'usr_1', after: 'usr_1' },
  ]);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].field, 'name');
  assert.equal(rows[0].changed, true);
  assert.equal(rows[1].after, 'approved');
  assert.equal(rows[1].changed, true);
  // A row whose values are equal is not changed — the host collapses exactly these rows.
  assert.equal(rows[2].changed, false);
  assert.equal(rows[2].before, 'usr_1');
});
