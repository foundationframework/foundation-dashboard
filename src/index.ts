// @ottili/foundation-dashboard — the dashboard grid engine, scope resolution + saving, and
// widget data-provider registry (SoT §22). Ported from Foundation v1
// (packages/foundation/dashboard) -- a real gap v2 never built past a D0 identity stub
// (@ottili/foundation-capabilities/dashboard.ts). See GAP_AUDIT.md.
//
// The three presentational components (DashboardGrid.tsx, WidgetFrame.tsx, WidgetPicker.tsx)
// live here, wired to the grid engine (grid.ts), the ETag/idempotency + merge/conflict editor
// state (editor.ts) and the WidgetDataProvider data path (widget-data.ts). TASK-0026 moved them
// off src/wip/ now that the browser-verification harness exists. See GAP_AUDIT.md.
//
// No wildcard export (chapter 14).

export {
  columnsFor,
  overlaps,
  clampToGrid,
  moveWidget,
  resizeWidget,
  compact,
  deriveResponsiveLayout,
  moveWidgetByKey,
  findFreePosition,
  canRemove,
  emptyLayout,
} from './grid.js';
export type { MoveResult, ResizeResult } from './grid.js';

export { stableInstanceId } from './ids.js';

export {
  DASHBOARD_SCOPE_PRECEDENCE,
  resolveDashboardScope,
  forkDashboard,
  prepareDashboardSave,
  hasChanges,
  describeStaleSave,
  duplicateInstance,
  EditorHistory,
} from './persistence.js';
export type {
  ScopeResolution,
  DashboardSaveRejection,
  DashboardSaveRequest,
  DashboardSavePlan,
  DashboardSavePermissions,
  SavePlanOptions,
  StaleSaveResolution,
  EditorSnapshot,
} from './persistence.js';

export {
  WidgetDataRegistry,
  ProviderTimeoutError,
  describeDataHealth,
  isStale,
  widgetsDueForRefresh,
} from './providers.js';
export type {
  ProviderRequest,
  WidgetDataProvider,
  WidgetDataState,
  ProviderTelemetry,
  RegistryOptions,
  DataHealth,
} from './providers.js';

export { importLegacyDashboard, previewImport } from './legacy-import.js';
export type {
  LegacyWidgetPreferences,
  LegacyWidgetMap,
  LegacyImportOptions,
  ImportPreview,
} from './legacy-import.js';

export {
  DashboardGrid,
  breakpointForWidth,
  useDashboardBreakpoint,
} from './DashboardGrid.js';
export type {
  DashboardGridProps,
  WidgetRenderHelpers,
} from './DashboardGrid.js';

export { WidgetFrame, WidgetErrorBoundary } from './WidgetFrame.js';
export type {
  WidgetStatus,
  WidgetFrameProps,
  WidgetFrameDataHelpers,
} from './WidgetFrame.js';

export { WidgetPicker } from './WidgetPicker.js';
export type { WidgetCatalogEntry, WidgetPickerProps } from './WidgetPicker.js';

export { useDashboardEditor } from './editor.js';
export type {
  DashboardSaveResult,
  DashboardPersistenceApi,
  DashboardEditorOptions,
  DashboardConflict,
  DashboardEditor,
} from './editor.js';

export { useWidgetData, widgetStatusFromData } from './widget-data.js';
export type {
  WidgetDataLoadResult,
  WidgetFrameDataStatus,
} from './widget-data.js';

export { WidgetRegistry, intervalRefreshDue, eventRefreshMatches } from './widget-registry.js';
export type {
  WidgetRendererSlot,
  WidgetRenderer,
  RendererRegistration,
  ResolvedWidgetManifest,
  RefreshEntry,
} from './widget-registry.js';

export { WidgetRenderBoundary } from './widget-boundary.js';
export type { WidgetRenderBoundaryProps } from './widget-boundary.js';

export { WidgetManifestRenderer } from './widget-manifest-renderer.js';
export type {
  WidgetRenderEntry,
  WidgetManifestRendererProps,
} from './widget-manifest-renderer.js';

// --- data-views (PLT-W1-59) ---------------------------------------------------------------
// Higher-level data views: filter bar / query builder, saved views, list/table/board/calendar/
// timeline/tree, master-detail, bulk actions, keyset infinite scroll, facets, zero-result
// states. Built on the data grid and forms layers; the filter model is the single
// `FilterExpression` from @ottili/foundation-contracts/saved-view, evaluated by
// @ottili/foundation-core/saved-view.

export {
  condition,
  addCondition,
  removeField,
  clearFilters,
  evaluateFilter,
  chipsFor,
  filterBarState,
  buildQuery,
} from './data-views/query-builder.js';
export type {
  FilterCondition,
  FilterExpression,
  FilterChip,
  FilterBarState,
  ViewQuery,
} from './data-views/query-builder.js';

export type {
  ViewMode,
  FacetBucket,
  Facet,
  KeysetPage,
  BulkSelection,
  SavedViewRecord,
} from './data-views/types.js';
export {
  buildFacet,
  toggleFacetValue,
  appliedFacetCount,
  isEmptyPage,
  hasMorePages,
  keysetPage,
  toggleSelection,
  selectAllOnPage,
  clearSelection,
  selectionCount,
} from './data-views/facets.js';

export {
  scopeOptions,
  groupByScope,
  resolveEffectiveView,
  maySaveAt,
  VIEW_MODES,
  VIEW_MODE_LABEL_KEYS,
  isSupportedMode,
} from './data-views/saved-views.js';
export type {
  ScopeOption,
  SavedViewGroup,
} from './data-views/saved-views.js';
export {
  MODE_CAPABILITIES,
  capabilitiesFor,
  groupFieldFor,
  dateFieldFor,
  parentFieldFor,
  acceptsDropFor,
} from './data-views/view-modes.js';


