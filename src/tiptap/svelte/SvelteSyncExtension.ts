/**
 * Svelte-specific sync extension using onUpdate()
 *
 * Uses ConvexClientInterface.onUpdate() for push-based subscriptions
 * where the callback receives the actual data directly.
 */

import type { ConvexClientInterface } from "convex/browser";
import type { FunctionReference, FunctionArgs, FunctionReturnType } from "convex/server";
import type { SyncApi } from "../../client/index.js";
import type { TiptapSyncInitialState, TiptapSyncOptions } from "../../core/types.js";
import { BaseSyncExtension, type VersionSubscription } from "../../core/BaseSyncExtension.js";

/**
 * Svelte sync extension using ConvexClient's onUpdate().
 *
 * This is the preferred implementation for Svelte applications using
 * ConvexClient (browser), as it uses the native push-based subscription pattern.
 */
export class SvelteSyncExtension extends BaseSyncExtension {
  private readonly convex: ConvexClientInterface;
  private currentVersion: number | null | undefined;

  constructor(
    convex: ConvexClientInterface,
    id: string,
    syncApi: SyncApi,
    initialState: TiptapSyncInitialState,
    opts?: TiptapSyncOptions,
  ) {
    super(id, syncApi, initialState, opts);
    this.convex = convex;
  }

  protected subscribeToVersion(onUpdate: () => void): VersionSubscription {
    // Store the version locally since onUpdate pushes the value
    const unsubscribe = this.convex.onUpdate(
      this.syncApi.latestVersion as FunctionReference<"query">,
      { id: this.id },
      (version: number | null) => {
        this.currentVersion = version;
        onUpdate();
      },
      (error: Error) => {
        this.log("Error fetching version:", error);
        if (this.opts?.onSyncError) {
          this.opts.onSyncError(error);
        }
      },
    );

    return {
      unsubscribe,
      getServerVersion: () => this.currentVersion,
    };
  }

  protected mutation<Mutation extends FunctionReference<"mutation">>(
    fn: Mutation,
    args: FunctionArgs<Mutation>,
  ): Promise<Awaited<FunctionReturnType<Mutation>>> {
    return this.convex.mutation(fn, args);
  }

  protected query<Query extends FunctionReference<"query">>(
    fn: Query,
    args: FunctionArgs<Query>,
  ): Promise<Awaited<FunctionReturnType<Query>>> {
    return this.convex.query(fn, args);
  }
}

/**
 * Factory function to create a Svelte sync extension.
 * Maintains API compatibility with existing code.
 */
export function createSvelteSyncExtension(
  convex: ConvexClientInterface,
  id: string,
  syncApi: SyncApi,
  initialState: TiptapSyncInitialState,
  opts?: TiptapSyncOptions,
) {
  const ext = new SvelteSyncExtension(convex, id, syncApi, initialState, opts);
  return ext.create();
}
