// Restores the committed version of any pool that shrank too much after
// pool:build, so a bad rebuild never reaches the schedules.
//
// Usage: pnpm pool:guard [--max-drop=0.1]
//
// Meant for CI: Deezer hides the preview of Brazil-only tracks from IPs
// outside Brazil, and a Deezer outage can drop whole artists. Either way the
// rebuilt pool loses songs; this keeps the last good one instead.

import { execFileSync } from "node:child_process";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { CategoryPool } from "@/lib/game/pool";

import { POOLS_DIR, ROOT_DIR } from "./lib/catalog-file";

function committedPool(file: string): string | null {
  const relative = path.relative(ROOT_DIR, file).split(path.sep).join("/");
  try {
    return execFileSync("git", ["show", `HEAD:${relative}`], {
      cwd: ROOT_DIR,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

async function main() {
  const dropArg = process.argv.find((a) => a.startsWith("--max-drop="));
  const maxDrop = dropArg ? Number(dropArg.slice("--max-drop=".length)) : 0.1;
  if (!(maxDrop >= 0 && maxDrop < 1)) throw new Error(`Invalid --max-drop: ${dropArg}`);

  const files = (await readdir(POOLS_DIR)).filter((f) => f.endsWith(".json")).sort();
  let restored = 0;
  for (const name of files) {
    const file = path.join(POOLS_DIR, name);
    const before = committedPool(file);
    if (before === null) {
      console.log(`  ${name}: new pool, kept`);
      continue;
    }
    const oldPool = JSON.parse(before) as CategoryPool;
    const newPool = JSON.parse(await readFile(file, "utf8")) as CategoryPool;
    const oldCount = oldPool.songs.length;
    const newCount = newPool.songs.length;
    const ratio = oldCount === 0 ? 1 : newCount / oldCount;
    const label = `${name}: ${oldCount} → ${newCount} songs`;
    if (ratio < 1 - maxDrop) {
      await writeFile(file, before);
      restored++;
      console.warn(`  ⚠ ${label} (-${Math.round((1 - ratio) * 100)}%): restored the committed pool`);
    } else {
      console.log(`  ${label}`);
    }
  }
  console.log(`\n${restored} pool(s) restored, ${files.length - restored} kept.`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
