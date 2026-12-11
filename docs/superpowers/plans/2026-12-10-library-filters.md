# Library Filters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Filter the Library by status and type, with counts per value, applied from a panel and shown as removable pills.

**Architecture:** `GET /api/documents` gains `status` and `type` parameters and returns whole-library counts with the first page; the existing browse hook reloads on filter change. During a search the same filters narrow the results in the browser.

**Tech Stack:** Next.js 15, React 19, Drizzle/Postgres, `@base-ui/react` Popover (via `components/ui/popover.tsx`), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-10-library-filters-design.md`

## Global Constraints

- Statuses: `ready`, `failed`, `pending`, `processing`, `queued`. Types: `text` (capture mode `selection`), `url` (`url_fetch`, `full_dom`), `file` (`upload`).
- Labels: `Ready`, `Failed`, `Pending`, `Processing`, `Queued`, `Text`, `URL`, `File`. Option text `Ready (25)`. Buttons `Filter`, `Cancel`, `Apply`. Group headings `Status`, `Type`. Pill remove aria-label `Remove <label> filter`.
- OR within a group; AND across groups and with tags.
- Counts cover the whole library (ignore filters, tags, search). List only values with a count, plus applied values (even at 0).
- Empty state when any filter is applied and nothing matches: `No documents match your filters.` Other empty-state copy is unchanged.
- No new dependencies. Client code imports only types from `@gr/db`.
- Tests: `./scripts/test.sh`; component tests `pnpm --filter @gr/web exec vitest run <file>`; typecheck `pnpm typecheck`.

## Review Focus

1. Deleting the last item of an applied value → the value stays listed at `(0)` and its pill still removes (Task 4).
2. Filters change while a next-page load is in flight → the old response is ignored (Task 4).
3. Filters changed during a search, then search cleared → the reloaded list uses the new filters (Task 4).
4. Panel reopened after Cancel → shows the applied values, not the abandoned checks (Task 3).
5. Pages captured as `full_dom` count and filter as URL (Task 1).

---

### Task 1: Filter vocabulary, filtered pages and counts

**Files:** Modify `packages/core/src/index.ts`, `packages/db/src/queries.ts`; Test `packages/db/src/queries.library.test.ts`

**Interfaces — Produces:**
- `@gr/core`: `STATUS_VALUES` (the five statuses, in the order above), `TYPE_CAPTURE_MODES = { text: ["selection"], url: ["url_fetch","full_dom"], file: ["upload"] }`, types `DocStatus`, `SourceType`, `interface LibraryFilters { status: DocStatus[]; type: SourceType[] }`, `interface LibraryFacets { status: Partial<Record<DocStatus, number>>; type: Partial<Record<SourceType, number>> }`, `sourceTypeOf(captureMode: string): SourceType | null`.
- `listLibraryPage(db, kbId, opts?: { tags?; cursor?; limit?; status?: DocStatus[]; type?: SourceType[] })` (return shape unchanged).
- `getLibraryFacets(db: Db, kbId: string): Promise<LibraryFacets>`.

- [ ] **Step 1: Failing tests** (fresh kb per test, as the file already does; set status with a direct `update`):
  - `status filter is OR within the group`: docs ready/failed/pending; `status: ["ready","failed"]` → the first two.
  - `type filter maps capture modes, full_dom counting as URL`: docs `selection`, `url_fetch`, `full_dom`, `upload`; `type: ["url"]` → the two URL docs.
  - `status, type and tags combine with AND`.
  - `paging under a filter has no gaps or repeats`: 5 matching + 3 not, `limit: 2` → exactly the 5.
  - `facets count the whole kb and only that kb`: expect `{ status: { ready: 3, failed: 1 }, type: { text: 1, url: 2, file: 1 } }`, no zero keys, other kb's docs excluded.
- [ ] **Step 2:** Run `./scripts/test.sh packages/db/src/queries.library.test.ts` → FAIL.
- [ ] **Step 3: Implement.** `inArray` conditions added to the existing `conds` (empty array = no filter). Facets: one `count(*)` grouped by `(status, capture_mode)`, folded with `sourceTypeOf`.
- [ ] **Step 4:** Run `./scripts/test.sh packages/db` → PASS.
- [ ] **Step 5:** Commit `feat(db): status and type filters with library counts`.

### Task 2: API parameters and server-rendered counts

**Files:** Modify `apps/web/app/api/documents/route.ts`, `apps/web/app/(app)/page.tsx`, `apps/web/lib/use-library-pages.ts` (type only); Test `apps/web/test/documents-list-route.test.ts`

**Interfaces — Produces:** `GET /api/documents?status=a,b&type=c,d` → `{ documents, nextCursor, facets? }`; `facets` present only without `cursor`. `LibraryPage` (in `use-library-pages.ts`) gains `facets?: LibraryFacets`. `page.tsx` passes `{ ...await listLibraryPage(db, kbId), facets: await getLibraryFacets(db, kbId) }`.

- [ ] **Step 1: Failing tests:** `filters by status and type`; `first page includes facets, later pages do not`; `facets ignore the active filters`; `400 for an unknown status or type` (`?status=bogus`, `?type=pdf`) with body `{ error: "invalid filter" }`; blanks tolerated (`?status=ready,,`).
- [ ] **Step 2:** Run `./scripts/test.sh apps/web/test/documents-list-route.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Parse both like `tags` (split, trim, drop blanks, dedupe) and validate against `STATUS_VALUES` / `Object.keys(TYPE_CAPTURE_MODES)`.
- [ ] **Step 4:** Re-run → PASS; `pnpm typecheck` clean.
- [ ] **Step 5:** Commit `feat(api): status and type filters and counts on the document list`.

### Task 3: Filter menu, pills and search-result filtering

**Files:** Create `apps/web/components/library-filter-menu.tsx` and `.test.tsx`; Modify `apps/web/lib/library-filter.ts`, `apps/web/lib/library-filter.test.ts`

**Interfaces — Produces:**
- `LibraryFilterMenu({ filters, facets, onChange }: { filters: LibraryFilters; facets: LibraryFacets; onChange: (next: LibraryFilters) => void })`: renders the Filter button, its popover panel, and the pills in one wrapping row. `onChange` values are ordered as in the constants.
- `filterSearchResults(docs: SearchDoc[], tags: string[], filters?: LibraryFilters): SearchDoc[]`.

- [ ] **Step 1: Failing tests**
  - Menu: `lists only values with counts, with the counts`; `Apply sends the checked values once`; `Cancel leaves filters alone and the panel closes`; `reopening after Cancel shows only applied values checked`; `Apply with no change does not call onChange`; `Escape behaves like Cancel`; `each applied value is a pill whose x calls onChange without it`; `an applied value with zero count is still listed`.
  - Filter: `status OR, type OR, AND across and with tags`, order preserved; `full_dom is URL`.
- [ ] **Step 2:** Run both test files → FAIL.
- [ ] **Step 3: Implement.** Controlled `Popover`; a draft copy of `filters` is taken each time it opens; native checkboxes with labels; pill styling matches the existing tag pills.
- [ ] **Step 4:** Re-run → PASS.
- [ ] **Step 5:** Commit `feat(web): filter panel and pills`.

### Task 4: Wire filters into the Library

**Files:** Modify `apps/web/lib/use-library-pages.ts`, `apps/web/components/library-list.tsx`, `apps/web/components/library-list.test.tsx`, `README.md`

**Interfaces — Consumes:** Tasks 1–3. **Produces:** `useLibraryPages(initialPage, tags, filters, enabled)` also returns `facets: LibraryFacets` and `forget(doc: LibraryDoc): void` (decrement that doc's two counts).

- [ ] **Step 1: Failing tests** (mock `fetch` per URL as the file does):
  - `the Filter button sits below the search box`.
  - `Apply reloads page 1 with status and type params` and `infinite scroll keeps those params with the cursor`.
  - `removing a pill reloads without that value`.
  - `a stale page that arrives after a filter change is ignored`.
  - `during a search, filters narrow the results with no request`.
  - `clearing the search reloads with filters chosen during it`.
  - `counts come from the server page and drop after a delete`; `deleting the last failed item keeps "Failed (0)" and its pill`.
  - `a refreshed server page (after Add) updates the counts and keeps the filters`.
  - `shows "No documents match your filters." and keeps the search box and Filter button`; the empty-library message only with no tags and no filters.
- [ ] **Step 2:** Run `pnpm --filter @gr/web exec vitest run components/library-list.test.tsx` → FAIL.
- [ ] **Step 3: Implement.** The hook's reload key covers tags and filters; facets are adopted from any page-1 response and from a new `initialPage` (even while disabled). Render `LibraryFilterMenu` directly under `LibrarySearchForm`, above the tag pills. README: extend the "Search and tag filtering" bullets with one line on status and type filters.
- [ ] **Step 4:** Run `./scripts/test.sh` and `pnpm typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(web): filter the Library by status and type`.
