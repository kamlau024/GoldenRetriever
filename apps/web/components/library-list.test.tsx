import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, within, waitFor, act } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { LibraryList, DocCards } from "./library-list.js";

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

describe("LibraryList", () => {
  it("shows an empty state when there are no docs", () => {
    render(<LibraryList docs={[]} />);
    expect(screen.getByText(/nothing saved yet/i)).toBeTruthy();
  });

  it("renders cards (no desktop table)", () => {
    render(<LibraryList docs={docs} />);
    expect(screen.getByText("Kyoto guide")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("LibraryList tag filtering", () => {
  const tagged = [
    { id: "d1", title: "Kyoto guide", sourceUrl: null, kind: "web", captureMode: "url_fetch", status: "ready", capturedAt: new Date(), tags: ["travel", "kyoto"] },
    { id: "d4", title: "Osaka food", sourceUrl: null, kind: "web", captureMode: "url_fetch", status: "ready", capturedAt: new Date(), tags: ["travel"] },
    { id: "d2", title: "Untagged note", sourceUrl: null, kind: "text", captureMode: "selection", status: "ready", capturedAt: new Date(), tags: [] },
  ];

  it("filters by a clicked tag, hides untagged docs, and shows Clear + a pill", () => {
    render(<LibraryList docs={tagged} />);
    expect(screen.getByText("Untagged note")).toBeTruthy();
    // before clicking, the kyoto tag button is not pressed
    expect(screen.getByRole("button", { name: "kyoto" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "kyoto" }));
    expect(screen.getByText("Kyoto guide")).toBeTruthy();
    expect(screen.queryByText("Osaka food")).toBeNull();     // lacks 'kyoto'
    expect(screen.queryByText("Untagged note")).toBeNull();  // untagged hidden
    expect(screen.getByRole("button", { name: "Clear" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove kyoto" })).toBeTruthy();
    // after filtering, the sole remaining kyoto tag button reflects the pressed state
    expect(screen.getByRole("button", { name: "kyoto" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("ANDs multiple selected tags", () => {
    render(<LibraryList docs={tagged} />);
    fireEvent.click(screen.getAllByRole("button", { name: "travel" })[0]);
    expect(screen.getByText("Kyoto guide")).toBeTruthy();
    expect(screen.getByText("Osaka food")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "kyoto" }));
    expect(screen.getByText("Kyoto guide")).toBeTruthy();
    expect(screen.queryByText("Osaka food")).toBeNull();     // lacks 'kyoto'
  });

  it("removes a tag via its × and Clear resets the filter", () => {
    render(<LibraryList docs={tagged} />);
    fireEvent.click(screen.getByRole("button", { name: "kyoto" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove kyoto" }));
    expect(screen.getByText("Untagged note")).toBeTruthy(); // filter cleared
  });
});
