import { describe, expect, it, vi } from "vitest";
import {
  createMemoryStorage,
  createOutboxList,
  mergeShallow,
} from "../src/index.ts";
import type { Mutation, SyncPushResult } from "../src/types.ts";

type Task = { title: string; done: boolean };

function createStore(overrides?: {
  sync?: (mutations: Mutation<Task>[]) => Promise<SyncPushResult<Task>>;
  resolveConflict?: "local-wins" | "remote-wins" | typeof mergeShallow;
}) {
  const sync =
    overrides?.sync ??
    (async (mutations: Mutation<Task>[]) => ({
      accepted: mutations.map((mutation) => mutation.clientMutationId),
    }));

  return createOutboxList<Task>({
    key: "tasks",
    storage: createMemoryStorage(),
    sync,
    resolveConflict: overrides?.resolveConflict,
  });
}

describe("createOutboxList", () => {
  it("optimistically upserts and queues a mutation", async () => {
    const store = createStore();
    await store.hydrate();

    const row = store.upsert({ title: "Buy milk", done: false });
    expect(row.syncStatus).toBe("pending");
    expect(store.getItems()).toHaveLength(1);
    expect(store.getQueue()).toHaveLength(1);
    expect(store.getQueue()[0]?.type).toBe("upsert");
  });

  it("flushes the outbox and marks rows synced", async () => {
    const store = createStore();
    await store.hydrate();
    store.upsert({ title: "Ship it", done: false });

    const result = await store.flush();
    expect(result.accepted).toBe(1);
    expect(store.getQueue()).toHaveLength(0);
    expect(store.getItems()[0]?.syncStatus).toBe("synced");
  });

  it("does not push while offline, then flushes on reconnect", async () => {
    const sync = vi.fn(async (mutations: Mutation<Task>[]) => ({
      accepted: mutations.map((mutation) => mutation.clientMutationId),
    }));
    const store = createStore({ sync });
    await store.hydrate();

    store.setOnline(false);
    store.upsert({ title: "Offline note", done: false });
    const offlineFlush = await store.flush();
    expect(offlineFlush.pushed).toBe(0);
    expect(sync).not.toHaveBeenCalled();

    store.setOnline(true);
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(1));
    expect(store.getItems()[0]?.syncStatus).toBe("synced");
  });

  it("collapses multiple edits to the same row into one queued mutation", async () => {
    const store = createStore();
    await store.hydrate();
    const row = store.upsert({ title: "Draft", done: false });
    store.update(row.id, { title: "Draft v2" });
    store.update(row.id, { title: "Draft v3" });

    expect(store.getQueue()).toHaveLength(1);
    expect(store.getQueue()[0]).toMatchObject({
      type: "upsert",
      data: { title: "Draft v3", done: false },
    });
  });

  it("queues deletes and drops the row after ack", async () => {
    const store = createStore();
    await store.hydrate();
    const row = store.upsert({ title: "Temp", done: false });
    await store.flush();

    store.remove(row.id);
    expect(store.getItems()).toHaveLength(0);
    expect(store.getQueue()[0]?.type).toBe("delete");

    await store.flush();
    expect(store.getQueue()).toHaveLength(0);
    expect(store.getItems()).toHaveLength(0);
  });

  it("surfaces conflicts on flush when strategy is local-wins", async () => {
    const store = createStore({
      sync: async (mutations) => ({
        accepted: [],
        conflicts: mutations.map((mutation) => ({
          clientMutationId: mutation.clientMutationId,
          remote: {
            id: mutation.id,
            data: { title: "Server title", done: true },
            updatedAt: Date.now() + 1000,
          },
        })),
      }),
    });
    await store.hydrate();
    const row = store.upsert({ title: "Local title", done: false });
    await store.flush();

    const conflicted = store.getItems().find((item) => item.id === row.id);
    expect(conflicted?.syncStatus).toBe("conflict");
    expect(conflicted?.conflict?.remote.title).toBe("Server title");

    store.resolve(row.id, "remote");
    expect(store.getItems()[0]?.data.title).toBe("Server title");
    expect(store.getItems()[0]?.syncStatus).toBe("pending");
  });

  it("persists across hydrate with the same storage", async () => {
    const storage = createMemoryStorage();
    const sync = async (mutations: Mutation<Task>[]) => ({
      accepted: mutations.map((mutation) => mutation.clientMutationId),
    });

    const first = createOutboxList<Task>({ key: "tasks", storage, sync });
    await first.hydrate();
    first.upsert({ title: "Persisted", done: false });
    await vi.waitFor(async () => {
      const raw = await storage.getItem("tasks:items");
      expect(raw).toBeTruthy();
    });

    const second = createOutboxList<Task>({ key: "tasks", storage, sync });
    await second.hydrate();
    expect(second.getItems()).toHaveLength(1);
    expect(second.getItems()[0]?.data.title).toBe("Persisted");
    expect(second.getQueue()).toHaveLength(1);
  });

  it("pull merges remote records when local is idle", async () => {
    const store = createStore();
    await store.hydrate();
    store.pull([
      {
        id: "remote-1",
        data: { title: "From server", done: false },
        updatedAt: 10,
      },
    ]);
    expect(store.getItems()).toEqual([
      expect.objectContaining({
        id: "remote-1",
        syncStatus: "synced",
        data: { title: "From server", done: false },
      }),
    ]);
  });
});
