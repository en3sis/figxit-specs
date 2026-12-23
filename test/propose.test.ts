import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Proposal } from "../scripts/propose";

const root = join(import.meta.dir, "..");
const work = mkdtempSync(join(tmpdir(), "figxit-propose-"));
const figxit = process.env.FIGXIT ?? "figxit";
const env = { ...process.env, FIGXIT: figxit, SPECS_TOOLS: join(work, "tools") };
let plan: Proposal[] = [];
let output = "";

const commands = (names: string[]) => Object.fromEntries(names.map((name) => [name, { about: `Run ${name}` }]));
const base = ["build", "clean", "deploy", "fetch", "list", "open", "push", "stop"];

function tool(name: string, reading: { checked?: string; commands: string[]; name?: string } | string) {
  const dir = join(work, "tools", name);
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(work, "readings"), { recursive: true });
  writeFileSync(join(dir, "generated.json"), `${JSON.stringify({ name, checked: "1.0.0", commands: commands(base) }, null, 2)}\n`);
  writeFileSync(join(dir, "edits.json"), JSON.stringify({ edit: { deploy: { danger: true } } }));
  writeFileSync(join(dir, "source.json"), JSON.stringify({ version: { brew: name }, read: "help" }));
  writeFileSync(join(dir, "tests.json"), JSON.stringify({ tests: [{ type: `${name} `, show: ["build"] }] }));
  const text = typeof reading === "string" ? reading : JSON.stringify({ name: reading.name ?? name, checked: reading.checked ?? "1.1.0", commands: commands(reading.commands) });
  writeFileSync(join(work, "readings", `${name}.json`), text);
}

beforeAll(async () => {
  tool("same", { commands: base });
  tool("more", { commands: [...base, "watch"] });
  tool("less", { commands: base.filter((name) => name !== "stop") });
  tool("half", { commands: base.slice(0, 4) });
  tool("other", { commands: base, name: "same" });
  tool("broken", "{");
  tool("edited", { commands: [...base.filter((name) => name !== "deploy"), "release"] });
  writeFileSync(join(work, "tools/edited/tests.json"), JSON.stringify({ tests: [{ type: "edited ", show: ["deploy"] }] }));
  writeFileSync(join(work, "readings/unknown.json"), "{}");
  const run = Bun.spawnSync([process.execPath, join(root, "scripts/propose.ts"), join(work, "readings"), "proposals/test"], { cwd: work, env, stdout: "pipe", stderr: "pipe" });
  output = run.stdout.toString() + run.stderr.toString();
  plan = JSON.parse(readFileSync(join(root, "proposals/test/plan.json"), "utf8"));
});

afterAll(() => {
  rmSync(work, { recursive: true, force: true });
  rmSync(join(root, "proposals/test"), { recursive: true, force: true });
});

const of = (name: string) => plan.filter((proposal) => proposal.tools.includes(name)).map(({ kind }) => kind);

test("each change goes to the right place", () => {
  expect(output).not.toContain("unknown");
  expect(of("same")).toEqual(["checked"]);
  expect(of("more")).toEqual(["additions"]);
  expect(of("less")).toEqual(["removal"]);
  expect(of("half")).toEqual(["issue"]);
  expect(of("edited")).toEqual(["person"]);
});

test("a reading that is broken or for another tool changes nothing", () => {
  expect(of("broken")).toEqual(["issue"]);
  expect(of("other")).toEqual(["issue"]);
});

test("the checkout is left as it was", () => {
  for (const name of ["same", "more", "less", "half", "edited", "broken"]) expect(JSON.parse(readFileSync(join(work, "tools", name, "generated.json"), "utf8")).checked).toBe("1.0.0");
});

test("the removal says what is gone", () => {
  expect(plan.find(({ kind }) => kind === "removal")!.body).toContain("Removed:\n\n- `stop`");
});

test("publishing pushes branches, and pushes to main only what has no changes", () => {
  const repo = join(work, "repo");
  const origin = join(work, "origin.git");
  const git = (...args: string[]) => Bun.spawnSync(["git", "-C", repo, "-c", "commit.gpgsign=false", ...args], { stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();
  mkdirSync(repo);
  for (const name of ["scripts", "package.json", "tsconfig.json"]) cpSync(join(root, name), join(repo, name), { recursive: true });
  cpSync(join(work, "tools"), join(repo, "tools"), { recursive: true });
  cpSync(join(root, "proposals/test"), join(repo, "proposals"), { recursive: true });
  writeFileSync(join(repo, ".gitignore"), "proposals/\n");
  Bun.spawnSync(["git", "init", "-q", "--bare", origin]);
  git("init", "-q", "-b", "main");
  for (const [key, value] of [["user.name", "Test"], ["user.email", "test@example.com"], ["commit.gpgsign", "false"]]) git("config", key!, value!);
  git("remote", "add", "origin", origin);
  git("add", ".");
  git("commit", "-qm", "start");
  git("push", "-q", "origin", "main");
  const bin = join(work, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\necho "$1 $2 $4" >>"${work}/gh.log"\n[ "$2" = list ] && echo "[]"\nexit 0\n`, { mode: 0o755 });
  const run = Bun.spawnSync([process.execPath, "scripts/publish.ts", "proposals"], { cwd: repo, env: { ...process.env, SPECS_TOOLS: join(repo, "tools"), PATH: `${bin}:${process.env.PATH}` }, stdout: "pipe", stderr: "pipe" });
  expect(run.stderr.toString()).not.toContain("failed");
  expect(run.exitCode).toBe(0);
  const branches = git("ls-remote", "--heads", "origin").split("\n").map((line) => line.split("refs/heads/")[1]).sort();
  expect(branches).toEqual(["additions", "main", "person/edited", "removed/less"]);
  expect(git("log", "origin/main", "--format=%s").split("\n")).toEqual(["checked same", "start"]);
  expect(git("diff", "--name-only", "origin/main", "origin/removed/less").split("\n")).toContain("tools/less/generated.json");
  const log = readFileSync(join(work, "gh.log"), "utf8");
  expect(log.match(/^pr create/gm)).toHaveLength(3);
  expect(log.match(/^issue create/gm)).toHaveLength(3);
  expect(existsSync(join(origin, "refs"))).toBe(true);
});
