// The app version: v1.0.0 plus the number of the newest merged pull request, e.g. v1.0.0.40.
// Plain JavaScript so next.config.ts and scripts/deploy.mjs can both import it.
import { execFileSync } from "node:child_process";

export const BASE_VERSION = "v1.0.0";

/** PR number from a squash-merge ("title (#40)") or merge-commit subject. */
export function prNumber(subject) {
  const match = /\(#(\d+)\)\s*$/.exec(subject) ?? /^Merge pull request #(\d+)\b/.exec(subject);
  return match ? Number(match[1]) : null;
}

function gitSubjects() {
  return execFileSync("git", ["log", "--format=%s", "-500"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n");
}

/** Resolve the version at build time. Vercel CLI uploads carry no git history, hence the env sources. */
export function resolveVersion({ env = process.env, subjects = gitSubjects } = {}) {
  if (env.NEXT_PUBLIC_APP_VERSION) return env.NEXT_PUBLIC_APP_VERSION;
  const candidates = [(env.VERCEL_GIT_COMMIT_MESSAGE ?? "").split("\n")[0]];
  try {
    candidates.push(...subjects());
  } catch {
    // no git available
  }
  for (const subject of candidates) {
    const n = prNumber(subject);
    if (n !== null) return `${BASE_VERSION}.${n}`;
  }
  return BASE_VERSION;
}
