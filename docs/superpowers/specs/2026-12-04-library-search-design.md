# Library Search — merge Search into the Library page

- **Date:** 2026-12-04
- **Status:** Approved (2026-12-04)
- **Scope:** Web app (`apps/web`), retrieval (`packages/retrieval`), AI reranker (`packages/ai`),
  document queries (`packages/db`)

## 1. Intent

The Library lists every saved item and can be filtered by tags, but has no way to search. The
separate Search page can search, but shows only up to 8 raw passages. The 8-passage cap comes
from the chat retriever it reuses (`TOP_K = 8`, a typical number of sources for an LLM answer),
and the passages are rendered as plain text, so raw Markdown shows. The user wants **one search on
the Library page** that finds the right saved article, works together with tag filtering, and
shows *why* each item matched.

## 2. Goals

1. Remove the Search page (`/search`) and its nav links (desktop header and mobile nav).
2. Add a search box at the top of the Library page.
3. A search filters the Library cards to the documents that have matching passages. A document
   appears **once**, however many of its passages matched.
4. Search and tag filtering combine with AND: a card is visible only if it matches the search
   **and** has every selected tag.
5. **Order independence:** the user can search, select tags, clear either, or change either in any
   order. The visible cards always depend only on the current search result and the current
   selected tags, never on the order of steps.
6. A matching card shows one **numbered citation button** per matching passage. Clicking a button
   toggles a **passage card** inside the item card (see §5.4).
7. During a search, cards are ordered **best match first**.
8. Search finds **any** document in the knowledge base, not only those currently loaded on the page.
9. **Infinite scroll:** without a search, the Library loads more items automatically as the user
   reaches the end of the list, replacing the current hard limit of 100 newest items.

## 3. Non-goals

- Changing chat retrieval. Chat keeps its top-8 behavior exactly as today.
- Search-as-you-type. Each search makes an LLM call, so search runs on submit (Enter or button).
- Keeping the search across a page refresh or in the URL. This can be added later.
- Searching documents that are still processing. Only `ready` documents have chunks, so only they
  can match.

## 4. Anti-goals (failure even if it "works")

- A nonsense query (e.g. `xyzzy`) shows unrelated cards. It must show "no matches".
- Duplicate cards for the same document.
- Visible cards that depend on whether tags or search were applied first.
- Raw Markdown (`**`, `#`, `[text](url)`, `data:image/...base64`) visible in passage cards.

## 5. Design

### 5.1 Approaches considered

| Approach | Summary | Trade-offs |
|---|---|---|
| **A. Search state in the browser, beside tags (chosen)** | `/api/search` returns ranked documents (with card fields) and their matching passages; the Library keeps search result + selected tags as state, and the visible cards are a function of only those two. | Order independence holds by construction and is unit-testable. Search is lost on refresh. |
| B. Search in the URL, server-rendered | `/?q=…` re-renders the Library on the server with the filter; tags stay client-side. | Survives refresh, back button works. Each search is a full page update (slower feel); search and tags live in two places, making goal 5 harder to guarantee. |
| C. Keyword-only or fixed similarity cutoff (match rule, rejected) | Decide "match" with Postgres full-text only, or with a cosine threshold. | Keyword misses synonyms ("spud" ↛ potato); a fixed cutoff is hard to tune and borderline results flicker. |

The user chose **A**, with **semantic search where the LLM reranker judges relevance** as the match
rule.

### 5.2 Search: which passages count as a match

`HybridRetriever` gets a second mode. Chat uses `"top"` (today's behavior); Library search uses
`"relevant"`.

```mermaid
flowchart LR
    Q[query] --> D[dense: pgvector top 40]
    Q --> S[sparse: FTS top 40]
    D --> F[RRF fuse → up to 40 candidates]
    S --> F
    F --> R{mode}
    R -- top / chat --> T[rerank first 16 → keep 8<br/>unchanged]
    R -- relevant / library --> L[rerank ALL candidates →<br/>keep ONLY passages the model lists]
    L --> G[group by document,<br/>rank docs by best passage]
```

- **`"relevant"` mode:**
  - The reranker scores **all** fused candidates (up to 40), not the first 16.
  - It returns **only** the passage numbers the model lists. Omitted passages are dropped, not
    appended (today's `rankFromList` appends them; relevant mode must not).
  - An empty reply, or a reply listing no valid numbers, means **no matches**.
- **Reranker failure:** fall back to the **sparse (full-text) hits only**, in RRF order. That is a
  conservative "match" boundary that needs no LLM, so a nonsense query still returns nothing.
  *(Builder-check call.)* Today `createAiClient().rerank` catches its own errors and returns every
  passage in input order, so the retriever never sees a failure. In relevant mode only, `rerank`
  must **surface** failure (rethrow, or return an explicit failure signal) so the retriever can
  fall back. Chat's swallow-and-continue behavior is unchanged.
- **Small candidate sets:** `rerank` currently short-circuits when there is at most one candidate
  (treating it as relevant). In relevant mode, a single candidate still goes to the model for
  judgment, so a nonsense query in a tiny library returns nothing.
- **Chat (`"top"`) is unchanged:** first 16 candidates, omitted ones appended, keep 8.
- **Passage length sent to the reranker** stays at 400 characters per passage.

The `Retriever` interface gains an optional options argument, e.g.
`retrieve(kbId, query, opts?: { mode?: "top" | "relevant" })`, defaulting to `"top"` so existing
callers (chat) are untouched. The `AiClient.rerank` signature gets a matching option (e.g.
`{ onlyRelevant: true, limit: 40 }`). The mock client honors it (returns all passages in input
order) so tests stay deterministic.

### 5.3 API: `POST /api/search`

Auth, knowledge-base membership check and request body (`{ kbId, query }`) are unchanged. The
response changes from a flat passage list to ranked documents:

```json
{
  "documents": [
    {
      "id": "doc_…",
      "title": "Scalloped Potatoes Recipe",
      "sourceUrl": "https://…",
      "kind": "web",
      "captureMode": "url_fetch",
      "status": "ready",
      "capturedAt": "2026-11-30T…Z",
      "tags": ["scalloped-potatoes", "side-dish"],
      "passages": [
        { "chunkId": "chk_…", "content": "markdown text…" },
        { "chunkId": "chk_…", "content": "…" }
      ]
    }
  ]
}
```

- **Card fields:** each document carries the same fields the Library cards use (`LibraryDoc`:
  id, title, sourceUrl, kind, captureMode, status, capturedAt, tags), so a search result can be
  drawn even when that document hasn't been loaded by infinite scroll. *(User decision, builder
  check.)*
- **Document order:** best match first, i.e. by the rank of each document's most relevant passage.
- **Passage order within a document:** most relevant first. Citation numbers follow this order.
- The web app is the only consumer of this endpoint (the iOS Shortcut uses `/api/capture`), so the
  shape change needs no versioning.

### 5.4 Library page UI

```
[ Search your library…                          ] (Search) (✕)
 Tags: [potato ✕]  Clear

┌─────────────────────────────────────────────────────┐
│ 🌐 Scalloped Potatoes Recipe      [1] [2]    Delete │
│ ┌─────────────────────────────────────────────────┐ │
│ │ Citation 1                                      │ │  ← slides open / closed
│ │ Layers of thinly sliced potatoes baked in a     │ │
│ │ creamy sauce… (rendered Markdown)               │ │
│ └─────────────────────────────────────────────────┘ │
│ READY  URL  4 days ago                              │
│ scalloped-potatoes  comfort-food  side-dish         │
└─────────────────────────────────────────────────────┘
```

**Search box**
- Sits at the top of the Library page, above the selected-tags row and the cards.
- Submits on Enter or the Search button; an empty or whitespace-only query does nothing.
- While a search runs, the button shows a busy state. The current cards stay visible until results
  arrive, and tags stay clickable.
- A clear (✕) control appears while a search is active. It removes the search filter and restores
  the tag-only view.
- A failed request shows an error toast and leaves the previous state unchanged.

**Visible cards — determined only by (search result, selected tags)**
- **Search active:** the cards are the search result's documents, **in search-result order**,
  filtered **in the browser** to those carrying every selected tag. The search result is complete
  and bounded (at most 40 passages), so no paging is needed. A pure function, e.g.
  `filterSearchResults(searchDocs, selectedTags)`, computes this and is unit-tested directly.
- **No search (browsing):** the cards are the knowledge base's documents, newest first, carrying
  every selected tag, filtered **on the server** and loaded page by page (§5.5). Filtering by tag
  in the browser over partially loaded pages would silently miss older matches, so it moves to
  the server. *(My call, follows from goal 9.)*
- Either way, the visible set depends only on the current search result and the current selected
  tags, never on the order of steps (goal 5). Changing tags while browsing reloads the list from
  page 1 with the new tag filter; changing tags while searching re-filters the search result
  instantly with no network call.

**Citation buttons**
- Shown only while a search is active, and only on cards with matching passages, in the title row
  next to Delete.
- Labeled `[1]`, `[2]`, … (per card, in that card's passage order). Each has an accessible label
  (e.g. "Show citation 2") and `aria-expanded` reflecting its passage card.

**Passage cards**
- Clicking a citation button toggles that citation's passage card. Several can be open at once.
- Open passage cards appear **under the title row and above the status/source badges**, always
  in citation-number order (1 above 2), regardless of click order, so the layout doesn't jump.
- Each is labeled "Citation N" and spans the item card's content width, inside its existing padding.
- **Slide-open and slide-close animation** (height + opacity). It should respect
  `prefers-reduced-motion`, with no animation in that case.
- Content renders as **formatted Markdown** (headings, bold, lists, links, code), reusing the
  Markdown styling from the chat citation popover (`CitationMarkdown` in `components/citation.tsx`,
  to be exported or extracted to a shared component). Images and `data:` URIs are not rendered.
  Links open in a new tab via the existing `safeHref` guard.
- **No max height and no inner scrolling:** a passage card shows the whole passage and the page
  scrolls normally. Scrolling inside a small card is awkward, especially on phones. *(User
  decision.)*
- When the search is cleared or replaced, all citation buttons and passage cards go away; a new
  search starts with every passage card closed.

**Empty states**
- Search active, no results: "No matches for “<query>”." with the clear control visible.
- Search and/or tags active, nothing left after combining: "No documents match your search and
  selected tags." (or the existing tags-only message when no search is active).
- Empty library: unchanged.

**Other behavior**
- **Delete without a page refresh:** the delete still runs on the server via the existing
  `DELETE /api/documents/:id`. Once the server confirms (Delete button busy until then), the card
  is removed from the client-side state (the loaded browse list and any active search result), so
  React removes just that card: no `router.refresh()`, no lost pages, no scroll jump. On failure
  the card stays and an error toast shows. *(User decision; non-optimistic removal is my call.)*
- **Delete animation:** once the server confirms, the card **fades out**, then its space
  **collapses smoothly** so the cards below slide up into its place (opacity, then height/margin
  to zero; roughly 200–300 ms in total). The card is removed from state when the animation ends.
  The card isn't clickable while it animates out. With `prefers-reduced-motion`, it's removed
  immediately with no animation. *(User decision; timing is the builder's call.)*
- Adding content (the Add modal) refreshes the page today. After it, the browse list resets to
  page 1 with the current tag filter so the new item appears at the top. Documents added while
  a search is active don't appear in the search result until the next search. *(My call.)*
- Clearing the search returns to browsing: the list reloads from page 1 with the current tags.
  *(My call; keeping stale loaded pages around adds complexity for little gain.)*

### 5.5 Infinite scroll (browsing without a search)

- **Endpoint:** `GET /api/documents?tags=a,b&cursor=…&limit=…`. Same auth as the other routes
  (`resolveAuth`, scoped to the caller's personal knowledge base). Returns
  `{ documents: LibraryDoc[], nextCursor: string | null }`.
  - `tags`: optional; when present, only documents carrying **every** listed tag (AND), matching
    today's tag semantics.
  - Order: newest first (`createdAt` desc, as today), with `id` as tie-breaker.
  - **Keyset (cursor) pagination** on `(createdAt, id)`, not offset, so items added or deleted
    while scrolling don't cause duplicates or skipped cards. The cursor is opaque to the client.
  - Page size: ~30 (builder's call), with a server-side maximum.
- **Initial render:** the Library page's server component renders page 1 (no tags) via the same
  query function, so the first screen still loads without a client fetch.
- **`listDocuments`** in `packages/db` gains cursor and tag-filter parameters (or a sibling
  query). Its other callers keep working.
- **Loading more:** a sentinel element after the last card, watched with `IntersectionObserver`,
  fetches the next page when it comes near the viewport. Requests don't overlap; a new page is
  appended. While loading, show a small loading row; when `nextCursor` is null, show nothing more
  (optionally an "End of library" line).
- **Errors:** a failed page load shows an inline "Couldn't load more — Retry" row; scrolling
  doesn't loop retries.
- **Tag changes / search cleared:** discard loaded pages and in-flight requests (stale responses
  must be ignored) and load page 1 for the current tags.
- **Search active:** infinite scroll is off; the sentinel isn't rendered.

### 5.6 Removal

- Delete `app/(app)/search/page.tsx`, `components/search.tsx`, `components/search.test.tsx`.
- Remove the Search links from `app/(app)/layout.tsx` and `components/mobile-nav.tsx`, and update
  any nav tests that list the links.
- Keep `/api/search` (now serving the Library) and update `test/search-route.test.ts` to the new
  response shape.

## 6. Testing

- **Reranker:** a relevant-only parser drops omitted and invalid numbers, returns an empty list for
  an empty/garbage reply, and preserves the model's order. Chat's `rankFromList` behavior is
  unchanged (existing tests stay green).
- **Retriever:** `"relevant"` mode reranks all candidates, keeps only listed ones, and falls back
  to sparse-only hits when rerank throws; `"top"` mode is unchanged.
- **API route:** grouping (one entry per document), document order by best passage, passage order,
  auth/403 unchanged, nonsense query → `documents: []`.
- **API route:** search documents carry card fields (title, kind, status, tags…), including a
  document older than the first page.
- **`filterSearchResults`:** tags filter search results with AND; search order preserved; the same
  final (search, tags) state reached via different operation orders yields identical output.
- **Documents query / `GET /api/documents`:** pages are newest first with no duplicates or gaps
  across pages; `tags` AND-filter; cursor stability when a document is inserted between page
  loads; auth/kb scoping (another user's documents never appear); limit capped.
- **Library component (jsdom):** sentinel triggers the next page; tag change resets to page 1
  with the tag filter and ignores a stale in-flight response; clearing search reloads browse
  mode; no sentinel during search; delete removes the card without a full refresh.
- **Components (jsdom):** search submit/clear; citation buttons appear only with a search;
  toggling opens/closes the right passage card; multiple open cards render in citation order;
  Markdown renders as elements (no raw `**`); nav no longer has Search.

## 7. Left to the builder

- Animation mechanism (e.g. the `Collapsible` from `@base-ui/react`, already a dependency, with a
  CSS height transition, or a CSS grid-rows transition).
- Exact names and signatures for the retriever/reranker options, as long as chat's defaults are
  unchanged.
- Exact empty-state copy.
- Page size, cursor encoding, and the `IntersectionObserver` root margin.
- Whether to strip images in the shared Markdown component globally or only for passage cards.
