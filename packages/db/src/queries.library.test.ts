import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { createDb } from "./client.js";
import {
  createUser, createKnowledgeBase, insertDocument, setDocumentTags,
  listLibraryPage, getLibraryDocsByIds, InvalidCursorError,
} from "./queries.js";

const URL = process.env.DATABASE_URL ?? "postgres://gr:gr@localhost:5433/gr_test";
const { db, sql } = createDb(URL);
afterAll(async () => { await sql.end(); });

let uid: string;
beforeAll(async () => {
  uid = await createUser(db, { id: "u_lib", email: "lib@t.dev" });
});

const newKb = () => createKnowledgeBase(db, { ownerId: uid, name: `Lib ${randomUUID()}` });
const newDoc = (kbId: string, title = "D") =>
  insertDocument(db, { kbId, addedBy: uid, kind: "text", captureMode: "selection", sourceUrl: null, title });

async function walk(kbId: string, opts: { tags?: string[]; limit: number }) {
  const pages: string[][] = [];
  let cursor: string | null = null;
  do {
    const page = await listLibraryPage(db, kbId, { ...opts, cursor });
    pages.push(page.documents.map((d) => d.id));
    cursor = page.nextCursor;
  } while (cursor);
  return pages;
}

describe("listLibraryPage", () => {
  it("pages newest first with no duplicates or gaps", async () => {
    const kbId = await newKb();
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) ids.push(await newDoc(kbId));
    const pages = await walk(kbId, { limit: 3 });
    expect(pages.map((p) => p.length)).toEqual([3, 3, 1]);
    expect(pages.flat()).toEqual([...ids].reverse());
  });

  it("cursor survives same-millisecond timestamps", async () => {
    const kbId = await newKb();
    const ids: string[] = [];
    await db.transaction(async (tx) => {
      for (let i = 0; i < 6; i++) {
        ids.push(await insertDocument(tx as unknown as typeof db, {
          kbId, addedBy: uid, kind: "text", captureMode: "selection", sourceUrl: null, title: "S",
        }));
      }
    });
    const pages = await walk(kbId, { limit: 2 });
    expect(pages.flat()).toEqual([...ids].sort().reverse());
  });

  it("a document inserted between page loads is not duplicated", async () => {
    const kbId = await newKb();
    for (let i = 0; i < 5; i++) await newDoc(kbId);
    const p1 = await listLibraryPage(db, kbId, { limit: 2 });
    await newDoc(kbId);
    const p2 = await listLibraryPage(db, kbId, { limit: 2, cursor: p1.nextCursor });
    const first = new Set(p1.documents.map((d) => d.id));
    expect(p2.documents.length).toBe(2);
    expect(p2.documents.some((d) => first.has(d.id))).toBe(false);
  });

  it("tags filter is AND", async () => {
    const kbId = await newKb();
    const ab = await newDoc(kbId), a = await newDoc(kbId), b = await newDoc(kbId);
    await setDocumentTags(db, kbId, ab, ["a", "b"]);
    await setDocumentTags(db, kbId, a, ["a"]);
    await setDocumentTags(db, kbId, b, ["b"]);
    const both = await listLibraryPage(db, kbId, { tags: ["a", "b"] });
    expect(both.documents.map((d) => d.id)).toEqual([ab]);
    const onlyA = await listLibraryPage(db, kbId, { tags: ["a"] });
    expect(onlyA.documents.map((d) => d.id).sort()).toEqual([ab, a].sort());
  });

  it("scoped to the kb", async () => {
    const kbId = await newKb(), other = await newKb();
    const mine = await newDoc(kbId);
    const theirs = await newDoc(other);
    const ids = (await listLibraryPage(db, kbId)).documents.map((d) => d.id);
    expect(ids).toEqual([mine]);
    expect(ids).not.toContain(theirs);
  });

  it("limit is capped at 100 and defaults to 30", async () => {
    const kbId = await newKb();
    await db.transaction(async (tx) => {
      for (let i = 0; i < 31; i++) {
        await insertDocument(tx as unknown as typeof db, {
          kbId, addedBy: uid, kind: "text", captureMode: "selection", sourceUrl: null, title: "L",
        });
      }
    });
    const def = await listLibraryPage(db, kbId);
    expect(def.documents.length).toBe(30);
    expect(def.nextCursor).not.toBeNull();
    const big = await listLibraryPage(db, kbId, { limit: 1000 });
    expect(big.documents.length).toBeLessThanOrEqual(100);
    expect(big.documents.length).toBe(31);
    expect(big.nextCursor).toBeNull();
  });

  it("malformed cursor throws InvalidCursorError", async () => {
    const kbId = await newKb();
    await expect(listLibraryPage(db, kbId, { cursor: "!!not-a-cursor!!" })).rejects.toBeInstanceOf(InvalidCursorError);
    const bad = Buffer.from("garbage|x").toString("base64url");
    await expect(listLibraryPage(db, kbId, { cursor: bad })).rejects.toBeInstanceOf(InvalidCursorError);
  });

  it("format-valid cursor with an impossible timestamp throws InvalidCursorError", async () => {
    const kbId = await newKb();
    for (const ts of ["2026-99-99T25:61:00.000000Z", "2026-02-31T10:00:00.000000Z", "2026-12-04T24:00:00.000000Z"]) {
      const bad = Buffer.from(`${ts}|doc_x`).toString("base64url");
      await expect(listLibraryPage(db, kbId, { cursor: bad })).rejects.toBeInstanceOf(InvalidCursorError);
    }
  });
});

describe("getLibraryDocsByIds", () => {
  it("returns card fields with tags, kb-scoped", async () => {
    const kbId = await newKb(), other = await newKb();
    const mine = await newDoc(kbId, "Mine");
    const theirs = await newDoc(other, "Theirs");
    await setDocumentTags(db, kbId, mine, ["x"]);
    const rows = await getLibraryDocsByIds(db, kbId, [mine, theirs]);
    expect(rows.length).toBe(1);
    expect(rows[0]).toMatchObject({ id: mine, title: "Mine", tags: ["x"], kind: "text", status: "pending", captureMode: "selection" });
    expect(rows[0]!.capturedAt).toBeInstanceOf(Date);
    expect(await getLibraryDocsByIds(db, kbId, [])).toEqual([]);
  });
});
