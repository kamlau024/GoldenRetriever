"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { sourceTypeOf, type DocStatus, type LibraryFacets, type LibraryFilters } from "@gr/core";
import { reviveDoc, type LibraryDoc } from "@/lib/library-types";

export interface LibraryPage { documents: LibraryDoc[]; nextCursor: string | null; facets?: LibraryFacets }

export const NO_FILTERS: LibraryFilters = { status: [], type: [] };
const NO_FACETS: LibraryFacets = { status: {}, type: {} };

function pageUrl(tags: string[], filters: LibraryFilters, cursor: string | null) {
  const qs: string[] = [];
  const params = { tags, status: filters.status, type: filters.type };
  for (const [name, values] of Object.entries(params)) {
    if (values.length) qs.push(`${name}=${values.map(encodeURIComponent).join(",")}`);
  }
  if (cursor) qs.push(`cursor=${encodeURIComponent(cursor)}`);
  return qs.length ? `/api/documents?${qs.join("&")}` : "/api/documents";
}

/**
 * Browse-mode pages of the library, newest first, filtered server-side by `tags` (AND) and by
 * status and type. Changing any of them or calling `reload()` discards loaded pages and any
 * in-flight response, then fetches page 1. `facets` are the whole-library counts, taken from page 1
 * responses; `forget(doc)` lowers them after a delete. While `enabled` is false (e.g. a search is showing) nothing is fetched;
 * call `reload()` when re-enabling. `removeLocal` drops a card without refetching.
 */
export function useLibraryPages(initialPage: LibraryPage, tags: string[], filters: LibraryFilters, enabled: boolean) {
  const [docs, setDocs] = useState(initialPage.documents);
  const [cursor, setCursor] = useState(initialPage.nextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [facets, setFacets] = useState(initialPage.facets ?? NO_FACETS);
  // Every request takes a new id; only the latest id may write state, so resets drop stale responses.
  const reqId = useRef(0);
  const inFlight = useRef(false);
  const failedCursor = useRef<string | null>(null); // what retry() refetches (null = page 1)
  const tagsRef = useRef(tags);
  tagsRef.current = tags;
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const queryKey = [tags, filters.status, filters.type].map((v) => v.join(",")).join("|");

  /** Invalidate any in-flight request without starting another. */
  const cancel = useCallback(() => { reqId.current++; inFlight.current = false; setLoading(false); }, []);

  const fetchPage = useCallback(async (from: string | null) => {
    const id = ++reqId.current;
    inFlight.current = true;
    setLoading(true);
    setError(false);
    try {
      const res = await fetch(pageUrl(tagsRef.current, filtersRef.current, from));
      if (!res.ok) throw new Error(`GET /api/documents ${res.status}`);
      const page = (await res.json()) as { documents: (Omit<LibraryDoc, "capturedAt"> & { capturedAt: string })[]; nextCursor: string | null; facets?: LibraryFacets };
      if (id !== reqId.current) return;
      if (page.facets) setFacets(page.facets);
      const fresh = page.documents.map(reviveDoc);
      setDocs((d) => (from ? [...d, ...fresh] : fresh));
      setCursor(page.nextCursor);
    } catch {
      if (id !== reqId.current) return;
      failedCursor.current = from;
      setError(true);
    } finally {
      if (id === reqId.current) { inFlight.current = false; setLoading(false); }
    }
  }, []);

  const reload = useCallback(() => {
    setDocs([]);
    setCursor(null);
    void fetchPage(null);
  }, [fetchPage]);

  const prevQueryKey = useRef(queryKey);
  useEffect(() => {
    if (prevQueryKey.current === queryKey) return;
    prevQueryKey.current = queryKey;
    if (enabled) reload(); else cancel();
  }, [queryKey, enabled, reload, cancel]);

  // router.refresh() (e.g. after Add) hands us a fresh, unfiltered server page 1: take its counts, and
  // adopt its cards when nothing is filtered; otherwise refetch page 1 with the current filters.
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const prevInitial = useRef(initialPage);
  useEffect(() => {
    if (prevInitial.current === initialPage) return;
    prevInitial.current = initialPage;
    if (initialPage.facets) setFacets(initialPage.facets);
    const { status, type } = filtersRef.current;
    if (tagsRef.current.length || status.length || type.length) { if (enabledRef.current) reload(); return; }
    cancel();
    setDocs(initialPage.documents);
    setCursor(initialPage.nextCursor);
    setError(false);
  }, [initialPage, cancel, reload]);

  const loadMore = useCallback(() => {
    if (!enabled || inFlight.current || error || cursor === null) return;
    void fetchPage(cursor);
  }, [enabled, error, cursor, fetchPage]);

  const retry = useCallback(() => {
    if (inFlight.current) return;
    void fetchPage(failedCursor.current);
  }, [fetchPage]);

  const removeLocal = useCallback((id: string) => setDocs((d) => d.filter((x) => x.id !== id)), []);

  const forget = useCallback((doc: LibraryDoc) => setFacets((f) => {
    const status = doc.status as DocStatus;
    const type = sourceTypeOf(doc.captureMode);
    return {
      status: { ...f.status, [status]: Math.max(0, (f.status[status] ?? 0) - 1) },
      type: type ? { ...f.type, [type]: Math.max(0, (f.type[type] ?? 0) - 1) } : f.type,
    };
  }), []);

  return { docs, loading, error, hasMore: cursor !== null, loadMore, retry, reload, removeLocal, facets, forget };
}
