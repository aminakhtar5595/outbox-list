import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  createLocalStorageAdapter,
  createMemoryStorage,
  createOutboxList,
  useOutboxList,
} from "../src/index";
import { MockTaskServer, type Task } from "./mockServer";

const server = new MockTaskServer();
server.seed([
  {
    id: "seed-1",
    updatedAt: 1,
    data: { title: "Wire offline queue", done: true },
  },
  {
    id: "seed-2",
    updatedAt: 2,
    data: { title: "Add conflict UI", done: false },
  },
]);

const storage =
  typeof localStorage !== "undefined"
    ? createLocalStorageAdapter()
    : createMemoryStorage();

const store = createOutboxList<Task>({
  key: "outbox-demo-tasks",
  storage,
  sync: (mutations) => server.push(mutations),
  resolveConflict: "local-wins",
});

export function App() {
  const list = useOutboxList(store);
  const [draft, setDraft] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [forceConflicts, setForceConflicts] = useState(false);
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    void (async () => {
      await store.hydrate();
      if (store.getItems().length === 0) {
        store.pull(server.list());
      }
      setBooted(true);
    })();
  }, []);

  useEffect(() => {
    server.forceConflicts = forceConflicts;
  }, [forceConflicts]);

  const statusLabel = useMemo(() => {
    if (!list.online) return "Offline";
    if (list.pendingCount > 0) return `${list.pendingCount} pending`;
    if (list.conflictCount > 0) return `${list.conflictCount} conflict`;
    return "Synced";
  }, [list.online, list.pendingCount, list.conflictCount]);

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 1600);
  }

  async function onFlush() {
    setSyncing(true);
    const result = await list.flush();
    setSyncing(false);
    if (result.failed) showToast(result.error ?? "Sync failed");
    else if (result.conflicts)
      showToast(`${result.conflicts} conflict${result.conflicts === 1 ? "" : "s"}`);
    else if (result.accepted) showToast(`Pushed ${result.accepted}`);
    else showToast("Nothing to push");
  }

  function onAdd(event: FormEvent) {
    event.preventDefault();
    const title = draft.trim();
    if (!title) return;
    list.upsert({ title, done: false });
    setDraft("");
  }

  if (!list.ready && !booted) {
    return (
      <div className="shell">
        <p className="loading">Hydrating outbox…</p>
      </div>
    );
  }

  return (
    <div className="shell">
      <div className="atmosphere" aria-hidden="true" />

      <header className="top">
        <a className="brand" href="/">
          outbox-list
        </a>
        <nav>
          <a href="#playground">Playground</a>
          <a href="#install">Install</a>
        </nav>
      </header>

      <main>
        <section className="hero">
          <p className="eyebrow">React Native · offline-first · outbox pattern</p>
          <h1 className="brand-hero">outbox-list</h1>
          <p className="lede">
            Optimistic list mutations, a durable sync queue, and conflict
            helpers — built for FlatList-style UIs that must work offline.
          </p>
          <div className="cta-row">
            <a className="btn primary" href="#playground">
              Open playground
            </a>
            <code className="pill">npm i outbox-list</code>
          </div>
        </section>

        <section className="playground" id="playground">
          <div className="section-head">
            <h2>Playground</h2>
            <p>
              Toggle offline, edit the list, then flush — the outbox keeps
              mutations until the mock API accepts them.
            </p>
          </div>

          <div className="stage">
            <div className="phone" aria-label="Simulated mobile list">
              <div className="phone-bar">
                <span className={`dot ${list.online ? "on" : "off"}`} />
                <strong>{statusLabel}</strong>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => list.setOnline(!list.online)}
                >
                  {list.online ? "Go offline" : "Go online"}
                </button>
              </div>

              <form className="composer" onSubmit={onAdd}>
                <input
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="Add a task"
                  aria-label="New task title"
                />
                <button type="submit" className="btn primary compact">
                  Add
                </button>
              </form>

              <ul className="list">
                {list.items.length === 0 ? (
                  <li className="empty">No tasks yet — add one above.</li>
                ) : (
                  list.items.map((item) => (
                    <li key={item.id} className={`row status-${item.syncStatus}`}>
                      <button
                        type="button"
                        className={`check ${item.data.done ? "done" : ""}`}
                        aria-label="Toggle done"
                        onClick={() =>
                          list.update(item.id, { done: !item.data.done })
                        }
                      />
                      <div className="row-body">
                        <p className={item.data.done ? "struck" : ""}>
                          {item.data.title}
                        </p>
                        <span className="meta">{item.syncStatus}</span>
                        {item.conflict ? (
                          <div className="conflict">
                            <p>
                              Server has “{item.conflict.remote.title}”
                            </p>
                            <div className="conflict-actions">
                              <button
                                type="button"
                                onClick={() => list.resolve(item.id, "local")}
                              >
                                Keep mine
                              </button>
                              <button
                                type="button"
                                onClick={() => list.resolve(item.id, "remote")}
                              >
                                Take server
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        className="text-btn danger"
                        onClick={() => list.remove(item.id)}
                      >
                        Delete
                      </button>
                    </li>
                  ))
                )}
              </ul>

              <div className="phone-actions">
                <button
                  type="button"
                  className="btn ghost"
                  disabled={syncing || !list.online}
                  onClick={() => void onFlush()}
                >
                  {syncing ? "Syncing…" : "Flush outbox"}
                </button>
              </div>
            </div>

            <aside className="side">
              <div className="panel">
                <h3>Controls</h3>
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={forceConflicts}
                    onChange={(event) =>
                      setForceConflicts(event.target.checked)
                    }
                  />
                  Force conflicts on flush
                </label>
                <p className="hint">
                  Useful for demoing the conflict UI without a real backend race.
                </p>
              </div>

              <div className="panel">
                <h3>Outbox queue</h3>
                {list.queue.length === 0 ? (
                  <p className="hint">Queue is empty.</p>
                ) : (
                  <ol className="queue">
                    {list.queue.map((mutation) => (
                      <li key={mutation.clientMutationId}>
                        <code>{mutation.type}</code>
                        <span>{mutation.id.slice(0, 8)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              <div className="panel codey">
                <h3>FlatList sketch</h3>
                <pre>{`const { items, ready } = useOutboxList(store);

<FlatList
  data={items}
  keyExtractor={(row) => row.id}
  renderItem={({ item }) => (
    <TaskRow item={item} />
  )}
/>`}</pre>
              </div>
            </aside>
          </div>
        </section>

        <section className="install" id="install">
          <div className="section-head">
            <h2>Install</h2>
            <p>Core store is React-agnostic; the hook works in RN and web.</p>
          </div>
          <pre className="code-block">{`npm install outbox-list
# peer: react
# RN persistence:
#   @react-native-async-storage/async-storage

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createAsyncStorageAdapter,
  createOutboxList,
  useOutboxList,
} from "outbox-list";

const store = createOutboxList({
  key: "tasks",
  storage: createAsyncStorageAdapter(AsyncStorage),
  sync: async (mutations) => api.push(mutations),
});`}</pre>
        </section>
      </main>

      <footer className="foot">
        Offline-first list library for React Native portfolios — optimistic UI,
        durable outbox, conflict helpers.
      </footer>

      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
