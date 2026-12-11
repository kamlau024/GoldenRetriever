import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { createDb, schema } from "@gr/db";
import { eq } from "drizzle-orm";
import { createUser, getOrCreatePersonalKb, insertDocument, setDocumentReady, setDocumentTags } from "@gr/db/queries";
import { hashToken } from "../lib/auth.js";
import { GET } from "../app/api/documents/route.js";
import type { LibraryDoc } from "../lib/library-types.js";

const URL = process.env.DATABASE_URL ?? "postgres://gr:gr@localhost:5433/gr_test";
const { db, sql } = createDb(URL);
const run = randomUUID().slice(0, 8);
let token: string;
let ids: string[] = []; // oldest -> newest
let otherDoc: string;

type Page = { documents: LibraryDoc[]; nextCursor: string | null };
const get = (qs = "", auth = true) => GET(new NextRequest(`http://localhost/api/documents${qs}`, {
  headers: auth ? { authorization: `Bearer ${token}` } : {},
}));
const page = async (qs = "") => {
  const res = await get(qs);
  expect(res.status).toBe(200);
  return (await res.json()) as Page;
};

beforeAll(async () => {
  const uid = await createUser(db, { id: `u_dl_${run}`, email: `dl_${run}@dl.dev` });
  const kbId = await getOrCreatePersonalKb(db, uid);
  token = `grt_dl_${run}`;
  await db.insert(schema.apiTokens).values({ id: `tok_dl_${run}`, userId: uid, name: "t", tokenHash: hashToken(token) });
  const tagSets = [["a"], ["b"], ["a", "b"], ["a", "b"], []];
  for (let i = 0; i < tagSets.length; i++) {
    const id = await insertDocument(db, { kbId, addedBy: uid, kind: "text", captureMode: "paste", sourceUrl: null, title: `D${i}` });
    await setDocumentReady(db, id, { wordCount: 1, lang: "en" });
    if (tagSets[i].length) await setDocumentTags(db, kbId, id, tagSets[i]);
    ids.push(id);
  }
  const otherUid = await createUser(db, { id: `u_dl_o_${run}`, email: `dlo_${run}@dl.dev` });
  const otherKb = await getOrCreatePersonalKb(db, otherUid);
  otherDoc = await insertDocument(db, { kbId: otherKb, addedBy: otherUid, kind: "text", captureMode: "paste", sourceUrl: null, title: "Other" });
});
afterAll(async () => { await sql.end(); });

describe("GET /api/documents", () => {
  it("returns the first page newest first with nextCursor", async () => {
    const p = await page("?limit=2");
    expect(p.documents.map((d) => d.id)).toEqual([ids[4], ids[3]]);
    expect(p.nextCursor).toEqual(expect.any(String));
  });
  it("follows nextCursor to the next page", async () => {
    const p1 = await page("?limit=2");
    const p2 = await page(`?limit=2&cursor=${encodeURIComponent(p1.nextCursor!)}`);
    expect(p2.documents.map((d) => d.id)).toEqual([ids[2], ids[1]]);
    const p3 = await page(`?limit=2&cursor=${encodeURIComponent(p2.nextCursor!)}`);
    expect(p3.documents.map((d) => d.id)).toEqual([ids[0]]);
    expect(p3.nextCursor).toBeNull();
  });
  it("tags param filters with AND", async () => {
    expect((await page("?tags=a,b")).documents.map((d) => d.id)).toEqual([ids[3], ids[2]]);
    expect((await page("?tags=a")).documents.map((d) => d.id)).toEqual([ids[3], ids[2], ids[0]]);
  });
  it("tolerates spaces and empties in tags", async () => {
    expect((await page("?tags=%20a,%20,b")).documents.map((d) => d.id)).toEqual([ids[3], ids[2]]);
  });
  it("never returns another user's documents", async () => {
    const p = await page("?limit=100");
    expect(p.documents.map((d) => d.id)).not.toContain(otherDoc);
    expect(p.documents).toHaveLength(5);
  });
  it("401 without auth", async () => {
    expect((await get("", false)).status).toBe(401);
  });
  it("400 for a malformed cursor", async () => {
    const res = await get("?cursor=!!nope!!");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.any(String) });
  });
  it("400 for a format-valid but impossible cursor timestamp", async () => {
    const bad = Buffer.from("2026-99-99T25:61:00.000000Z|doc_x").toString("base64url");
    expect((await get(`?cursor=${bad}`)).status).toBe(400);
    const feb31 = Buffer.from("2026-02-31T10:00:00.000000Z|doc_x").toString("base64url");
    expect((await get(`?cursor=${feb31}`)).status).toBe(400);
  });
  it("400 for limit=abc", async () => {
    const res = await get("?limit=abc");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.any(String) });
  });
});

describe("GET /api/documents filters", () => {
  let filterToken: string;
  let readyUrl: string, failedUrl: string, readyText: string;
  type Filtered = Page & { facets?: unknown };
  const FACETS = { status: { ready: 2, failed: 1 }, type: { url: 2, text: 1 } };
  const fetchAs = (qs: string) => GET(new NextRequest(`http://localhost/api/documents${qs}`, { headers: { authorization: `Bearer ${filterToken}` } }));
  const body = async (qs = "") => (await (await fetchAs(qs)).json()) as Filtered;

  beforeAll(async () => {
    const uid = await createUser(db, { id: `u_dlf_${run}`, email: `dlf_${run}@dl.dev` });
    const kbId = await getOrCreatePersonalKb(db, uid);
    filterToken = `grt_dlf_${run}`;
    await db.insert(schema.apiTokens).values({ id: `tok_dlf_${run}`, userId: uid, name: "t", tokenHash: hashToken(filterToken) });
    const add = (captureMode: string) => insertDocument(db, { kbId, addedBy: uid, kind: "text", captureMode, sourceUrl: null, title: captureMode });
    readyUrl = await add("url_fetch");
    await setDocumentReady(db, readyUrl, { wordCount: 1, lang: "en" });
    failedUrl = await add("full_dom");
    await db.update(schema.documents).set({ status: "failed" }).where(eq(schema.documents.id, failedUrl));
    readyText = await add("selection");
    await setDocumentReady(db, readyText, { wordCount: 1, lang: "en" });
  });

  it("filters by status and type", async () => {
    expect((await body("?status=ready&type=url")).documents.map((d) => d.id)).toEqual([readyUrl]);
    expect((await body("?type=url")).documents.map((d) => d.id)).toEqual([failedUrl, readyUrl]);
    expect((await body("?status=ready,,failed")).documents.map((d) => d.id)).toEqual([readyText, failedUrl, readyUrl]);
  });
  it("includes whole-library counts on the first page only, ignoring active filters", async () => {
    const first = await body("?status=failed&limit=1");
    expect(first.facets).toEqual(FACETS);
    const paged = await body("?limit=1");
    const next = await body(`?limit=1&cursor=${encodeURIComponent(paged.nextCursor!)}`);
    expect(next.facets).toBeUndefined();
  });
  it.each(["?status=bogus", "?type=pdf", "?status=ready,bogus"])("400 for %s", async (qs) => {
    const res = await fetchAs(qs);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid filter" });
  });
});
