"use client";
import { useState, type FormEvent } from "react";
import { Loader2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

/** Library search box: submits a trimmed, non-empty query; shows a clear control while a search is active. */
export function LibrarySearchForm({ pending, active, onSearch, onClear }: {
  pending: boolean; active: boolean; onSearch: (query: string) => void; onClear: () => void;
}) {
  const [query, setQuery] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q) onSearch(q);
  }
  function clear() {
    setQuery("");
    onClear();
  }
  return (
    <form role="search" onSubmit={submit} className="flex items-center gap-2">
      <Input
        className="flex-1" value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder="Search your library…" aria-label="Search your library"
      />
      <Button type="submit" aria-busy={pending || undefined}>
        {pending && <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />}
        Search
      </Button>
      {active && (
        <Button type="button" variant="ghost" size="icon" onClick={clear} aria-label="Clear search">
          <X aria-hidden className="size-4" />
        </Button>
      )}
    </form>
  );
}
