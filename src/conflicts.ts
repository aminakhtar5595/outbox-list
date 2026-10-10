import type { ConflictStrategy } from "./types.js";

/** Apply a conflict strategy to produce the winning data payload. */
export function applyConflictStrategy<T>(
  local: T,
  remote: T,
  strategy: ConflictStrategy<T> = "local-wins",
): T {
  if (strategy === "local-wins") return local;
  if (strategy === "remote-wins") return remote;
  return strategy(local, remote);
}

/**
 * Last-write-wins helper using `updatedAt` clocks.
 * Prefer this when both clients stamp mutations with comparable timestamps.
 */
export function lastWriteWins<T extends { updatedAt: number }>(
  local: T,
  remote: T,
): T {
  return local.updatedAt >= remote.updatedAt ? local : remote;
}

/**
 * Shallow field merge: remote wins on overlapping keys, local fills gaps.
 * Handy when records are partial patches rather than full documents.
 */
export function mergeShallow<T extends Record<string, unknown>>(
  local: T,
  remote: T,
): T {
  return { ...local, ...remote };
}
