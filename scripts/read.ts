import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { run } from "./lib";

const MINUTES = 60_000;
const [out, ...names] = process.argv.slice(2);
if (!out || !names.length) {
  console.error("Usage: bun scripts/read.ts <folder> <tool>…");
  process.exit(2);
}

const figxit = (process.env.FIGXIT ?? "figxit").split(" ");
mkdirSync(out, { recursive: true });
let failed = 0;
for (const tool of names) {
  const { code, out: text } = await run([...figxit, "specs", "read", tool], { timeout: 30 * MINUTES });
  if (code === 0) {
    await Bun.write(join(out, `${tool}.json`), text);
    console.log(`${tool} ${JSON.parse(text).checked}`);
  } else failed++;
}
if (failed === names.length) process.exit(1);
