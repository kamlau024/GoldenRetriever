import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { createDb, schema } from "@gr/db";
import { createUser, getOrCreatePersonalKb, insertDocument, setDocumentReady, setDocumentTags } from "@gr/db/queries";
import type { RankedChunk } from "@gr/core";
import type { Retriever } from "@gr/retrieval";
import { hashToken } from "../lib/auth.js";
import { __setSearchRetriever } from "../lib/search-service.js";
import { POST } from "../app/api/search/route.js";
import type { SearchDoc } from "../lib/library-types.js";

const URL = process.env.DATABASE_URL ?? "postgres://gr:gr@localhost:5433/gr_test";
const { db, sql } = createDb(URL);
const run = randomUUID().slice(0, 8);
let kbId: string, token: string, docA: string, docB: string;

const chunk = (chunkId: string, documentId: string, content: string): RankedChunk => ({
  chunkId, documentId, content, score: 1,
  document: { title: null, sourceUrl: null, addedBy: "x", capturedAt: new Date() },
});

beforeAll(async () => {
  const uid = await createUser(db, { id: `u_search_${run}`, email: `se_${run}@se.dev` });
  kbId = await getOrCreatePersonalKb(db, uid);
  token = `grt_search_${run}`;
  await db.insert(schema.apiTokens).values({ id: `tok_${run}`, userId: uid, name: "t", tokenHash: hashToken(token) });
  docA = await insertDocument(db, { kbId, addedBy: uid, kind: "web", captureMode: "url", sourceUrl: "https://a.example", title: "Kyoto" });
  await setDocumentReady(db, docA, { wordCount: 10, lang: "en" });
  docB = await insertDocument(db, { kbId, addedBy: uid, kind: "text", captureMode: "paste", sourceUrl: null, title: "Osaka" });
  await setDocumentReady(db, docB, { wordCount: 10, lang: "en" });
  await setDocumentTags(db, kbId, docB, ["travel"]);
});
afterAll(async () => { __setSearchRetriever(null); await sql.end(); });

const post = (body: unknown, auth = true) => POST(new NextRequest("http://localhost/api/search", {
  method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
}));

async function search(chunks: RankedChunk[], rec?: { opts?: unknown }) {
  const fake: Retriever = { retrieve: async (_kb, _q, opts) => { if (rec) rec.opts = opts; return chunks; } };
  __setSearchRetriever(fake);
  const res = await post({ kbId, query: "q" });
  expect(res.status).toBe(200);
  return (await res.json() as { documents: SearchDoc[] }).documents;
}

describe("POST /api/search", () => {
  it("groups passages by document, best match first", async () => {
    const docs = await search([chunk("c1", docB, "b1"), chunk("c2", docA, "a1"), chunk("c3", docB, "b2")]);
    expect(docs.map((d) => d.id)).toEqual([docB, docA]);
    expect(docs[0].passages.map((p) => p.chunkId)).toEqual(["c1", "c3"]);
    expect(docs[0].passages.map((p) => p.content)).toEqual(["b1", "b2"]);
    expect(docs[1].passages.map((p) => p.chunkId)).toEqual(["c2"]);
  });
  it("includes card fields", async () => {
    const [d] = await search([chunk("c1", docB, "b1")]);
    expect(d.title).toBe("Osaka");
    expect(d.kind).toBe("text");
    expect(d.status).toBe("ready");
    expect(d.captureMode).toBe("paste");
    expect(d.tags).toEqual(["travel"]);
    expect(typeof d.capturedAt).toBe("string");
    expect(new Date(d.capturedAt as unknown as string).toISOString()).toBe(d.capturedAt);
  });
  it("asks the retriever for relevant mode", async () => {
    const rec: { opts?: unknown } = {};
    await search([], rec);
    expect(rec.opts).toEqual({ mode: "relevant" });
  });
  it("drops documents that no longer exist", async () => {
    const docs = await search([chunk("c1", `doc_gone_${run}`, "x"), chunk("c2", docA, "a1")]);
    expect(docs.map((d) => d.id)).toEqual([docA]);
  });
  it("returns documents: [] when nothing matches", async () => {
    expect(await search([])).toEqual([]);
  });
  it("401 without auth", async () => {
    expect((await post({ kbId, query: "x" }, false)).status).toBe(401);
  });
  it("403 when not a member of the kb", async () => {
    __setSearchRetriever({ retrieve: async () => [] });
    expect((await post({ kbId: "kb_other", query: "x" })).status).toBe(403);
  });
});
