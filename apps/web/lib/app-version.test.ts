import { describe, it, expect } from "vitest";
import { prNumber, resolveVersion } from "./app-version.mjs";

describe("prNumber", () => {
  it("reads squash-merge and merge-commit subjects", () => {
    expect(prNumber("feat: home page (#3)")).toBe(3);
    expect(prNumber("Merge pull request #40 from me/branch")).toBe(40);
  });
  it("ignores other mentions of numbers", () => {
    expect(prNumber("fix issue #12 in the parser")).toBeNull();
    expect(prNumber("docs: update README")).toBeNull();
  });
});

describe("resolveVersion", () => {
  it("appends the PR number of the newest merged PR, skipping later direct commits", () => {
    expect(resolveVersion({ env: {}, subjects: () => ["docs: tweak", "feat: x (#40)", "feat: y (#39)"] })).toBe("v1.0.0.40");
  });
  it("prefers the version the deploy script passed in", () => {
    expect(resolveVersion({ env: { NEXT_PUBLIC_APP_VERSION: "v1.0.0.7" }, subjects: () => ["a (#2)"] })).toBe("v1.0.0.7");
  });
  it("uses Vercel's commit message when there is no git history", () => {
    const env = { VERCEL_GIT_COMMIT_MESSAGE: "feat: z (#41)\n\nbody mentions (#9)" };
    expect(resolveVersion({ env, subjects: () => [] })).toBe("v1.0.0.41");
  });
  it("falls back to the base version", () => {
    expect(resolveVersion({ env: {}, subjects: () => { throw new Error("no git"); } })).toBe("v1.0.0");
  });
});
