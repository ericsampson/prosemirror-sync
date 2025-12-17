/**
 * Framework-agnostic interface for Tiptap + Convex sync
 *
 * This interface defines the contract that both React and Svelte
 * implementations must follow. The core sync logic lives in syncExtension,
 * which is framework-agnostic - framework-specific hooks just handle
 * state management and initial data fetching.
 */

import type { AnyExtension, JSONContent } from "@tiptap/core";
import type { SyncApi } from "../client/index.js";

/**
 * Options for sync behavior
 */
export interface TiptapSyncOptions {
  /** Callback when a sync error occurs */
  onSyncError?: (error: Error) => void;
  /** Debounce interval for snapshot submissions (default: 1000ms) */
  snapshotDebounceMs?: number;
  /** Enable debug logging */
  debug?: boolean;
}

/**
 * Initial state needed to bootstrap the editor
 */
export interface TiptapSyncInitialState {
  initialContent: JSONContent;
  initialVersion: number;
  restoredSteps?: object[];
}

/**
 * Return type when sync is still loading
 */
export interface TiptapSyncLoading {
  readonly isLoading: true;
  readonly extension: null;
  readonly initialContent: null;
  /** Create a new document (can be called before loading completes) */
  readonly create: (content: JSONContent) => Promise<void>;
}

/**
 * Return type when document doesn't exist yet
 */
export interface TiptapSyncNoDocument {
  readonly isLoading: false;
  readonly extension: null;
  readonly initialContent: null;
  /** Create a new document */
  readonly create: (content: JSONContent) => Promise<void>;
}

/**
 * Return type when sync is ready
 */
export interface TiptapSyncReady {
  readonly isLoading: false;
  readonly extension: AnyExtension;
  readonly initialContent: JSONContent;
}

/**
 * Discriminated union of all possible sync states
 */
export type TiptapSyncResult =
  | TiptapSyncLoading
  | TiptapSyncNoDocument
  | TiptapSyncReady;

/**
 * The hook/function signature that all implementations must follow
 */
export type UseTiptapSync = (
  syncApi: SyncApi,
  id: string,
  opts?: TiptapSyncOptions,
) => TiptapSyncResult;

/**
 * Interface for the Convex client that syncExtension needs.
 * Both ConvexReactClient and browser ConvexClient (via adapter) satisfy this.
 */
export interface SyncCompatibleClient {
  mutation<T>(
    fn: unknown,
    args: Record<string, unknown>,
  ): Promise<T>;
  query<T>(
    fn: unknown,
    args: Record<string, unknown>,
  ): Promise<T>;
  watchQuery(
    fn: unknown,
    args: Record<string, unknown>,
  ): {
    onUpdate(callback: () => void): () => void;
    localQueryResult(): unknown;
  };
}
