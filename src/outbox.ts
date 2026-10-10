import { applyConflictStrategy } from "./conflicts.js";
import { createId } from "./id.js";
import type {
  CreateOutboxListOptions,
  FlushResult,
  Mutation,
  OutboxItem,
  OutboxListStore,
  OutboxSnapshot,
  RemoteRecord,
  SyncStatus,
} from "./types.js";

interface PersistedState<T> {
  items: OutboxItem<T>[];
  queue: Mutation<T>[];
}

function visibleStatus(status: SyncStatus): boolean {
  return status !== "deleted";
}

/**
 * Create an offline-first list store.
 *
 * Local writes land immediately (optimistic), are queued in an outbox,
 * and flush to `sync` when online. `pull` merges server records and
 * surfaces conflicts for the UI to resolve.
 */
export function createOutboxList<T extends Record<string, unknown>>(
  options: CreateOutboxListOptions<T>,
): OutboxListStore<T> {
  const generateId = options.generateId ?? (() => createId("row"));
  const now = options.now ?? (() => Date.now());
  const resolveConflict = options.resolveConflict ?? "local-wins";

  let items: OutboxItem<T>[] = [];
  let queue: Mutation<T>[] = [];
  let online = true;
  let hydrated = false;
  let persistChain: Promise<void> = Promise.resolve();
  let cachedSnapshot: OutboxSnapshot<T> | null = null;
  const listeners = new Set<() => void>();

  const itemsKey = `${options.key}:items`;
  const queueKey = `${options.key}:queue`;

  function emit() {
    cachedSnapshot = null;
    for (const listener of listeners) listener();
  }

  function snapshot(): OutboxSnapshot<T> {
    if (cachedSnapshot) return cachedSnapshot;
    const visible = items.filter((item) => visibleStatus(item.syncStatus));
    cachedSnapshot = {
      items: visible.map((item) => ({ ...item, data: { ...item.data } })),
      queue: queue.map((mutation) => ({ ...mutation })),
      online,
      pendingCount: queue.length,
      conflictCount: visible.filter((item) => item.syncStatus === "conflict")
        .length,
    };
    return cachedSnapshot;
  }

  async function persist() {
    const state: PersistedState<T> = { items, queue };
    persistChain = persistChain.then(async () => {
      await options.storage.setItem(itemsKey, JSON.stringify(state.items));
      await options.storage.setItem(queueKey, JSON.stringify(state.queue));
    });
    await persistChain;
  }

  function enqueue(mutation: Mutation<T>) {
    // Collapse prior pending mutations for the same row.
    queue = queue.filter((entry) => entry.id !== mutation.id);
    queue.push(mutation);
  }

  function upsert(data: T & { id?: string }): OutboxItem<T> {
    const id = data.id ?? generateId();
    const { id: _omit, ...rest } = data as T & { id?: string };
    const payload = { ...(rest as T) };
    const updatedAt = now();

    const existingIndex = items.findIndex((item) => item.id === id);
    const next: OutboxItem<T> = {
      id,
      data: payload,
      updatedAt,
      syncStatus: "pending",
    };

    if (existingIndex >= 0) {
      const prev = items[existingIndex]!;
      next.data = { ...prev.data, ...payload };
      items = items.map((item, index) => (index === existingIndex ? next : item));
    } else {
      items = [...items, next];
    }

    enqueue({
      id,
      type: "upsert",
      data: next.data,
      updatedAt,
      clientMutationId: createId("m"),
    });

    void persist().then(emit);
    emit();
    return { ...next, data: { ...next.data } };
  }

  function update(id: string, patch: Partial<T>): OutboxItem<T> | null {
    const current = items.find(
      (item) => item.id === id && visibleStatus(item.syncStatus),
    );
    if (!current) return null;
    return upsert({ ...current.data, ...patch, id });
  }

  function remove(id: string): void {
    const current = items.find((item) => item.id === id);
    if (!current || current.syncStatus === "deleted") return;

    const updatedAt = now();
    items = items.map((item) =>
      item.id === id
        ? {
            ...item,
            updatedAt,
            syncStatus: "deleted" as const,
            conflict: undefined,
          }
        : item,
    );

    enqueue({
      id,
      type: "delete",
      updatedAt,
      clientMutationId: createId("m"),
    });

    void persist().then(emit);
    emit();
  }

  function resolve(
    id: string,
    choice: "local" | "remote" | T,
  ): OutboxItem<T> | null {
    const current = items.find((item) => item.id === id);
    if (!current?.conflict) return null;

    const data =
      choice === "local"
        ? current.conflict.local
        : choice === "remote"
          ? current.conflict.remote
          : choice;

    const updatedAt = now();
    const next: OutboxItem<T> = {
      id,
      data,
      updatedAt,
      syncStatus: "pending",
    };

    items = items.map((item) => (item.id === id ? next : item));
    enqueue({
      id,
      type: "upsert",
      data,
      updatedAt,
      clientMutationId: createId("m"),
    });

    void persist().then(emit);
    emit();
    return { ...next, data: { ...next.data } };
  }

  function markConflict(id: string, remote: RemoteRecord<T>) {
    items = items.map((item) => {
      if (item.id !== id) return item;
      const localData = item.data;
      if (resolveConflict !== "local-wins" && resolveConflict !== "remote-wins") {
        // custom merger — auto-resolve into pending upsert
        const merged = applyConflictStrategy(
          localData,
          remote.data,
          resolveConflict,
        );
        return {
          ...item,
          data: merged,
          updatedAt: now(),
          syncStatus: "pending" as const,
          conflict: undefined,
        };
      }

      if (resolveConflict === "remote-wins") {
        return {
          ...item,
          data: remote.data,
          updatedAt: remote.updatedAt,
          syncStatus: "synced" as const,
          conflict: undefined,
        };
      }

      // local-wins still surfaces the conflict so the UI can confirm
      return {
        ...item,
        syncStatus: "conflict" as const,
        conflict: {
          local: localData,
          remote: remote.data,
          remoteUpdatedAt: remote.updatedAt,
        },
      };
    });
  }

  async function flush(): Promise<FlushResult> {
    if (!online) {
      return {
        pushed: 0,
        accepted: 0,
        conflicts: 0,
        failed: false,
      };
    }
    if (queue.length === 0) {
      return { pushed: 0, accepted: 0, conflicts: 0, failed: false };
    }

    const batch = [...queue];
    try {
      const result = await options.sync(batch);
      const accepted = new Set(result.accepted);
      const conflictByMutation = new Map(
        (result.conflicts ?? []).map((entry) => [
          entry.clientMutationId,
          entry.remote,
        ]),
      );

      let conflictCount = 0;

      for (const mutation of batch) {
        if (accepted.has(mutation.clientMutationId)) {
          queue = queue.filter(
            (entry) => entry.clientMutationId !== mutation.clientMutationId,
          );
          items = items.map((item) => {
            if (item.id !== mutation.id) return item;
            if (mutation.type === "delete") {
              return { ...item, syncStatus: "deleted" as const };
            }
            return {
              ...item,
              syncStatus: "synced" as const,
              conflict: undefined,
            };
          });
          // Drop deleted rows from memory after ack
          if (mutation.type === "delete") {
            items = items.filter((item) => item.id !== mutation.id);
          }
        } else if (conflictByMutation.has(mutation.clientMutationId)) {
          conflictCount += 1;
          queue = queue.filter(
            (entry) => entry.clientMutationId !== mutation.clientMutationId,
          );
          markConflict(mutation.id, conflictByMutation.get(mutation.clientMutationId)!);
          // If strategy auto-resolved to pending, re-queue
          const row = items.find((item) => item.id === mutation.id);
          if (row && row.syncStatus === "pending" && !row.conflict) {
            enqueue({
              id: row.id,
              type: "upsert",
              data: row.data,
              updatedAt: row.updatedAt,
              clientMutationId: createId("m"),
            });
          }
        }
      }

      await persist();
      emit();
      return {
        pushed: batch.length,
        accepted: accepted.size,
        conflicts: conflictCount,
        failed: false,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Sync failed";
      emit();
      return {
        pushed: batch.length,
        accepted: 0,
        conflicts: 0,
        failed: true,
        error: message,
      };
    }
  }

  function pull(records: RemoteRecord<T>[]): void {
    for (const remote of records) {
      const local = items.find((item) => item.id === remote.id);
      const pending = queue.some((mutation) => mutation.id === remote.id);

      if (!local) {
        if (remote.deleted) continue;
        items = [
          ...items,
          {
            id: remote.id,
            data: remote.data,
            updatedAt: remote.updatedAt,
            syncStatus: "synced",
          },
        ];
        continue;
      }

      if (pending || local.syncStatus === "pending") {
        if (remote.updatedAt > local.updatedAt) {
          markConflict(local.id, remote);
        }
        continue;
      }

      if (remote.deleted) {
        items = items.filter((item) => item.id !== remote.id);
        continue;
      }

      if (remote.updatedAt >= local.updatedAt) {
        items = items.map((item) =>
          item.id === remote.id
            ? {
                id: remote.id,
                data: remote.data,
                updatedAt: remote.updatedAt,
                syncStatus: "synced" as const,
              }
            : item,
        );
      }
    }

    void persist().then(emit);
    emit();
  }

  async function hydrate(): Promise<void> {
    if (hydrated) return;
    const [rawItems, rawQueue] = await Promise.all([
      options.storage.getItem(itemsKey),
      options.storage.getItem(queueKey),
    ]);
    if (rawItems) {
      try {
        items = JSON.parse(rawItems) as OutboxItem<T>[];
      } catch {
        items = [];
      }
    }
    if (rawQueue) {
      try {
        queue = JSON.parse(rawQueue) as Mutation<T>[];
      } catch {
        queue = [];
      }
    }
    hydrated = true;
    emit();
  }

  return {
    getSnapshot: snapshot,
    getItems: () => snapshot().items,
    getQueue: () => snapshot().queue,
    upsert,
    update,
    remove,
    resolve,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    flush,
    pull,
    setOnline(next) {
      online = next;
      emit();
      if (next) void flush();
    },
    isOnline: () => online,
    hydrate,
  };
}
