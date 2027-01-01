import { createReadStream } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { labelKind } from "./activity.ts";

export function dollars(cost: number): string {
  return cost > 0 && cost < 0.00001 ? "< $0.00001" : `≈ $${cost.toFixed(cost < 0.01 ? 5 : 2)}`;
}

export async function monthlyToolCost(roots: string[], now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const until = now.getTime();
  const directories = new Set<string>();
  const records = new Set<string>();
  const total = { calls: 0, tokens: 0, cost: 0, unpriced: 0 };

  for (const root of roots) {
    try {
      directories.add(await realpath(root));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
  }

  for (const dir of directories) {
    const files = await readdir(dir, { recursive: true, withFileTypes: true });
    for (const file of files) {
      if (!file.isFile() || !file.name.endsWith(".jsonl")) {
        continue;
      }
      const path = join(file.parentPath, file.name);
      try {
        if ((await stat(path)).mtimeMs < start) {
          continue;
        }
        const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
        for await (const line of lines) {
          if (!line.includes(labelKind)) {
            continue;
          }
          let entry;
          try {
            entry = JSON.parse(line);
          } catch {
            continue;
          }
          if (entry?.type !== "usage" || entry.kind !== labelKind || typeof entry.id !== "string") {
            continue;
          }
          const time = Date.parse(entry.timestamp);
          const key = `${entry.timestamp}:${entry.id}`;
          if (!Number.isFinite(time) || time < start || time > until || records.has(key)) {
            continue;
          }
          records.add(key);
          total.calls++;
          const tokens = entry.usage?.totalTokens;
          const cost = entry.usage?.cost?.total;
          if (typeof tokens === "number" && Number.isFinite(tokens) && tokens >= 0) {
            total.tokens += tokens;
          }
          if (typeof cost === "number" && Number.isFinite(cost) && cost > 0) {
            total.cost += cost;
          } else {
            total.unpriced++;
          }
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          throw error;
        }
      }
    }
  }
  return total;
}
