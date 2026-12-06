// Production deploy with the version stamped in: `pnpm deploy:prod` (add --dry-run to preview).
import { execFileSync, spawnSync } from "node:child_process";
import { BASE_VERSION, resolveVersion } from "../apps/web/lib/app-version.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const dryRun = process.argv.includes("--dry-run");
const version = resolveVersion({ env: {} });
const problems = [];
if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") problems.push("not on main");
if (git("status", "--porcelain")) problems.push("uncommitted changes");
if (version === BASE_VERSION) problems.push("no merged pull request found in git history");

console.log(`Version ${version}`);
if (problems.length) console.log(`Warning: ${problems.join(", ")}`);
if (problems.length && !dryRun) {
  console.error("Not deploying. Merge, switch to main, pull, and try again.");
  process.exit(1);
}
const args = ["deploy", "--prod", "--yes", "--build-env", `NEXT_PUBLIC_APP_VERSION=${version}`];
console.log(`vercel ${args.join(" ")}`);
if (!dryRun) process.exit(spawnSync("vercel", args, { stdio: "inherit" }).status ?? 1);
