"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FileText, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { KindIcon } from "@/components/kind-icon";
import { statusBadgeClass, statusLabel, sourceLabel } from "@/lib/status";
import { relativeTime } from "@/lib/relative-time";
import { safeHref } from "@/components/chat";
import { PassageCard } from "@/components/passage-card";
import { LibrarySearchForm } from "@/components/library-search-form";
import { reviveDoc, type LibraryDoc, type SearchDoc, type SearchPassage } from "@/lib/library-types";
import { LibraryFilterMenu } from "@/components/library-filter-menu";
import type { LibraryFilters } from "@gr/core";
import { filterSearchResults } from "@/lib/library-filter";
import { useLibraryPages, NO_FILTERS, type LibraryPage } from "@/lib/use-library-pages";

function TitleLink({ doc }: { doc: LibraryDoc }) {
  const href = safeHref(doc.sourceUrl);
  const label = doc.title ?? "Untitled";
  return href === "#"
    ? <span className="truncate">{label}</span>
    : <a href={href} target="_blank" rel="noopener noreferrer" className="truncate hover:underline">{label}</a>;
}

function Tags({ tags, onClick, isSelected }: { tags: string[]; onClick?: (tag: string) => void; isSelected?: (tag: string) => boolean }) {
  if (!tags.length) return null;
  const cls = "rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground";
  return (
    <span className="flex flex-wrap gap-1">
      {tags.slice(0, 6).map((t) => onClick ? (
        <button key={t} type="button" onClick={() => onClick(t)} aria-pressed={isSelected?.(t) ?? false} className={cn(cls, "hover:bg-amber-100 hover:text-amber-900 dark:hover:bg-amber-950/60 dark:hover:text-amber-100", isSelected?.(t) && "bg-amber-100 text-amber-900 ring-1 ring-amber-400 dark:bg-amber-950/60 dark:text-amber-100")}>{t}</button>
      ) : (
        <span key={t} className={cls}>{t}</span>
      ))}
    </span>
  );
}

/** Delete confirmation shared by the cards. */
function DeleteDoc({ label, disabled, onConfirm }: { label: string; disabled: boolean; onConfirm: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="destructive" className="h-7 shrink-0 px-2 text-xs" disabled={disabled}>Delete</Button>} />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this document?</AlertDialogTitle>
          <AlertDialogDescription>&ldquo;{label}&rdquo; will be removed from your library. This can&apos;t be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Per-card open passage state; resets when a new search supplies a new passages map. */
function useOpenPassages(passages: Map<string, SearchPassage[]> | undefined) {
  const [open, setOpen] = useState<Map<string, Set<number>>>(new Map());
  const [prev, setPrev] = useState(passages);
  // Adjust state during render: a new passages map closes everything before the first commit.
  let current = open;
  if (prev !== passages) { setPrev(passages); setOpen(new Map()); current = new Map(); }
  const toggle = (docId: string, n: number) => setOpen((m) => {
    const next = new Map(m);
    const set = new Set(next.get(docId));
    if (!set.delete(n)) set.add(n);
    next.set(docId, set);
    return next;
  });
  return { isOpen: (docId: string, n: number) => current.get(docId)?.has(n) ?? false, toggle };
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Card wrapper: when `removing`, fades out, then collapses its height and gap; fires onRemoved once when done. */
function CardWrap({ id, removing, onRemoved, children }: {
  id: string; removing: boolean; onRemoved?: (id: string) => void; children: React.ReactNode;
}) {
  const fired = useRef(false);
  const cb = useRef(onRemoved);
  cb.current = onRemoved;
  const fire = () => { if (!fired.current) { fired.current = true; cb.current?.(id); } };
  useEffect(() => {
    if (!removing) { fired.current = false; return; }
    if (prefersReducedMotion()) { fire(); return; }
    // Fallback if transitionend never fires (background tab, cancelled transition).
    const t = setTimeout(fire, 400);
    return () => clearTimeout(t);
  }, [removing]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div
      data-removing={removing ? "" : undefined}
      aria-hidden={removing || undefined}
      inert={removing}
      onTransitionEnd={(e) => { if (removing && e.target === e.currentTarget && e.propertyName === "grid-template-rows") fire(); }}
      className={cn(
        "grid grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-100 motion-reduce:transition-none",
        removing && "pointer-events-none grid-rows-[0fr] opacity-0 [transition-duration:100ms,150ms] [transition-delay:150ms,0s]",
      )}
    >
      {/* The inner pb-2 is the inter-card gap; it sits inside the clipped child so it collapses with the card. -mx/px keeps the ring from being clipped. */}
      <div className="-mx-1 min-h-0 overflow-hidden px-1"><div className="pb-2">{children}</div></div>
    </div>
  );
}

export function DocCards({ docs, busy, onDelete, onTagClick, isTagSelected, passages, removing, onRemoved }: {
  docs: LibraryDoc[]; busy: string | null; onDelete: (id: string) => void; onTagClick?: (tag: string) => void; isTagSelected?: (tag: string) => boolean;
  passages?: Map<string, SearchPassage[]>; removing?: Set<string>; onRemoved?: (id: string) => void;
}) {
  const { isOpen, toggle } = useOpenPassages(passages);
  return (
    <div className="-mb-2">
      {docs.map((d) => {
        const ps = passages?.get(d.id) ?? [];
        return (
          <CardWrap key={d.id} id={d.id} removing={removing?.has(d.id) ?? false} onRemoved={onRemoved}>
          <Card className="p-3">
            <div className="flex items-start justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2 font-medium"><KindIcon kind={d.kind} /><TitleLink doc={d} /></span>
              <div className="flex shrink-0 items-center gap-1">
                {ps.map((_, i) => (
                  <button
                    key={i} type="button" onClick={() => toggle(d.id, i + 1)}
                    aria-label={`Show citation ${i + 1}`} aria-expanded={isOpen(d.id, i + 1)}
                    className="rounded px-1.5 py-0.5 text-xs font-medium text-amber-700 outline-none hover:bg-amber-100 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-950/60 dark:aria-expanded:bg-amber-950/60"
                  >[{i + 1}]</button>
                ))}
                <DeleteDoc label={d.title ?? "Untitled"} disabled={busy === d.id} onConfirm={() => onDelete(d.id)} />
              </div>
            </div>
            {ps.map((p, i) => <PassageCard key={p.chunkId} n={i + 1} content={p.content} open={isOpen(d.id, i + 1)} />)}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge className={cn("border-transparent", statusBadgeClass(d.status))}>{statusLabel(d.status)}</Badge>
              <Badge variant="secondary">{sourceLabel(d.captureMode)}</Badge>
              <span>{relativeTime(d.capturedAt)}</span>
            </div>
            {d.tags.length ? <div className="mt-2"><Tags tags={d.tags} onClick={onTagClick} isSelected={isTagSelected} /></div> : null}
          </Card>
          </CardWrap>
        );
      })}
    </div>
  );
}

/** Observes a sentinel after the cards and asks for the next page when it nears the viewport. */
function useInfiniteScroll(active: boolean, loading: boolean, onReach: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onReach);
  cb.current = onReach;
  // Re-observe after each load: a sentinel still in view after a short page re-fires on observe.
  useEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) cb.current(); }, { rootMargin: "0px 0px 600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [active, loading]);
  return ref;
}

interface SearchState {
  query: string;
  docs: SearchDoc[];
  /** True when the search returned results (before any were deleted). */
  hadResults: boolean;
  /** Built once per search response, so open citations survive re-renders and deletes. */
  passages: Map<string, SearchPassage[]>;
}

/**
 * Library search: the latest submitted query wins (stale responses are ignored); a failed search
 * leaves the previous state unchanged. `removeDoc` drops a deleted doc from the current result and
 * from any response still in flight.
 */
function useLibrarySearch(kbId: string) {
  const [search, setSearch] = useState<SearchState | null>(null);
  const [pending, setPending] = useState(false);
  const reqId = useRef(0);
  const deleted = useRef(new Set<string>());

  async function run(query: string) {
    const id = ++reqId.current;
    setPending(true);
    try {
      const res = await fetch("/api/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kbId, query }) });
      if (!res.ok) throw new Error(`POST /api/search ${res.status}`);
      const body = (await res.json()) as { documents: (Omit<SearchDoc, "capturedAt"> & { capturedAt: string })[] };
      if (id !== reqId.current) return;
      const docs = body.documents.map(reviveDoc).filter((d) => !deleted.current.has(d.id));
      setSearch({ query, docs, hadResults: docs.length > 0, passages: new Map(docs.map((d) => [d.id, d.passages])) });
    } catch {
      if (id !== reqId.current) return;
      toast.error("Couldn't search");
    } finally {
      if (id === reqId.current) setPending(false);
    }
  }
  function clear() {
    reqId.current++;
    setPending(false);
    setSearch(null);
  }
  function removeDoc(docId: string) {
    deleted.current.add(docId);
    setSearch((s) => s && { ...s, docs: s.docs.filter((d) => d.id !== docId) });
  }
  return { search, pending, run, clear, removeDoc };
}

export function LibraryList({ kbId, initialPage }: { kbId: string; initialPage: LibraryPage }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState<LibraryFilters>(NO_FILTERS);
  const filtered = filters.status.length > 0 || filters.type.length > 0;
  const [removing, setRemoving] = useState<Set<string>>(new Set());
  const selectedArr = [...selected];
  const { search, pending, run, clear, removeDoc } = useLibrarySearch(kbId);
  const browsing = search === null;
  const { docs, loading, error, hasMore, loadMore, retry, reload, removeLocal, facets, forget } = useLibraryPages(initialPage, selectedArr, filters, browsing);
  const showSentinel = browsing && hasMore && !error;
  const sentinelRef = useInfiniteScroll(showSentinel, loading, loadMore);

  async function remove(id: string) {
    setBusy(id);
    try {
      const res = await fetch(`/api/documents/${id}`, { method: "DELETE" });
      if (res.ok) { toast.success("Deleted"); setRemoving((s) => new Set(s).add(id)); } else { toast.error("Couldn't delete"); }
    } catch {
      toast.error("Couldn't delete");
    } finally { setBusy(null); }
  }
  const onRemoved = (id: string) => {
    const doc = docs.find((d) => d.id === id) ?? search?.docs.find((d) => d.id === id);
    if (doc) forget(doc);
    removeLocal(id);
    removeDoc(id);
    setRemoving((s) => { const n = new Set(s); n.delete(id); return n; });
  };

  const clearSearch = () => { clear(); reload(); };
  const addTag = (t: string) => setSelected((s) => new Set(s).add(t));
  const removeTag = (t: string) => setSelected((s) => { const n = new Set(s); n.delete(t); return n; });
  const clearTags = () => setSelected(new Set());

  const visible = search ? filterSearchResults(search.docs, selectedArr, filters) : docs;
  const settledEmpty = browsing && docs.length === 0 && !loading && !error && !hasMore;
  if (settledEmpty && selectedArr.length === 0 && !filtered) {
    return (
      <Card className="flex flex-col items-center gap-2 p-10 text-center">
        <FileText className="size-8 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">Nothing saved yet — add a page to get started.</p>
      </Card>
    );
  }

  let empty: string | null = null;
  if (search && search.docs.length === 0) empty = search.hadResults ? "All matching documents were deleted." : `No matches for “${search.query}”.`;
  else if (search && visible.length === 0) empty = filtered ? "No documents match your filters." : "No documents match your search and selected tags.";
  else if (settledEmpty) empty = filtered ? "No documents match your filters." : "No documents match the selected tags.";

  return (
    <div className="space-y-3" aria-busy={(browsing && loading) || undefined}>
      <LibrarySearchForm pending={pending} active={!browsing} onSearch={(q) => void run(q)} onClear={clearSearch} />
      <LibraryFilterMenu filters={filters} facets={facets} onChange={setFilters} />

      {selectedArr.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={clearTags}>Clear</Button>
          {selectedArr.map((t) => (
            <span key={t} className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs text-amber-900 dark:bg-amber-950/60 dark:text-amber-100">
              {t}
              <button type="button" onClick={() => removeTag(t)} aria-label={`Remove ${t}`} className="rounded-full p-0.5 outline-none hover:bg-amber-200/70 focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-amber-900">
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {empty ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">{empty}</Card>
      ) : (
        <DocCards
          docs={visible} busy={busy} onDelete={remove} onTagClick={addTag} isTagSelected={(t) => selected.has(t)}
          passages={search?.passages} removing={removing} onRemoved={onRemoved}
        />
      )}

      {browsing && loading && <div role="status" className="py-2 text-center text-sm text-muted-foreground">Loading…</div>}
      {showSentinel && <div ref={sentinelRef} data-library-sentinel="" aria-hidden className="h-px" />}
      {browsing && error && (
        <div role="alert" className="flex items-center justify-center gap-3 py-2 text-sm text-muted-foreground">
          <span>Couldn&apos;t load more</span>
          <Button size="sm" variant="outline" onClick={retry}>Retry</Button>
        </div>
      )}
    </div>
  );
}
