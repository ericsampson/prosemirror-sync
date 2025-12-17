/// <reference types="svelte" />

/**
 * Svelte 5 implementation of Tiptap + Convex sync
 *
 * Implements the same TiptapSyncResult interface as the React version,
 * but uses Svelte 5 runes for reactivity and convex-svelte for data fetching.
 *
 * Uses SvelteSyncExtension which directly uses ConvexClientInterface.onUpdate()
 * for push-based subscriptions native to the browser client.
 */

import { useConvexClient } from "convex-svelte";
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
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useTiptapSyncSvelte } from "@convex-dev/prosemirror-sync/tiptap/svelte";
 *   import { api } from "../convex/_generated/api";
 *
 *   const sync = useTiptapSyncSvelte(api.sync, documentId);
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
  id: string,
  opts?: TiptapSyncOptions,
): TiptapSyncResult {
  const log: typeof console.log = opts?.debug ? console.debug : () => {};

  // Get convex client from Svelte context (via convex-svelte's useConvexClient)
  const browserClient = useConvexClient() as ConvexClientInterface;

  // Reactive state using Svelte 5 runes
  let isLoading = $state(true);
  let initialState = $state<TiptapSyncInitialState | null>(null);
  let extension = $state<ReturnType<typeof createSvelteSyncExtension> | null>(null);

  // Check for cached state first
  const cachedState = getCachedState(id);
  if (cachedState) {
    initialState = cachedState;
    isLoading = false;
  }

  // Subscribe to snapshot from server
  $effect(() => {
    if (initialState) return; // Already have initial state

    const unsubscribe = browserClient.onUpdate(
      syncApi.getSnapshot,
      { id },
      (snapshot: { content: string | null; version?: number }) => {
        if (snapshot.content !== null) {
          initialState = {
            initialContent: JSON.parse(snapshot.content),
            initialVersion: snapshot.version!,
          };
        }
        isLoading = false;
      },
      (error: Error) => {
        log("Error fetching snapshot:", error);
        if (opts?.onSyncError) {
          opts.onSyncError(error);
        }
        isLoading = false;
      },
    );

    return unsubscribe;
  });

  // Create sync extension once we have initial state
  $effect(() => {
    if (initialState && !extension) {
      // Create the sync extension using native onUpdate() subscription
      extension = createSvelteSyncExtension(
        browserClient,
        id,
        syncApi,
        initialState,
        opts,
      );
    }
  });

  // Create function for new documents
  async function create(content: JSONContent): Promise<void> {
    log("Creating new document", { id });
    await browserClient.mutation(syncApi.submitSnapshot, {
      id,
      version: 1,
      content: JSON.stringify(content),
    });
    // Optimistically set initial state
    initialState = {
      initialContent: content,
      initialVersion: 1,
    };
  }

  // Return reactive getters that match the interface
  // Using getters so consumers see reactive updates
  return {
    get isLoading() {
      return isLoading;
    },
    get extension() {
      return extension;
    },
    get initialContent() {
      return initialState?.initialContent ?? null;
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
