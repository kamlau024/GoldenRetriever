import { describe, it, expect } from "vitest";
import { filterSearchResults } from "./library-filter";
import type { SearchDoc } from "./library-types";

const doc = (id: string, tags: string[]): SearchDoc => ({
  id, title: id, sourceUrl: null, kind: "web", captureMode: "url_fetch", status: "ready",
  capturedAt: new Date("2026-06-01T00:00:00Z"), tags, passages: [{ chunkId: `${id}-c`, content: id }],
});

// Search order (best match first) deliberately differs from id order.
const R = [doc("d3", ["a", "b"]), doc("d1", ["a"]), doc("d4", []), doc("d2", ["b", "a", "c"]), doc("d5", ["b"])];
const ids = (ds: SearchDoc[]) => ds.map((d) => d.id);

describe("filterSearchResults", () => {
  it("no tags → same docs, same order", () => {
    expect(filterSearchResults(R, [])).toEqual(R);
  });

  it("AND across tags", () => {
    expect(ids(filterSearchResults(R, ["a"]))).toEqual(["d3", "d1", "d2"]);
    expect(ids(filterSearchResults(R, ["a", "b"]))).toEqual(["d3", "d2"]);
    expect(ids(filterSearchResults(R, ["a", "b", "c"]))).toEqual(["d2"]);
    expect(filterSearchResults(R, ["zzz"])).toEqual([]);
  });

  it("preserves search order after filtering", () => {
    expect(ids(filterSearchResults(R, ["b"]))).toEqual(["d3", "d2", "d5"]);
  });

  it("is pure: does not mutate its inputs", () => {
    const docs = [...R];
    const tags = ["a"];
    filterSearchResults(docs, tags);
    expect(docs).toEqual(R);
    expect(tags).toEqual(["a"]);
  });

  it("order independence", () => {
    const ab = filterSearchResults(R, ["a", "b"]);
    const ba = filterSearchResults(R, ["b", "a"]);
    const stepwise = filterSearchResults(filterSearchResults(R, ["a"]), ["b"]);
    expect(ba).toEqual(ab);
    expect(stepwise).toEqual(ab);
    expect(ids(ab)).toEqual(["d3", "d2"]);
  });
});

describe("filterSearchResults with status and type filters", () => {
  const d = (id: string, status: string, captureMode: string, tags: string[] = []): SearchDoc => ({ ...doc(id, tags), status, captureMode });
  const docs = [d("f1", "failed", "url_fetch", ["a"]), d("r1", "ready", "selection"), d("r2", "ready", "full_dom", ["a"]), d("p1", "pending", "upload")];

  it("is OR within a group and AND across groups and tags, keeping order", () => {
    expect(ids(filterSearchResults(docs, [], { status: ["ready", "failed"], type: [] }))).toEqual(["f1", "r1", "r2"]);
    expect(ids(filterSearchResults(docs, [], { status: ["ready"], type: ["url", "text"] }))).toEqual(["r1", "r2"]);
    expect(ids(filterSearchResults(docs, ["a"], { status: ["ready"], type: [] }))).toEqual(["r2"]);
  });
  it("treats full_dom captures as URL", () => {
    expect(ids(filterSearchResults(docs, [], { status: [], type: ["url"] }))).toEqual(["f1", "r2"]);
  });
});
