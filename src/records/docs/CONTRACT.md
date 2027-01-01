# Record-page component contract — PLT-W1-61 (canonical)

This document is the **normative contract** for every component, hook and utility owned by
`packages/foundation-dashboard/src/records/**`. It is the single source reviewers use to derive
the test list; the TypeScript types in `src/records/types.ts` and the barrel in
`src/records/index.ts` must stay consistent with it, and `docs/records/CONTRACT.md` is a pointer
to this file (never a second copy — two copies drift).

Scope: sectioned detail view, activity/audit timeline with entries and actors, comments with
@mentions, attachments, related records, lifecycle chips and transitions, an approvals widget
(approve/reject/request-changes), a version/diff viewer, a document viewer (PDF/image) and a
print layout. Every record page implements loading / empty / error / forbidden / success and the
full keyboard map.

All shapes are **configurable data, never certified policy**. The approval workflow state
machine, transition rules, who may approve/deny/request changes and the audit events emitted on
each transition are UNVERIFIED and listed in `docs/gaps/PLT-W1-61.md` — they are wired through
callbacks and a config object so a tax adviser or lawyer can sign them off later without a code
change.

## 0. Cross-cutting rules

- **SSR-safe.** No `window` / `document` / `navigator` at import time, no module-load side
  effects, no global state. Hooks are pure during render and effect-driven for side effects.
  Tree-shakeable named exports only; no wildcard re-export (ch. 14).
- **No hard-coded text.** Every user-facing string comes through the i18n runtime
  (`useUi().translate`) or a `label*` / `labelKey` prop. Number, date and currency formatting
  goes through `Intl` with the active locale (`de-DE`: 1.234,56 EUR, dd.mm.yyyy).
- **Every key is announced.** A message key is a key of the shared catalogue
  (`@ottili/foundation-design/messages`, German and English) or a key of the record catalogue
  (`docs/records/i18n/de.json` and `docs/records/i18n/en.json`), which is the request to the
  owner of the shared catalogue and already carries a German and an English text. A key that
  exists in neither would be read out as the key itself, because the translator returns the key
  of a missing entry. The guard `tests/records/i18n-keys.test.mjs` proves this rule for the whole
  module and keeps the request free of entries that left the source.
- **Design tokens consumed.** Each component lists the exact tokens it uses:
  colour (`--ottili-color-*`), spacing (`--ottili-space-*`), typography (`--ottili-type-*`),
  radius (`--ottili-radius-*`), elevation (`--ottili-elevation-*`), motion (`--ottili-motion-*`),
  density (`--ottili-density-*`).
- **Accessibility baseline.** WAI-ARIA Authoring Practices 1.2 patterns; WCAG 2.2 AA. Minimum
  interactive target 24x24 px; visible focus; live regions; honours `prefers-reduced-motion`
  and `forced-colors`; RTL-safe logical CSS (`inline-start`, `margin-inline-start`, …).
- **Versioning.** Section 6.

## 1. Utility modules (pure, node-testable)

These are already implemented and tested. They are re-stated here so the contract is complete
and so the test list is derivable. They own **no** React, no DOM and no global state, so the
same functions back both the browser page and the node-lane tests.

### 1.1 `page-state` — page status machine
Exports: `loaded`, `empty`, `error`, `forbidden`, `loading`, `hasRecord`, `statusMessageKey`.
States: `loading | empty | error | forbidden | success`. `statusMessageKey` returns the *catalogue
key* of the message that announces a state in the live region — the package ships no copy of its
own, and `success` has no message because the record itself is the message. `error`/`forbidden`
carry a machine-readable `code` and an optional message of the host; `hasRecord` is the type
guard the page renders on.

### 1.2 `lifecycle` — lifecycle + approval state machine
Exports: `transitionsFrom`, `canTransition`, `nextState`, `stateLabel`, `stateMessageKey`,
`stateColor`, `approvalForRecord`, `applyDecision`, `decisionCode`, `mayDecide`,
`pendingApprovers`.
Keyboard map: n/a (pure functions). States are declared by `RecordLifecycleConfig`, never
inferred. `applyDecision` is idempotent when the caller re-applies the resulting request; it
returns a `code` (`approval.decision_wrong_request`, `approval.decision_already_final`) when the
decision is not legal for the request's current state — the caller renders the code through the
i18n catalogue rather than throwing.
**The label of a state is a catalogue key, never a token.** `stateLabels` of the config holds the
catalogue key of each state; a state the config does not declare falls back to
`stateMessageKey(state)` — the key of the shared catalogue, or of the record catalogue for the
three states the shared catalogue does not carry. The internal token of a state
(`requested_changes`) is never returned: a chip that reads it shows a machine name where a word
belongs, in every language.
**`decisionCode(request, decision)` is the one rule for what is legal.** It returns the code of
an illegal decision or `undefined`; `applyDecision` and the widget (`submitDecision`) both use
it, so the widget can never report a decision that the state machine refuses.

### 1.3 `mentions` — @mention resolution
Exports: `matchMentions`, `mentionInsertText`, `extractMentions`, `commentMentionsUser`.
Composer keyboard map (owned by the `Comments` composer, see 2.7):
- `@` opens the popup and focuses the first candidate.
- `ArrowDown` / `ArrowUp` cycles the active candidate.
- `Enter` / `Tab` inserts the active candidate and closes the popup.
- `Escape` closes the popup without inserting.
- The popup is `role="listbox"`; the active option carries `aria-selected`.

`extractMentions` reads the `@name` tokens of a comment body. The `@` of an email address is
not a mention — `info@example.com` mentions nobody, and a mention of a user who does not exist
would notify the wrong person. The punctuation that ends the sentence is not part of the name
either: `(@carol)` mentions `carol`, because a mention that carries the bracket cannot be
resolved to a user and would be lost silently.

### 1.4 `versions` — version/diff logic
Exports: `sortVersions`, `latestVersion`, `diffSnapshots`, `diffVersions`, `versionLabel`, and the
internal `sameValue` that the diff and the viewer rows share.
Diff is shallow field-by-field; unchanged fields are omitted. `versionLabel` produces the
dropdown label `v<n> · <date> · <author>`. `sameValue` is the equality rule of the diff: the
diff and the viewer rows have to agree on it, or a row the diff called changed would be collapsed
by the viewer. The comparison is the canonical JSON, so two snapshots that carry the same fields
in a different order are equal: the order in which the server wrote them is not a change of the
record, and a diff that reported it would show fields that never moved.

### 1.5 `approvals-widget` — approvals widget shape
Exports: `widgetMayAct`, `decidedCount`, `actionStates`, `verdictKey`, `widgetState`,
`submitDecision` + types `ApprovalAction`, `ApprovalActionState`, `ApprovalsWidgetState`,
`WidgetDecisionOutcome`.
Actions in canonical order: `approve`, `reject`, `request_changes`. Every mutation is routed
through the caller's `onDecision` callback; `submitDecision` is the single entry point. The
label of an action is the catalogue key the config declares in `approvalActionLabels`; an action
the config does not name keeps the key of the shared catalogue.
`submitDecision` never fabricates a request: without one it returns `request: null` and the code
`approval.no_request`, so a caller that reads `result.request.state` has to prove that a request
exists. It fails closed: a decision for another request, or for a request that was decided in
the meantime, is refused with the code of `decisionCode` and never reaches the host. A disabled
action always carries a reason: a finalised request is explained by its verdict.

### 1.6 `document-viewer` — document viewer + print layout
Exports: `isInlineViewable`, `viewerKind`, `defaultPrintLayout`, `printActions`, `viewerDiffRows`
+ types `DocumentViewerKind`, `PrintSection`, `PrintLayout`, `PrintAction`, `ViewerDiffRow`,
`DocumentViewerHostProps`.
Inline-viewable kinds: `pdf`, `image`. Download-only: `document`, `spreadsheet`, `other`.
`viewerDiffRows` tags every row with the truth about its values: `changed` is computed with the
equality rule of the diff, so a host that collapses the unchanged rows collapses exactly the rows
that did not move.

## 2. The React surfaces

The utility modules of section 1 own no markup, so the states and the widget they describe
were only reachable as data. Section 2 is the accessible surface of that data. Both components
live in this package; the atoms of the record family stay in `@ottili/foundation-ui/records`
and are re-exported unchanged.

### 2.1 `RecordStateRegion` — the page states
Exports: `RecordStateRegion`, `invalidFieldErrorId` + types `RecordStateRegionProps`,
`RecordInvalidField`.
Props: `state` (a `RecordPageState`), `labelKey` / `label` (the message of the state),
`invalid` (the fields that failed validation), `onRetry` / `retryLabelKey` / `retryLabel`
(the retry affordance) and `children` (the record, rendered when the state is `success`).
Rules: loading and empty are polite live regions (`role="status"`, `aria-busy` on loading);
error and forbidden are assertive (`role="alert"`); a disabled action is explained, never
hidden. No hard-coded copy: the message comes from `label` / `labelKey`, from the message of the
host, or from the catalogue key of the state (`statusMessageKey`).
**The split of the responsibility for an invalid field:** the region owns the *message*, the host
owns the *control*. The message is rendered under the id `invalidFieldErrorId(id)`, and the host
points its control at that id with `aria-describedby` and marks it with `aria-invalid`. The region
never renders a control of its own: a second, unbound input would duplicate the id of the host's
field, ship a value the host never sees and offer a field the user can type into without effect.

### 2.2 `ApprovalsWidgetView` — the approvals chrome
Exports: `ApprovalsWidgetView` + type `ApprovalsWidgetViewProps`.
Props: `state` (an `ApprovalsWidgetState` built by `widgetState`), `onDecision` (the action
the user chose), `labelKey` / `label` (the accessible name of the region) and
`pendingLabelKey` (the label of the pending line).
Rules: the three actions are real buttons in the canonical order; a disabled action carries
its reason in the DOM and references it through `aria-describedby`; the id of a reason is unique
per widget instance, so a page with two widgets has neither a duplicated id nor a broken
description; the tally line is rendered only when there is a request — a widget without one
announces "0 of 0 approved, 0 open", which is noise; the region is `aria-busy` while a decision
is in flight; the component never mutates the request — every decision leaves through
`onDecision`.

### 2.3 The atoms (owned by `@ottili/foundation-ui`)
`RecordHeader`, `FieldGroup`, `RelatedList`, `Activity`, `Audit`, `Attachments`, `Comments`,
`Actions`, `RecordView` — re-exported by the barrel of this package, never re-implemented
here. A product imports everything from `@ottili/foundation-dashboard/records`.

## 3. Packaging and performance contract

- **Bundle.** Every public entry point of the record pages is measured with the esbuild
  metafile (`tests/records/bundle-measure.mjs`). The budget is the measured size plus 15 %
  and lives in `tests/records/bundle-budget.json`; the budget test fails when it is exceeded.
- **Render cost.** The largest supported data size (10 000 rows of a related-records list) is
  rendered in the harness and measured with the Performance API (a mark and a measure per
  render). The budget is 5 000 ms for the cold render.
- **Clean-up.** 200 mount/unmount cycles must not grow the heap (budget: 8 MB with the
  garbage collector enabled) and must not leave a listener or an observer behind. The
  measurement runs in a child process started with `--expose-gc`; a number that was taken
  without a collector is not a number.
- **Publishing.** The tarball may only carry `dist/**`, `package.json`, `README.md` and
  `LICENSE`; every entry of the exports map must point at a file that exists; the type
  declarations must resolve for a TypeScript consumer; the peer dependency ranges must accept
  the React version the workspace installs.

## 4. The audited states

The record page is audited in nine states: `loading`, `empty`, `error`, `disabled`,
`invalid`, `selected`, `busy`, forced colours and reduced motion. axe-core must find no
violation — and above all no serious and no critical finding — in any of them. A state that
cannot be shown to be in that state (the two media states) proves that its emulation is
active, so the audit cannot pass vacuously.

## 5. The test list

`tests/records/` — `page-state`, `lifecycle`, `mentions`, `versions`, `document-viewer`,
`approvals-widget` and `record-state-region` cover the utility modules of section 1 and the
surfaces of section 2; `i18n-keys` proves the announcement rule of section 0; `bundle-budget`,
`perf-render`, `memory-cycles`, `axe-states` and `packaging` cover section 3. The node lane
imports the built package, so the package has to be built before the lane runs.

## 6. Versioning

The package is versioned with the workspace (`2.0.0-alpha.x`). Every change of
`src/records/**` gets an entry in `docs/records/RELEASE-NOTES.md`; the repository has no
changeset tooling, so that file is the changelog of the record pages.
