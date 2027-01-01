/**
 * PLT-W1-61 — the packaging of the record pages.
 *
 * The package has to be publishable: the tarball may only carry the intended files, the
 * exports map has to resolve for an ESM consumer, the type declarations have to resolve for
 * a TypeScript consumer, and the peer dependency ranges have to accept the React version the
 * workspace installs.
 *
 * The manifest of the package is owned by another job (see docs/gaps/PLT-W1-61.md,
 * GAP-PKG-EXPORTS), so the test states the contract in both directions: what the manifest
 * declares must exist, and what the manifest does not declare yet must be documented as a gap
 * instead of being silently accepted.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { packageRoot, repoRoot } from './dom-harness.mjs';

const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));

test('npm pack lists only the intended files', () => {
  const output = execFileSync('npm', ['pack', '--dry-run', '--json'], {
    cwd: packageRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const [tarball] = JSON.parse(output.slice(output.indexOf('[')));
  const files = tarball.files.map((file) => file.path);
  assert.ok(files.length > 0, 'the tarball is empty');
  const unexpected = files.filter(
    (file) => !file.startsWith('dist/') && !['package.json', 'README.md', 'LICENSE'].includes(file),
  );
  assert.deepEqual(unexpected, [], `the tarball carries files that are not published: ${unexpected.join(', ')}`);
  for (const expected of [
    'dist/records/index.js',
    'dist/records/index.d.ts',
    'dist/records/record-state-region.js',
    'dist/records/record-state-region.d.ts',
    'dist/records/approvals-widget-view.js',
    'dist/records/approvals-widget-view.d.ts',
  ]) {
    assert.ok(files.includes(expected), `the tarball does not carry ${expected}`);
  }
});

test('the exports map of the package resolves for an ESM consumer', async () => {
  for (const [name, entry] of Object.entries(manifest.exports)) {
    for (const target of [entry.types, entry.import]) {
      if (target === undefined) continue;
      assert.ok(
        fs.existsSync(path.join(packageRoot, target)),
        `exports["${name}"] points at ${target}, which does not exist`,
      );
    }
  }

  const records = manifest.exports['./records'];
  if (records === undefined) {
    // The subpath is not declared yet. That is a gap of another job, and a gap that has to
    // stay visible: the test fails as soon as the documentation of it disappears.
    const gaps = fs.readFileSync(path.join(repoRoot, 'docs/gaps', 'PLT-W1-61.md'), 'utf8');
    assert.match(
      gaps,
      /GAP-PKG-EXPORTS/,
      'the "./records" subpath is not exported and the gap is not documented in docs/gaps/PLT-W1-61.md',
    );
    // The README must not advertise an import path that does not resolve.
    const readme = fs.readFileSync(path.join(packageRoot, 'src', 'records', 'README.md'), 'utf8');
    assert.match(
      readme,
      /GAP-PKG-EXPORTS/,
      'the README advertises "@ottili/foundation-dashboard/records" while the manifest does not declare it',
    );
  }

  // The entry point itself must load and expose the record pages.
  const entry = path.join(packageRoot, 'dist', 'records', 'index.js');
  assert.ok(fs.existsSync(entry), 'the record entry point was not built');
  const module = await import(pathToFileURL(entry).href);
  for (const name of [
    'RecordStateRegion',
    'ApprovalsWidgetView',
    'RecordView',
    'loading',
    'empty',
    'error',
    'widgetState',
  ]) {
    assert.ok(module[name] !== undefined, `the record entry point does not export ${name}`);
  }
});

test('the type declarations of the record pages resolve for a TypeScript consumer', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'plt-w1-61-consumer-'));
  try {
    // The consumer is an ES module: the record pages are published as ESM.
    fs.writeFileSync(
      path.join(directory, 'package.json'),
      JSON.stringify({ name: 'plt-w1-61-consumer', type: 'module', private: true }, null, 2),
    );
    const entry = path.join(packageRoot, 'dist', 'records', 'index.js');
    const specifier = path.relative(directory, entry).split(path.sep).join('/');
    const consumer = path.join(directory, 'consumer.ts');
    fs.writeFileSync(
      consumer,
      [
        `import { ApprovalsWidgetView, RecordStateRegion, empty, error, loading, widgetState } from '${specifier}';`,
        `import type { ApprovalsWidgetState, RecordPageState } from '${specifier}';`,
        '',
        `const state: RecordPageState = loading();`,
        `const failure: RecordPageState = error('record.load_failed', 'boom');`,
        `const blank: RecordPageState = empty();`,
        `export const region = RecordStateRegion({ state, label: 'Loading' });`,
        `export const widget: ApprovalsWidgetState = widgetState(null, {`,
        `  states: ['draft', 'pending', 'submitted', 'approved', 'rejected', 'requested_changes', 'cancelled', 'archived'],`,
        `  transitions: [],`,
        `  stateLabels: { draft: 'Draft', pending: 'Pending', submitted: 'Submitted', approved: 'Approved', rejected: 'Rejected', requested_changes: 'Changes', cancelled: 'Cancelled', archived: 'Archived' },`,
        `  stateColors: { draft: 'neutral', pending: 'informative', submitted: 'informative', approved: 'healthy', rejected: 'critical', requested_changes: 'warning', cancelled: 'neutral', archived: 'neutral' },`,
        `}, []);`,
        `export const approvals = ApprovalsWidgetView({ state: widget });`,
        `export const status = failure.status === 'error' ? blank.status : 'ok';`,
        '',
      ].join('\n'),
    );
    const tsc = path.join(packageRoot, 'node_modules', 'typescript', 'bin', 'tsc');
    const result = spawnSync(
      process.execPath,
      [
        tsc,
        '--noEmit',
        '--strict',
        '--target',
        'es2022',
        '--module',
        'nodenext',
        '--moduleResolution',
        'nodenext',
        '--skipLibCheck',
        consumer,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(
      result.status,
      0,
      `the consumer of the record pages does not type-check:\n${result.stdout}\n${result.stderr}`,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('the peer dependency ranges accept the installed React', () => {
  for (const name of ['react', 'react-dom']) {
    const range = manifest.peerDependencies?.[name];
    assert.ok(range !== undefined, `the package declares no peer dependency on ${name}`);
    const installed = JSON.parse(
      fs.readFileSync(path.join(packageRoot, 'node_modules', name, 'package.json'), 'utf8'),
    ).version;
    assert.ok(
      satisfies(installed, range),
      `the peer range "${range}" does not accept the installed ${name} ${installed}`,
    );
  }
});

/** Compare two dotted versions. */
function compare(left, right) {
  const a = left.split('.').map((part) => Number.parseInt(part, 10));
  const b = right.split('.').map((part) => Number.parseInt(part, 10));
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

/** Whether a version satisfies a caret range. */
function satisfiesCaret(version, base) {
  if (compare(version, base) < 0) return false;
  const v = version.split('.').map((part) => Number.parseInt(part, 10));
  const b = base.split('.').map((part) => Number.parseInt(part, 10));
  if (b[0] > 0) return v[0] === b[0];
  if (b[1] > 0) return v[0] === 0 && v[1] === b[1];
  return v[0] === 0 && v[1] === 0 && v[2] === b[2];
}

/** Whether a version satisfies a tilde range. */
function satisfiesTilde(version, base) {
  if (compare(version, base) < 0) return false;
  const v = version.split('.').map((part) => Number.parseInt(part, 10));
  const b = base.split('.').map((part) => Number.parseInt(part, 10));
  return v[0] === b[0] && v[1] === b[1];
}

/** Whether a version satisfies a peer dependency range. */
function satisfies(version, range) {
  return range.split('||').some((part) => {
    const trimmed = part.trim();
    if (trimmed.startsWith('^')) return satisfiesCaret(version, trimmed.slice(1));
    if (trimmed.startsWith('~')) return satisfiesTilde(version, trimmed.slice(1));
    if (/^\d+\.\d+\.\d+$/.test(trimmed)) return trimmed === version;
    throw new Error(`unsupported peer dependency range: "${trimmed}"`);
  });
}