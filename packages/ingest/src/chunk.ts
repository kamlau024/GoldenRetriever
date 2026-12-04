export interface ChunkOptions { maxTokens: number; overlapTokens: number; }
export interface TextChunk { ordinal: number; content: string; tokenCount: number; }

// Heuristic: ~1.33 tokens per word. Word-based windowing keeps chunks readable.
const WORDS_PER_TOKEN = 0.75;
const toWords = (tokens: number) => Math.max(1, Math.round(tokens * WORDS_PER_TOKEN));
const estTokens = (words: number) => Math.ceil(words / WORDS_PER_TOKEN);

export function chunkText(text: string, opts: ChunkOptions): TextChunk[] {
  // Alternating [leading?, word, sep, word, ...]; keep separators so line breaks survive (Markdown needs them).
  const parts = text.trim().split(/(\s+)/);
  const words: string[] = [];
  const seps: string[] = []; // seps[i] is the whitespace after words[i]
  for (let i = 0; i < parts.length; i += 2) {
    if (parts[i] === "") continue;
    words.push(parts[i]);
    seps.push(parts[i + 1] ?? "");
  }
  if (words.length === 0) return [];

  const windowWords = toWords(opts.maxTokens);
  const overlapWords = Math.min(toWords(opts.overlapTokens), windowWords - 1);
  const step = Math.max(1, windowWords - overlapWords);

  const chunks: TextChunk[] = [];
  for (let start = 0, ordinal = 0; start < words.length; start += step, ordinal++) {
    const end = Math.min(start + windowWords, words.length);
    let content = "";
    for (let i = start; i < end; i++) content += words[i] + (i < end - 1 ? seps[i] : "");
    chunks.push({ ordinal, content, tokenCount: estTokens(end - start) });
    if (start + windowWords >= words.length) break;
  }
  return chunks;
}
