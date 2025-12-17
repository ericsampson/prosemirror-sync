/**
 * Unit tests for SvelteSyncExtension
 *
 * Tests the Svelte-specific sync extension that uses onUpdate() for subscriptions.
 * Uses ConvexClientFake from convex-helpers for realistic testing.
 */

import { describe, expect, test, vi } from "vitest";
import { ConvexClientFake } from "convex-helpers/browser/testing";
import type { SyncApi } from "../../client/index.js";
import type { TiptapSyncInitialState } from "../../core/types.js";
import { SvelteSyncExtension, createSvelteSyncExtension } from "./SvelteSyncExtension.js";

// Mock SyncApi - we need properly typed function references
const mockSyncApi = {
  latestVersion: { _type: "query" } as any,
  getSnapshot: { _type: "query" } as any,
  getSteps: { _type: "query" } as any,
  submitSnapshot: { _type: "mutation" } as any,
  submitSteps: { _type: "mutation" } as any,
} as SyncApi;

// Mock initial state
const mockInitialState: TiptapSyncInitialState = {
  initialContent: { type: "doc", content: [{ type: "paragraph" }] },
  initialVersion: 1,
};

describe("SvelteSyncExtension", () => {
  describe("constructor", () => {
    test("creates instance with required parameters", () => {
      const client = new ConvexClientFake();
      const ext = new SvelteSyncExtension(
        client,
        "test-doc-id",
        mockSyncApi,
        mockInitialState,
      );

      expect(ext).toBeInstanceOf(SvelteSyncExtension);
    });

    test("accepts optional TiptapSyncOptions", () => {
      const client = new ConvexClientFake();
      const onSyncError = vi.fn();
      const ext = new SvelteSyncExtension(
        client,
        "test-doc-id",
        mockSyncApi,
        mockInitialState,
        {
          debug: true,
          onSyncError,
          snapshotDebounceMs: 2000,
        },
      );

      expect(ext).toBeInstanceOf(SvelteSyncExtension);
    });
  });

  describe("create()", () => {
    test("returns a Tiptap extension", () => {
      const client = new ConvexClientFake();
      const ext = new SvelteSyncExtension(
        client,
        "test-doc-id",
        mockSyncApi,
        mockInitialState,
      );

      const extension = ext.create();

      expect(extension).toBeDefined();
      expect(extension.name).toBe("convex-sync");
    });
  });
});

describe("createSvelteSyncExtension factory", () => {
  test("creates and returns extension directly", () => {
    const client = new ConvexClientFake();
    const extension = createSvelteSyncExtension(
      client,
      "test-doc-id",
      mockSyncApi,
      mockInitialState,
    );

    expect(extension).toBeDefined();
    expect(extension.name).toBe("convex-sync");
  });

  test("accepts optional options", () => {
    const client = new ConvexClientFake();
    const onSyncError = vi.fn();
    const extension = createSvelteSyncExtension(
      client,
      "test-doc-id",
      mockSyncApi,
      mockInitialState,
      { onSyncError, debug: true },
    );

    expect(extension).toBeDefined();
    expect(extension.name).toBe("convex-sync");
  });
});
