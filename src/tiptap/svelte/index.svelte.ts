/// <reference types="svelte" />

/**
 * Svelte 5 implementation of Tiptap + Convex sync
 *
 * Implements the same TiptapSyncResult interface as the React version,
 * but uses Svelte 5 runes for reactivity and convex-svelte for data fetching.
 *
 * Uses useQuery for initial snapshot loading (with skip pattern support),
 * then SvelteSyncExtension for real-time collaboration via onUpdate().
 */

import { useConvexClient, useQuery } from "convex-svelte";
import type { ConvexClientInterface } from "convex/browser";
import type { JSONContent } from "@tiptap/core";
import type { SyncApi } from "../../client/index.js";
import type {
  TiptapSyncOptions,
  TiptapSyncResult,
  TiptapSyncInitialState,
} from "../../core/types.js";
import { createSvelteSyncExtension } from "./SvelteSyncExtension.js";

// Re-export the sync extension class and factory
export { SvelteSyncExtension, createSvelteSyncExtension } from "./SvelteSyncExtension.js";

/**
 * Svelte 5 runes-based hook for Tiptap + Convex sync
 *
 * Implements the UseTiptapSync interface for Svelte applications.
 * Supports nullable id - pass null to skip loading (useful for conditional rendering).
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useTiptapSyncSvelte } from "@convex-dev/prosemirror-sync/tiptap/svelte";
 *   import { api } from "../convex/_generated/api";
 *
 *   // Can pass null to skip - no subscription created
 *   const sync = useTiptapSyncSvelte(api.sync, editingId);
 *
 *   $effect(() => {
 *     if (!sync.isLoading && sync.extension) {
 *       // Create editor with sync.extension and sync.initialContent
 *     }
 *   });
 * </script>
 * ```
 */
export function useTiptapSyncSvelte(
  syncApi: SyncApi,
  id: string | null,
  opts?: TiptapSyncOptions,
): TiptapSyncResult {
  const log: typeof console.log = opts?.debug ? console.debug : () => {};

  // Get convex client from Svelte context (via convex-svelte's useConvexClient)
  const browserClient = useConvexClient() as ConvexClientInterface;

  // Use useQuery with skip pattern for nullable id
  const snapshot = useQuery(
    syncApi.getSnapshot,
    () => id ? { id } : 'skip'
  );

  // Handle query errors
  $effect(() => {
    if (snapshot.error && opts?.onSyncError) {
      log("Error fetching snapshot:", snapshot.error);
      opts.onSyncError(snapshot.error);
    }
  });

  // Check for cached state (sessionStorage)
  const cachedState = id ? getCachedState(id) : undefined;

  // Derive initial state from query or cache
  let initialState = $derived.by((): TiptapSyncInitialState | null => {
    // Use cached state if available
    if (cachedState) return cachedState;

    // Skip if no id
    if (!id) return null;

    // Wait for query to load
    if (snapshot.isLoading) return null;

    // Parse snapshot data
    const data = snapshot.data as { content: string | null; version?: number } | undefined;
    if (data?.content !== null && data?.content !== undefined) {
      return {
        initialContent: JSON.parse(data.content),
        initialVersion: data.version!,
      };
    }

    return null;
  });

  // Track extension separately (not derived - created once)
  let extension = $state<ReturnType<typeof createSvelteSyncExtension> | null>(null);

  // Create sync extension once we have initial state
  $effect(() => {
    if (id && initialState && !extension) {
      // Create the sync extension using native onUpdate() subscription
      extension = createSvelteSyncExtension(
        browserClient,
        id,
        syncApi,
        initialState,
        opts,
      );
    }

    // Reset extension when id changes to null
    if (!id && extension) {
      extension = null;
    }
  });

  // Track optimistically created state for the create() function
  let optimisticState = $state<TiptapSyncInitialState | null>(null);

  // Create function for new documents
  async function create(content: JSONContent): Promise<void> {
    if (!id) {
      log("Cannot create document without id");
      return;
    }
    log("Creating new document", { id });
    await browserClient.mutation(syncApi.submitSnapshot, {
      id,
      version: 1,
      content: JSON.stringify(content),
    });
    // Optimistically set initial state
    optimisticState = {
      initialContent: content,
      initialVersion: 1,
    };
  }

  // Compute effective initial state (optimistic takes precedence)
  const effectiveInitialState = $derived(optimisticState ?? initialState);

  // Create extension for optimistic state
  $effect(() => {
    if (id && optimisticState && !extension) {
      extension = createSvelteSyncExtension(
        browserClient,
        id,
        syncApi,
        optimisticState,
        opts,
      );
    }
  });

  // Return reactive getters that match the interface
  return {
    get isLoading() {
      // Not loading if skipped, or if we have cached/optimistic state
      if (!id) return false;
      if (cachedState || optimisticState) return false;
      return snapshot.isLoading;
    },
    get extension() {
      return extension;
    },
    get initialContent() {
      return effectiveInitialState?.initialContent ?? null;
    },
    create,
  } as TiptapSyncResult;
}

function getCachedState(
  id: string,
  cacheKeyPrefix?: string,
): TiptapSyncInitialState | undefined {
  if (typeof sessionStorage === "undefined") return undefined;

  const cacheKey = `${cacheKeyPrefix ?? "convex-sync"}-${id}`;
  const cache = sessionStorage.getItem(cacheKey);
  if (cache) {
    const { content, version, steps } = JSON.parse(cache);
    return {
      initialContent: content as JSONContent,
      initialVersion: Number(version),
      restoredSteps: (steps ?? []) as object[],
    };
  }
}
