# Library filters by status and type

- **Date:** 2026-12-10
- **Status:** Approved (2026-12-10)

## Intent

Let the user narrow the Library by **status** and **type**, with a count beside each value, so they
can find items such as failed captures or only saved links. Filtering while browsing happens on
the server, so infinite scroll loads only matching items.

## Behavior

- A **Filter** button sits below the search box. It opens a panel under the button with two groups
  of checkboxes, **Status** and **Type**, each value showing its count, and **Cancel** and **Apply**.
- **Cancel** (also Escape or clicking outside) closes the panel and changes nothing. Reopening it
  shows what is currently applied.
- **Apply** applies the checked values. With no change it just closes the panel.
- Each applied value shows as a pill next to the Filter button, with an "x" that removes it at once.
- Within a group the values are **OR** (Ready or Failed). Across groups, and with tags, they are
  **AND**.
- **Browsing:** every filter change reloads the card list from the first page with the filtered
  results from the server. "Reload" means the list, not the whole browser page.
- **During a search (user decision):** filters narrow the search results instantly in the browser,
  with no new search. Clearing the search returns to the server-filtered list.
- **Counts** are for the whole library, not affected by the current filters, tags or search. Only
  values the library actually has are listed (an applied value stays listed even at zero). They
  update after a delete or an add.
- **Type** is the card's source badge: Text, URL (fetched or captured pages) or File (uploads).
- **Status** values are those on the cards: Ready, Failed, and Pending/Processing/Queued when present.
- When filters leave nothing: "No documents match your filters."

## Approach

| Approach | Verdict |
|---|---|
| Extend `GET /api/documents` with `status` and `type` parameters, and return counts with the first page | **Chosen.** Reuses the cursor paging, tag filtering and stale-response handling already there. |
| Filter in the browser over loaded pages | Rejected: misses items not yet loaded. |
| A separate counts endpoint | Rejected: a second request that can disagree with the list. |

- `GET /api/documents?status=ready,failed&type=url,text&tags=…&cursor=…`. Unknown values return 400.
- The first page (no cursor) also returns `facets: { status: {ready: 25, …}, type: {url: 12, …} }`.
- The server-rendered first page includes the same counts.

## Non-goals

Filters are not saved across page refreshes or put in the URL, and chat is unaffected.

## Testing

Query and route tests for OR/AND combinations, paging under filters, counts, and bad values;
component tests for Cancel, Apply, pill removal, filtering search results, count updates after
delete, and the empty state.
