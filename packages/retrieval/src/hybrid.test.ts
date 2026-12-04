import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createDb } from "@gr/db";
import { createUser, createKnowledgeBase, insertDocument, insertChunks, setDocumentReady } from "@gr/db/queries";
import type { AiClient } from "@gr/ai";
import { createMockAiClient } from "@gr/ai/mock";
import { HybridRetriever } from "./hybrid.js";

const URL = process.env.DATABASE_URL ?? "postgres://gr:gr@localhost:5433/gr_test";
const { db, sql } = createDb(URL);
const ai = createMockAiClient();
let kbId: string;

beforeAll(async () => {
  const userId = await createUser(db, { id: "u_ret", email: "r@r.dev" });
  kbId = await createKnowledgeBase(db, { ownerId: userId, name: "Ret" });
  const docId = await insertDocument(db, {
    kbId, addedBy: userId, kind: "text", captureMode: "selection",
    sourceUrl: "https://example.com/kyoto", title: "Kyoto ryokans",
  });
  const contents = ["Tawaraya is a historic ryokan in central Kyoto.",
                    "The Shinkansen connects Tokyo and Osaka."];
  const embeddings = await ai.embed(contents);
  await insertChunks(db, contents.map((content, i) => ({
    documentId: docId, kbId, ordinal: i, content, tokenCount: 8,
    embedding: embeddings[i], embeddingModel: "test",
  })));
  await setDocumentReady(db, docId, { wordCount: 16, lang: "en" });
});

afterAll(async () => { await sql.end(); });

describe("HybridRetriever", () => {
  it("returns the most relevant chunk first, scoped to the kb", async () => {
    const retriever = new HybridRetriever(db, ai);
    const hits = await retriever.retrieve(kbId, "where should I stay in Kyoto, a ryokan?");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].content).toContain("Tawaraya");
    expect(hits[0].document.title).toBe("Kyoto ryokans");
  });

  it("returns nothing for a different kb", async () => {
    const retriever = new HybridRetriever(db, ai);
    const hits = await retriever.retrieve("kb_nope", "ryokan");
    expect(hits).toHaveLength(0);
  });

  describe("relevant mode", () => {
    const stub = (rerank: AiClient["rerank"]): AiClient => ({ ...ai, rerank });

    it("returns only the passages the reranker lists", async () => {
      const calls: unknown[][] = [];
      const client = stub(async (...args) => { calls.push(args); return [{ index: 0, score: 1 }]; });
      const hits = await new HybridRetriever(db, client).retrieve(kbId, "ryokan Kyoto Shinkansen", { mode: "relevant" });
      expect(hits).toHaveLength(1);
      expect(calls[0][2]).toEqual({ onlyRelevant: true, limit: 40 });
    });

    it("returns [] when the reranker lists nothing", async () => {
      const client = stub(async () => []);
      const hits = await new HybridRetriever(db, client).retrieve(kbId, "ryokan", { mode: "relevant" });
      expect(hits).toEqual([]);
    });

    it("falls back to full-text hits when rerank throws", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const client = stub(async () => { throw new Error("boom"); });
      const hits = await new HybridRetriever(db, client).retrieve(kbId, "Tawaraya ryokan", { mode: "relevant" });
      expect(warn).toHaveBeenCalledWith("[retrieval] reranker failed; falling back to full-text hits", { name: "Error", status: undefined, message: "boom" });
      warn.mockRestore();
      expect(hits.length).toBeGreaterThan(0);
      for (const h of hits) {
        expect(h.content).toContain("Tawaraya");
        expect(h.content).not.toContain("Shinkansen");
      }
    });

    it("does not log request bodies carried by the thrown error", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const client = stub(async () => {
        throw Object.assign(new Error("API call failed"), { statusCode: 500, requestBodyValues: { query: "secret query", docs: ["private passage"] } });
      });
      await new HybridRetriever(db, client).retrieve(kbId, "Tawaraya ryokan", { mode: "relevant" });
      const logged = JSON.stringify(warn.mock.calls);
      warn.mockRestore();
      expect(logged).not.toContain("requestBodyValues");
      expect(logged).not.toContain("secret query");
      expect(logged).toContain("500");
    });

    it("fallback returns [] for a query with no full-text match", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const client = stub(async () => { throw new Error("boom"); });
      const hits = await new HybridRetriever(db, client).retrieve(kbId, "xyzzy", { mode: "relevant" });
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
      expect(hits).toEqual([]);
    });
  });
});
