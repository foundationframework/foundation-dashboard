/**
 * Legacy dashboard importer — SoT §22.7, §52.
 *
 * "Ein Importer übernimmt bekannte alte Widget IDs, Order, Hidden State und Layout. Nicht
 * unterstützte Widgets werden transparent gemeldet."
 *
 * The transparency requirement is the important half: a widget that has no Foundation
 * counterpart is *reported*, never silently dropped. A user whose dashboard quietly loses
 * three cards during a migration has no way to know what happened or ask for it back.
 *
 * Ported from Foundation v1 (packages/foundation/dashboard/src/legacy-import.ts), with
 * `stableInstanceId` now imported from this package's own ids.ts (see its header) rather
 * than @ottili/foundation-core, which has no such export in v2.
 */
import type {
  DashboardDocument,
  LegacyDashboardImportResult,
  WidgetInstance,
  WidgetPlacement,
} from "@ottili/foundation-contracts/dashboard";

import { stableInstanceId } from "./ids.js";
import { deriveResponsiveLayout, findFreePosition } from "./grid.js";

/**
 * The legacy dashboard persisted widget preferences as an ordered id list plus a hidden
 * set (see `lib/dashboard/widgets/constants.ts` in the legacy app, SoT §51.2).
 */
export interface LegacyWidgetPreferences {
  order?: readonly string[];
  hidden?: readonly string[];
  /** Optional legacy per-widget size hint, if the old dashboard stored one. */
  sizes?: Readonly<Record<string, { w: number; h: number }>>;
}

/**
 * Legacy widget id → Foundation widget id. Only entries listed here are migrated; anything
 * else is reported as unsupported, which is exactly what makes the import honest.
 */
export type LegacyWidgetMap = Readonly<Record<string, string>>;

export interface LegacyImportOptions {
  preferences: LegacyWidgetPreferences;
  widgetMap: LegacyWidgetMap;
  /** Default footprint per Foundation widget id. */
  defaultSizes: Readonly<Record<string, { w: number; h: number }>>;
  dashboardId: string;
  productId: string;
  companyId: string;
  schemaVersion: number;
}

export function importLegacyDashboard(options: LegacyImportOptions): LegacyDashboardImportResult {
  const { preferences, widgetMap, defaultSizes, dashboardId } = options;

  const hidden = new Set(preferences.hidden ?? []);
  const order = preferences.order ?? Object.keys(widgetMap);

  const imported: string[] = [];
  const unsupported: string[] = [];
  const instances: WidgetInstance[] = [];
  const desktop: Record<string, WidgetPlacement> = {};

  order.forEach((legacyId, index) => {
    const widgetId = widgetMap[legacyId];
    if (!widgetId) {
      unsupported.push(legacyId);
      return;
    }

    // Deterministic so re-running an import does not duplicate widgets.
    const instanceId = stableInstanceId(dashboardId, widgetId, index);
    const instance: WidgetInstance = {
      instanceId,
      widgetId,
      configuration: {},
      hidden: hidden.has(legacyId),
      locked: false,
      required: false,
    };
    instances.push(instance);

    const size = preferences.sizes?.[legacyId] ?? defaultSizes[widgetId] ?? { w: 6, h: 2 };
    desktop[instanceId] = findFreePosition(desktop, instances, size, "desktop");
    imported.push(legacyId);
  });

  const document: DashboardDocument = {
    dashboardId,
    productId: options.productId,
    companyId: options.companyId,
    scope: "user",
    // A fresh import has no server revision yet; the first save assigns one.
    revision: "",
    instances,
    layout: {
      desktop,
      tablet: deriveResponsiveLayout(desktop, instances, "tablet"),
      mobile: deriveResponsiveLayout(desktop, instances, "mobile"),
    },
    schemaVersion: options.schemaVersion,
    updatedAt: new Date(0).toISOString(),
  };

  return { imported, unsupported, document };
}

/**
 * A human-readable summary of what an import will do, shown BEFORE it is applied so the
 * user can see which widgets they are about to lose.
 */
export interface ImportPreview {
  importedCount: number;
  unsupportedCount: number;
  unsupported: readonly string[];
  /** True when nothing at all could be migrated — offer to start fresh instead. */
  empty: boolean;
}

export function previewImport(result: LegacyDashboardImportResult): ImportPreview {
  return {
    importedCount: result.imported.length,
    unsupportedCount: result.unsupported.length,
    unsupported: result.unsupported,
    empty: result.imported.length === 0,
  };
}
