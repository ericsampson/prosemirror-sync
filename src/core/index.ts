/**
 * Core module for prosemirror-sync
 *
 * Contains framework-agnostic types and utilities shared by
 * React and Svelte implementations.
 */

export type {
  TiptapSyncOptions,
  TiptapSyncInitialState,
  TiptapSyncLoading,
  TiptapSyncNoDocument,
  TiptapSyncReady,
  TiptapSyncResult,
  UseTiptapSync,
  SyncCompatibleClient,
} from "./types.js";

export { syncExtension, SyncStatus } from "./syncExtension.js";
export { adaptBrowserClient } from "./browserClientAdapter.js";
