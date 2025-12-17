/**
 * Unit tests for ReactSyncExtension
 *
 * Tests the React-specific sync extension that uses watchQuery() for subscriptions.
 */

import { describe, expect, test, vi } from "vitest";
import type { ConvexReactClientInterface, Watch } from "convex/browser";
import type { SyncApi } from "../../client/index.js";
import type { TiptapSyncInitialState } from "../../core/types.js";
import { ReactSyncExtension, createReactSyncExtension } from "./ReactSyncExtension.js";

// Mock SyncApi - just need the function references
const mockSyncApi = {
  latestVersion: { _type: "query" },
  getSnapshot: { _type: "query" },
  getSteps: { _type: "query" },
  submitSnapshot: { _type: "mutation" },
  submitSteps: { _type: "mutation" },
} as unknown as SyncApi;

// Mock initial state
const mockInitialState: TiptapSyncInitialState = {
  initialContent: { type: "doc", content: [{ type: "paragraph" }] },
  initialVersion: 1,
};

// Create a mock Watch object
function createMockWatch(): Watch<number | null> & {
  _onUpdateCallback?: () => void;
  _localQueryResult: number | null | undefined;
} {
  const watch = {
    onUpdate: vi.fn((callback) => {
      watch._onUpdateCallback = callback;
      return vi.fn(); // unsubscribe
    }),
    localQueryResult: vi.fn(() => watch._localQueryResult),
    journal: vi.fn(),
    _onUpdateCallback: undefined as (() => void) | undefined,
    _localQueryResult: undefined as number | null | undefined,
  };
  return watch as Watch<number | null> & {
    _onUpdateCallback?: () => void;
    _localQueryResult: number | null | undefined;
  };
}

// Create a mock ConvexReactClient
function createMockReactClient(): ConvexReactClientInterface & {
  _watch: ReturnType<typeof createMockWatch>;
} {
  const watch = createMockWatch();
  return {
    watchQuery: vi.fn(() => watch),
    mutation: vi.fn().mockResolvedValue(undefined),
    query: vi.fn().mockResolvedValue(undefined),
    _watch: watch,
  } as unknown as ConvexReactClientInterface & {
    _watch: ReturnType<typeof createMockWatch>;
  };
}

describe("ReactSyncExtension", () => {
  describe("constructor", () => {
    test("creates instance with required parameters", () => {
      const mockClient = createMockReactClient();
      const ext = new ReactSyncExtension(
        mockClient,
        "test-doc-id",
        mockSyncApi,
        mockInitialState,
      );

      expect(ext).toBeInstanceOf(ReactSyncExtension);
    });

    test("accepts optional TiptapSyncOptions", () => {
      const mockClient = createMockReactClient();
      const onSyncError = vi.fn();
      const ext = new ReactSyncExtension(
        mockClient,
        "test-doc-id",
        mockSyncApi,
        mockInitialState,
        {
          debug: true,
          onSyncError,
          snapshotDebounceMs: 2000,
        },
      );

      expect(ext).toBeInstanceOf(ReactSyncExtension);
    });
  });

  describe("create()", () => {
    test("returns a Tiptap extension", () => {
      const mockClient = createMockReactClient();
      const ext = new ReactSyncExtension(
        mockClient,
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

describe("createReactSyncExtension factory", () => {
  test("creates and returns extension directly", () => {
    const mockClient = createMockReactClient();
    const extension = createReactSyncExtension(
      mockClient,
      "test-doc-id",
      mockSyncApi,
      mockInitialState,
    );

    expect(extension).toBeDefined();
    expect(extension.name).toBe("convex-sync");
  });

  test("accepts optional options", () => {
    const mockClient = createMockReactClient();
    const onSyncError = vi.fn();
    const extension = createReactSyncExtension(
      mockClient,
      "test-doc-id",
      mockSyncApi,
      mockInitialState,
      { onSyncError, debug: true },
    );

    expect(extension).toBeDefined();
    expect(extension.name).toBe("convex-sync");
  });
});
