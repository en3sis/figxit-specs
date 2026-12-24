import { cpSync } from "node:fs";
import { join } from "node:path";
import { json, must, ROOT, run, TOOLS } from "./lib";
import type { Proposal } from "./propose";

const [from] = process.argv.slice(2);
if (!from) {
  console.error("Usage: bun scripts/publish.ts <proposals>");
  process.exit(2);
}

const base = (await must(["git", "rev-parse", "--abbrev-ref", "HEAD"])).trim();

async function commit(proposal: Proposal) {
  for (const tool of proposal.tools) {
    cpSync(join(ROOT, from!, proposal.branch.replaceAll("/", "-"), tool, "generated.json"), join(TOOLS, tool, "generated.json"));
    await must(["git", "add", join(TOOLS, tool, "generated.json")]);
  }
  await must(["git", "commit", "-m", proposal.title]);
}

async function exists(kind: "pr" | "issue", search: string[]): Promise<boolean> {
  return JSON.parse(await must(["gh", kind, "list", "--state", "open", "--json", "title", ...search])).length > 0;
}

for (const proposal of json<Proposal[]>(join(ROOT, from, "plan.json"))) {
  if (proposal.kind === "issue") {
    if (!(await exists("issue", ["--search", `"${proposal.title}" in:title`]))) await must(["gh", "issue", "create", "--title", proposal.title, "--body", proposal.body]);
    continue;
  }
  if (proposal.kind === "checked") {
    await commit(proposal);
    await must(["git", "push", "origin", `HEAD:${base}`]);
    continue;
  }
  await must(["git", "checkout", "-B", proposal.branch, base]);
  await commit(proposal);
  await must(["git", "push", "--force", "origin", `HEAD:refs/heads/${proposal.branch}`]);
  if (await exists("pr", ["--head", proposal.branch])) await must(["gh", "pr", "edit", proposal.branch, "--title", proposal.title, "--body", proposal.body]);
  else await must(["gh", "pr", "create", "--base", base, "--head", proposal.branch, "--title", proposal.title, "--body", proposal.body]);
  await must(["gh", "workflow", "run", "check.yml", "--ref", proposal.branch]);
  await run(["git", "checkout", base]);
}
