import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { FlushResult, OutboxListStore, OutboxSnapshot } from "./types.js";

export interface UseOutboxListResult<T> extends OutboxSnapshot<T> {
  upsert: OutboxListStore<T>["upsert"];
  update: OutboxListStore<T>["update"];
  remove: OutboxListStore<T>["remove"];
  resolve: OutboxListStore<T>["resolve"];
  flush: () => Promise<FlushResult>;
  pull: OutboxListStore<T>["pull"];
  setOnline: OutboxListStore<T>["setOnline"];
  /** False until durable state has been read from storage. */
  ready: boolean;
}

/**
 * Subscribe a React tree (RN or web) to an outbox list store.
 *
 * Pair with FlatList:
 * ```tsx
 * const { items, ready } = useOutboxList(store);
 * if (!ready) return <ActivityIndicator />;
 * return (
 *   <FlatList
 *     data={items}
 *     keyExtractor={(row) => row.id}
 *     renderItem={({ item }) => <Row item={item} />}
 *   />
 * );
 * ```
 */
export function useOutboxList<T>(
  store: OutboxListStore<T>,
): UseOutboxListResult<T> {
  const [ready, setReady] = useState(false);

  const subscribe = useCallback(
    (onStoreChange: () => void) => store.subscribe(onStoreChange),
    [store],
  );
  const getSnapshot = useCallback(() => store.getSnapshot(), [store]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    let active = true;
    void store.hydrate().then(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, [store]);

  return useMemo(
    () => ({
      ...snapshot,
      ready,
      upsert: store.upsert,
      update: store.update,
      remove: store.remove,
      resolve: store.resolve,
      flush: store.flush,
      pull: store.pull,
      setOnline: store.setOnline,
    }),
    [snapshot, ready, store],
  );
}
