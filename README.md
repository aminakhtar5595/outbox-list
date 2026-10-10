# outbox-list

Offline-first list sync for **React Native** (and React web).

Optimistic CRUD lands in the UI immediately, mutations are stored in a durable **outbox**, and `flush()` pushes them when you’re back online. Conflicts can be surfaced or auto-resolved.

## Why it exists

Mobile lists fail in boring ways: flaky networks, double edits, app kills mid-save. `outbox-list` gives you a small, testable core for that problem without pulling in a full sync engine.

## Install

```bash
npm install outbox-list
# peer: react
# recommended on RN:
npm install @react-native-async-storage/async-storage
```

## Quick start (React Native)

```tsx
import AsyncStorage from "@react-native-async-storage/async-storage";
import { FlatList, Text, Button } from "react-native";
import {
  createAsyncStorageAdapter,
  createOutboxList,
  useOutboxList,
} from "outbox-list";

type Task = { title: string; done: boolean };

const store = createOutboxList<Task>({
  key: "tasks",
  storage: createAsyncStorageAdapter(AsyncStorage),
  sync: async (mutations) => {
    // Send to your API. Return which clientMutationIds were accepted.
    const accepted = await api.pushMutations(mutations);
    return { accepted };
  },
  // "local-wins" | "remote-wins" | (local, remote) => merged
  resolveConflict: "local-wins",
});

export function TaskScreen() {
  const { items, ready, upsert, remove, flush, online, setOnline, pendingCount } =
    useOutboxList(store);

  if (!ready) return <Text>Loading…</Text>;

  return (
    <>
      <Text>{online ? `${pendingCount} pending` : "Offline"}</Text>
      <Button title="Add" onPress={() => upsert({ title: "New", done: false })} />
      <Button title="Sync" onPress={() => void flush()} />
      <Button title="Toggle net" onPress={() => setOnline(!online)} />
      <FlatList
        data={items}
        keyExtractor={(row) => row.id}
        renderItem={({ item }) => (
          <Text onLongPress={() => remove(item.id)}>
            {item.data.title} · {item.syncStatus}
          </Text>
        )}
      />
    </>
  );
}
```

## Core API

| Method | Purpose |
| --- | --- |
| `upsert(data)` | Optimistic insert/update + enqueue |
| `update(id, patch)` | Patch helper |
| `remove(id)` | Optimistic delete + enqueue |
| `flush()` | Push the outbox via your `sync` fn |
| `pull(records)` | Merge server rows (fetch / websocket) |
| `resolve(id, "local" \| "remote" \| data)` | Finish a conflict |
| `setOnline(boolean)` | Gate flushes; auto-flush on reconnect |
| `hydrate()` | Load durable state (also done by the hook) |

### Storage adapters

- `createAsyncStorageAdapter(AsyncStorage)` — React Native
- `createLocalStorageAdapter()` — web / Expo web demos
- `createMemoryStorage()` — tests

### Conflict helpers

- `"local-wins"` / `"remote-wins"`
- `mergeShallow(local, remote)`
- `lastWriteWins(local, remote)` when you stamp `updatedAt`

## Demo

```bash
npm install
npm run dev
```

Playground: [http://127.0.0.1:43124](http://127.0.0.1:43124)

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Interactive playground |
| `npm test` | Vitest suite |
| `npm run build` | Library bundle + types |

## License

MIT
