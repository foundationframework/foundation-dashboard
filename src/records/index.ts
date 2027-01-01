// @ottili/foundation-dashboard — subpath "./records"
//
// Record-page patterns (PLT-W1-61): sectioned detail, activity/audit timeline, comments with
// @mentions, attachments, related records, lifecycle chips and transitions, an approvals
// widget (approve/reject/request-changes), a version/diff viewer, a document viewer
// (PDF/image) and a print layout.
//
// This package owns the *orchestration* of a record page — the page states, the lifecycle and
// approval state machine, the document/version surfaces and the composition glue. The
// presentational atoms (RecordHeader, FieldGroup, RelatedList, Activity, Audit, Attachments,
// Comments, Actions, RecordView) live in @ottili/foundation-ui/records and are re-exported
// here for convenience; they are never re-implemented in this package.
//
// JSX-free, named exports only, no wildcard re-export (ch. 14).

export {
  transitionsFrom,
  canTransition,
  nextState,
  stateLabel,
  stateMessageKey,
  stateColor,
  approvalForRecord,
  applyDecision,
  decisionCode,
  mayDecide,
  pendingApprovers,
} from './lifecycle.js';

export {
  matchMentions,
  mentionInsertText,
  extractMentions,
  commentMentionsUser,
} from './mentions.js';

export {
  sortVersions,
  latestVersion,
  diffSnapshots,
  diffVersions,
  versionLabel,
} from './versions.js';
export {
  isInlineViewable,
  viewerKind,
  defaultPrintLayout,
  printActions,
  viewerDiffRows,
} from './document-viewer.js';
export {
  widgetMayAct,
  decidedCount,
  actionStates,
  verdictKey,
  widgetState,
  submitDecision,
} from './approvals-widget.js';
export { ApprovalsWidgetView } from './approvals-widget-view.js';
export type { ApprovalsWidgetViewProps } from './approvals-widget-view.js';
export { RecordStateRegion, invalidFieldErrorId } from './record-state-region.js';
export type { RecordStateRegionProps, RecordInvalidField } from './record-state-region.js';
export type {
  ApprovalAction,
  ApprovalActionState,
  ApprovalsWidgetState,
  WidgetDecisionOutcome,
} from './approvals-widget.js';
export type {
  DocumentViewerKind,
  PrintSection,
  PrintLayout,
  PrintAction,
  ViewerDiffRow,
  DocumentViewerHostProps,
} from './document-viewer.js';

export {
  loaded,
  empty,
  error,
  forbidden,
  loading,
  hasRecord,
  statusMessageKey,
} from './page-state.js';
export type {
  RecordLifecycleState,
  RecordLifecycleTransition,
  RecordLifecycleConfig,
  ApprovalRequest,
  ApprovalDecision,
  ApprovalDecisionResult,
  RecordAttachment,
  RecordComment,
  RecordVersion,
  RecordFieldDiff,
  RecordPageState,
  RecordPageStatus,
  MentionCandidate,
  MentionComposerProps,
  ApprovalsWidgetProps,
  DocumentViewerProps,
  VersionDiffViewerProps,
  // The component contracts of the record pages. They are part of the public surface: a product
  // that composes a record page has to be able to name the props of every host it passes.
  RecordDetailProps,
  TimelineHostProps,
  CommentComposerProps,
  AttachmentsPanelProps,
  RelatedPanelProps,
  LifecycleChipsProps,
  VersionViewerHostProps,
  PrintLayoutProps,
  KeyboardTarget,
  RecordKeyboardMap,
  UseRecordPageResult,
} from './types.js';

// Presentational atoms are re-exported unchanged so a product imports everything from one
// place (`@ottili/foundation-dashboard/records`). They remain owned by foundation-ui.
export {
  Actions,
  Activity,
  Attachments,
  Audit,
  Comments,
  FieldGroup,
  RecordHeader,
  RecordView,
  RelatedList,
} from '@ottili/foundation-ui/records';
export type {
  ActionsProps,
  ActivityProps,
  AttachmentEntry,
  AttachmentsProps,
  AuditProps,
  CommentEntry,
  CommentsProps,
  FieldGroupProps,
  RecordAction,
  RecordActionBlockedState,
  RecordColumnConfiguration,
  RecordFieldKind,
  RecordHeaderProps,
  RecordTabId,
  RecordViewProps,
  RelatedListProps,
} from '@ottili/foundation-ui/records';
