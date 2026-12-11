import { sourceTypeOf, type DocStatus, type LibraryFilters } from "@gr/core";
import type { SearchDoc } from "@/lib/library-types";

/** Search results carrying every selected tag (AND) and matching the status and type filters (any
 *  value within each), in search-result order. Pure. */
export function filterSearchResults(docs: SearchDoc[], tags: string[], filters?: LibraryFilters): SearchDoc[] {
  const { status = [], type = [] } = filters ?? {};
  if (!tags.length && !status.length && !type.length) return docs;
  return docs.filter((d) =>
    tags.every((t) => d.tags.includes(t))
    && (!status.length || status.includes(d.status as DocStatus))
    && (!type.length || type.some((t) => t === sourceTypeOf(d.captureMode))));
}
