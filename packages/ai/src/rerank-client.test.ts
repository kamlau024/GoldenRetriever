import { describe, it, expect, vi, beforeEach } from "vitest";

const generateText = vi.fn();
vi.mock("ai", () => ({ generateText: (...a: unknown[]) => generateText(...a), embedMany: vi.fn() }));

import { createAiClient } from "./index.js";

const docs = (n: number) => Array.from({ length: n }, (_, i) => `doc ${i + 1}`);
const promptOf = () => (generateText.mock.calls[0][0] as { prompt: string }).prompt;

describe("AiClient.rerank", () => {
  beforeEach(() => {
    generateText.mockReset();
  });

  it("onlyRelevant passes all candidates up to limit and returns only listed ones", async () => {
    generateText.mockResolvedValue({ text: "2" });
    const hits = await createAiClient().rerank("q", docs(40), { onlyRelevant: true, limit: 40 });
    expect(promptOf()).toContain("[40]");
    expect(hits.map((h) => h.index)).toEqual([1]);
  });

  it("onlyRelevant with a single doc still calls the model", async () => {
    generateText.mockResolvedValue({ text: "none" });
    const hits = await createAiClient().rerank("q", docs(1), { onlyRelevant: true });
    expect(generateText).toHaveBeenCalledTimes(1);
    expect(hits).toEqual([]);
  });

  it("onlyRelevant with no docs returns [] without calling the model", async () => {
    expect(await createAiClient().rerank("q", [], { onlyRelevant: true })).toEqual([]);
    expect(generateText).not.toHaveBeenCalled();
  });

  it("onlyRelevant rethrows model failures", async () => {
    generateText.mockRejectedValue(new Error("boom"));
    await expect(createAiClient().rerank("q", docs(3), { onlyRelevant: true })).rejects.toThrow("boom");
  });

  it("default mode swallows failures and keeps input order", async () => {
    generateText.mockRejectedValue(new Error("boom"));
    const hits = await createAiClient().rerank("q", docs(3));
    expect(hits.map((h) => h.index)).toEqual([0, 1, 2]);
  });

  it("default mode still slices to 16 candidates", async () => {
    generateText.mockResolvedValue({ text: "1" });
    await createAiClient().rerank("q", docs(20));
    expect(promptOf()).toContain("[16]");
    expect(promptOf()).not.toContain("[17]");
  });
});
