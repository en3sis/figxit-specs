import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const ROOT = join(import.meta.dir, "..");
export const TOOLS = process.env.SPECS_TOOLS ?? join(ROOT, "tools");

export interface Source {
  version: { brew?: string; cask?: string; npm?: string; pypi?: string; crate?: string; gem?: string; apt?: string; github?: string };
  read: "cobra" | "clap" | "help" | "man" | "manual" | "aws" | "az" | "gcloud";
}

export interface Entry {
  commands?: Record<string, Entry>;
  options?: Record<string, Entry>;
  since?: string;
  until?: string;
}

export interface Generated extends Entry {
  name: string;
  checked: string;
}

export function json<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function tools(): string[] {
  return readdirSync(TOOLS).filter((name) => /^[\w@.+-]+$/.test(name) && existsSync(join(TOOLS, name, "source.json"))).sort();
}

export function source(tool: string): Source {
  return json<Source>(join(TOOLS, tool, "source.json"));
}

export function generated(tool: string): Generated | null {
  const path = join(TOOLS, tool, "generated.json");
  return existsSync(path) ? json<Generated>(path) : null;
}

export function newer(a: string, b: string): boolean {
  const parts = (version: string) => version.split(/[.-]/).map((part) => (/^\d+$/.test(part) ? Number(part) : -1));
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const difference = (x[i] ?? 0) - (y[i] ?? 0);
    if (difference) return difference > 0;
  }
  return false;
}

export async function run(command: string[], options: { cwd?: string; env?: Record<string, string>; quiet?: boolean; timeout?: number } = {}): Promise<{ code: number; out: string }> {
  const proc = Bun.spawn(command, { cwd: options.cwd ?? ROOT, env: { ...process.env, ...options.env }, stdin: "ignore", stdout: "pipe", stderr: options.quiet ? "ignore" : "inherit", timeout: options.timeout });
  const out = await new Response(proc.stdout).text();
  return { code: await proc.exited, out };
}

export async function must(command: string[]): Promise<string> {
  const { code, out } = await run(command);
  if (code !== 0) throw new Error(`${command.slice(0, 4).join(" ")} failed (${code})`);
  return out;
}
