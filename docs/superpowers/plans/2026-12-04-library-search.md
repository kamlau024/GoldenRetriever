# Library Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merge the Search page into the Library: one search box whose relevance-judged results filter the cards (with numbered, expandable passage cards), combined with tag filtering in any order, plus infinite scroll and animated in-place delete.

**Architecture:** The reranker and `HybridRetriever` gain a `"relevant"` mode (keep only passages the LLM judges relevant; fall back to full-text hits on failure); chat keeps `"top"`. `POST /api/search` returns ranked documents carrying full card fields plus their passages. A new `GET /api/documents` serves keyset-paginated, server-tag-filtered pages for browsing. `LibraryList` holds `(search result, selected tags)` as state: searching filters results by tags in the browser; browsing re-fetches filtered pages from the server.

**Tech Stack:** Next.js 15 App Router, React 19, Tailwind v4, `@base-ui/react` (Collapsible), react-markdown + remark-gfm, Drizzle + Postgres/pgvector, Vercel AI SDK, Vitest (node + jsdom), Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-04-library-search-design.md`

## Global Constraints

- Chat retrieval is unchanged: `retrieve(kbId, query)` with no options behaves exactly as today (first 16 candidates reranked, omitted appended, top 8), and `AiClient.rerank(query, docs)` with no options still swallows errors.
- Relevant mode reranks all fused candidates (up to `CANDIDATES = 40`), 400 chars per passage, and keeps **only** passages the model lists.
- Card order during search: best match first. Passage/citation order within a card: most relevant first, numbered from 1 per card.
- Browse order: `created_at` desc, `id` desc tie-break. Keyset cursor, opaque to the client. Default page size 30, server max 100.
- Tag semantics: AND (a card must carry every selected tag), in both modes.
- Animations respect `prefers-reduced-motion` (no animation when reduced). Delete: fade, then collapse, ~200–300 ms total. Passage cards: slide open/closed, **no max height, no inner scroll**.
- No new dependencies (`Collapsible` ships in `@base-ui/react`, already installed).
- UI copy (exact): input placeholder `Search your library…`; button `Search`; clear control aria-label `Clear search`; citation button text `[N]`, aria-label `Show citation N`; passage card label `Citation N`; `No matches for “<query>”.`; `No documents match your search and selected tags.`; existing `No documents match the selected tags.`; `Couldn't load more` + button `Retry`; existing empty-library copy unchanged.
- Tests run with `./scripts/test.sh` (Docker Postgres). Typecheck with `pnpm typecheck`.

## Review Focus

1. **Overlapping searches:** a slow first search resolving after a newer one must not replace the newer result → test in Task 9.
2. **Cursor precision:** documents created within the same millisecond must page with no duplicates or gaps (Postgres µs vs JS ms) → test in Task 3.
3. **Hostile passage Markdown:** `javascript:` links and raw HTML/images in a passage must not render as live links/elements → test in Task 6.
4. **Delete during search:** deleting a card that is in both the search result and the browse list removes it from both, so clearing the search doesn't bring it back → test in Task 9.
5. **Search request failure:** a failed `/api/search` shows an error toast and leaves the previous cards, tags and search state untouched → test in Task 9.

---

### Task 1: Reranker "relevant only" mode

**Files:**
- Modify: `packages/ai/src/rerank.ts`, `packages/ai/src/index.ts` (interface + `createAiClient().rerank`), `packages/ai/src/mock.ts`
- Test: `packages/ai/src/rerank.test.ts`, Create: `packages/ai/src/rerank-client.test.ts`

**Interfaces:**
- Produces:
  - `export function rankRelevantOnly(reply: string, n: number): RerankHit[]` (in `rerank.ts`, re-exported from `index.ts`)
  - `export interface RerankOptions { onlyRelevant?: boolean; limit?: number }` (exported from `index.ts`)
  - `AiClient.rerank(query: string, docs: string[], opts?: RerankOptions): Promise<RerankHit[]>`

- [ ] **Step 1: Write the failing parser tests** in `rerank.test.ts`:

```ts
describe("rankRelevantOnly", () => {
  it("keeps only listed passages, in the model's order", () => {
    expect(rankRelevantOnly("3, 1", 4).map((h) => h.index)).toEqual([2, 0]);
  });
  it("drops out-of-range, zero and duplicate numbers", () => {
    expect(rankRelevantOnly("9, 2, 2, 0", 3).map((h) => h.index)).toEqual([1]);
  });
  it("returns [] when the reply lists nothing valid", () => {
    expect(rankRelevantOnly("none relevant", 3)).toEqual([]);
    expect(rankRelevantOnly("", 3)).toEqual([]);
  });
  it("scores strictly decreasing", () => {
    const r = rankRelevantOnly("2, 1", 2);
    expect(r[0].score).toBeGreaterThan(r[1].score);
  });
});
```

- [ ] **Step 2: Write the failing client tests** in `rerank-client.test.ts`, mocking `generateText` with `vi.mock("ai", ...)` (keep `embedMany` as a stub) and `@gr/config` env as needed:
  - `onlyRelevant` passes **all** candidates up to `limit` (40 docs in → prompt contains `[40]`) and returns only listed ones (`"2"` → `[{ index: 1 }]`).
  - `onlyRelevant` with a single doc still calls `generateText` (reply `"none"` → `[]`).
  - `onlyRelevant` with `[]` docs returns `[]` without calling the model.
  - `onlyRelevant` **rethrows** when `generateText` rejects.
  - default (no opts) still swallows a rejection and returns all indices in input order, and still slices to 16 candidates (prompt has `[16]`, not `[17]`).

- [ ] **Step 3: Run to verify failure**

Run: `./scripts/test.sh packages/ai`
Expected: FAIL (`rankRelevantOnly` not exported; options ignored).

- [ ] **Step 4: Implement**
  - `rankRelevantOnly` like `rankFromList` but without appending omitted passages.
  - `rerank(query, docs, opts)`: when `opts?.onlyRelevant`: `if (docs.length === 0) return []`; candidates = `docs.slice(0, opts.limit ?? 40)`; same prompt and 400-char truncation; parse with `rankRelevantOnly`; no try/catch (errors propagate). Otherwise the existing code path, untouched.
  - Mock: honor the signature; with `onlyRelevant` return every index in input order (deterministic), same as today otherwise.

- [ ] **Step 5: Run to verify pass**

Run: `./scripts/test.sh packages/ai`
Expected: PASS, including the existing `rankFromList` tests.

- [ ] **Step 6: Commit**

```bash
git add packages/ai
git commit -m "feat(ai): relevant-only rerank mode that surfaces failures"
```

---

### Task 2: HybridRetriever "relevant" mode with full-text fallback

**Files:**
- Modify: `packages/retrieval/src/index.ts`, `packages/retrieval/src/hybrid.ts`
- Test: `packages/retrieval/src/hybrid.test.ts`

**Interfaces:**
- Consumes: `AiClient.rerank(query, docs, { onlyRelevant: true, limit })` (Task 1)
- Produces:
  - `export interface RetrieveOptions { mode?: "top" | "relevant" }`
  - `Retriever.retrieve(kbId: string, query: string, opts?: RetrieveOptions): Promise<RankedChunk[]>`

- [ ] **Step 1: Write failing tests** in `hybrid.test.ts` (reuse the seeded kb; build stub `AiClient`s by spreading `createMockAiClient()` and overriding `rerank`):
  - `relevant mode returns only the passages the reranker lists`: stub rerank returns `[{ index: 0, score: 1 }]` → exactly 1 hit; also assert it was called with `{ onlyRelevant: true, limit: 40 }`.
  - `relevant mode returns [] when the reranker lists nothing`: stub returns `[]` → `[]`.
  - `relevant mode falls back to full-text hits when rerank throws`: stub rejects; query `"Tawaraya ryokan"` → hits all contain `Tawaraya` and none contain `Shinkansen` (dense alone would return both).
  - `relevant mode fallback returns [] for a query with no full-text match`: stub rejects; query `"xyzzy"` → `[]`.
  - Existing two tests stay unchanged (top mode).

- [ ] **Step 2: Run to verify failure**

Run: `./scripts/test.sh packages/retrieval`
Expected: FAIL (opts ignored; top-8 slicing returns both chunks).

- [ ] **Step 3: Implement** in `hybrid.ts`: after fusing, if `opts?.mode === "relevant"`: `try` rerank with `{ onlyRelevant: true, limit: CANDIDATES }` and map **every** returned hit (no `TOP_K` slice); `catch` → return the fused ids that appear in the sparse result set, in fused order, mapped to `RankedChunk` with `score: 0`. Default path unchanged. Extract the row→`RankedChunk` mapping into a local helper used by both paths.

- [ ] **Step 4: Run to verify pass**

Run: `./scripts/test.sh packages/retrieval`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/retrieval
git commit -m "feat(retrieval): relevant mode with full-text fallback"
```

---

### Task 3: Library queries — keyset pages with tag filter, and docs by id

**Files:**
- Modify: `packages/db/src/queries.ts`
- Create test: `packages/db/src/queries.library.test.ts`

**Interfaces:**
- Produces (from `@gr/db/queries`):
  - `export interface LibraryDocRow { id: string; title: string | null; sourceUrl: string | null; kind: string; captureMode: string; status: string; capturedAt: Date; tags: string[] }`
  - `export async function listLibraryPage(db: Db, kbId: string, opts?: { tags?: string[]; cursor?: string | null; limit?: number }): Promise<{ documents: LibraryDocRow[]; nextCursor: string | null }>`
  - `export async function getLibraryDocsByIds(db: Db, kbId: string, ids: string[]): Promise<LibraryDocRow[]>` (kb-scoped; order unspecified)
  - `export class InvalidCursorError extends Error {}` (thrown by `listLibraryPage` for a malformed cursor)
  - `listDocuments` keeps its signature and behavior (refactor its tag-attach code into a shared helper).

- [ ] **Step 1: Write failing tests** in `queries.library.test.ts` (own user/kb, e.g. `u_lib`):
  - `pages newest first with no duplicates or gaps`: insert 7 docs; walk pages with `limit: 3` → 3, 3, 1 docs, last `nextCursor === null`; concatenated ids equal the 7 ids in insert-reverse order.
  - `cursor survives same-millisecond timestamps` (Review Focus 2): insert 6 docs inside **one transaction** so `created_at` (= `now()`) is identical for all; walk with `limit: 2` → all 6 exactly once, ordered by `id` desc.
  - `a document inserted between page loads is not duplicated`: load page 1 (`limit: 2`), insert a new doc, load page 2 → page 2 contains none of page 1's ids.
  - `tags filter is AND`: docs tagged `[a,b]`, `[a]`, `[b]` → `tags: ["a","b"]` returns only the first; `tags: ["a"]` returns two.
  - `scoped to the kb`: another kb's doc never appears.
  - `limit is capped at 100 and defaults to 30`: with 31 docs, no limit → 30 + cursor; `limit: 1000` → at most 100.
  - `malformed cursor throws InvalidCursorError`.
  - `getLibraryDocsByIds returns card fields with tags, kb-scoped`: asks for an own id + another kb's id → only the own doc, with `tags`, `kind`, `status`, `captureMode`.

- [ ] **Step 2: Run to verify failure**

Run: `./scripts/test.sh packages/db/src/queries.library.test.ts`
Expected: FAIL (functions not exported).

- [ ] **Step 3: Implement**
  - Cursor = base64url of `${createdAtText}|${id}` where `createdAtText` is selected from Postgres as text with full µs precision (e.g. `to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`), **never** from a JS `Date`. Compare with `(created_at, id) < (${ts}::timestamptz, ${id})`.
  - Fetch `limit + 1` rows to decide `nextCursor`.
  - Tag AND filter: `d.id IN (SELECT dt.document_id FROM document_tags dt JOIN tags t ON t.id = dt.tag_id WHERE t.kb_id = ${kbId} AND t.slug = ANY(${tags}) GROUP BY dt.document_id HAVING count(DISTINCT t.slug) = ${tags.length})`.
  - Clamp `limit` to `[1, 100]`, default 30.

- [ ] **Step 4: Run to verify pass**

Run: `./scripts/test.sh packages/db`
Expected: PASS, including existing `listDocuments` tests.

- [ ] **Step 5: Commit**

```bash
git add packages/db
git commit -m "feat(db): keyset-paginated library query with tag filter; docs by id"
```

---

### Task 4: `POST /api/search` returns ranked documents with card fields and passages

**Files:**
- Create: `apps/web/lib/library-types.ts`
- Modify: `apps/web/app/api/search/route.ts`
- Test: `apps/web/test/search-route.test.ts`

**Interfaces:**
- Consumes: `retrieve(kbId, query, { mode: "relevant" })` (Task 2), `getLibraryDocsByIds` (Task 3)
- Produces (`apps/web/lib/library-types.ts`):
  - `export type LibraryDoc = LibraryDocRow` (re-export, `capturedAt: Date` on the client after revival)
  - `export interface SearchPassage { chunkId: string; content: string }`
  - `export interface SearchDoc extends LibraryDoc { passages: SearchPassage[] }`
  - `export function reviveDoc<T extends { capturedAt: string | Date }>(d: T): T & { capturedAt: Date }` (JSON → `Date`)
  - Response body: `{ documents: SearchDoc[] }` (dates serialized as ISO strings)

- [ ] **Step 1: Rewrite the route tests** (keep the 401/403 tests). Seed two real documents in the user's kb (one tagged) so `getLibraryDocsByIds` finds them; use a fake `Retriever` that records `opts`:
  - `groups passages by document, best match first`: fake returns chunks for docs `[B, A, B]` → `documents.map(d => d.id) == [B, A]`, `B.passages.map(p => p.chunkId)` in returned order.
  - `includes card fields`: returned doc has `title`, `kind`, `status`, `captureMode`, `tags`, ISO `capturedAt`.
  - `asks the retriever for relevant mode`: recorded opts `== { mode: "relevant" }`.
  - `drops documents that no longer exist`: a chunk whose `documentId` isn't in the db → omitted.
  - `returns documents: [] when nothing matches`.

- [ ] **Step 2: Run to verify failure**

Run: `./scripts/test.sh apps/web/test/search-route.test.ts`
Expected: FAIL (old `results` shape).

- [ ] **Step 3: Implement** the grouping (first appearance order = best match), join with `getLibraryDocsByIds`, respond `{ documents }`. Auth/membership code unchanged.

- [ ] **Step 4: Run to verify pass**

Run: `./scripts/test.sh apps/web/test/search-route.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/library-types.ts apps/web/app/api/search/route.ts apps/web/test/search-route.test.ts
git commit -m "feat(api): search returns ranked documents with card fields and passages"
```

---

### Task 5: `GET /api/documents` — paginated, tag-filtered browse

**Files:**
- Create: `apps/web/app/api/documents/route.ts`
- Test: Create `apps/web/test/documents-list-route.test.ts`

**Interfaces:**
- Consumes: `listLibraryPage`, `InvalidCursorError` (Task 3)
- Produces: `GET /api/documents?tags=a,b&cursor=…&limit=N` → `200 { documents: LibraryDoc[]; nextCursor: string | null }`; `401` unauthenticated; `400 { error }` for a malformed cursor or non-numeric limit.

- [ ] **Step 1: Write failing tests** (API-token auth like the other route tests; seed docs in the user's personal kb and one in another user's kb):
  - `returns the first page newest first with nextCursor`, `follows nextCursor to the next page`
  - `tags param filters with AND` (`?tags=a,b`), and tolerates spaces/empties (`?tags= a, ,b`)
  - `never returns another user's documents`
  - `401 without auth`, `400 for a malformed cursor`, `400 for limit=abc`

- [ ] **Step 2: Run to verify failure**

Run: `./scripts/test.sh apps/web/test/documents-list-route.test.ts`
Expected: FAIL (route missing).

- [ ] **Step 3: Implement** with `resolveAuth` → `getOrCreatePersonalKb(db, principal.userId)` → `listLibraryPage`. Parse tags by splitting on `,`, trimming, dropping empties, de-duplicating.

- [ ] **Step 4: Run to verify pass**

Run: `./scripts/test.sh apps/web/test/documents-list-route.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/api/documents/route.ts apps/web/test/documents-list-route.test.ts
git commit -m "feat(api): paginated, tag-filtered document list for the Library"
```

---

### Task 6: Passage cards and citation buttons on the item card

**Files:**
- Create: `apps/web/components/snippet-markdown.tsx` (extracted from `CitationMarkdown` in `components/citation.tsx`; `citation.tsx` imports it)
- Create: `apps/web/components/passage-card.tsx`
- Modify: `apps/web/components/library-list.tsx` (`DocCards`)
- Test: Create `apps/web/components/passage-card.test.tsx`; extend `apps/web/components/library-list.test.tsx`

**Interfaces:**
- Consumes: `SearchPassage` (Task 4)
- Produces:
  - `export function SnippetMarkdown({ children }: { children: string })`: Markdown → elements with the existing citation styling; images not rendered (`disallowedElements={["img"]}`); links rendered through `safeHref`, `target="_blank" rel="noopener noreferrer"`; raw HTML not rendered (react-markdown default; do not add `rehype-raw`).
  - `export function PassageCard({ n, content, open }: { n: number; content: string; open: boolean })`: label `Citation {n}`, slide animation via base-ui `Collapsible` (`h-[var(--collapsible-panel-height)]` with `data-[starting-style]`/`data-[ending-style]` at height 0 plus opacity, `motion-reduce:transition-none`).
  - `DocCards` gains optional prop `passages?: Map<string, SearchPassage[]>`. When a card has passages: citation buttons `[1]…[n]` in the title row (before Delete), each `aria-label="Show citation N"` and `aria-expanded`; per-card open state is a `Set<number>`; a passage card per citation renders **between the title row and the badges, always in citation-number order**; clicking toggles. New `passages` (a new search) resets every card's open state to closed.

- [ ] **Step 1: Write failing tests**
  - `passage-card.test.tsx`:
    - `renders Markdown as elements`: `"**bold** and _it_"` → a `<strong>` with `bold`; no literal `**` in text.
    - `does not render images or data URIs`: `"![x](data:image/png;base64,AAA)"` → no `img`.
    - `neutralizes javascript: links` (Review Focus 3): `"[x](javascript:alert(1))"` → no element with an `href` starting `javascript:`; raw `<script>` text is not rendered as an element.
    - `labels the card Citation N`.
  - `library-list.test.tsx` (DocCards):
    - `no citation buttons without passages`.
    - `one [N] button per passage, in order`, with `aria-label` `Show citation 1`/`2`.
    - `clicking toggles aria-expanded and shows/hides that passage`.
    - `two open passages render in citation order regardless of click order` (open 2 then 1 → DOM order 1, 2), both positioned before the status badge in DOM order.
    - `a new passages map closes all open passage cards`.
  - If jsdom lacks APIs base-ui's Collapsible uses (e.g. `Element.prototype.getAnimations`), stub them in the test file.

- [ ] **Step 2: Run to verify failure**

Run: `./scripts/test.sh apps/web/components/passage-card.test.tsx` then `pnpm --filter @gr/web exec vitest run components/passage-card.test.tsx components/library-list.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** `SnippetMarkdown`, `PassageCard`, and the `DocCards` changes as specified in Interfaces. Point `citation.tsx` at `SnippetMarkdown` (behavior unchanged for chat).

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @gr/web exec vitest run`
Expected: PASS, including existing `citation.test.tsx`.

- [ ] **Step 5: Commit**

```bash
git add apps/web/components
git commit -m "feat(web): numbered citations with sliding Markdown passage cards"
```

---

### Task 7: Animated in-place delete in `DocCards`

**Files:**
- Modify: `apps/web/components/library-list.tsx` (`DocCards`)
- Test: `apps/web/components/library-list.test.tsx`

**Interfaces:**
- Produces: `DocCards` gains `removing?: Set<string>` and `onRemoved?: (id: string) => void`. A card whose id is in `removing` gets `data-removing`, becomes non-interactive (`pointer-events-none`, `aria-hidden`), fades out, then collapses its height and gap (wrap each card in a `grid` with `grid-rows-[1fr]` → `grid-rows-[0fr]` + opacity transition, ~250 ms total). `onRemoved(id)` fires on that card's collapse `transitionend` (filter on the wrapper's own event and the `grid-template-rows` property). Under `prefers-reduced-motion: reduce` (checked with `window.matchMedia`), `onRemoved(id)` fires immediately.

- [ ] **Step 1: Write failing tests**
  - `marks a removing card and calls onRemoved after its transition ends`: render with `removing={new Set(["d1"])}`; card has `data-removing`; `fireEvent.transitionEnd(wrapper, { propertyName: "grid-template-rows" })` → `onRemoved("d1")`.
  - `ignores transitionend from children or other properties` (e.g. `opacity`) → not called.
  - `calls onRemoved immediately under reduced motion` (stub `matchMedia` to match `(prefers-reduced-motion: reduce)`).

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @gr/web exec vitest run components/library-list.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** per Interfaces.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @gr/web exec vitest run components/library-list.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/components/library-list.tsx apps/web/components/library-list.test.tsx
git commit -m "feat(web): fade-and-collapse animation for deleted cards"
```

---

### Task 8: `LibraryList` browse mode — infinite scroll, server tag filter, in-place delete

**Files:**
- Modify: `apps/web/components/library-list.tsx` (`LibraryList`), `apps/web/app/(app)/page.tsx`
- Create: `apps/web/lib/use-library-pages.ts` (browse-list hook)
- Test: `apps/web/components/library-list.test.tsx` (rewrite the `LibraryList` blocks)

**Interfaces:**
- Consumes: `GET /api/documents` (Task 5), `listLibraryPage` (Task 3), `DocCards` `removing`/`onRemoved` (Task 7), `reviveDoc` (Task 4)
- Produces:
  - `LibraryList({ kbId, initialPage }: { kbId: string; initialPage: { documents: LibraryDoc[]; nextCursor: string | null } })`
  - `useLibraryPages(initialPage, tags: string[], enabled: boolean): { docs: LibraryDoc[]; loading: boolean; error: boolean; hasMore: boolean; loadMore(): void; retry(): void; reload(): void; removeLocal(id: string): void }`. Changing `tags` (or calling `reload`) discards pages and in-flight responses (ignore stale ones via a request counter) and fetches page 1 with `?tags=`. `loadMore` never overlaps an in-flight request. When `tags` is empty and `initialPage` changes (after `router.refresh()` from the Add modal), reset to `initialPage`.
  - `page.tsx` renders `<LibraryList kbId={kbId} initialPage={await listLibraryPage(db, kbId)} />` (no tags).

- [ ] **Step 1: Write failing tests** (mock `fetch`; stub `IntersectionObserver` with a class that records the callback so tests can trigger intersection):
  - `renders the initial page; shows the empty-library state only when the library is empty and no tags are selected`.
  - `loads the next page when the sentinel intersects`: `fetch` called with `/api/documents?cursor=…`; appended cards render; no sentinel once `nextCursor` is null.
  - `does not fire overlapping page loads` (two intersections while pending → one fetch).
  - `selecting a tag reloads page 1 from the server with ?tags=` and shows only returned cards; `removing the tag reloads without tags`.
  - `ignores a stale response after tags change` (first response resolves after the second).
  - `shows "Couldn't load more" with Retry on a failed page load`; Retry refetches.
  - `delete: calls DELETE, then animates and removes the card without router.refresh`: after DELETE resolves ok, card gets `data-removing`; firing its `transitionend` removes it; `refresh` mock not called. On a non-ok DELETE the card stays and `toast.error` is called.
  - Keep the existing tag-pill/Clear/aria-pressed expectations, adapted to server filtering.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @gr/web exec vitest run components/library-list.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** the hook and `LibraryList` browse mode; sentinel `<div>` after the cards observed by `IntersectionObserver` (root margin is the builder's call). Delete flow: busy → `DELETE` → on ok add id to `removing` → on `onRemoved` call `removeLocal(id)`.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @gr/web exec vitest run` and `pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/components/library-list.tsx apps/web/components/library-list.test.tsx apps/web/lib/use-library-pages.ts "apps/web/app/(app)/page.tsx"
git commit -m "feat(web): infinite-scroll Library with server tag filtering and in-place delete"
```

---

### Task 9: `LibraryList` search mode — search box, tag filter over results, citations

**Files:**
- Create: `apps/web/lib/library-filter.ts`, test `apps/web/lib/library-filter.test.ts`
- Modify: `apps/web/components/library-list.tsx`
- Test: `apps/web/components/library-list.test.tsx`

**Interfaces:**
- Consumes: `POST /api/search` → `{ documents: SearchDoc[] }` (Task 4), `DocCards` `passages` (Task 6), `useLibraryPages` (Task 8)
- Produces: `export function filterSearchResults(docs: SearchDoc[], tags: string[]): SearchDoc[]` (keeps docs carrying every tag; preserves input order; pure).

- [ ] **Step 1: Write failing tests**
  - `library-filter.test.ts`:
    - `no tags → same docs, same order`; `AND across tags`; `preserves search order after filtering`.
    - `order independence`: for a fixed final state `(results R, tags {a,b})`, computing via `filterSearchResults(R, ["a","b"])`, `filterSearchResults(R, ["b","a"])`, and `filterSearchResults(filterSearchResults(R, ["a"]), ["b"])` all give identical output.
  - `library-list.test.tsx` (mock `fetch` per URL):
    - `submitting a query POSTs { kbId, query } (trimmed) and shows only result cards, best match first`, including a result doc not present in the browse list.
    - `whitespace-only query does nothing`.
    - `result cards show citation buttons; browse cards don't`.
    - `selecting a tag during a search filters results in the browser (no /api/documents call)`.
    - `tag first, then search` yields the same cards as `search first, then tag`.
    - `Clear search (aria-label "Clear search") returns to browse mode and reloads page 1 with current tags`.
    - `No matches for “xyzzy”.` when results are empty; `No documents match your search and selected tags.` when tags filter everything out.
    - `the Search button shows a busy state while a search is pending; current cards remain`.
    - Review Focus 1: `a slower earlier search resolving last does not replace the newer result`.
    - Review Focus 4: `deleting a card during a search removes it from the results and from the browse list` (clear search afterwards → card still gone).
    - Review Focus 5: `a failed search shows toast.error and keeps previous cards, tags and search state`.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @gr/web exec vitest run lib/library-filter.test.ts components/library-list.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement**
  - Search box (form) at the top of `LibraryList`, above the tag pills, with copy from Global Constraints. Ignore stale search responses with a request counter.
  - State: `search: { query: string; docs: SearchDoc[] } | null`. While `search` is set: `visible = filterSearchResults(search.docs, selectedTags)`, `passages = new Map(search.docs.map(d => [d.id, d.passages]))`, browse hook disabled and no sentinel. Clearing: `search = null`, browse `reload()`.
  - Delete during search: also remove the id from `search.docs`.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @gr/web exec vitest run` and `pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/library-filter.ts apps/web/lib/library-filter.test.ts apps/web/components/library-list.tsx apps/web/components/library-list.test.tsx
git commit -m "feat(web): Library search with tag filtering and citations"
```

---

### Task 10: Remove the Search page and nav links

**Files:**
- Delete: `apps/web/app/(app)/search/page.tsx`, `apps/web/components/search.tsx`, `apps/web/components/search.test.tsx`
- Modify: `apps/web/app/(app)/layout.tsx`, `apps/web/components/mobile-nav.tsx`, `apps/web/components/mobile-nav.test.tsx`, `apps/web/components/nav-link.test.tsx`
- Modify: `README.md` (Features: the Search page bullet/screenshot caption becomes "Library search")

- [ ] **Step 1: Update tests first**: `mobile-nav.test.tsx` asserts `queryByText("Search")` is null and Library/Ask/Settings exist; `nav-link.test.tsx` uses `/settings`/`Settings` instead of `/search`/`Search`.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @gr/web exec vitest run components/mobile-nav.test.tsx`
Expected: FAIL (Search link still present).

- [ ] **Step 3: Delete the files and links**; update the README's feature list and the keyword-search screenshot caption to describe Library search (screenshot refresh is the user's).

- [ ] **Step 4: Full verification**

Run: `./scripts/test.sh && pnpm typecheck && git grep -n '"/search"' -- apps`
Expected: all tests PASS, typecheck clean, grep finds nothing.

- [ ] **Step 5: Commit**

```bash
git add -A apps/web README.md
git commit -m "feat(web): remove the standalone Search page"
```
