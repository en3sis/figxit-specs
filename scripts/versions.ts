import { generated, newer, source, tools, type Source } from "./lib";

type Lookup = (name: string) => Promise<string | undefined>;

async function get(url: string): Promise<any> {
  const response = await fetch(url, { headers: { "User-Agent": "figxit-specs" }, signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

let formulae: Promise<Map<string, string>> | undefined;

const LOOKUPS: Record<keyof Source["version"], Lookup> = {
  brew: async (name) => {
    formulae ??= get("https://formulae.brew.sh/api/formula.json").then((all) => new Map(all.map((formula: any) => [formula.name, formula.versions.stable])));
    return (await formulae).get(name);
  },
  cask: async (name) => (await get(`https://formulae.brew.sh/api/cask/${name}.json`)).version.split(",")[0],
  npm: async (name) => (await get(`https://registry.npmjs.org/${name}/latest`)).version,
  pypi: async (name) => (await get(`https://pypi.org/pypi/${name}/json`)).info.version,
  crate: async (name) => (await get(`https://crates.io/api/v1/crates/${name}`)).crate.max_stable_version,
  gem: async (name) => (await get(`https://rubygems.org/api/v1/gems/${name}.json`)).version,
  apt: async (name) => {
    const { entries } = await get(`https://api.launchpad.net/1.0/ubuntu/+archive/primary?ws.op=getPublishedBinaries&binary_name=${name}&exact_match=true&status=Published&distro_arch_series=https://api.launchpad.net/1.0/ubuntu/resolute/amd64`);
    return /^(?:\d+:)?(\d+(?:\.\d+)*)/.exec(entries[0]?.binary_package_version ?? "")?.[1];
  },
  github: async (name) => (await get(`https://api.github.com/repos/${name}/releases/latest`)).tag_name.replace(/^\D+/, ""),
};

export async function latest(version: Source["version"]): Promise<string | undefined> {
  const [kind, name] = Object.entries(version)[0] ?? [];
  return kind && name ? LOOKUPS[kind as keyof Source["version"]](name) : undefined;
}

export async function changed(): Promise<{ tool: string; checked: string | null; latest: string }[]> {
  const found = await Promise.all(
    tools().map(async (tool) => {
      const from = source(tool);
      if (from.read === "manual" || from.read === "man") return [];
      const checked = generated(tool)?.checked ?? null;
      try {
        const version = await latest(from.version);
        return version && (checked === null || newer(version, checked)) ? [{ tool, checked, latest: version }] : [];
      } catch (error) {
        console.error(`${tool}: ${(error as Error).message}`);
        return [];
      }
    }),
  );
  return found.flat();
}

if (import.meta.main) {
  const only = process.argv.slice(2);
  const list = only.length ? only.map((tool) => ({ tool })) : await changed();
  const jobs = Math.min(4, list.length);
  console.log(JSON.stringify(Array.from({ length: jobs }, (_, job) => list.filter((_, index) => index % jobs === job).map(({ tool }) => tool).join(" "))));
}
