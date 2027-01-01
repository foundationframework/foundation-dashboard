// @ottili/foundation-dashboard — subpath "./records/document-viewer"
//
// Document viewer (PDF/image) and print layout for record pages. Pure, no DOM at import
// time, no global state, tree-shakeable named exports — importable from both the node test
// lane and the browser bundle.
//
// The print layout is a *description* of how to lay a record page out for printing; the host
// owns the actual print stylesheet and the `window.print()` call. Nothing here is certified
// policy — see docs/gaps/PLT-W1-61.md (UNVERIFIED).

import type {
  DocumentViewerProps,
  RecordAttachment,
  RecordFieldDiff,
} from './types.js';
import { sameValue } from './versions.js';

/** The kinds a document viewer can render inline, as opposed to download-only. */
export type DocumentViewerKind = 'pdf' | 'image' | 'document' | 'spreadsheet' | 'other';

/** Whether the viewer can render this attachment inline (pdf/image) vs. download-only. */
export function isInlineViewable(attachment: RecordAttachment): boolean {
  return attachment.kind === 'pdf' || attachment.kind === 'image';
}

/** The resolved viewer kind for an attachment, falling back to its declared `kind`. */
export function viewerKind(attachment: RecordAttachment): DocumentViewerKind {
  return attachment.kind as DocumentViewerKind;
}

/** A single print section: a heading and the fields rendered under it. */
export interface PrintSection {
  readonly headingKey: string;
  readonly fields: readonly string[];
}

/** The print layout description a record page passes to the host's print stylesheet. */
export interface PrintLayout {
  readonly titleKey: string;
  readonly sections: readonly PrintSection[];
  readonly footerKeys: readonly string[];
  readonly showHeader: boolean;
  readonly showTimestamp: boolean;
}

/** Build a default print layout from a flat field list (one section, header + timestamp on). */
export function defaultPrintLayout(titleKey: string, fields: readonly string[]): PrintLayout {
  return {
    titleKey,
    sections: [{ headingKey: 'foundation.records.details', fields }],
    footerKeys: ['record.print.footer.generated'],
    showHeader: true,
    showTimestamp: true,
  };
}

/** A named print action the host can offer from the viewer chrome. */
export interface PrintAction {
  readonly kind: 'print' | 'download' | 'open';
  readonly labelKey: string;
  readonly attachment: RecordAttachment;
}

/** Build the print/download/open actions for an attachment, in canonical order. */
export function printActions(attachment: RecordAttachment): readonly PrintAction[] {
  return [
    { kind: 'open', labelKey: 'record.viewer.action.open', attachment },
    { kind: 'download', labelKey: 'foundation.records.download', attachment },
    { kind: 'print', labelKey: 'record.viewer.action.print', attachment },
  ];
}

/** A diff row rendered inside the document viewer's embedded diff mode. */
export interface ViewerDiffRow {
  readonly field: string;
  readonly before: unknown;
  readonly after: unknown;
  readonly changed: boolean;
}

/**
 * Wrap field diffs for the viewer, tagging the rows that actually changed.
 *
 * The flag is computed from the values, with the same rule the diff itself uses, so a host that
 * collapses the unchanged rows collapses exactly the rows that did not move. Tagging every row
 * as changed would make the flag a lie.
 */
export function viewerDiffRows(diffs: readonly RecordFieldDiff[]): readonly ViewerDiffRow[] {
  return diffs.map((d) => ({
    field: d.field,
    before: d.before,
    after: d.after,
    changed: !sameValue(d.before, d.after),
  }));
}

/** The props the host passes to the document viewer; derived from the typed contract. */
export type DocumentViewerHostProps = DocumentViewerProps & {
  readonly layout?: PrintLayout;
  readonly onAction?: (action: PrintAction) => void;
};
