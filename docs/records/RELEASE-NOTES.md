# Release notes — record pages

The changelog of the record pages (`@ottili/foundation-dashboard/records`). The repository has
no changeset tooling, so the entry lives here; every change to `src/records/**` gets a line
in the next release section.

## 2.0.0-alpha.2 — 2026-10-21 (PLT-W1-61, TASK-0005, TASK-0006)

### Added
- `invalidFieldErrorId(id)` — the id of the error message of an invalid field. The host binds it
  on its control with `aria-describedby` and marks the control with `aria-invalid`.
- `RecordStateRegion` — the accessible surface of the page states (loading, empty, error,
  forbidden, success) with `role="status"`, `role="alert"`, `aria-busy` and `aria-invalid`.
- `ApprovalsWidgetView` — the chrome of the approvals widget (approve / reject /
  request changes) with the tally, the verdict, the busy flag and the explanation of a
  disabled action.
- `tests/records/bundle-budget.test.mjs` — the bundle budget per entry point, measured with
  the esbuild metafile. Budget: the measured size plus 15 %.
- `tests/records/perf-render.test.mjs` — the render cost of 10,000 rows, measured with the
  Performance API (marks and a measure).
- `tests/records/memory-cycles.test.mjs` — 200 mount/unmount cycles in a child process with
  `--expose-gc`: heap growth, listeners and observers.
- `tests/records/axe-states.test.mjs` — axe-core over the nine states of a record page.
- `tests/records/packaging.test.mjs` — the tarball content, the exports map, the resolution of
  the type declarations and the peer dependency ranges.
- `src/records/README.md` — when to use which component, the API in brief, the accessibility
  notes, an example and the performance budget.

### Changed
- **The package ships no copy of its own.** `statusLabel()` (hard-coded English: "Loading",
  "Access denied.") is replaced by `statusMessageKey()`, which returns the key of the shared
  catalogue; the surfaces translate it. `forbidden()` and `error()` no longer carry a message of
  their own. The action labels and the verdicts of the approvals widget reuse the catalogue keys
  of the shared approval and status surfaces.
- **The region owns the message, the host owns the control.** `RecordStateRegion` rendered an
  `<input>` for every invalid field — a second, unbound control with a duplicate id and a value
  the host never sees. It renders the message under `invalidFieldErrorId(id)` now, and the host
  points its control at that id.
- **The barrel exports the component contracts.** `RecordPageStatus`, `KeyboardTarget`,
  `RecordKeyboardMap`, `UseRecordPageResult`, `RecordDetailProps`, `TimelineHostProps`,
  `CommentComposerProps`, `AttachmentsPanelProps`, `RelatedPanelProps`, `LifecycleChipsProps`,
  `VersionViewerHostProps` and `PrintLayoutProps` were declared but not exported, so a product
  could not name the props of the hosts it passes.
- `RecordColumnConfiguration` is the type of `@ottili/foundation-ui/records` again; the package
  had a second, narrower declaration of the same name.
- `docs/records/CONTRACT.md` is a pointer to `src/records/docs/CONTRACT.md` instead of a second
  copy that had drifted away from it.
- **The label of a lifecycle state is a catalogue key.** `stateLabel()` fell back to the raw
  state name, so a chip of a state the product had not named read "requested_changes" — a
  machine token, in every language. The fallback is `stateMessageKey(state)` now, the key of
  the shared catalogue (or of the record catalogue for the three states it does not carry), and
  the labels of the config are catalogue keys as well.
- **The product names its own approval actions.** `actionStates()` took the
  `RecordLifecycleConfig` and ignored it. The config declares the label of each action in
  `approvalActionLabels`; an action the config does not name keeps the key of the shared
  catalogue.

### Fixed
- `src/records/types.ts` imported no `PrintSection`, so `tsc --noEmit` failed with
  `TS2304` and the emitted declaration file referenced a type a consumer could not resolve.
- `submitDecision()` returned `{} as ApprovalRequest` when there was no request — a placeholder
  that let a caller read `result.request.state` and get `undefined`. It returns `request: null`.
- `viewerDiffRows()` tagged every row as `changed`, so a host could not collapse the unchanged
  rows. The flag is computed from the values, with the equality rule of the diff.
- A finalised approval request disabled its actions without a reason. The reason is now the
  verdict of the request — a disabled action is explained, never hidden.
- `ApprovalsWidgetView` gave every widget the same ids for its reasons, so a page with two
  widgets had duplicated ids and a broken `aria-describedby`. The ids come from `useId()` now.
- `commentMentionsUser()` was documented as matching a name while it compares user ids.
- The approvals widget announced the tally of an approval that does not exist ("0 of 0 approved,
  0 open"). The tally line is rendered only when there is a request.
- `extractMentions()` read the `@` of an email address as a mention, so a comment with
  `info@example.com` mentioned a user named "example" — and the host would have notified a
  user who does not exist. The `@` of an address is not a mention, and the punctuation that
  ends the sentence is not part of the name.
- The version diff compared the snapshots with `JSON.stringify`, so two snapshots that carry
  the same fields in a different order were reported as changed. The comparison is the
  canonical JSON now: the order in which the server wrote the fields is not a change of the
  record.
- The approvals widget routed a decision for a request that had been decided in the meantime
  to the host and reported the result. It fails closed now, with the code of `decisionCode` —
  the same rule the state machine uses — and the refused decision never reaches the host.

### Measured
| What | Measured (this host, 2026-10-21) | Budget |
|---|---|---|
| `@ottili/foundation-dashboard/records` | 159 829 B raw / 38 095 B gzip | 183 697 B / 43 721 B |
| `@ottili/foundation-ui/records` | 150 840 B raw / 35 289 B gzip | 173 466 B / 40 583 B |
| Render of 10 000 rows | 777.2 ms cold / 42.9 ms warm | 5 000 ms |
| Heap growth over 200 mount/unmount cycles | +1.46 MB | 8 MB |
| axe-core, nine states | 0 violations | 0 serious / critical |

### Known gaps
The `"./records"` subpath is not declared in the package manifest, `esbuild` and `jsdom` are
not declared as devDependencies, the stylesheet of the atoms is not built, and twelve `record.*`
message keys are not in the catalogue — they are listed with a German and an English proposal in
`docs/records/i18n/de.json` and `docs/records/i18n/en.json` — see `docs/gaps/PLT-W1-61.md`.
