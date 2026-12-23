import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { generated, ROOT, run, TOOLS, tools, type Entry, type Generated } from "./lib";

export interface Changes {
  added: string[];
  removed: string[];
  other: boolean;
}

export interface Proposal {
  kind: "checked" | "additions" | "removal" | "person" | "issue";
  branch: string;
  title: string;
  body: string;
  tools: string[];
}

const LARGE_PART = 0.2;
const MAX_LINES = 60;

function flatten(entry: Entry, path: string[] = [], out = new Map<string, Entry>()): Map<string, Entry> {
  for (const [key, option] of Object.entries(entry.options ?? {})) if (!option.until) out.set([...path, key].join(" > "), option);
  for (const [key, command] of Object.entries(entry.commands ?? {})) {
    if (command.until) continue;
    out.set([...path, key].join(" > "), command);
    flatten(command, [...path, key], out);
  }
  return out;
}

export function changesBetween(old: Generated, fresh: Generated): Changes & { lostPart: number } {
  const [before, after] = [flatten(old), flatten(fresh)];
  const added = [...after.keys()].filter((key) => !before.has(key));
  const removed = [...before.keys()].filter((key) => !after.has(key));
  const same = Bun.deepEquals({ ...old, checked: "" }, { ...fresh, checked: "" });
  return { added, removed, other: !same && !added.length && !removed.length, lostPart: removed.length / Math.max(before.size, 1) };
}

function quoted(title: string, names: string[]): string {
  if (!names.length) return "";
  const shown = names.slice(0, MAX_LINES).map((name) => `- \`${name.replace(/[`\r\n]/g, "")}\``);
  return `${title}:\n\n${shown.join("\n")}${names.length > MAX_LINES ? `\n- and ${names.length - MAX_LINES} more` : ""}\n`;
}

function describe(tool: string, from: string, to: string, changes: Changes): string {
  const text = [quoted("Added", changes.added), quoted("Removed", changes.removed)].filter(Boolean).join("\n");
  return `## ${tool} ${from} to ${to}\n\n${text || "Only descriptions or values changed.\n"}`;
}

export async function propose(readings: string, out: string, figxit: string[]): Promise<Proposal[]> {
  rmSync(out, { recursive: true, force: true });
  const known = new Set(tools());
  const proposals: Proposal[] = [];
  const checked: string[] = [];
  const additions: { tool: string; body: string }[] = [];
  const keep = (branch: string, tool: string) => {
    const to = join(out, branch.replaceAll("/", "-"), tool);
    mkdirSync(to, { recursive: true });
    cpSync(join(TOOLS, tool, "generated.json"), join(to, "generated.json"));
  };
  for (const file of readdirSync(readings).sort()) {
    const tool = file.replace(/\.json$/, "");
    if (!known.has(tool) || !file.endsWith(".json")) continue;
    const path = join(TOOLS, tool, "generated.json");
    const before = existsSync(path) ? readFileSync(path) : null;
    const old = generated(tool);
    const update = await run([...figxit, "specs", "update", tool, "--from", resolve(readings, file)], { cwd: dirname(TOOLS) });
    try {
      const fresh = generated(tool);
      if (!old || !fresh || before?.equals(readFileSync(path))) {
        if (update.code !== 0) proposals.push({ kind: "issue", branch: "", title: `${tool}: the reading was refused`, body: update.out, tools: [tool] });
        continue;
      }
      const changes = changesBetween(old, fresh);
      const versions = `${old.checked} to ${fresh.checked}`;
      const body = describe(tool, old.checked, fresh.checked, changes);
      const passed = await run([...figxit, "specs", "test", tool], { cwd: dirname(TOOLS) });
      const test = passed.code === 0 ? await run([...figxit, "specs", "audit", tool], { cwd: dirname(TOOLS) }) : passed;
      if (changes.lostPart >= LARGE_PART) {
        proposals.push({ kind: "issue", branch: "", title: `${tool}: a large part is gone in ${fresh.checked}`, body: `The reader probably broke.\n\n${body}`, tools: [tool] });
      } else if (test.code !== 0) {
        const branch = `person/${tool}`;
        keep(branch, tool);
        proposals.push({ kind: "person", branch, title: `${tool} ${versions} needs a person`, body: `The edits or tests no longer fit:\n\n\`\`\`\n${test.out.trim()}\n\`\`\`\n\n${body}`, tools: [tool] });
      } else if (changes.removed.length) {
        const branch = `removed/${tool}`;
        keep(branch, tool);
        proposals.push({ kind: "removal", branch, title: `${tool} ${versions}: ${changes.removed.length} removed`, body, tools: [tool] });
      } else if (changes.added.length || changes.other) {
        keep("additions", tool);
        additions.push({ tool, body });
      } else {
        keep("checked", tool);
        checked.push(tool);
      }
    } finally {
      if (before) writeFileSync(path, before);
    }
  }
  if (checked.length) proposals.push({ kind: "checked", branch: "checked", title: `checked ${checked.join(", ")}`, body: "", tools: checked });
  if (additions.length) {
    const names = additions.map(({ tool }) => tool);
    proposals.push({ kind: "additions", branch: "additions", title: `New in ${names.join(", ")}`, body: additions.map(({ body }) => body).join("\n"), tools: names });
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "plan.json"), `${JSON.stringify(proposals, null, 2)}\n`);
  return proposals;
}

if (import.meta.main) {
  const [readings, out] = process.argv.slice(2);
  if (!readings || !out) {
    console.error("Usage: bun scripts/propose.ts <readings> <proposals>");
    process.exit(2);
  }
  const found = await propose(readings, join(ROOT, out), (process.env.FIGXIT ?? "figxit").split(" "));
  for (const { kind, title } of found) console.log(`${kind}: ${title}`);
  if (!found.length) console.log("Nothing changed");
}
