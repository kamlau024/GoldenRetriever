import type { SearchDoc } from "@/lib/library-types";

/** Search results carrying every selected tag (AND), in search-result order. Pure. */
export function filterSearchResults(docs: SearchDoc[], tags: string[]): SearchDoc[] {
  if (!tags.length) return docs;
  return docs.filter((d) => tags.every((t) => d.tags.includes(t)));
}
