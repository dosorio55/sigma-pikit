import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { monthlyToolCost } from "./cost.ts";

test("counts current-month usage once across overlapping roots and forked sessions", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "sigma-tool-cost-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fork = join(root, "fork");
  mkdirSync(fork);
  const now = new Date(2026, 6, 14, 12);
  const first = new Date(2026, 6, 1);
  const previous = new Date(first.getTime() - 1);
  function usage(id: string, timestamp: Date, totalTokens: number, total: number) {
    return { type: "usage", kind: "sigma-tool-label", id, timestamp: timestamp.toISOString(),
      usage: { totalTokens, cost: { total } } };
  }
  function writeLog(path: string, entries: object[]) {
    writeFileSync(path, entries.map((entry) => JSON.stringify(entry)).join("\n"));
    utimesSync(path, now, now);
  }
  const shared = usage("shared", first, 20, 0.00002);
  writeLog(join(root, "base.jsonl"), [shared, usage("last-month", previous, 100, 1)]);
  writeLog(join(fork, "fork.jsonl"), [shared, usage("unpriced", now, 10, 0),
    { ...usage("other-kind", now, 100, 1), kind: "different-feature" },
    usage("future", new Date(now.getTime() + 1), 100, 1)]);

  assert.deepEqual(await monthlyToolCost([root, fork, root, join(root, "missing")], now),
    { calls: 2, tokens: 30, cost: 0.00002, unpriced: 1 });
});
