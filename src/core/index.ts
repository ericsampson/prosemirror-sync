/**
 * Core module for prosemirror-sync
 *
 * Contains framework-agnostic types and base class shared by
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
} from "./types.js";

// Base class and types for framework-specific extensions
export { BaseSyncExtension, SyncStatus, type VersionSubscription } from "./BaseSyncExtension.js";

// Framework-specific implementations (re-export from their new locations)
export { ReactSyncExtension, createReactSyncExtension } from "../tiptap/react/ReactSyncExtension.js";
export { SvelteSyncExtension, createSvelteSyncExtension } from "../tiptap/svelte/SvelteSyncExtension.js";
