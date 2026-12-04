import type { RankedChunk } from "@gr/core";

export { HybridRetriever } from "./hybrid.js";
export { fuseRrf } from "./rrf.js";
export type { RankedChunk };

/** Options for a single retrieval call. */
export interface RetrieveOptions {
  /** "top" (default): best 8 for chat. "relevant": only passages the reranker lists, falling back to full-text on failure. */
  mode?: "top" | "relevant";
}

/** A retrieval strategy. HybridRetriever now; GraphRetriever (LazyGraphRAG) at Stage 2. */
export interface Retriever {
  retrieve(kbId: string, query: string, opts?: RetrieveOptions): Promise<RankedChunk[]>;
}
