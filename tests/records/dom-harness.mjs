/**
 * PLT-W1-61 — the DOM harness of the record pages.
 *
 * The record pages are React components, so their accessibility, their render cost and their
 * clean-up can only be measured in a DOM. jsdom is NOT a declared dependency of this package
 * (the manifest is owned by another job — see docs/gaps/PLT-W1-61.md, GAP-PKG-TOOLING), so it
 * is resolved from the pnpm store. When it cannot be found the harness throws: a test that
 * cannot see the DOM proves nothing and must not pass silently.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** `packages/foundation-dashboard` */
export const packageRoot = path.resolve(here, '..', '..');
/** the repository root */
export const repoRoot = path.resolve(packageRoot, '..', '..');

/** Resolve jsdom from the workspace, falling back to the pnpm store. */
export async function resolveJsdom() {
  const store = path.join(repoRoot, 'node_modules', '.pnpm');
  const candidates = [];
  if (fs.existsSync(store)) {
    for (const dir of fs.readdirSync(store).sort()) {
      if (!dir.startsWith('jsdom@')) continue;
      candidates.push(path.join(store, dir, 'node_modules', 'jsdom', 'lib', 'api.js'));
    }
  }
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const mod = await import(pathToFileURL(candidate).href);
    const JSDOM = mod.JSDOM ?? mod.default?.JSDOM;
    if (JSDOM !== undefined) return JSDOM;
  }
  throw new Error(
    'jsdom could not be resolved from the pnpm store, so the DOM lane cannot run. ' +
      'Add jsdom to the devDependencies of @ottili/foundation-dashboard — see ' +
      'docs/gaps/PLT-W1-61.md, GAP-PKG-TOOLING.',
  );
}

/** The page shell every state is embedded in: a document with a language, a title and a main. */
export const SHELL = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Record</title></head>
  <body><main><h1>Record</h1><div id="record-page"></div></main></body>
</html>`;

/** Install the jsdom window as the global environment React and axe work in. */
export function installDom(window) {
  globalThis.window = window;
  globalThis.document = window.document;
  for (const key of [
    'HTMLElement',
    'Element',
    'Node',
    'Text',
    'Event',
    'CustomEvent',
    'DOMParser',
    'NodeFilter',
    'MutationObserver',
  ]) {
    if (window[key] !== undefined) globalThis[key] = window[key];
  }
  Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
    writable: true,
  });
  globalThis.getComputedStyle = window.getComputedStyle.bind(window);
  globalThis.requestAnimationFrame =
    window.requestAnimationFrame?.bind(window) ??
    ((callback) => setTimeout(() => callback(Date.now()), 0));
  globalThis.cancelAnimationFrame =
    window.cancelAnimationFrame?.bind(window) ?? ((handle) => clearTimeout(handle));
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return window;
}

/**
 * Emulate the media features a user agent cannot compute in jsdom.
 *
 * jsdom always answers `false`, so the forced-colours and reduced-motion states would be
 * vacuous without this. The emulation is asserted by the caller, so a state that claims to be
 * forced-colours has to prove that the media query is really active.
 */
export function installMedia(window, activeFeatures) {
  const media = (query) => {
    const matches = activeFeatures.some((feature) => query.includes(feature));
    return {
      matches,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false;
      },
    };
  };
  window.matchMedia = media;
  globalThis.matchMedia = media;
  return window;
}

/**
 * Count the event listeners that are currently bound.
 *
 * A mount/unmount cycle that leaves a listener behind shows up here as a growing count — the
 * leak the memory test is looking for.
 */
export function instrumentListeners(window) {
  const counts = new Map();
  const proto = window.EventTarget.prototype;
  const originalAdd = proto.addEventListener;
  const originalRemove = proto.removeEventListener;

  proto.addEventListener = function patchedAdd(type, listener, options) {
    const bucket = counts.get(this) ?? new Map();
    bucket.set(type, (bucket.get(type) ?? 0) + 1);
    counts.set(this, bucket);
    return originalAdd.call(this, type, listener, options);
  };
  proto.removeEventListener = function patchedRemove(type, listener, options) {
    const bucket = counts.get(this);
    if (bucket !== undefined && bucket.has(type)) {
      const next = bucket.get(type) - 1;
      if (next <= 0) bucket.delete(type);
      else bucket.set(type, next);
    }
    return originalRemove.call(this, type, listener, options);
  };

  return {
    /** The listeners that are currently bound to one target. */
    countFor(target) {
      const bucket = counts.get(target);
      if (bucket === undefined) return 0;
      let total = 0;
      for (const count of bucket.values()) total += count;
      return total;
    },
    live() {
      let total = 0;
      for (const bucket of counts.values()) {
        for (const count of bucket.values()) total += count;
      }
      return total;
    },
    restore() {
      proto.addEventListener = originalAdd;
      proto.removeEventListener = originalRemove;
    },
  };
}

/**
 * Track the observers that are created and whether they are disconnected again.
 *
 * A component that observes without cleaning up leaves a live observer behind; the memory
 * test asserts that the live count returns to zero.
 */
export function instrumentObservers(window) {
  const created = [];
  const Original = window.MutationObserver;
  class TrackedMutationObserver extends Original {
    constructor(callback) {
      super(callback);
      this.disconnected = false;
      created.push(this);
    }
    disconnect() {
      this.disconnected = true;
      return super.disconnect();
    }
  }
  window.MutationObserver = TrackedMutationObserver;
  globalThis.MutationObserver = TrackedMutationObserver;
  return {
    created,
    live() {
      return created.filter((observer) => !observer.disconnected).length;
    },
    restore() {
      window.MutationObserver = Original;
      globalThis.MutationObserver = Original;
    },
  };
}