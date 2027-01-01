// @ottili/foundation-dashboard — subpath "./records"
//
// Record-page patterns (PLT-W1-61): sectioned detail, activity/audit timeline with entries
// and actors, comments with @mentions, attachments, related records, lifecycle chips and
// transitions, an approvals widget (approve/reject/request-changes), a version/diff viewer,
// a document viewer (PDF/image) and a print layout.
//
// These are *product-level* record pages built on top of the presentational atoms in
// @ottili/foundation-ui/records (RecordHeader, FieldGroup, RelatedList, Activity, Audit,
// Attachments, Comments, Actions, RecordView). This package owns the orchestration, the
// lifecycle/approval state machine, the document/version surfaces and the page states; the
// UI package owns the presentational atoms and is never re-implemented here.
//
// All shapes below are configurable data, never certified policy. The approval workflow state
// machine, transition rules, who may approve/deny/request changes and the audit events emitted
// on each transition are UNVERIFIED and are documented in docs/gaps/PLT-W1-61.md — they are
// wired through callbacks and a config object so a tax adviser or lawyer can sign them off
// later without a code change.
//
// JSX-free, named exports only, no wildcard re-export (ch. 14).

/** The lifecycle states a record page advertises as chips. */
import type { ReactNode } from 'react';

import type { RecordColumnConfiguration } from '@ottili/foundation-ui/records';
// `PrintSection` is declared by the document-viewer module. Without this import the emitted
// declaration file references a type a consumer cannot resolve.
import type { PrintSection } from './document-viewer.js';

export type RecordLifecycleState =
  | 'draft'
  | 'pending'
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'requested_changes'
  | 'cancelled'
  | 'archived';

/** A single legal lifecycle transition, declared by the product's config, never inferred. */
export interface RecordLifecycleTransition {
  readonly from: RecordLifecycleState;
  readonly to: RecordLifecycleState;
  readonly labelKey: string;
}

/** An approval request bound to a record. */
export interface ApprovalRequest {
  readonly id: string;
  readonly recordId: string;
  readonly state: 'pending' | 'approved' | 'rejected' | 'requested_changes';
  readonly requesterId: string;
  readonly approverIds: readonly string[];
  readonly createdAt: string;
  readonly comment?: string;
}

/** A decision a caller submits to the approvals widget. */
export interface ApprovalDecision {
  readonly requestId: string;
  readonly decision: 'approve' | 'reject' | 'request_changes';
  readonly comment?: string;
}

/**
 * The result of applying a decision; `ok` false carries a machine-readable `code`.
 *
 * `request` is `null` when there was no request to decide on. It is never a placeholder: a
 * caller that reads `result.request.state` has to prove that a request exists first.
 */
export interface ApprovalDecisionResult {
  readonly ok: boolean;
  readonly request: ApprovalRequest | null;
  readonly code?: string;
}

/** A record attachment with enough metadata to render a download/preview row. */
export interface RecordAttachment {
  readonly id: string;
  readonly name: string;
  readonly kind: 'pdf' | 'image' | 'document' | 'spreadsheet' | 'other';
  readonly size: number;
  readonly mimeType: string;
  readonly uploadedAt: string;
  readonly uploadedBy?: string;
  readonly versionId?: string;
  readonly url?: string;
}

/** A comment thread entry; `mentions` are raw user ids resolved by the host. */
export interface RecordComment {
  readonly id: string;
  readonly recordId: string;
  readonly authorId: string;
  readonly authorName: string;
  readonly text: string;
  readonly mentions: readonly string[];
  readonly createdAt: string;
  readonly updatedAt?: string;
}

/** A named snapshot of a record, for the version/diff viewer. */
export interface RecordVersion {
  readonly id: string;
  readonly recordId: string;
  readonly number: number;
  readonly snapshot: Record<string, unknown>;
  readonly createdAt: string;
  readonly createdBy: string;
  readonly label?: string;
}

/** A single field diff between two versions. */
export interface RecordFieldDiff {
  readonly field: string;
  readonly before: unknown;
  readonly after: unknown;
}

/**
 * The page-level state machine every record page must implement.
 *
 * `error.message` is optional: the copy of a state comes from the catalogue or from the host,
 * never from a literal in this package.
 */
export interface RecordPageState<T = Record<string, unknown>> {
  readonly status: 'loading' | 'empty' | 'error' | 'forbidden' | 'success';
  readonly record?: T;
  readonly error?: { readonly code: string; readonly message?: string };
}

/** A mention candidate for the @-mention composer. */
export interface MentionCandidate {
  readonly id: string;
  readonly name: string;
}

/** The configurable lifecycle policy a product passes to a record page. */
export interface RecordLifecycleConfig {
  readonly states: readonly RecordLifecycleState[];
  readonly transitions: readonly RecordLifecycleTransition[];
  /**
   * The catalogue key of the label of each state. A state the config does not declare falls
   * back to the key of the state (`stateMessageKey`), never to the internal token.
   */
  readonly stateLabels: Readonly<Partial<Record<RecordLifecycleState, string>>>;
  /** The colour class of each state; a state the config does not declare falls back to `neutral`. */
  readonly stateColors: Readonly<Partial<Record<RecordLifecycleState, string>>>;
  /**
   * The catalogue key of the label of each action of the approvals widget. A product that
   * names its actions differently declares them here; an action the config does not name
   * keeps the key of the shared catalogue.
   */
  readonly approvalActionLabels?: Readonly<
    Partial<Record<'approve' | 'reject' | 'request_changes', string>>
 >;
}

/** Props for the @-mention composer. */
export interface MentionComposerProps {
  readonly candidates: readonly MentionCandidate[];
  readonly placeholderKey?: string;
  readonly onInsert: (mention: MentionCandidate) => void;
  readonly disabled?: boolean;
}

/** Props for the approvals widget. */
export interface ApprovalsWidgetProps {
  readonly request: ApprovalRequest | null;
  readonly decidedBy: readonly string[];
  readonly config: RecordLifecycleConfig;
  readonly onDecision: (decision: ApprovalDecision) => ApprovalDecisionResult;
  readonly disabled?: boolean;
}

/** Props for the document viewer. */
export interface DocumentViewerProps {
  readonly attachment: RecordAttachment;
  readonly kind: 'pdf' | 'image' | 'document' | 'spreadsheet' | 'other';
  readonly url?: string;
  readonly onDownload?: (attachment: RecordAttachment) => void;
  readonly onPrint?: (attachment: RecordAttachment) => void;
}

/** Props for the version/diff viewer. */
export interface VersionDiffViewerProps {
  readonly versions: readonly RecordVersion[];
  readonly from?: string;
  readonly to?: string;
  readonly onCompare: (from: string, to: string) => readonly RecordFieldDiff[];
}

// ---------------------------------------------------------------------------------------------
// TASK-0002 (PLT-W1-61): component-contract types.
//
// Every shape below is the *public* contract of a component, hook or utility in this package.
// They are deliberately data-shaped (props in, events out) so the presentational atoms in
// `@ottili/foundation-ui/records` can be composed into a real record page without the package
// reaching for the DOM itself. See `src/records/docs/CONTRACT.md` — the normative contract.

/** The five page states a record page renders, in display order. */
export type RecordPageStatus = 'loading' | 'empty' | 'error' | 'forbidden' | 'success';

/** A focusable element in the record page's keyboard map. */
export interface KeyboardTarget {
  readonly id: string;
  readonly role: string;
  readonly labelKey: string;
  readonly shortcut?: string;
}

/** The complete keyboard map declared by a record page, for audit and for the help surface. */
export interface RecordKeyboardMap {
  readonly targets: readonly KeyboardTarget[];
  readonly rovingTabindex: boolean;
  readonly liveRegion: string;
}

/** The contract a hook must expose for the page to announce state changes. */
export interface UseRecordPageResult<T> {
  readonly state: RecordPageState<T>;
  readonly map: RecordKeyboardMap;
  readonly retry: () => void;
}

/** Props for the composed sectioned detail view. */
export interface RecordDetailProps<T = Record<string, unknown>> {
  readonly state: RecordPageState<T>;
  readonly config: RecordLifecycleConfig;
  readonly keyboardMap: RecordKeyboardMap;
  readonly onRetry?: () => void;
  readonly children?: ReactNode;
}

/** Props for the activity/audit timeline host. */
export interface TimelineHostProps {
  readonly events: readonly FoundationEvent[];
  readonly labelKey: string;
  readonly emptyKey: string;
  readonly actorName?: (event: FoundationEvent) => string;
  readonly describe?: (event: FoundationEvent) => string;
  readonly limit?: number;
  readonly disabled?: boolean;
}

/** Props for the comment composer host. */
export interface CommentComposerProps {
  readonly candidates: readonly MentionCandidate[];
  readonly placeholderKey?: string;
  readonly submitKey?: string;
  readonly onAdd: (text: string) => void;
  readonly disabled?: boolean;
  readonly busy?: boolean;
}

/** Props for the attachments panel host. */
export interface AttachmentsPanelProps {
  readonly attachments: readonly RecordAttachment[];
  readonly labelKey?: string;
  readonly emptyKey?: string;
  readonly onDownload?: (attachment: RecordAttachment) => void;
  readonly onPreview?: (attachment: RecordAttachment) => void;
  readonly disabled?: boolean;
}

/** Props for the related-records panel host. */
export interface RelatedPanelProps<T = Record<string, unknown>> {
  readonly rows: readonly T[];
  readonly columns: readonly RecordColumnConfiguration[];
  readonly labelKey?: string;
  readonly emptyKey?: string;
  readonly onRowActivate?: (row: T) => void;
  readonly disabled?: boolean;
}

/** Props for the lifecycle chip row host. */
export interface LifecycleChipsProps {
  readonly config: RecordLifecycleConfig;
  readonly current: RecordLifecycleState;
  readonly onTransition?: (to: RecordLifecycleState) => void;
  readonly disabled?: boolean;
}

/** Props for the version/diff viewer host. */
export interface VersionViewerHostProps {
  readonly versions: readonly RecordVersion[];
  readonly from?: string;
  readonly to?: string;
  readonly onCompare: (from: string, to: string) => readonly RecordFieldDiff[];
  readonly onDiff?: (diffs: readonly RecordFieldDiff[]) => void;
  readonly disabled?: boolean;
}

/** Props for the print-layout host. */
export interface PrintLayoutProps {
  readonly sections: readonly PrintSection[];
  readonly title?: string;
  readonly onPrint?: () => void;
  readonly disabled?: boolean;
}

/** The foundation event contract consumed by the timeline hosts. */
export interface FoundationEvent {
  readonly id: string;
  readonly type: string;
  readonly createdAt: string;
  readonly actorId?: string;
  readonly payload?: Record<string, unknown>;
}
