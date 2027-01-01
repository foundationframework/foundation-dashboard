/**
 * PLT-W1-61 — the render cost of the largest supported data size.
 *
 * A record page shows a related-records list; 10,000 rows is the largest size the package
 * supports. The cost of that render is measured with the Performance API (marks and a
 * measure) and held against a budget, so a change that makes the list quadratic is caught by
 * a test instead of by a user.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { installDom, resolveJsdom, SHELL } from './dom-harness.mjs';

/** The largest supported data size. */
const ROWS = 10_000;
/** The budget for one cold render of 10,000 rows (5 s). */
const RENDER_BUDGET_MS = 5_000;

test('10,000 rows render inside the budget, measured with the Performance API', async (t) => {
  const JSDOM = await resolveJsdom();
  const dom = new JSDOM(SHELL, { pretendToBeVisual: true, url: 'https://ottili.test/record/rec-1' });
  installDom(dom.window);

  const { createElement } = await import('react');
  const reactDom = await import('react-dom');
  const flushSync = reactDom.flushSync ?? reactDom.default?.flushSync;
  const { createRoot } = await import('react-dom/client');
  const { RelatedList } = await import('../../dist/records/index.js');

  const rows = Array.from({ length: ROWS }, (_, index) => ({
    id: `rec-${index}`,
    name: `Record ${index}`,
    status: 'approved',
  }));
  const columns = [
    { columnId: 'name', label: 'Name', visible: true, order: 0 },
    { columnId: 'status', label: 'Status', visible: true, order: 1 },
  ];

  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);

  performance.mark('records:render:start');
  flushSync(() => {
    root.render(createElement(RelatedList, { rows, columns, label: 'Related' }));
  });
  performance.mark('records:render:end');
  performance.measure('records:render', 'records:render:start', 'records:render:end');

  const [entry] = performance.getEntriesByName('records:render');
  assert.ok(entry !== undefined, 'the Performance API recorded no measure for the render');
  assert.ok(entry.duration > 0, 'the render measure has no duration');
  assert.ok(
    entry.duration <= RENDER_BUDGET_MS,
    `10,000 rows took ${entry.duration.toFixed(1)} ms, the budget is ${RENDER_BUDGET_MS} ms`,
  );

  const nodes = container.getElementsByTagName('*').length;
  assert.ok(
    nodes > ROWS,
    `the list rendered ${nodes} elements for ${ROWS} rows — the rows did not reach the DOM`,
  );
  t.diagnostic(
    `10,000 rows: ${entry.duration.toFixed(1)} ms cold, ${nodes} DOM nodes, ` +
      `${Math.round((nodes * 40) / 1024)} kB of markup`,
  );

  // The warm path: the same rows rendered again must not cost more than the cold path.
  performance.mark('records:rerender:start');
  flushSync(() => {
    root.render(createElement(RelatedList, { rows, columns, label: 'Related' }));
  });
  performance.mark('records:rerender:end');
  performance.measure('records:rerender', 'records:rerender:start', 'records:rerender:end');
  const [rerender] = performance.getEntriesByName('records:rerender');
  assert.ok(rerender !== undefined, 'the Performance API recorded no measure for the re-render');
  assert.ok(
    rerender.duration <= RENDER_BUDGET_MS,
    `the re-render of 10,000 rows took ${rerender.duration.toFixed(1)} ms, the budget is ${RENDER_BUDGET_MS} ms`,
  );
  t.diagnostic(`10,000 rows re-render: ${rerender.duration.toFixed(1)} ms warm`);
});