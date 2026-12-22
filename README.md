# outbox-list

**The list just went offline. Keep the edit.**

`outbox-list` writes optimistic CRUD into the UI, stores each mutation in a durable outbox, and `flush()` pushes them when you are back online.

![Playground with a synced task list and an empty outbox](./assets/demo-playground.png)

In this demo, two tasks start synced. Toggle offline, add a task, and the mutation waits in the outbox until the mock API accepts it.

## See it in 30 seconds

```bash
git clone https://github.com/aminakhtar5595/outbox-list.git
cd outbox-list
npm install
npm run dev
```

Open the playground at [http://127.0.0.1:43124](http://127.0.0.1:43124). Go offline. Add a task.

## What just queued

![Offline playground with Restock the van pending and an upsert in the outbox](./assets/demo-offline.png)

| Step | What the list did |
| --- | --- |
| Go offline | Flush is gated, so the queue stays put |
| Add `Restock the van` | The row appears immediately as `pending` |
| Check the outbox | One `upsert` is waiting to push |

Reconnect with **Force conflicts on flush**. The mock API returns a newer server title, and the row stays unresolved until you pick a side:

![Conflict row showing Keep mine and Take server after a forced flush](./assets/demo-conflict.png)

## Add it to your app

```bash
npm install outbox-list
# peer: react
# recommended on RN:
npm install @react-native-async-storage/async-storage
```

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
    const accepted = await api.pushMutations(mutations);
    return { accepted };
  },
  resolveConflict: "local-wins",
});

export function TaskScreen() {
  const { items, ready, upsert, remove, flush, online, pendingCount } =
    useOutboxList(store);

  if (!ready) return <Text>Loading…</Text>;

  return (
    <>
      <Text>{online ? `${pendingCount} pending` : "Offline"}</Text>
      <Button title="Add" onPress={() => upsert({ title: "New", done: false })} />
      <Button title="Sync" onPress={() => void flush()} />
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

`createOutboxList` is the store. `useOutboxList` hydrates it and feeds FlatList-style UIs on React Native and web.

## Flush when you are back

```ts
await store.flush();
store.pull(serverRows);
store.resolve(id, "local"); // or "remote", or a merged payload
store.setOnline(true); // reconnect flushes automatically
```

Your `sync` function returns the `clientMutationId` values the API accepted, plus any conflicts:

```ts
return {
  accepted: ["m_123"],
  conflicts: [
    {
      clientMutationId: "m_456",
      remote: { id: "row_1", data: { title: "Server edit", done: true }, updatedAt: 42 },
    },
  ],
};
```

## What gets tracked

| Status | What it means |
| --- | --- |
| `pending` | The local write is in the UI and waiting in the outbox |
| `synced` | The server accepted the mutation |
| `conflict` | The server returned a newer remote row |
| `deleted` | Hidden after a local delete, then dropped after ack |

| Method | Purpose |
| --- | --- |
| `upsert(data)` | Optimistic insert/update + enqueue |
| `update(id, patch)` | Patch helper |
| `remove(id)` | Optimistic delete + enqueue |
| `flush()` | Push the outbox via your `sync` fn |
| `pull(records)` | Merge server rows from fetch or websocket |
| `resolve(id, "local" \| "remote" \| data)` | Finish a conflict |
| `setOnline(boolean)` | Gate flushes; auto-flush on reconnect |
| `hydrate()` | Load durable state (also done by the hook) |

Storage adapters:

- `createAsyncStorageAdapter(AsyncStorage)` — React Native
- `createLocalStorageAdapter()` — web / Expo web demos
- `createMemoryStorage()` — tests

Conflict helpers:

- `"local-wins"` still surfaces the conflict so the UI can confirm
- `"remote-wins"` takes the server row
- `mergeShallow(local, remote)` and `lastWriteWins(local, remote)` auto-merge when you stamp `updatedAt`

Repeated edits to the same row collapse into one queued mutation.

## Run the tests

```bash
npm test
```

The suite covers optimistic writes, offline gating, mutation collapse, conflict resolution, and hydrate.

## Why it exists

Mobile lists fail in boring ways: flaky networks, double edits, and app kills mid-save. `outbox-list` gives you a small loop for that problem:

1. Write locally and show the row immediately
2. Keep the mutation in a durable outbox
3. Flush when you are online, then surface or auto-resolve conflicts

## Roadmap

- Follow device connectivity with NetInfo
- Retry a failed flush with backoff
- Pull large lists with a cursor

## License

MIT
