# Record pages — `@ottili/foundation-dashboard/records`

The record pages of a Foundation product: a sectioned detail view, an activity/audit timeline,
comments with `@mentions`, attachments, related records, lifecycle chips, an approvals widget,
a version/diff viewer, a document viewer and a print layout.

This package owns the **orchestration** — the page states, the lifecycle and approval state
machines, the document and version surfaces, the composition glue. The **presentational
atoms** (`RecordHeader`, `FieldGroup`, `RelatedList`, `Activity`, `Audit`, `Attachments`,
`Comments`, `Actions`, `RecordView`) live in `@ottili/foundation-ui/records` and are
re-exported here unchanged; they are never re-implemented in this package.

> **Import path.** The record pages are published as the subpath
> `@ottili/foundation-dashboard/records`. The manifest does not declare that subpath yet, so
> the import below fails with `ERR_PACKAGE_PATH_NOT_EXPORTED` until it does — see
> `docs/gaps/PLT-W1-61.md` (GAP-PKG-EXPORTS).

## When to use what

| Need | Use |
|---|---|
| The whole record page with its tabs | `RecordView` |
| The identity block (title, identifier, status, meta) | `RecordHeader` |
| A labelled group of read-only fields | `FieldGroup` |
| A list of related records | `RelatedList` |
| The user-history timeline / the audit projection | `Activity`, `Audit` |
| The comment thread and its composer | `Comments` |
| The attachment list with the download action | `Attachments` |
| The contextual actions of a record | `Actions` |
| The loading / empty / error / forbidden surface | `RecordStateRegion` |
| The approve / reject / request-changes chrome | `ApprovalsWidgetView` |
| Which lifecycle transitions are legal | `canTransition`, `transitionsFrom`, `nextState`, `stateLabel`, `stateMessageKey`, `stateColor` |
| Whether the actor may decide a request | `mayDecide`, `pendingApprovers`, `widgetMayAct` |
| The tally, the verdict and the action states | `widgetState`, `actionStates`, `decidedCount`, `verdictKey` |
| Submitting a decision | `submitDecision`, `decisionCode` |
| `@mentions` inside a comment | `matchMentions`, `extractMentions`, `mentionInsertText`, `commentMentionsUser` |
| Two versions of a record | `sortVersions`, `latestVersion`, `diffVersions`, `diffSnapshots`, `versionLabel` |
| Whether an attachment can be previewed | `isInlineViewable`, `viewerKind`, `printActions`, `viewerDiffRows` |
| The print layout of a record | `defaultPrintLayout` |
| The state of a page | `loading`, `empty`, `error`, `forbidden`, `loaded`, `hasRecord`, `statusMessageKey` |

## API in brief

Everything is a named export; there is no wildcard re-export and no default export.

```ts
// Page state — the data of a page, never the markup.
loading(); empty(); error(code, message?); forbidden(code?); loaded(record);
hasRecord(state): state is …; statusMessageKey(status): string; // the catalogue key of a state
// Lifecycle — the transitions a product declares, never inferred.
canTransition(config, from, to); transitionsFrom(config, from); nextState(config, from);
stateLabel(config, state); stateMessageKey(state); stateColor(config, state);
applyDecision(request, decision); decisionCode(request, decision);
mayDecide(request); pendingApprovers(request, decided);
// Approvals — the shape of the widget; the chrome is ApprovalsWidgetView.
widgetState(request, config, decided, busy?); actionStates(request, config, decided, busy?);
decidedCount(request, decided); verdictKey(request); submitDecision(request, decision, onDecision);
// Mentions, versions, documents.
matchMentions(candidates, query); extractMentions(text); mentionInsertText(candidate);
commentMentionsUser(comment, userId); sortVersions(versions); latestVersion(versions);
diffVersions(a, b); diffSnapshots(a, b); versionLabel(version); isInlineViewable(attachment);
viewerKind(attachment); defaultPrintLayout(titleKey, fields); printActions(attachment);
viewerDiffRows(diffs);
```

Every shape is **configurable data, never certified policy**: who may approve, the quorum and
the audit events are declared by the product through the config and the callbacks.

## Text and the message catalogue

This package ships **no copy of its own**: every message is a key of the shared catalogue
(`@ottili/foundation-design/messages`) that the i18n runtime translates, or a `label` /
`labelKey` prop of the host. `statusMessageKey()` returns the key of the state, the action
labels of the approvals widget reuse the catalogue keys of the shared approval surface, and the
keys that the catalogue does not carry yet are written out in German and in English in
`docs/records/i18n/de.json` and `docs/records/i18n/en.json` — the request to the owner of the
shared catalogue. The guard `tests/records/i18n-keys.test.mjs` proves that no key of this package
is used without a catalogue entry.

## Accessibility

- The page states are live regions: loading and empty are polite (`role="status"`, `aria-busy`),
  error and forbidden are assertive (`role="alert"`).
- A field that failed validation renders its message under the id `invalidFieldErrorId(id)`.
  The host owns the control and points it at that message with `aria-describedby` and marks it
  with `aria-invalid`, so the message is read with the field. The region never renders a second,
  unbound control for a field.
- A disabled action is explained, never hidden: the reason is rendered and referenced through
  `aria-describedby`.
- The record page is one tab stop: the tablist is a `role="tablist"`, the active tab carries
  `aria-selected` and `tabindex="0"`.
- The components carry no inline colour and no inline animation, so the forced-colours palette
  and the `prefers-reduced-motion` rule of the stylesheet decide the appearance.
- The audited states: loading, empty, error, disabled, invalid, selected, busy, forced colours
  and reduced motion — axe-core finds 0 violations in all of them.

## Example

```tsx
import { ApprovalsWidgetView, RecordStateRegion, RecordView, widgetState } from '@ottili/foundation-dashboard/records';

export function RecordPage({ state, request, config, columns, permissions }: Props) {
  if (state.status !== 'success') {
    return <RecordStateRegion state={state} onRetry={reload} retryLabel="Try again" />;
  }
  return (
    <RecordView
      record={state.record}
      header={{ title: { columnId: 'name', label: 'Name', visible: true, order: 0 } }}
      summary={{ record: state.record, fields: columns }}
      comments={{ comments, label: 'Comments' }}
      actions={[{ id: 'publish', label: 'Publish', permission: 'record.publish' }]}
      permissions={permissions}
    />
  );
}

const approvals = <ApprovalsWidgetView state={widgetState(request, config, decided)} onDecision={decide} />;
```

## Performance budget

| What | Measured (this host, 2026-10-21) | Budget | Enforced by |
|---|---|---|---|
| `@ottili/foundation-dashboard/records` | 159 829 B raw / 38 095 B gzip | 183 697 B / 43 721 B | `tests/records/bundle-budget.test.mjs` |
| `@ottili/foundation-ui/records` | 150 840 B raw / 35 289 B gzip | 173 466 B / 40 583 B | `tests/records/bundle-budget.test.mjs` |
| Render of 10 000 rows | 777.2 ms cold / 42.9 ms warm | 5 000 ms | `tests/records/perf-render.test.mjs` |
| Heap over 200 mount/unmount cycles | +1.46 MB | 8 MB | `tests/records/memory-cycles.test.mjs` |
| axe-core over the nine states | 0 violations | 0 serious / critical | `tests/records/axe-states.test.mjs` |

The bundle budget is the measured size plus 15 %, measured with the esbuild metafile
(`tests/records/bundle-measure.mjs`); the render cost is measured with the Performance API.
The node lane needs a build first: `pnpm --filter @ottili/foundation-dashboard build`.