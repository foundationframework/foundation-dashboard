/**
 * foundation-dashboard — vitest setup (Blueprint ch. 44/58).
 *
 * Loads the jest-dom matchers for the jsdom React unit suite. No v1 source: the dashboard
 * package's browser/unit verification is new in v2 (same setup the other ui-bearing packages use).
 */
import "@testing-library/jest-dom/vitest";
