/**
 * Framework-agnostic Tiptap sync extension for Convex
 *
 * This is the core sync logic shared by both React and Svelte implementations.
 * It handles OT sync, step submission, rebasing, and snapshot management.
 */

import { type AnyExtension, type Editor, Extension } from "@tiptap/core";
import * as collab from "@tiptap/pm/collab";
import { Step } from "@tiptap/pm/transform";
import type { SyncApi } from "../client/index.js";
import type { SyncCompatibleClient, TiptapSyncInitialState, TiptapSyncOptions } from "./types.js";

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
 * Creates a Tiptap extension that handles Convex sync.
 * This is the framework-agnostic core - it just needs a Convex client
 * that implements the SyncCompatibleClient interface.
 */
export function syncExtension(
  convex: SyncCompatibleClient,
  id: string,
  syncApi: SyncApi,
  initialState: TiptapSyncInitialState,
  opts?: TiptapSyncOptions,
): AnyExtension {
  const log: typeof console.log = opts?.debug ? console.debug : () => {};
  let snapshotTimer: ReturnType<typeof setTimeout> | undefined;

  const trySubmitSnapshot = (version: number, content: string) => {
    if (snapshotTimer) {
      clearTimeout(snapshotTimer);
    }
    snapshotTimer = setTimeout(() => {
      void convex
        .mutation(syncApi.submitSnapshot, { id, version, content })
        .catch(opts?.onSyncError);
    }, opts?.snapshotDebounceMs ?? SNAPSHOT_DEBOUNCE_MS);
  };

  let active: boolean = false;
  let pending:
    | { resolve: () => void; reject: () => void; promise: Promise<void> }
    | undefined;
  let watch: ReturnType<typeof convex.watchQuery> | undefined;

  async function trySync(editor: Editor) {
    const serverVersion = watch?.localQueryResult() as number | null | undefined;
    if (serverVersion === undefined) {
      return;
    }
    if (serverVersion && serverVersion > collab.getVersion(editor.state)) {
      clearTimeout(snapshotTimer);
      snapshotTimer = undefined;
    }
    if (active) {
      if (!pending) {
        let resolve = () => {};
        let reject = () => {};
        const promise = new Promise<void>((res, rej) => {
          resolve = res;
          reject = rej;
        });
        pending = { resolve, reject, promise };
      }
      return pending.promise;
    }
    active = true;

    try {
      if (
        await doSync(
          editor,
          convex,
          syncApi,
          id,
          serverVersion,
          initialState,
          opts?.debug,
        )
      ) {
        const version = collab.getVersion(editor.state);
        const content = JSON.stringify(editor.state.doc.toJSON());
        if (collab.sendableSteps(editor.state)) {
          throw new Error("Synced but still have sendable steps");
        }
        trySubmitSnapshot(version, content);
      }
    } catch (error) {
      if (opts?.onSyncError) {
        opts.onSyncError(error as Error);
      } else {
        throw error;
      }
    } finally {
      active = false;
      if (pending) {
        const { resolve, reject } = pending;
        pending = undefined;
        trySync(editor).then(resolve, reject);
      }
    }
  }

  let unsubscribe: (() => void) | undefined;

  return Extension.create({
    name: "convex-sync",
    onDestroy() {
      log("destroying");
      unsubscribe?.();
    },
    onCreate() {
      if (initialState.restoredSteps?.length) {
        log("Restoring local steps", initialState.restoredSteps);
        const tr = this.editor.state.tr;
        for (const step of initialState.restoredSteps) {
          tr.step(Step.fromJSON(this.editor.schema, step));
        }
        this.editor.view.dispatch(tr);
      }
      watch = convex.watchQuery(syncApi.latestVersion, { id });
      unsubscribe = watch.onUpdate(() => {
        void trySync(this.editor);
      });
      void trySync(this.editor);
    },
    onUpdate() {
      void trySync(this.editor);
    },
    addProseMirrorPlugins() {
      log("Adding collab plugin", {
        version: initialState.initialVersion,
      });
      return [
        collab.collab({
          version: initialState.initialVersion,
        }),
      ];
    },
  });
}

async function doSync(
  editor: Editor,
  convex: SyncCompatibleClient,
  syncApi: SyncApi,
  id: string,
  serverVersion: number | null,
  initialState: TiptapSyncInitialState,
  debug?: boolean,
) {
  const log: typeof console.log = debug ? console.debug : () => {};
  if (serverVersion === null) {
    if (initialState.initialVersion <= 1) {
      log("Syncing new document", { id });
      await convex.mutation(syncApi.submitSnapshot, {
        id,
        version: initialState.initialVersion,
        content: JSON.stringify(initialState.initialContent),
      });
    } else {
      throw new Error("Syncing a document that doesn't exist server-side");
    }
  }
  const version = collab.getVersion(editor.state);
  if (serverVersion !== null && serverVersion > version) {
    log("Updating to server version", {
      id,
      version,
      serverVersion,
    });
    const steps: GetStepsResult = await convex.query(syncApi.getSteps, {
      id,
      version,
    });
    receiveSteps(
      editor,
      steps.steps.map((step) => Step.fromJSON(editor.schema, JSON.parse(step))),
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
    log("Sending steps", { steps, version: sendable.version });
    const result: SubmitStepsResult = await convex.mutation(
      syncApi.submitSteps,
      {
        id,
        steps,
        version: sendable.version,
        clientId: sendable.clientID,
      },
    );
    if (result.status === SyncStatus.SYNCED) {
      anyChanges = true;
      receiveSteps(
        editor,
        steps.map((step) => Step.fromJSON(editor.schema, JSON.parse(step))),
        steps.map(() => sendable.clientID),
      );
      log("Synced", {
        steps,
        version,
        newVersion: collab.getVersion(editor.state),
      });
      continue;
    }
    if (result.status === SyncStatus.NEEDS_REBASE) {
      receiveSteps(
        editor,
        result.steps.map((step: string) =>
          Step.fromJSON(editor.schema, JSON.parse(step)),
        ),
        result.clientIds,
      );
      log("Rebased", {
        steps,
        newVersion: collab.getVersion(editor.state),
      });
    }
  }
  return anyChanges;
}

function receiveSteps(
  editor: Editor,
  steps: Step[],
  clientIds: (string | number)[],
) {
  editor.view.dispatch(
    collab.receiveTransaction(editor.state, steps, clientIds, {
      mapSelectionBackward: true,
    }),
  );
}
