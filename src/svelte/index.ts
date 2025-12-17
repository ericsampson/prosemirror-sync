/**
 * Svelte 5 implementation of useTiptapSync
 *
 * Implements the same TiptapSyncResult interface as the React version,
 * but uses Svelte 5 runes for reactivity and convex-svelte for data fetching.
 *
 * The core sync logic is reused from syncExtension (framework-agnostic).
 * We use an adapter to reshape the browser client's onUpdate() into the
 * watchQuery() pattern that syncExtension expects.
 */

import { useConvexClient } from "convex-svelte";
import type { JSONContent } from "@tiptap/core";
import type { SyncApi } from "../client/index.js";
import type {
  TiptapSyncOptions,
  TiptapSyncResult,
  TiptapSyncInitialState,
  SyncCompatibleClient,
} from "../core/types.js";
import { syncExtension } from "../core/syncExtension.js";
import { adaptBrowserClient } from "../core/browserClientAdapter.js";

/**
 * Svelte 5 runes-based hook for Tiptap + Convex sync
 *
 * Implements the UseTiptapSync interface for Svelte applications.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { useTiptapSyncSvelte } from "@convex-dev/prosemirror-sync/svelte";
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
  const browserClient = useConvexClient();

  // Adapt browser client to the interface syncExtension expects
  const convex: SyncCompatibleClient = adaptBrowserClient(browserClient);

  // Reactive state using Svelte 5 runes
  let isLoading = $state(true);
  let initialState = $state<TiptapSyncInitialState | null>(null);
  let extension = $state<ReturnType<typeof syncExtension> | null>(null);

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
      // Pass adapted client to syncExtension
      extension = syncExtension(
        convex as Parameters<typeof syncExtension>[0],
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
