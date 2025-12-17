/**
 * Base class for Tiptap sync extensions
 *
 * Provides shared state management and sync logic that both React and Svelte
 * implementations extend. Subclasses implement the abstract subscription method
 * to use their framework's native subscription pattern.
 *
 * This design enables:
 * - Code reuse of complex sync logic
 * - Framework-specific subscription patterns (watchQuery vs onUpdate)
 * - Testability with ConvexClientFake
 */

import { type AnyExtension, type Editor, Extension } from "@tiptap/core";
import * as collab from "@tiptap/pm/collab";
import { Step } from "@tiptap/pm/transform";
import type { FunctionReference, FunctionArgs, FunctionReturnType } from "convex/server";
import type { SyncApi } from "../client/index.js";
import type { TiptapSyncInitialState, TiptapSyncOptions } from "./types.js";

// Types for Convex sync API responses
interface GetStepsResult {
  steps: string[];
  clientIds: (string | number)[];
  version: number;
}

/** Status values for SubmitStepsResult - use these instead of string literals */
export const SyncStatus = {
  SYNCED: "synced",
  NEEDS_REBASE: "needs-rebase",
} as const;

type SubmitStepsResult =
  | { status: typeof SyncStatus.SYNCED }
  | {
      status: typeof SyncStatus.NEEDS_REBASE;
      steps: string[];
      clientIds: (string | number)[];
    };

// How many steps we will attempt to sync in one request.
const MAX_STEPS_SYNC = 1000;
const SNAPSHOT_DEBOUNCE_MS = 1000;

/**
 * Handle returned by subscribeToVersion for managing the subscription
 */
export interface VersionSubscription {
  /** Unsubscribe from version updates */
  unsubscribe(): void;
  /** Get the current server version (undefined if not loaded, null if document doesn't exist) */
  getServerVersion(): number | null | undefined;
}

/**
 * Abstract base class for framework-specific sync extensions.
 *
 * Subclasses must implement:
 * - subscribeToVersion(): Framework-specific subscription to server version changes
 * - mutation(): Execute a Convex mutation
 * - query(): Execute a Convex query
 */
export abstract class BaseSyncExtension {
  protected readonly id: string;
  protected readonly syncApi: SyncApi;
  protected readonly initialState: TiptapSyncInitialState;
  protected readonly opts?: TiptapSyncOptions;
  protected readonly log: typeof console.log;

  // Sync state
  protected snapshotTimer: ReturnType<typeof setTimeout> | undefined;
  protected active: boolean = false;
  protected pending:
    | { resolve: () => void; reject: () => void; promise: Promise<void> }
    | undefined;
  protected subscription: VersionSubscription | undefined;

  constructor(
    id: string,
    syncApi: SyncApi,
    initialState: TiptapSyncInitialState,
    opts?: TiptapSyncOptions,
  ) {
    this.id = id;
    this.syncApi = syncApi;
    this.initialState = initialState;
    this.opts = opts;
    this.log = opts?.debug ? console.debug : () => {};
  }

  /**
   * Subscribe to server version changes.
   * Called once when the editor is created.
   *
   * @param onUpdate - Callback when the server version changes
   * @returns VersionSubscription with unsubscribe and getServerVersion methods
   */
  protected abstract subscribeToVersion(
    onUpdate: () => void,
  ): VersionSubscription;

  /**
   * Execute a Convex mutation.
   */
  protected abstract mutation<Mutation extends FunctionReference<"mutation">>(
    fn: Mutation,
    args: FunctionArgs<Mutation>,
  ): Promise<Awaited<FunctionReturnType<Mutation>>>;

  /**
   * Execute a Convex query.
   */
  protected abstract query<Query extends FunctionReference<"query">>(
    fn: Query,
    args: FunctionArgs<Query>,
  ): Promise<Awaited<FunctionReturnType<Query>>>;

  /**
   * Creates the Tiptap extension with sync capabilities.
   */
  create(): AnyExtension {
    const self = this;
    let unsubscribe: (() => void) | undefined;

    return Extension.create({
      name: "convex-sync",
      onDestroy() {
        self.log("destroying");
        unsubscribe?.();
      },
      onCreate() {
        if (self.initialState.restoredSteps?.length) {
          self.log("Restoring local steps", self.initialState.restoredSteps);
          const tr = this.editor.state.tr;
          for (const step of self.initialState.restoredSteps) {
            tr.step(Step.fromJSON(this.editor.schema, step));
          }
          this.editor.view.dispatch(tr);
        }
        self.subscription = self.subscribeToVersion(() => {
          void self.trySync(this.editor);
        });
        unsubscribe = self.subscription.unsubscribe.bind(self.subscription);
        void self.trySync(this.editor);
      },
      onUpdate() {
        void self.trySync(this.editor);
      },
      addProseMirrorPlugins() {
        self.log("Adding collab plugin", {
          version: self.initialState.initialVersion,
        });
        return [
          collab.collab({
            version: self.initialState.initialVersion,
          }),
        ];
      },
    });
  }

  /**
   * Queue a snapshot submission with debouncing.
   */
  protected trySubmitSnapshot(version: number, content: string): void {
    if (this.snapshotTimer) {
      clearTimeout(this.snapshotTimer);
    }
    this.snapshotTimer = setTimeout(() => {
      void this.mutation(this.syncApi.submitSnapshot, {
        id: this.id,
        version,
        content,
      }).catch(this.opts?.onSyncError);
    }, this.opts?.snapshotDebounceMs ?? SNAPSHOT_DEBOUNCE_MS);
  }

  /**
   * Attempt to sync the editor state with the server.
   * Handles mutex to prevent concurrent syncs.
   */
  protected async trySync(editor: Editor): Promise<void> {
    const serverVersion = this.subscription?.getServerVersion();
    if (serverVersion === undefined) {
      return;
    }
    if (serverVersion && serverVersion > collab.getVersion(editor.state)) {
      clearTimeout(this.snapshotTimer);
      this.snapshotTimer = undefined;
    }
    if (this.active) {
      if (!this.pending) {
        let resolve = () => {};
        let reject = () => {};
        const promise = new Promise<void>((res, rej) => {
          resolve = res;
          reject = rej;
        });
        this.pending = { resolve, reject, promise };
      }
      return this.pending.promise;
    }
    this.active = true;

    try {
      if (await this.doSync(editor, serverVersion)) {
        const version = collab.getVersion(editor.state);
        const content = JSON.stringify(editor.state.doc.toJSON());
        if (collab.sendableSteps(editor.state)) {
          throw new Error("Synced but still have sendable steps");
        }
        this.trySubmitSnapshot(version, content);
      }
    } catch (error) {
      if (this.opts?.onSyncError) {
        this.opts.onSyncError(error as Error);
      } else {
        throw error;
      }
    } finally {
      this.active = false;
      if (this.pending) {
        const { resolve, reject } = this.pending;
        this.pending = undefined;
        this.trySync(editor).then(resolve, reject);
      }
    }
  }

  /**
   * Perform the actual sync operation.
   * Handles fetching steps from server, sending local steps, and rebasing.
   */
  protected async doSync(
    editor: Editor,
    serverVersion: number | null,
  ): Promise<boolean> {
    if (serverVersion === null) {
      if (this.initialState.initialVersion <= 1) {
        this.log("Syncing new document", { id: this.id });
        await this.mutation(this.syncApi.submitSnapshot, {
          id: this.id,
          version: this.initialState.initialVersion,
          content: JSON.stringify(this.initialState.initialContent),
        });
      } else {
        throw new Error("Syncing a document that doesn't exist server-side");
      }
    }
    const version = collab.getVersion(editor.state);
    if (serverVersion !== null && serverVersion > version) {
      this.log("Updating to server version", {
        id: this.id,
        version,
        serverVersion,
      });
      const steps: GetStepsResult = await this.query(this.syncApi.getSteps, {
        id: this.id,
        version,
      });
      this.receiveSteps(
        editor,
        steps.steps.map((step) =>
          Step.fromJSON(editor.schema, JSON.parse(step)),
        ),
        steps.clientIds,
      );
    }
    let anyChanges = false;
    while (true) {
      const sendable = collab.sendableSteps(editor.state);
      if (!sendable) {
        break;
      }
      const steps = sendable.steps
        .slice(0, MAX_STEPS_SYNC)
        .map((step) => JSON.stringify(step.toJSON()));
      this.log("Sending steps", { steps, version: sendable.version });
      const result: SubmitStepsResult = await this.mutation(
        this.syncApi.submitSteps,
        {
          id: this.id,
          steps,
          version: sendable.version,
          clientId: sendable.clientID,
        },
      );
      if (result.status === SyncStatus.SYNCED) {
        anyChanges = true;
        this.receiveSteps(
          editor,
          steps.map((step) => Step.fromJSON(editor.schema, JSON.parse(step))),
          steps.map(() => sendable.clientID),
        );
        this.log("Synced", {
          steps,
          version,
          newVersion: collab.getVersion(editor.state),
        });
        continue;
      }
      if (result.status === SyncStatus.NEEDS_REBASE) {
        this.receiveSteps(
          editor,
          result.steps.map((step: string) =>
            Step.fromJSON(editor.schema, JSON.parse(step)),
          ),
          result.clientIds,
        );
        this.log("Rebased", {
          steps,
          newVersion: collab.getVersion(editor.state),
        });
      }
    }
    return anyChanges;
  }

  /**
   * Apply received steps to the editor.
   */
  protected receiveSteps(
    editor: Editor,
    steps: Step[],
    clientIds: (string | number)[],
  ): void {
    editor.view.dispatch(
      collab.receiveTransaction(editor.state, steps, clientIds, {
        mapSelectionBackward: true,
      }),
    );
  }
}
