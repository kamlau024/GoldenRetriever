export type CaptureMode = "full_dom" | "selection" | "url_fetch" | "upload";
export type DocumentKind = "web" | "pdf" | "document" | "image" | "text";
export type DocumentStatus = "pending" | "processing" | "ready" | "failed";

// ── Library filters ─────────────────────────────────────────────────────────
// Shared by the queries, the API and the browser, so this file stays dependency-free.
export const STATUS_VALUES = ["ready", "failed", "pending", "processing", "queued"] as const;
export type DocStatus = (typeof STATUS_VALUES)[number];

/** The "type" a user filters by (the card's source badge) and the capture modes it covers. */
export const TYPE_CAPTURE_MODES = {
  text: ["selection"],
  url: ["url_fetch", "full_dom"],
  file: ["upload"],
} as const;
export type SourceType = keyof typeof TYPE_CAPTURE_MODES;
export const TYPE_VALUES = Object.keys(TYPE_CAPTURE_MODES) as SourceType[];

export interface LibraryFilters { status: DocStatus[]; type: SourceType[] }
export interface LibraryFacets { status: Partial<Record<DocStatus, number>>; type: Partial<Record<SourceType, number>> }

export function sourceTypeOf(captureMode: string): SourceType | null {
  return TYPE_VALUES.find((t) => (TYPE_CAPTURE_MODES[t] as readonly string[]).includes(captureMode)) ?? null;
}

/** Result of converting any source format to markdown. */
export interface ConvertedContent {
  title: string | null;
  markdown: string;
  wordCount: number;
}

/** Input accepted by the ingest API, normalized for the pipeline. */
export interface IngestInput {
  kbId: string;
  addedBy: string;
  captureMode: CaptureMode;
  kind: DocumentKind;
  /** Detected source MIME (e.g. text/html, text/plain, application/pdf); null when unknown. */
  mimeType: string | null;
  sourceUrl: string | null;
  title: string | null;
  /** Raw HTML (full_dom/url_fetch), plain text (selection/text), or unused (binary upload). */
  rawContent: string;
}

/** A chunk returned by a Retriever, with enough document context to render a citation. */
export interface RankedChunk {
  chunkId: string;
  documentId: string;
  content: string;
  score: number;
  document: {
    title: string | null;
    sourceUrl: string | null;
    addedBy: string;
    capturedAt: Date;
  };
}
