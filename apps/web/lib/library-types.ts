import type { LibraryDocRow } from "@gr/db/queries";

// Type-only import: nothing from @gr/db may reach the client bundle at runtime.
export type LibraryDoc = LibraryDocRow;

export interface SearchPassage { chunkId: string; content: string }
export interface SearchDoc extends LibraryDoc { passages: SearchPassage[] }

/** JSON → Date: API responses carry `capturedAt` as an ISO string. */
export function reviveDoc<T extends { capturedAt: string | Date }>(d: T): T & { capturedAt: Date } {
  return { ...d, capturedAt: new Date(d.capturedAt) };
}
