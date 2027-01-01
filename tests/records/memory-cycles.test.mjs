/**
 * PLT-W1-61 — 200 mount/unmount cycles of the record page.
 *
 * The rule under test: a record page that is mounted and unmounted 200 times must not grow
 * the heap and must not leave a listener or an observer behind.
 *
 * The measurement runs in a child process started with `--expose-gc`: without a garbage
 * collector the heap of a React tree grows by tens of megabytes for reasons that have nothing
 * to do with a leak, so the child refuses to report a number it cannot trust.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { packageRoot } from './dom-harness.mjs';

const CHILD_FLAG = '--memory-child';
const CYCLES = 200;
/** The heap growth that is still acceptable after 200 cycles (8 MB). */
const MEMORY_BUDGET_BYTES = 8 * 1024 * 1024;

if (process.argv.includes(CHILD_FLAG)) {
  await runChild();
} else {
  test('200 mount/unmount cycles leave no heap growth and no listener behind', async () => {
    const result = await runChildProcess();
    assert.equal(result.cycles, CYCLES, 'the child did not run the full number of cycles');
    assert.equal(result.gcAvailable, true, 'the child ran without --expose-gc, so the number is meaningless');
    assert.ok(
      result.growthBytes < MEMORY_BUDGET_BYTES,
      `the heap grew by ${result.growthBytes} B over ${CYCLES} cycles (budget ${MEMORY_BUDGET_BYTES} B)`,
    );
    assert.equal(
      result.listenersAfterLastCycle,
      result.listenersAfterFirstCycle,
      'the listeners on the container grew over the cycles — a mount leaks a listener',
    );
    assert.equal(
      result.documentListenersAfterLastCycle,
      result.documentListenersAfterFirstCycle,
      'the listeners on the document grew over the cycles — a mount leaks a global listener',
    );
    assert.equal(
      result.listenersAfterUnmount,
      result.listenersAfterMount,
      'the unmount did not release every listener of the mount — the clean-up is not complete',
    );
    assert.equal(result.observersLive, 0, 'an observer was left connected after the last unmount');
    assert.equal(
      result.observersProbeDetected,
      true,
      'the observer instrumentation did not see its own probe — the measurement is broken',
    );
    assert.equal(result.containerChildren, 0, 'the container still holds the mounted tree');
  });
}

/** Start the measurement in a child process with the garbage collector enabled. */
function runChildProcess() {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--expose-gc', fileURLToPath(import.meta.url), CHILD_FLAG],
      { cwd: packageRoot, env: { ...process.env, NODE_ENV: 'test' } },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      const line = stdout
        .split('\n')
        .find((entry) => entry.startsWith('RESULT '));
      if (code !== 0 || line === undefined) {
        reject(new Error(`the memory child failed (exit ${code}):\n${stdout}\n${stderr}`));
        return;
      }
      resolve(JSON.parse(line.slice('RESULT '.length)));
    });
  });
}

/** The measurement itself: mount and unmount the record page in a loop. */
async function runChild() {
  const { resolveJsdom, installDom, instrumentListeners, instrumentObservers, SHELL } =
    await import('./dom-harness.mjs');
  const JSDOM = await resolveJsdom();
  const gcAvailable = typeof globalThis.gc === 'function';
  if (!gcAvailable) {
    process.stderr.write('the memory child needs --expose-gc\n');
    process.exit(3);
  }

  const dom = new JSDOM(SHELL, { pretendToBeVisual: true, url: 'https://ottili.test/record/rec-1' });
  installDom(dom.window);
  const listeners = instrumentListeners(dom.window);
  const observers = instrumentObservers(dom.window);

  const { createElement, act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { RecordView } = await import('../../dist/records/index.js');

  const record = { id: 'rec-1', name: 'Annual accounts 2026', status: 'approved' };
  const columns = [
    { columnId: 'name', label: 'Name', visible: true, order: 0 },
    { columnId: 'status', label: 'Status', visible: true, order: 1 },
  ];
  const element = createElement(RecordView, {
    record,
    header: {
      title: { columnId: 'name', label: 'Name', visible: true, order: 0 },
      identifier: { columnId: 'id', label: 'Identifier', visible: true, order: 0 },
      status: { columnId: 'status', label: 'Status', visible: true, order: 0 },
    },
    summary: { record, fields: columns, label: 'Details' },
    related: { rows: [{ id: 'rel-1', name: 'Related record' }], columns, label: 'Related' },
    comments: {
      comments: [{ id: 'c-1', author: 'Ada Lovelace', text: 'Looks good.', at: '21.10.2026' }],
      label: 'Comments',
    },
  });

  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);

  let listenersAfterMount = 0;
  let listenersAfterUnmount = 0;
  async function cycle() {
    const root = createRoot(container);
    await act(async () => {
      root.render(element);
    });
    const afterMount = listeners.countFor(container);
    await act(async () => {
      root.unmount();
    });
    const afterUnmount = listeners.countFor(container);
    if (listenersAfterMount === 0) {
      listenersAfterMount = afterMount;
      listenersAfterUnmount = afterUnmount;
    }
  }

  await cycle();
  const containerListenersAfterFirstCycle = listeners.countFor(container);
  const documentListenersAfterFirstCycle = listeners.countFor(dom.window.document);

  globalThis.gc();
  const heapStart = process.memoryUsage().heapUsed;
  for (let index = 0; index < CYCLES; index += 1) {
    await cycle();
  }
  globalThis.gc();
  const heapEnd = process.memoryUsage().heapUsed;

  const containerListenersAfterLastCycle = listeners.countFor(container);
  const documentListenersAfterLastCycle = listeners.countFor(dom.window.document);

  // The probe proves that the instrumentation sees an observer when one is really created.
  const probe = new dom.window.MutationObserver(() => {});
  probe.observe(dom.window.document.body, { childList: true });
  const observersProbeDetected = observers.live() >= 1;
  probe.disconnect();
  const observersLive = observers.live();

  const result = {
    cycles: CYCLES,
    gcAvailable,
    heapStart,
    heapEnd,
    growthBytes: heapEnd - heapStart,
    listenersAfterFirstCycle: containerListenersAfterFirstCycle,
    listenersAfterLastCycle: containerListenersAfterLastCycle,
    documentListenersAfterFirstCycle,
    documentListenersAfterLastCycle,
    listenersAfterMount,
    listenersAfterUnmount,
    observersCreated: observers.created.length,
    observersLive,
    observersProbeDetected,
    containerChildren: container.childNodes.length,
  };
  process.stdout.write(`RESULT ${JSON.stringify(result)}\n`);
}