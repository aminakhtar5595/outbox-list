import type { StorageAdapter } from "./types.js";

/** In-memory adapter — great for tests and ephemeral demos. */
export function createMemoryStorage(
  initial: Record<string, string> = {},
): StorageAdapter {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    async getItem(key) {
      return map.has(key) ? map.get(key)! : null;
    },
    async setItem(key, value) {
      map.set(key, value);
    },
    async removeItem(key) {
      map.delete(key);
    },
  };
}

/**
 * Web `localStorage` adapter. Useful for Expo web / playground demos.
 * Not for production React Native — use `createAsyncStorageAdapter`.
 */
export function createLocalStorageAdapter(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = localStorage,
): StorageAdapter {
  return {
    async getItem(key) {
      return storage.getItem(key);
    },
    async setItem(key, value) {
      storage.setItem(key, value);
    },
    async removeItem(key) {
      storage.removeItem(key);
    },
  };
}

/**
 * Adapter for `@react-native-async-storage/async-storage`.
 *
 * @example
 * ```ts
 * import AsyncStorage from "@react-native-async-storage/async-storage";
 * import { createAsyncStorageAdapter, createOutboxList } from "outbox-list";
 *
 * const store = createOutboxList({
 *   key: "tasks",
 *   storage: createAsyncStorageAdapter(AsyncStorage),
 *   sync: pushToApi,
 * });
 * ```
 */
export function createAsyncStorageAdapter(asyncStorage: {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem?: (key: string) => Promise<void>;
}): StorageAdapter {
  return {
    getItem: (key) => asyncStorage.getItem(key),
    setItem: (key, value) => asyncStorage.setItem(key, value),
    removeItem: asyncStorage.removeItem
      ? (key) => asyncStorage.removeItem!(key)
      : undefined,
  };
}
