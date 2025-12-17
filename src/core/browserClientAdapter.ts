/**
 * Adapter to make ConvexClient (browser) compatible with syncExtension
 *
 * syncExtension was written for ConvexReactClient which has watchQuery().
 * ConvexClient (browser) has onUpdate() instead. This adapter bridges the gap.
 *
 * The adapted client can be passed directly to syncExtension.
 */

import type { ConvexClient } from "convex/browser";
import type { FunctionReference } from "convex/server";
import type { SyncCompatibleClient } from "./types.js";

/**
 * Adapts a ConvexClient (browser) to the interface syncExtension expects.
 *
 * - query() and mutation() pass through unchanged
 * - onUpdate() is reshaped into watchQuery() pattern
 */
export function adaptBrowserClient(client: ConvexClient): SyncCompatibleClient {
  return {
    mutation: (fn, args) =>
      client.mutation(fn as FunctionReference<"mutation">, args),
    query: (fn, args) =>
      client.query(fn as FunctionReference<"query">, args),
    watchQuery: (fn, args) => {
      let currentValue: unknown;
      let updateCallback: (() => void) | null = null;

      // Start the subscription immediately
      const unsubscribe = client.onUpdate(
        fn as FunctionReference<"query">,
        args,
        (value) => {
          currentValue = value;
          // Notify listener that new data is available
          updateCallback?.();
        },
        (error) => {
          // Store error so localQueryResult can surface it
          currentValue = error;
          updateCallback?.();
        },
      );

      return {
        onUpdate: (callback: () => void) => {
          updateCallback = callback;
          return unsubscribe;
        },
        localQueryResult: () => currentValue,
      };
    },
  };
}
