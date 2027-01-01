/**
 * PLT-W1-61 — bundle measurement helper for the record pages.
 *
 * The budget test measures every public entry point of the record pages with the esbuild
 * metafile (raw bytes, gzip bytes, number of inputs) and compares the result with the
 * committed budget in `bundle-budget.json`.
 *
 * esbuild is NOT a declared dependency of this package: the package manifest is owned by
 * another job (see docs/gaps/PLT-W1-61.md, GAP-PKG-TOOLING), so the binary is resolved from
 * the pnpm store. When it cannot be found the measurement throws — a budget that is not
 * measured is not a budget, so the test never skips.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** `packages/foundation-dashboard` */
export const packageRoot = path.resolve(here, '..', '..');
/** the repository root */
export const repoRoot = path.resolve(packageRoot, '..', '..');

/**
 * The public entry points of the record pages, in the order they are measured.
 *
 * - `foundation-dashboard/records` is the orchestration subpath of this package.
 * - `foundation-ui/records` are the presentational atoms the subpath re-exports.
 */
export const ENTRY_POINTS = [
  {
    id: 'foundation-dashboard/records',
    file: path.join(packageRoot, 'src', 'records', 'index.ts'),
    description:
      'The orchestration subpath of @ottili/foundation-dashboard: page state machine, lifecycle, mentions, versions, document viewer, approvals widget and the re-exported atoms.',
  },
  {
    id: 'foundation-ui/records',
    file: path.join(repoRoot, 'packages', 'foundation-ui', 'src', 'records.ts'),
    description:
      'The presentational atoms of @ottili/foundation-ui/records: RecordHeader, FieldGroup, RelatedList, Activity, Audit, Attachments, Comments, Actions, RecordView.',
  },
];

/** The externals every entry point keeps outside the bundle (the host provides them). */
const EXTERNAL = ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client', 'react-dom/server'];

/**
 * Resolve esbuild from the workspace, falling back to the pnpm store.
 *
 * Throws with an actionable message when the binary is missing.
 */
export async function resolveEsbuild() {
  const store = path.join(repoRoot, 'node_modules', '.pnpm');
  const candidates = [];
  if (fs.existsSync(store)) {
    for (const dir of fs.readdirSync(store).sort()) {
      if (!dir.startsWith('esbuild@')) continue;
      candidates.push(path.join(store, dir, 'node_modules', 'esbuild', 'lib', 'main.js'));
    }
  }
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const mod = await import(pathToFileURL(candidate).href);
    return mod.default ?? mod;
  }
  throw new Error(
    'esbuild could not be resolved from the pnpm store, so the bundle budget cannot be enforced. ' +
      'Add esbuild to the devDependencies of @ottili/foundation-dashboard — see ' +
      'docs/gaps/PLT-W1-61.md, GAP-PKG-TOOLING.',
  );
}

/**
 * Bundle one entry point and return the measured sizes.
 *
 * The measurement is deterministic: same sources, same esbuild version, same numbers.
 */
export async function measure(entryPoint, esbuild) {
  const result = await esbuild.build({
    absWorkingDir: repoRoot,
    entryPoints: [entryPoint.file],
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    external: EXTERNAL,
    outfile: 'bundle-measure.js',
    logLevel: 'silent',
  });
  const contents = result.outputFiles[0].contents;
  return {
    id: entryPoint.id,
    bytes: contents.byteLength,
    gzipBytes: zlib.gzipSync(contents, { level: 9 }).length,
    inputs: Object.keys(result.metafile.inputs).length,
  };
}

/** The committed budget of one entry point. */
export function budgetOf(budgets, id) {
  const budget = budgets?.budgets?.[id];
  if (budget === undefined) {
    throw new Error(`no bundle budget recorded for "${id}" in bundle-budget.json`);
  }
  return budget;
}

/** Whether a measurement stays inside its budget. */
export function withinBudget(measurement, budget) {
  return measurement.bytes <= budget.bytes && measurement.gzipBytes <= budget.gzipBytes;
}