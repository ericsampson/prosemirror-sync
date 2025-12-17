/**
 * React-specific sync extension using watchQuery()
 *
 * Uses ConvexReactClientInterface.watchQuery() for pull-based subscriptions
 * where the callback is notified without data, and localQueryResult() is
 * called to get the actual value.
 */

import type { ConvexReactClientInterface, Watch } from "convex/browser";
import type { FunctionReference, FunctionArgs, FunctionReturnType } from "convex/server";
import type { SyncApi } from "../../client/index.js";
import type { TiptapSyncInitialState, TiptapSyncOptions } from "../../core/types.js";
import { BaseSyncExtension, type VersionSubscription } from "../../core/BaseSyncExtension.js";

/**
 * React sync extension using ConvexReactClient's watchQuery().
 *
 * This is the preferred implementation for React applications using
 * ConvexReactClient, as it uses the native subscription pattern.
 */
export class ReactSyncExtension extends BaseSyncExtension {
  private readonly convex: ConvexReactClientInterface;
  private watch: Watch<number | null> | undefined;

  constructor(
    convex: ConvexReactClientInterface,
    id: string,
    syncApi: SyncApi,
    initialState: TiptapSyncInitialState,
    opts?: TiptapSyncOptions,
  ) {
    super(id, syncApi, initialState, opts);
    this.convex = convex;
  }

  protected subscribeToVersion(onUpdate: () => void): VersionSubscription {
    this.watch = this.convex.watchQuery(
      this.syncApi.latestVersion as FunctionReference<"query">,
      { id: this.id },
    );
    const unsubscribe = this.watch.onUpdate(onUpdate);

    return {
      unsubscribe,
      getServerVersion: () => this.watch?.localQueryResult(),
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
 * Factory function to create a React sync extension.
 * Maintains API compatibility with existing code.
 */
export function createReactSyncExtension(
  convex: ConvexReactClientInterface,
  id: string,
  syncApi: SyncApi,
  initialState: TiptapSyncInitialState,
  opts?: TiptapSyncOptions,
) {
  const ext = new ReactSyncExtension(convex, id, syncApi, initialState, opts);
  return ext.create();
}
