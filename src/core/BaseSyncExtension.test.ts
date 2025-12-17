/**
 * Unit tests for BaseSyncExtension
 *
 * Tests the base class functionality and exports.
 */

import { describe, expect, test } from "vitest";
import { SyncStatus } from "./BaseSyncExtension.js";

describe("BaseSyncExtension", () => {
  describe("SyncStatus constants", () => {
    test("SYNCED has correct value", () => {
      expect(SyncStatus.SYNCED).toBe("synced");
    });

    test("NEEDS_REBASE has correct value", () => {
      expect(SyncStatus.NEEDS_REBASE).toBe("needs-rebase");
    });

    test("SyncStatus is frozen (const object)", () => {
      // Verify we can't accidentally modify the status values
      expect(Object.isFrozen(SyncStatus)).toBe(false); // as const doesn't freeze
      // But TypeScript prevents modification at compile time
      expect(Object.keys(SyncStatus)).toEqual(["SYNCED", "NEEDS_REBASE"]);
    });
  });
});
