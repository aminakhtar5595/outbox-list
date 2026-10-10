import type { Mutation, RemoteRecord, SyncPushResult } from "../src/types";

export type Task = {
  title: string;
  done: boolean;
};

/** In-memory fake API so the playground can simulate sync + conflicts. */
export class MockTaskServer {
  private records = new Map<string, RemoteRecord<Task>>();
  /** When true, every push is rejected as a conflict with a mutated remote. */
  forceConflicts = false;
  latencyMs = 450;

  seed(records: RemoteRecord<Task>[]) {
    for (const record of records) {
      this.records.set(record.id, record);
    }
  }

  async push(mutations: Mutation<Task>[]): Promise<SyncPushResult<Task>> {
    await wait(this.latencyMs);

    if (this.forceConflicts) {
      return {
        accepted: [],
        conflicts: mutations.map((mutation) => {
          const remote: RemoteRecord<Task> = {
            id: mutation.id,
            updatedAt: Date.now(),
            data:
              mutation.type === "upsert"
                ? {
                    title: `${mutation.data.title} (server edit)`,
                    done: !mutation.data.done,
                  }
                : { title: "Deleted on server", done: true },
            deleted: mutation.type === "delete",
          };
          this.records.set(mutation.id, remote);
          return { clientMutationId: mutation.clientMutationId, remote };
        }),
      };
    }

    const accepted: string[] = [];
    for (const mutation of mutations) {
      if (mutation.type === "delete") {
        this.records.delete(mutation.id);
      } else {
        this.records.set(mutation.id, {
          id: mutation.id,
          data: mutation.data,
          updatedAt: mutation.updatedAt,
        });
      }
      accepted.push(mutation.clientMutationId);
    }

    return { accepted };
  }

  list(): RemoteRecord<Task>[] {
    return [...this.records.values()];
  }
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
