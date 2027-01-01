/**
 * PLT-W1-61 — the bundle budget of the record pages.
 *
 * Every public entry point of the record pages is bundled with the esbuild metafile and
 * compared with the committed budget (the measured size plus 15 %). The budget fails the
 * build when it is exceeded; the second test proves that the guard is armed, so a green run
 * cannot be the result of a budget that was never compared.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ENTRY_POINTS,
  budgetOf,
  measure,
  resolveEsbuild,
  withinBudget,
} from './bundle-measure.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const budgetFile = path.join(here, 'bundle-budget.json');

test('every record entry point stays inside its bundle budget', async () => {
  const budgets = JSON.parse(fs.readFileSync(budgetFile, 'utf8'));
  const esbuild = await resolveEsbuild();
  const measured = [];
  for (const entryPoint of ENTRY_POINTS) {
    const result = await measure(entryPoint, esbuild);
    const budget = budgetOf(budgets, entryPoint.id);
    measured.push(`${entryPoint.id}: ${result.bytes} B raw / ${result.gzipBytes} B gzip (${result.inputs} inputs)`);
    assert.ok(
      result.bytes <= budget.bytes,
      `${entryPoint.id} raw bundle is ${result.bytes} B, the budget is ${budget.bytes} B`,
    );
    assert.ok(
      result.gzipBytes <= budget.gzipBytes,
      `${entryPoint.id} gzip bundle is ${result.gzipBytes} B, the budget is ${budget.gzipBytes} B`,
    );
  }
  assert.ok(measured.length === ENTRY_POINTS.length);
});

test('the budget guard rejects a measurement above the budget', () => {
  const budgets = JSON.parse(fs.readFileSync(budgetFile, 'utf8'));
  const budget = budgetOf(budgets, 'foundation-dashboard/records');
  assert.equal(withinBudget({ bytes: budget.bytes, gzipBytes: budget.gzipBytes }, budget), true);
  assert.equal(withinBudget({ bytes: budget.bytes + 1, gzipBytes: budget.gzipBytes }, budget), false);
  assert.equal(withinBudget({ bytes: budget.bytes, gzipBytes: budget.gzipBytes + 1 }, budget), false);
});

test('the recorded budget is the measured size plus at most 15 %', () => {
  const budgets = JSON.parse(fs.readFileSync(budgetFile, 'utf8'));
  for (const entryPoint of ENTRY_POINTS) {
    const budget = budgetOf(budgets, entryPoint.id);
    const measured = budgets.measured?.[entryPoint.id];
    assert.ok(measured !== undefined, `no measured size recorded for ${entryPoint.id}`);
    assert.ok(
      budget.bytes <= Math.ceil(measured.bytes * 1.15),
      `${entryPoint.id} raw budget ${budget.bytes} B is more than 15 % above the measured ${measured.bytes} B`,
    );
    assert.ok(
      budget.gzipBytes <= Math.ceil(measured.gzipBytes * 1.15),
      `${entryPoint.id} gzip budget ${budget.gzipBytes} B is more than 15 % above the measured ${measured.gzipBytes} B`,
    );
  }
});