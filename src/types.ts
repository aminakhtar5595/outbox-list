/** Sync lifecycle for a list row. */
export type SyncStatus = "synced" | "pending" | "conflict" | "deleted";

/** A row as the UI should see it. */
export interface OutboxItem<T> {
  id: string;
  data: T;
  updatedAt: number;
  syncStatus: SyncStatus;
  /** Present when a server version disagreed with the local optimistic write. */
  conflict?: ConflictPayload<T>;
}

export interface ConflictPayload<T> {
  local: T;
  remote: T;
  remoteUpdatedAt: number;
}

/** Durable mutation waiting to be pushed. */
export type Mutation<T> =
  | {
      id: string;
      type: "upsert";
      data: T;
      updatedAt: number;
      clientMutationId: string;
    }
  | {
      id: string;
      type: "delete";
      updatedAt: number;
      clientMutationId: string;
    };

export interface RemoteRecord<T> {
  id: string;
  data: T;
  updatedAt: number;
  deleted?: boolean;
}

export interface FlushResult {
  pushed: number;
  accepted: number;
  conflicts: number;
  failed: boolean;
  error?: string;
}

export type ConflictStrategy<T> =
  | "local-wins"
  | "remote-wins"
  | ((local: T, remote: T) => T);

export interface StorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem?(key: string): Promise<void>;
}

export interface SyncPushResult<T> {
  /** clientMutationId values the server accepted */
  accepted: string[];
  /** Rows the server rejected due to a newer remote version */
  conflicts?: Array<{
    clientMutationId: string;
    remote: RemoteRecord<T>;
  }>;
}

export type SyncFn<T> = (
  mutations: Mutation<T>[],
) => Promise<SyncPushResult<T>>;

export interface CreateOutboxListOptions<T> {
  /** Persistence key namespace */
  key: string;
  storage: StorageAdapter;
  /** Push pending mutations to your API */
  sync: SyncFn<T>;
  /** How to merge when pull/flush finds a conflict. Default: local-wins */
  resolveConflict?: ConflictStrategy<T>;
  generateId?: () => string;
  now?: () => number;
}

export interface OutboxSnapshot<T> {
  items: OutboxItem<T>[];
  queue: Mutation<T>[];
  online: boolean;
  pendingCount: number;
  conflictCount: number;
}

export interface OutboxListStore<T> {
  getSnapshot(): OutboxSnapshot<T>;
  getItems(): OutboxItem<T>[];
  getQueue(): Mutation<T>[];
  upsert(data: T & { id?: string }): OutboxItem<T>;
  update(id: string, patch: Partial<T>): OutboxItem<T> | null;
  remove(id: string): void;
  /** Resolve a conflict row by keeping local, remote, or a merged payload. */
  resolve(id: string, choice: "local" | "remote" | T): OutboxItem<T> | null;
  subscribe(listener: () => void): () => void;
  flush(): Promise<FlushResult>;
  /** Merge server records into local state (pull / websocket). */
  pull(records: RemoteRecord<T>[]): void;
  setOnline(online: boolean): void;
  isOnline(): boolean;
  hydrate(): Promise<void>;
}
