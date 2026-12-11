import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within, waitFor } from "@testing-library/react";
import type { LibraryFacets, LibraryFilters } from "@gr/core";
import { LibraryFilterMenu } from "./library-filter-menu.js";

afterEach(cleanup);

const facets: LibraryFacets = { status: { ready: 25, failed: 2 }, type: { text: 15, url: 12 } };
const none: LibraryFilters = { status: [], type: [] };

function setup(filters = none, f = facets) {
  const onChange = vi.fn();
  render(<LibraryFilterMenu filters={filters} facets={f} onChange={onChange} />);
  const open = () => { fireEvent.click(screen.getByRole("button", { name: /^filter$/i })); return screen.findByRole("dialog"); };
  return { onChange, open };
}
const box = (panel: HTMLElement, name: string) => within(panel).getByRole("checkbox", { name }) as HTMLInputElement;
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

describe("LibraryFilterMenu", () => {
  it("lists only values the library has, with counts", async () => {
    const panel = await setup().open();
    expect(within(panel).getAllByRole("checkbox").map((c) => c.closest("label")!.textContent))
      .toEqual(["Ready (25)", "Failed (2)", "Text (15)", "URL (12)"]);
    expect(within(panel).getByText("Status")).toBeTruthy();
    expect(within(panel).getByText("Type")).toBeTruthy();
  });

  it("Apply sends the checked values once, in a stable order", async () => {
    const { onChange, open } = setup();
    const panel = await open();
    fireEvent.click(box(panel, "URL (12)"));
    fireEvent.click(box(panel, "Failed (2)"));
    fireEvent.click(box(panel, "Ready (25)"));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole("button", { name: "Apply" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ status: ["ready", "failed"], type: ["url"] });
    await closed();
  });

  it("Cancel changes nothing, and reopening shows only applied values checked", async () => {
    const { onChange, open } = setup({ status: ["ready"], type: [] });
    let panel = await open();
    fireEvent.click(box(panel, "Failed (2)"));
    fireEvent.click(within(panel).getByRole("button", { name: "Cancel" }));
    await closed();
    expect(onChange).not.toHaveBeenCalled();
    panel = await open();
    expect(box(panel, "Ready (25)").checked).toBe(true);
    expect(box(panel, "Failed (2)").checked).toBe(false);
  });

  it("Escape behaves like Cancel", async () => {
    const { onChange, open } = setup();
    const panel = await open();
    fireEvent.click(box(panel, "Failed (2)"));
    fireEvent.keyDown(panel, { key: "Escape" });
    await closed();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Apply with no change does not call onChange", async () => {
    const { onChange, open } = setup({ status: ["ready"], type: [] });
    const panel = await open();
    fireEvent.click(within(panel).getByRole("button", { name: "Apply" }));
    await closed();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("shows a pill per applied value whose x removes just that value", () => {
    const { onChange } = setup({ status: ["ready", "failed"], type: ["url"] });
    fireEvent.click(screen.getByRole("button", { name: "Remove Failed filter" }));
    expect(onChange).toHaveBeenCalledWith({ status: ["ready"], type: ["url"] });
    expect(screen.getByRole("button", { name: "Remove URL filter" })).toBeTruthy();
  });

  it("keeps an applied value listed when its count is zero", async () => {
    const panel = await setup({ status: ["failed"], type: [] }, { status: { ready: 3 }, type: { url: 3 } }).open();
    expect(box(panel, "Failed (0)").checked).toBe(true);
  });
});
