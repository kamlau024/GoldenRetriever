"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { LibraryFacets } from "@gr/core";
import { reviveDoc, type LibraryDoc } from "@/lib/library-types";

export interface LibraryPage { documents: LibraryDoc[]; nextCursor: string | null; facets?: LibraryFacets }

function pageUrl(tags: string[], cursor: string | null) {
  const qs: string[] = [];
  if (tags.length) qs.push(`tags=${tags.map(encodeURIComponent).join(",")}`);
  if (cursor) qs.push(`cursor=${encodeURIComponent(cursor)}`);
  return qs.length ? `/api/documents?${qs.join("&")}` : "/api/documents";
}

/**
 * Browse-mode pages of the library, newest first, filtered server-side by `tags` (AND).
 * Changing `tags` or calling `reload()` discards loaded pages and any in-flight response,
 * then fetches page 1. While `enabled` is false (e.g. a search is showing) nothing is fetched;
 * call `reload()` when re-enabling. `removeLocal` drops a card without refetching.
 */
export function useLibraryPages(initialPage: LibraryPage, tags: string[], enabled: boolean) {
  const [docs, setDocs] = useState(initialPage.documents);
  const [cursor, setCursor] = useState(initialPage.nextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  // Every request takes a new id; only the latest id may write state, so resets drop stale responses.
  const reqId = useRef(0);
  const inFlight = useRef(false);
  const failedCursor = useRef<string | null>(null); // what retry() refetches (null = page 1)
  const tagsRef = useRef(tags);
  tagsRef.current = tags;
  const tagKey = tags.join(",");

  /** Invalidate any in-flight request without starting another. */
  const cancel = useCallback(() => { reqId.current++; inFlight.current = false; setLoading(false); }, []);

  const fetchPage = useCallback(async (from: string | null) => {
    const id = ++reqId.current;
    inFlight.current = true;
    setLoading(true);
    setError(false);
    try {
      const res = await fetch(pageUrl(tagsRef.current, from));
      if (!res.ok) throw new Error(`GET /api/documents ${res.status}`);
      const page = (await res.json()) as { documents: (Omit<LibraryDoc, "capturedAt"> & { capturedAt: string })[]; nextCursor: string | null };
      if (id !== reqId.current) return;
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

  const prevTagKey = useRef(tagKey);
  useEffect(() => {
    if (prevTagKey.current === tagKey) return;
    prevTagKey.current = tagKey;
    if (enabled) reload(); else cancel();
  }, [tagKey, enabled, reload, cancel]);

  // router.refresh() (e.g. after Add) hands us a fresh, unfiltered server page 1: adopt it when no
  // tags are selected; otherwise refetch page 1 with the current tags so the new item shows on top.
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const prevInitial = useRef(initialPage);
  useEffect(() => {
    if (prevInitial.current === initialPage) return;
    prevInitial.current = initialPage;
    if (tagsRef.current.length) { if (enabledRef.current) reload(); return; }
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

  return { docs, loading, error, hasMore: cursor !== null, loadMore, retry, reload, removeLocal };
}
