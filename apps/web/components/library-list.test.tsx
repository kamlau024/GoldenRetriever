import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor, act } from "@testing-library/react";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { toast } from "sonner";
import { LibraryList, DocCards } from "./library-list.js";
import type { LibraryDoc } from "@/lib/library-types";

const docs = [
  { id: "d1", title: "Kyoto guide", sourceUrl: "https://x.dev", kind: "web", captureMode: "url_fetch", status: "ready", capturedAt: new Date("2026-06-28T13:42:00Z"), tags: ["travel", "kyoto"] },
  { id: "d2", title: null, sourceUrl: null, kind: "text", captureMode: "selection", status: "failed", capturedAt: new Date("2026-06-27T09:00:00Z"), tags: [] },
  { id: "d3", title: "report.pdf", sourceUrl: null, kind: "pdf", captureMode: "upload", status: "ready", capturedAt: new Date("2026-06-26T09:00:00Z"), tags: [] },
];

describe("DocCards", () => {
  it("renders a card per doc and confirms delete via onDelete", async () => {
    const onDelete = vi.fn();
    render(<DocCards docs={docs} busy={null} onDelete={onDelete} />);
    expect(screen.getByText("Kyoto guide")).toBeTruthy();
    expect(screen.getAllByText("READY").length).toBe(2);
    expect(screen.getByText("URL")).toBeTruthy();
    expect(screen.getByText("travel")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[0]);
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledWith("d1");
  });
});

describe("DocCards passages", () => {
  const passages = () => new Map([["d1", [{ chunkId: "c1", content: "first passage" }, { chunkId: "c2", content: "second passage" }]]]);
  const noop = () => {};

  it("shows no citation buttons without passages", () => {
    render(<DocCards docs={docs} busy={null} onDelete={noop} />);
    expect(screen.queryByRole("button", { name: /Show citation/ })).toBeNull();
  });

  it("renders one [N] button per passage, in order", () => {
    render(<DocCards docs={docs} busy={null} onDelete={noop} passages={passages()} />);
    const btns = screen.getAllByRole("button", { name: /Show citation/ });
    expect(btns.map((b) => b.getAttribute("aria-label"))).toEqual(["Show citation 1", "Show citation 2"]);
    expect(btns.map((b) => b.textContent)).toEqual(["[1]", "[2]"]);
  });

  it("toggles aria-expanded and shows/hides that passage", async () => {
    render(<DocCards docs={docs} busy={null} onDelete={noop} passages={passages()} />);
    const b1 = screen.getByRole("button", { name: "Show citation 1" });
    expect(b1.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("first passage")).toBeNull();
    fireEvent.click(b1);
    expect(b1.getAttribute("aria-expanded")).toBe("true");
    expect(await screen.findByText("first passage")).toBeTruthy();
    fireEvent.click(b1);
    expect(b1.getAttribute("aria-expanded")).toBe("false");
    await waitFor(() => expect(screen.queryByText("first passage")).toBeNull());
  });

  it("renders open passages in citation order, before the status badge", async () => {
    render(<DocCards docs={docs} busy={null} onDelete={noop} passages={passages()} />);
    fireEvent.click(screen.getByRole("button", { name: "Show citation 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Show citation 1" }));
    const one = await screen.findByText("Citation 1");
    const two = await screen.findByText("Citation 2");
    const badge = screen.getAllByText("READY")[0];
    const before = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(one, two)).toBe(true);
    expect(before(two, badge)).toBe(true);
  });

  it("keeps open cards open when re-rendered with the same Map instance", async () => {
    const m = passages();
    const { rerender } = render(<DocCards docs={docs} busy={null} onDelete={noop} passages={m} />);
    fireEvent.click(screen.getByRole("button", { name: "Show citation 1" }));
    await screen.findByText("first passage");
    rerender(<DocCards docs={docs} busy={null} onDelete={noop} passages={m} />);
    expect(screen.getByRole("button", { name: "Show citation 1" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("first passage")).toBeTruthy();
  });

  it("first render with a new passages map has nothing open", async () => {
    const { rerender } = render(<DocCards docs={docs} busy={null} onDelete={noop} passages={passages()} />);
    fireEvent.click(screen.getByRole("button", { name: "Show citation 1" }));
    await screen.findByText("first passage");
    rerender(<DocCards docs={docs} busy={null} onDelete={noop} passages={new Map([["d1", [{ chunkId: "n1", content: "new passage" }]]])} />);
    // synchronous: no effect flush needed
    expect(screen.getByRole("button", { name: "Show citation 1" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("new passage")).toBeNull();
    expect(screen.queryByText("Citation 1")).toBeNull();
  });

  it("closes all open passages when a new passages map arrives", async () => {
    const { rerender } = render(<DocCards docs={docs} busy={null} onDelete={noop} passages={passages()} />);
    fireEvent.click(screen.getByRole("button", { name: "Show citation 1" }));
    await screen.findByText("first passage");
    rerender(<DocCards docs={docs} busy={null} onDelete={noop} passages={passages()} />);
    expect(screen.getByRole("button", { name: "Show citation 1" }).getAttribute("aria-expanded")).toBe("false");
    await waitFor(() => expect(screen.queryByText("first passage")).toBeNull());
  });
});

describe("DocCards removal", () => {
  const noop = () => {};
  const wrapperOf = (title: string) => screen.getByText(title).closest("[data-removing]") as HTMLElement;
  afterEach(() => vi.unstubAllGlobals());
  // jsdom has no TransitionEvent, so fireEvent.transitionEnd drops propertyName; build the event by hand.
  const transitionEnd = (el: Element, propertyName: string) =>
    fireEvent(el, Object.assign(new Event("transitionend", { bubbles: true }), { propertyName }));

  it("marks a removing card and calls onRemoved after its transition ends", () => {
    const onRemoved = vi.fn();
    render(<DocCards docs={docs} busy={null} onDelete={noop} removing={new Set(["d1"])} onRemoved={onRemoved} />);
    const wrapper = wrapperOf("Kyoto guide");
    expect(wrapper.getAttribute("aria-hidden")).toBe("true");
    expect(document.querySelectorAll("[data-removing]").length).toBe(1);
    expect(onRemoved).not.toHaveBeenCalled();
    transitionEnd(wrapper, "grid-template-rows");
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledWith("d1");
  });

  it("fades first, then collapses; the gap lives inside the clipped child; wrapper is inert", () => {
    render(<DocCards docs={docs} busy={null} onDelete={noop} removing={new Set(["d1"])} />);
    const wrapper = wrapperOf("Kyoto guide");
    // transition-property is [grid-template-rows, opacity]; lists map positionally.
    expect(wrapper.className).toContain("[transition-duration:100ms,150ms]");
    expect(wrapper.className).toContain("[transition-delay:150ms,0s]"); // rows wait 150ms (the opacity duration); opacity starts at 0
    expect(wrapper.hasAttribute("inert")).toBe(true);
    const clipped = wrapper.querySelector(".overflow-hidden") as HTMLElement;
    expect(clipped.className).not.toContain("pb-2");
    expect(clipped.querySelector(":scope > .pb-2")).not.toBeNull();
    expect(document.querySelectorAll("[data-removing]")[0].hasAttribute("inert")).toBe(true);
  });

  it("falls back to a timeout if transitionend never fires, and still fires once", () => {
    vi.useFakeTimers();
    try {
      const onRemoved = vi.fn();
      const { unmount } = render(<DocCards docs={docs} busy={null} onDelete={noop} removing={new Set(["d1"])} onRemoved={onRemoved} />);
      act(() => { vi.advanceTimersByTime(399); });
      expect(onRemoved).not.toHaveBeenCalled();
      act(() => { vi.advanceTimersByTime(2); });
      expect(onRemoved).toHaveBeenCalledTimes(1);
      unmount();

      const second = vi.fn();
      render(<DocCards docs={docs} busy={null} onDelete={noop} removing={new Set(["d1"])} onRemoved={second} />);
      transitionEnd(wrapperOf("Kyoto guide"), "grid-template-rows");
      act(() => { vi.advanceTimersByTime(1000); });
      expect(second).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it("ignores transitionend from children or other properties", () => {
    const onRemoved = vi.fn();
    render(<DocCards docs={docs} busy={null} onDelete={noop} removing={new Set(["d1"])} onRemoved={onRemoved} />);
    const wrapper = wrapperOf("Kyoto guide");
    transitionEnd(wrapper, "opacity");
    transitionEnd(screen.getByText("Kyoto guide"), "grid-template-rows");
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("calls onRemoved immediately under reduced motion, once", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(prefers-reduced-motion: reduce)" }));
    const onRemoved = vi.fn();
    const { rerender } = render(<DocCards docs={docs} busy={null} onDelete={noop} removing={new Set(["d1"])} onRemoved={onRemoved} />);
    expect(onRemoved).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalledWith("d1");
    rerender(<DocCards docs={docs} busy={null} onDelete={noop} removing={new Set(["d1"])} onRemoved={onRemoved} />);
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });
});

// ---- LibraryList (browse mode) ----

/** jsdom has no IntersectionObserver: record each instance so tests can trigger intersection. */
class FakeIO {
  static instances: FakeIO[] = [];
  disconnected = false;
  constructor(public cb: IntersectionObserverCallback) { FakeIO.instances.push(this); }
  observe() {}
  unobserve() {}
  disconnect() { this.disconnected = true; }
}
const intersect = () => act(() => {
  const io = FakeIO.instances.filter((i) => !i.disconnected).at(-1);
  if (!io) throw new Error("no live IntersectionObserver");
  io.cb([{ isIntersecting: true } as IntersectionObserverEntry], io as unknown as IntersectionObserver);
});

type Reply = { ok: boolean; body?: unknown };
type Route = Reply | Promise<Reply>;
/** fetch mock keyed by "METHOD url"; unknown requests fail the test loudly. */
function mockFetch(routes: Record<string, Route | (() => Route)>) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    const r = routes[key];
    if (!r) throw new Error(`unexpected fetch: ${key}`);
    const reply = await (typeof r === "function" ? r() : r);
    return { ok: reply.ok, status: reply.ok ? 200 : 500, json: async () => reply.body };
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}
function deferred() {
  let resolve!: (r: Reply) => void;
  const promise = new Promise<Reply>((res) => { resolve = res; });
  return { promise, resolve };
}
const fetchedUrls = (fn: ReturnType<typeof mockFetch>) => fn.mock.calls.map((c) => c[0]);
/** API JSON carries dates as ISO strings. */
const json = (ds: LibraryDoc[]) => ds.map((d) => ({ ...d, capturedAt: d.capturedAt.toISOString() }));
const page = <T,>(ds: T[], nextCursor: string | null = null) => ({ documents: ds, nextCursor });
const sentinel = () => document.querySelector("[data-library-sentinel]");

const tagged: LibraryDoc[] = [
  { id: "d1", title: "Kyoto guide", sourceUrl: null, kind: "web", captureMode: "url_fetch", status: "ready", capturedAt: new Date("2026-06-28T00:00:00Z"), tags: ["travel", "kyoto"] },
  { id: "d4", title: "Osaka food", sourceUrl: null, kind: "web", captureMode: "url_fetch", status: "ready", capturedAt: new Date("2026-06-27T00:00:00Z"), tags: ["travel"] },
  { id: "d2", title: "Untagged note", sourceUrl: null, kind: "text", captureMode: "selection", status: "ready", capturedAt: new Date("2026-06-26T00:00:00Z"), tags: [] },
];
const more: LibraryDoc[] = [
  { id: "d9", title: "Page two doc", sourceUrl: null, kind: "web", captureMode: "url_fetch", status: "ready", capturedAt: new Date("2026-06-01T00:00:00Z"), tags: [] },
];

describe("LibraryList", () => {
  beforeEach(() => { FakeIO.instances = []; vi.stubGlobal("IntersectionObserver", FakeIO); vi.clearAllMocks(); });
  afterEach(() => vi.unstubAllGlobals());

  it("renders the initial page; shows the empty-library state only when the library is empty and no tags are selected", async () => {
    const f = mockFetch({ "GET /api/documents?tags=kyoto": { ok: true, body: page([]) } });
    const { unmount } = render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    expect(screen.getByText("Kyoto guide")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText(/nothing saved yet/i)).toBeNull();
    // a tag filter that matches nothing is not the empty library
    fireEvent.click(screen.getByRole("button", { name: "kyoto" }));
    expect(await screen.findByText("No documents match the selected tags.")).toBeTruthy();
    expect(screen.queryByText(/nothing saved yet/i)).toBeNull();
    expect(fetchedUrls(f)).toEqual(["/api/documents?tags=kyoto"]);
    unmount();

    render(<LibraryList kbId="kb1" initialPage={page([])} />);
    expect(screen.getByText(/nothing saved yet/i)).toBeTruthy();
    expect(sentinel()).toBeNull();
  });

  it("loads the next page when the sentinel intersects", async () => {
    const f = mockFetch({ "GET /api/documents?cursor=c1": { ok: true, body: page(json(more), null) } });
    render(<LibraryList kbId="kb1" initialPage={page(tagged, "c1")} />);
    expect(sentinel()).not.toBeNull();
    expect(f).not.toHaveBeenCalled();
    intersect();
    expect(await screen.findByText("Page two doc")).toBeTruthy();
    expect(screen.getByText("Kyoto guide")).toBeTruthy(); // appended, not replaced
    expect(fetchedUrls(f)).toEqual(["/api/documents?cursor=c1"]);
    expect(sentinel()).toBeNull();
    expect(document.body.textContent).not.toMatch(/NaN|Invalid/); // capturedAt was revived to a Date
  });

  it("does not fire overlapping page loads", async () => {
    const d = deferred();
    const f = mockFetch({ "GET /api/documents?cursor=c1": () => d.promise });
    render(<LibraryList kbId="kb1" initialPage={page(tagged, "c1")} />);
    expect(screen.queryByRole("status")).toBeNull();
    intersect();
    intersect();
    expect(f).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toBe("Loading…");
    expect(screen.getByText("Kyoto guide")).toBeTruthy(); // loading row sits below the existing cards
    await act(async () => { d.resolve({ ok: true, body: page(json(more)) }); });
    expect(await screen.findByText("Page two doc")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("selecting a tag reloads page 1 from the server with ?tags=; removing the tag reloads without tags", async () => {
    const f = mockFetch({
      "GET /api/documents?tags=kyoto": { ok: true, body: page(json([tagged[0]])) },
      "GET /api/documents": { ok: true, body: page(json(tagged)) },
    });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    expect(screen.getByRole("button", { name: "kyoto" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "kyoto" }));
    expect(screen.getByRole("status").textContent).toBe("Loading…"); // in place of the list while page 1 loads
    expect(screen.queryByText("Osaka food")).toBeNull();
    expect(await screen.findByText("Kyoto guide")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText("Osaka food")).toBeNull();
    expect(screen.queryByText("Untagged note")).toBeNull();
    expect(screen.getByRole("button", { name: "Clear" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove kyoto" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "kyoto" }).getAttribute("aria-pressed")).toBe("true");
    expect(fetchedUrls(f)).toEqual(["/api/documents?tags=kyoto"]);

    fireEvent.click(screen.getByRole("button", { name: "Remove kyoto" }));
    expect(await screen.findByText("Untagged note")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    expect(fetchedUrls(f)).toEqual(["/api/documents?tags=kyoto", "/api/documents"]);
  });

  it("sends every selected tag (AND) and Clear reloads without tags", async () => {
    const f = mockFetch({
      "GET /api/documents?tags=travel": { ok: true, body: page(json(tagged.slice(0, 2))) },
      "GET /api/documents?tags=travel,kyoto": { ok: true, body: page(json([tagged[0]])) },
      "GET /api/documents": { ok: true, body: page(json(tagged)) },
    });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    fireEvent.click(screen.getAllByRole("button", { name: "travel" })[0]);
    expect(await screen.findByText("Osaka food")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "kyoto" }));
    await waitFor(() => expect(screen.queryByText("Osaka food")).toBeNull());
    expect(await screen.findByText("Kyoto guide")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(await screen.findByText("Untagged note")).toBeTruthy();
    expect(fetchedUrls(f)).toEqual(["/api/documents?tags=travel", "/api/documents?tags=travel,kyoto", "/api/documents"]);
  });

  it("ignores a stale response after tags change", async () => {
    const first = deferred();
    const second = deferred();
    mockFetch({ "GET /api/documents?tags=kyoto": () => first.promise, "GET /api/documents": () => second.promise });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    fireEvent.click(screen.getByRole("button", { name: "kyoto" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove kyoto" }));
    await act(async () => { second.resolve({ ok: true, body: page(json(tagged)) }); });
    expect(await screen.findByText("Untagged note")).toBeTruthy();
    const stale = [{ ...tagged[0], id: "dx", title: "Stale doc" }];
    await act(async () => { first.resolve({ ok: true, body: page(json(stale)) }); });
    expect(screen.queryByText("Stale doc")).toBeNull();
    expect(screen.getByText("Untagged note")).toBeTruthy();
  });

  it("shows \"Couldn't load more\" with Retry on a failed page load; Retry refetches", async () => {
    let calls = 0;
    const f = mockFetch({ "GET /api/documents?cursor=c1": () => (++calls === 1 ? { ok: false } : { ok: true, body: page(json(more)) }) });
    render(<LibraryList kbId="kb1" initialPage={page(tagged, "c1")} />);
    intersect();
    expect(await screen.findByText("Couldn't load more")).toBeTruthy();
    expect(sentinel()).toBeNull(); // no auto-retry loop while errored
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Page two doc")).toBeTruthy();
    expect(screen.queryByText("Couldn't load more")).toBeNull();
    expect(fetchedUrls(f)).toEqual(["/api/documents?cursor=c1", "/api/documents?cursor=c1"]);
  });

  it("resets to a new initialPage (after router.refresh) when no tags are selected", () => {
    const f = mockFetch({});
    const { rerender } = render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    const added = [{ ...tagged[0], id: "dn", title: "Just added" }, ...tagged];
    rerender(<LibraryList kbId="kb1" initialPage={page(added)} />);
    expect(screen.getByText("Just added")).toBeTruthy();
    expect(f).not.toHaveBeenCalled();
  });

  it("with a tag selected, a new initialPage (after Add) reloads page 1 with the current tags", async () => {
    let call = 0;
    const added = { ...tagged[0], id: "dn", title: "Just added kyoto" };
    const f = mockFetch({
      "GET /api/documents?tags=kyoto": () => ({ ok: true, body: page(json(++call === 1 ? [tagged[0]] : [added, tagged[0]])) }),
    });
    const { rerender } = render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    fireEvent.click(screen.getByRole("button", { name: "kyoto" }));
    expect(await screen.findByText("Kyoto guide")).toBeTruthy();
    rerender(<LibraryList kbId="kb1" initialPage={page([added, ...tagged])} />);
    expect(await screen.findByText("Just added kyoto")).toBeTruthy();
    expect(screen.queryByText("Osaka food")).toBeNull(); // unfiltered server page was not adopted
    expect(fetchedUrls(f)).toEqual(["/api/documents?tags=kyoto", "/api/documents?tags=kyoto"]);
  });

  describe("delete", () => {
    const transitionEnd = (el: Element) =>
      fireEvent(el, Object.assign(new Event("transitionend", { bubbles: true }), { propertyName: "grid-template-rows" }));
    const confirmDelete = async (i: number) => {
      fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[i]);
      fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    };

    it("calls DELETE, then animates and removes the card without router.refresh", async () => {
      const f = mockFetch({ "DELETE /api/documents/d1": { ok: true } });
      render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
      await confirmDelete(0);
      await waitFor(() => expect(screen.getByText("Kyoto guide").closest("[data-removing]")?.getAttribute("data-removing")).toBe(""));
      expect(f).toHaveBeenCalledWith("/api/documents/d1", { method: "DELETE" });
      transitionEnd(screen.getByText("Kyoto guide").closest("[data-removing]")!);
      expect(screen.queryByText("Kyoto guide")).toBeNull();
      expect(screen.getByText("Osaka food")).toBeTruthy();
      expect(refresh).not.toHaveBeenCalled();
    });

    it("keeps the card and shows an error toast on a failed DELETE", async () => {
      mockFetch({ "DELETE /api/documents/d1": { ok: false } });
      render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
      await confirmDelete(0);
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(screen.getByText("Kyoto guide")).toBeTruthy();
      expect(document.querySelectorAll("[data-removing='']").length).toBe(0);
      expect(refresh).not.toHaveBeenCalled();
    });
  });
});

// ---- LibraryList (search mode) ----

describe("LibraryList search", () => {
  beforeEach(() => { FakeIO.instances = []; vi.stubGlobal("IntersectionObserver", FakeIO); vi.clearAllMocks(); });
  afterEach(() => vi.unstubAllGlobals());

  const sdoc = (d: LibraryDoc, n = 1) => ({ ...d, capturedAt: d.capturedAt.toISOString(), passages: Array.from({ length: n }, (_, i) => ({ chunkId: `${d.id}-c${i}`, content: `${d.title} passage ${i + 1}` })) });
  const notLoaded: LibraryDoc = { id: "d7", title: "Old travel diary", sourceUrl: null, kind: "web", captureMode: "url_fetch", status: "ready", capturedAt: new Date("2025-01-01T00:00:00Z"), tags: ["travel"] };
  // best match first: d4, d7 (not in the browse list), d2, d1
  const results = { documents: [sdoc(tagged[1], 2), sdoc(notLoaded), sdoc(tagged[2]), sdoc(tagged[0])] };
  const cardTitles = () => [...document.querySelectorAll("span.min-w-0.font-medium")].map((el) => el.textContent);
  const box = () => screen.getByPlaceholderText("Search your library…") as HTMLInputElement;
  const search = (q: string) => {
    fireEvent.change(box(), { target: { value: q } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
  };
  const searchCalls = (f: ReturnType<typeof mockFetch>) => f.mock.calls.filter((c) => c[0] === "/api/search").map((c) => JSON.parse(String(c[1]?.body)));

  it("submitting a query POSTs { kbId, query } (trimmed) and shows only result cards, best match first", async () => {
    const f = mockFetch({ "POST /api/search": { ok: true, body: results } });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    search("  kyoto trip  ");
    await waitFor(() => expect(cardTitles()).toEqual(["Osaka food", "Old travel diary", "Untagged note", "Kyoto guide"]));
    expect(searchCalls(f)).toEqual([{ kbId: "kb1", query: "kyoto trip" }]);
    expect(f.mock.calls[0][1]?.method).toBe("POST");
    expect(sentinel()).toBeNull();
    expect(document.body.textContent).not.toMatch(/NaN|Invalid/); // capturedAt revived
  });

  it("submitting with Enter (form submit) also searches", async () => {
    const f = mockFetch({ "POST /api/search": { ok: true, body: results } });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    fireEvent.change(box(), { target: { value: "kyoto" } });
    fireEvent.submit(box().closest("form")!);
    expect(await screen.findByText("Old travel diary")).toBeTruthy();
    expect(searchCalls(f)).toEqual([{ kbId: "kb1", query: "kyoto" }]);
  });

  it("whitespace-only query does nothing", () => {
    const f = mockFetch({});
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    search("   ");
    fireEvent.submit(box().closest("form")!);
    expect(f).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Search" }).getAttribute("aria-busy")).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    expect(cardTitles()).toEqual(["Kyoto guide", "Osaka food", "Untagged note"]);
  });

  it("result cards show citation buttons; browse cards don't", async () => {
    mockFetch({ "POST /api/search": { ok: true, body: results } });
    render(<LibraryList kbId="kb1" initialPage={page(tagged, "c1")} />);
    expect(screen.queryByRole("button", { name: /Show citation/ })).toBeNull();
    search("kyoto");
    await screen.findByText("Old travel diary");
    // d4 has 2 passages, the others 1 each
    expect(screen.getAllByRole("button", { name: "Show citation 1" }).length).toBe(4);
    expect(screen.getAllByRole("button", { name: "Show citation 2" }).length).toBe(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Show citation 2" })[0]);
    expect(await screen.findByText("Osaka food passage 2")).toBeTruthy();
  });

  it("selecting a tag during a search filters results in the browser (no /api/documents call)", async () => {
    const f = mockFetch({ "POST /api/search": { ok: true, body: results } });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    search("kyoto");
    await screen.findByText("Old travel diary");
    fireEvent.click(screen.getAllByRole("button", { name: "travel" })[0]);
    expect(cardTitles()).toEqual(["Osaka food", "Old travel diary", "Kyoto guide"]);
    fireEvent.click(screen.getByRole("button", { name: "kyoto" }));
    expect(cardTitles()).toEqual(["Kyoto guide"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove kyoto" }));
    expect(cardTitles()).toEqual(["Osaka food", "Old travel diary", "Kyoto guide"]);
    expect(screen.queryByRole("status")).toBeNull();
    expect(fetchedUrls(f)).toEqual(["/api/search"]);
  });

  it("tag first, then search yields the same cards as search first, then tag", async () => {
    mockFetch({
      "POST /api/search": { ok: true, body: results },
      "GET /api/documents?tags=travel": { ok: true, body: page(json(tagged.slice(0, 2))) },
    });
    const a = render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    fireEvent.click(screen.getAllByRole("button", { name: "travel" })[0]);
    await waitFor(() => expect(screen.queryByText("Untagged note")).toBeNull());
    search("kyoto");
    await screen.findByText("Old travel diary");
    const tagFirst = cardTitles();
    a.unmount();

    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    search("kyoto");
    await screen.findByText("Old travel diary");
    fireEvent.click(screen.getAllByRole("button", { name: "travel" })[0]);
    expect(cardTitles()).toEqual(tagFirst);
    expect(tagFirst).toEqual(["Osaka food", "Old travel diary", "Kyoto guide"]);
  });

  it("Clear search (aria-label \"Clear search\") returns to browse mode and reloads page 1 with current tags", async () => {
    const f = mockFetch({
      "POST /api/search": { ok: true, body: results },
      "GET /api/documents?tags=travel": { ok: true, body: page(json(tagged.slice(0, 2)), "c2") },
    });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    search("kyoto");
    await screen.findByText("Old travel diary");
    fireEvent.click(screen.getAllByRole("button", { name: "travel" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    await waitFor(() => expect(cardTitles()).toEqual(["Kyoto guide", "Osaka food"]));
    expect(screen.queryByRole("button", { name: /Show citation/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    expect(box().value).toBe("");
    expect(sentinel()).not.toBeNull(); // infinite scroll is back
    expect(fetchedUrls(f)).toEqual(["/api/search", "/api/documents?tags=travel"]);
  });

  it("shows “No matches for …” when the search returns nothing", async () => {
    mockFetch({ "POST /api/search": { ok: true, body: { documents: [] } } });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    search("xyzzy");
    expect(await screen.findByText("No matches for “xyzzy”.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clear search" })).toBeTruthy();
    expect(cardTitles()).toEqual([]);
    expect(screen.queryByText(/nothing saved yet/i)).toBeNull();
  });

  it("shows “No documents match your search and selected tags.” when tags filter every result out", async () => {
    mockFetch({
      "GET /api/documents?tags=kyoto": { ok: true, body: page(json([tagged[0]])) },
      // results carry no "kyoto" tag
      "POST /api/search": { ok: true, body: { documents: [sdoc(tagged[1]), sdoc(tagged[2])] } },
    });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    fireEvent.click(screen.getByRole("button", { name: "kyoto" }));
    await waitFor(() => expect(cardTitles()).toEqual(["Kyoto guide"]));
    search("osaka");
    expect(await screen.findByText("No documents match your search and selected tags.")).toBeTruthy();
    expect(screen.queryByText("No documents match the selected tags.")).toBeNull();
    expect(screen.queryByText(/No matches for/)).toBeNull();
    expect(cardTitles()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Remove kyoto" }));
    expect(cardTitles()).toEqual(["Osaka food", "Untagged note"]);
  });

  it("the Search button shows a busy state while a search is pending; current cards remain", async () => {
    const d = deferred();
    mockFetch({ "POST /api/search": () => d.promise });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    const btn = screen.getByRole("button", { name: "Search" });
    expect(btn.getAttribute("aria-busy")).toBeNull();
    search("kyoto");
    expect(btn.getAttribute("aria-busy")).toBe("true");
    expect(cardTitles()).toEqual(["Kyoto guide", "Osaka food", "Untagged note"]);
    expect(screen.queryByRole("button", { name: /Show citation/ })).toBeNull();
    // tags stay clickable while pending
    expect((screen.getByRole("button", { name: "kyoto" }) as HTMLButtonElement).disabled).toBe(false);
    await act(async () => { d.resolve({ ok: true, body: results }); });
    expect(btn.getAttribute("aria-busy")).toBeNull();
    expect(cardTitles()).toEqual(["Osaka food", "Old travel diary", "Untagged note", "Kyoto guide"]);
  });

  it("a slower earlier search resolving last does not replace the newer result", async () => {
    const slow = deferred();
    const fast = deferred();
    let call = 0;
    mockFetch({ "POST /api/search": () => (++call === 1 ? slow.promise : fast.promise) });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    search("first");
    search("second");
    await act(async () => { fast.resolve({ ok: true, body: { documents: [sdoc(notLoaded)] } }); });
    expect(cardTitles()).toEqual(["Old travel diary"]);
    expect(screen.getByRole("button", { name: "Search" }).getAttribute("aria-busy")).toBeNull();
    await act(async () => { slow.resolve({ ok: true, body: { documents: [sdoc(tagged[0])] } }); });
    expect(cardTitles()).toEqual(["Old travel diary"]);
  });

  it("a search pending when Clear search is clicked is discarded", async () => {
    const d = deferred();
    mockFetch({
      "POST /api/search": { ok: true, body: results },
      "GET /api/documents": { ok: true, body: page(json(tagged)) },
    });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    search("kyoto");
    await screen.findByText("Old travel diary");
    mockFetch({ "POST /api/search": () => d.promise, "GET /api/documents": { ok: true, body: page(json(tagged)) } });
    search("newer");
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    await waitFor(() => expect(cardTitles()).toEqual(["Kyoto guide", "Osaka food", "Untagged note"]));
    await act(async () => { d.resolve({ ok: true, body: { documents: [sdoc(notLoaded)] } }); });
    expect(cardTitles()).toEqual(["Kyoto guide", "Osaka food", "Untagged note"]);
    expect(screen.getByRole("button", { name: "Search" }).getAttribute("aria-busy")).toBeNull();
  });

  it("deleting a card during a search removes it from the results and from the browse list", async () => {
    const f = mockFetch({
      "POST /api/search": { ok: true, body: results },
      "DELETE /api/documents/d4": { ok: true },
    });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    search("kyoto");
    await screen.findByText("Old travel diary");
    // open a citation on another card: deleting d4 must not close it
    fireEvent.click(screen.getAllByRole("button", { name: "Show citation 1" })[1]);
    expect(await screen.findByText("Old travel diary passage 1")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[0]);
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.getByText("Osaka food").closest("[data-removing]")?.getAttribute("data-removing")).toBe(""));
    fireEvent(screen.getByText("Osaka food").closest("[data-removing]")!, Object.assign(new Event("transitionend", { bubbles: true }), { propertyName: "grid-template-rows" }));
    expect(cardTitles()).toEqual(["Old travel diary", "Untagged note", "Kyoto guide"]);
    expect(screen.getAllByRole("button", { name: "Show citation 1" })[0].getAttribute("aria-expanded")).toBe("true");

    // clear search afterwards: page 1 reloads from the server (which no longer has d4) → still gone
    mockFetch({ "GET /api/documents": { ok: true, body: page(json(tagged.filter((d) => d.id !== "d4"))) } });
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    await waitFor(() => expect(cardTitles()).toEqual(["Kyoto guide", "Untagged note"]));
    expect(screen.queryByText("Osaka food")).toBeNull();
    expect(fetchedUrls(f)).toEqual(["/api/search", "/api/documents/d4"]);
  });

  it("shows “All matching documents were deleted.” after deleting every result", async () => {
    mockFetch({
      "POST /api/search": { ok: true, body: { documents: [sdoc(tagged[1])] } },
      "DELETE /api/documents/d4": { ok: true },
    });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    search("kyoto");
    await screen.findByText("Osaka food");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.getByText("Osaka food").closest("[data-removing]")?.getAttribute("data-removing")).toBe(""));
    fireEvent(screen.getByText("Osaka food").closest("[data-removing]")!, Object.assign(new Event("transitionend", { bubbles: true }), { propertyName: "grid-template-rows" }));
    expect(await screen.findByText("All matching documents were deleted.")).toBeTruthy();
    expect(screen.queryByText(/No matches for/)).toBeNull();
  });

  it("a search response that arrives after a delete does not bring the deleted card back", async () => {
    const pending = deferred();
    let call = 0;
    mockFetch({
      "POST /api/search": () => (++call === 1 ? { ok: true, body: results } : pending.promise),
      "DELETE /api/documents/d4": { ok: true },
    });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    search("kyoto");
    await screen.findByText("Old travel diary");
    search("kyoto again"); // issued before the delete reaches the server
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[0]);
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.getByText("Osaka food").closest("[data-removing]")?.getAttribute("data-removing")).toBe(""));
    fireEvent(screen.getByText("Osaka food").closest("[data-removing]")!, Object.assign(new Event("transitionend", { bubbles: true }), { propertyName: "grid-template-rows" }));
    await act(async () => { pending.resolve({ ok: true, body: results }); });
    expect(cardTitles()).toEqual(["Old travel diary", "Untagged note", "Kyoto guide"]);
  });

  it("a failed search shows toast.error and keeps previous cards, tags and search state", async () => {
    let call = 0;
    mockFetch({ "POST /api/search": () => (++call === 1 ? { ok: true, body: results } : { ok: false }) });
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    search("kyoto");
    await screen.findByText("Old travel diary");
    fireEvent.click(screen.getAllByRole("button", { name: "travel" })[0]);
    expect(cardTitles()).toEqual(["Osaka food", "Old travel diary", "Kyoto guide"]);
    search("broken");
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: "Search" }).getAttribute("aria-busy")).toBeNull();
    expect(cardTitles()).toEqual(["Osaka food", "Old travel diary", "Kyoto guide"]);
    expect(screen.getByRole("button", { name: "Remove travel" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clear search" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Show citation 1" }).length).toBe(3);
  });

  it("a network error during search shows toast.error and keeps browse cards", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    render(<LibraryList kbId="kb1" initialPage={page(tagged)} />);
    search("kyoto");
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(cardTitles()).toEqual(["Kyoto guide", "Osaka food", "Untagged note"]);
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
  });
});

// ---- LibraryList (status and type filters) ----

describe("LibraryList filters", () => {
  beforeEach(() => { FakeIO.instances = []; vi.stubGlobal("IntersectionObserver", FakeIO); vi.clearAllMocks(); });
  afterEach(() => vi.unstubAllGlobals());

  const failed: LibraryDoc = { id: "f1", title: "Broken link", sourceUrl: null, kind: "web", captureMode: "url_fetch", status: "failed", capturedAt: new Date("2026-06-25T00:00:00Z"), tags: [] };
  const all = [...tagged, failed];
  const facets = { status: { ready: 3, failed: 1 }, type: { url: 3, text: 1 } };
  const withFacets = (ds: unknown[], nextCursor: string | null = null, f = facets) => ({ documents: ds, nextCursor, facets: f });
  const openPanel = async () => {
    fireEvent.click(screen.getByRole("button", { name: /^filter$/i }));
    return screen.findByRole("dialog");
  };
  const applyFilters = async (...names: string[]) => {
    const panel = await openPanel();
    for (const name of names) fireEvent.click(within(panel).getByRole("checkbox", { name }));
    fireEvent.click(within(panel).getByRole("button", { name: "Apply" }));
  };
  const removeFilter = (label: string) => fireEvent.click(screen.getByRole("button", { name: `Remove ${label} filter` }));

  it("puts the Filter button below the search box", () => {
    mockFetch({});
    render(<LibraryList kbId="kb1" initialPage={withFacets(all)} />);
    const search = screen.getByPlaceholderText("Search your library…");
    const filter = screen.getByRole("button", { name: /^filter$/i });
    expect(search.compareDocumentPosition(filter) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("Apply reloads page 1 with status and type, and infinite scroll keeps them with the cursor", async () => {
    const f = mockFetch({
      "GET /api/documents?status=ready&type=url": { ok: true, body: withFacets(json([tagged[0]]), "c9") },
      "GET /api/documents?status=ready&type=url&cursor=c9": { ok: true, body: page(json([tagged[1]])) },
    });
    render(<LibraryList kbId="kb1" initialPage={withFacets(all)} />);
    await applyFilters("Ready (3)", "URL (3)");
    await waitFor(() => expect(screen.queryByText("Broken link")).toBeNull());
    expect(await screen.findByText("Kyoto guide")).toBeTruthy();
    await waitFor(() => expect(sentinel()).not.toBeNull());
    intersect();
    expect(await screen.findByText("Osaka food")).toBeTruthy();
    expect(fetchedUrls(f)).toEqual(["/api/documents?status=ready&type=url", "/api/documents?status=ready&type=url&cursor=c9"]);
  });

  it("removing a pill reloads without that value", async () => {
    const f = mockFetch({
      "GET /api/documents?status=failed": { ok: true, body: withFacets(json([failed])) },
      "GET /api/documents": { ok: true, body: withFacets(json(all)) },
    });
    render(<LibraryList kbId="kb1" initialPage={withFacets(all)} />);
    await applyFilters("Failed (1)");
    await waitFor(() => expect(screen.queryByText("Kyoto guide")).toBeNull());
    removeFilter("Failed");
    expect(await screen.findByText("Kyoto guide")).toBeTruthy();
    expect(fetchedUrls(f)).toEqual(["/api/documents?status=failed", "/api/documents"]);
  });

  it("ignores a next page that arrives after the filters changed", async () => {
    const old = deferred();
    mockFetch({
      "GET /api/documents?cursor=c1": () => old.promise,
      "GET /api/documents?status=failed": { ok: true, body: withFacets(json([failed])) },
    });
    render(<LibraryList kbId="kb1" initialPage={withFacets(tagged, "c1")} />);
    intersect();
    await applyFilters("Failed (1)");
    expect(await screen.findByText("Broken link")).toBeTruthy();
    await act(async () => { old.resolve({ ok: true, body: page(json(more)) }); });
    expect(screen.queryByText("Page two doc")).toBeNull();
  });

  it("during a search, narrows the results with no request, and reloads with the filters when cleared", async () => {
    const results = { documents: json(all).map((d) => ({ ...d, passages: [] })) };
    const f = mockFetch({
      "POST /api/search": { ok: true, body: results },
      "GET /api/documents?status=failed": { ok: true, body: withFacets(json([failed])) },
    });
    render(<LibraryList kbId="kb1" initialPage={withFacets(all)} />);
    fireEvent.change(screen.getByPlaceholderText("Search your library…"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Clear search" })).toBeTruthy());
    await applyFilters("Failed (1)");
    await waitFor(() => expect(screen.queryByText("Kyoto guide")).toBeNull());
    expect(screen.getByText("Broken link")).toBeTruthy();
    expect(fetchedUrls(f)).toEqual(["/api/search"]);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(await screen.findByText("Broken link")).toBeTruthy();
    expect(fetchedUrls(f)).toEqual(["/api/search", "/api/documents?status=failed"]);
  });

  it("drops the counts after a delete, keeping an applied value listed at zero", async () => {
    mockFetch({
      "GET /api/documents?status=failed": { ok: true, body: withFacets(json([failed])) },
      "DELETE /api/documents/f1": { ok: true },
    });
    render(<LibraryList kbId="kb1" initialPage={withFacets(all)} />);
    await applyFilters("Failed (1)");
    await waitFor(() => expect(screen.queryByText("Kyoto guide")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(document.querySelector("[data-removing='']")).not.toBeNull());
    fireEvent(document.querySelector("[data-removing='']")!, Object.assign(new Event("transitionend", { bubbles: true }), { propertyName: "grid-template-rows" }));
    expect(await screen.findByText("No documents match your filters.")).toBeTruthy();
    expect(screen.getByPlaceholderText("Search your library…")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Failed filter" })).toBeTruthy();
    expect(screen.queryByText(/nothing saved yet/i)).toBeNull();
    const panel = await openPanel();
    expect(within(panel).getByRole("checkbox", { name: "Failed (0)" })).toBeTruthy();
    expect(within(panel).getByRole("checkbox", { name: "URL (2)" })).toBeTruthy();
  });

  it("takes new counts from a refreshed server page and keeps the filters", async () => {
    const newer = { status: { ready: 4, failed: 1 }, type: { url: 4, text: 1 } };
    const f = mockFetch({ "GET /api/documents?status=ready": { ok: true, body: withFacets(json(tagged), null, newer) } });
    const { rerender } = render(<LibraryList kbId="kb1" initialPage={withFacets(all)} />);
    await applyFilters("Ready (3)");
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    rerender(<LibraryList kbId="kb1" initialPage={withFacets(all, null, newer)} />);
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "Remove Ready filter" })).toBeTruthy();
    const panel = await openPanel();
    expect(within(panel).getByRole("checkbox", { name: "Ready (4)" })).toBeTruthy();
  });
});
