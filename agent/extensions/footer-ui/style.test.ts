import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readFooterStyle, writeFooterStyle } from "./style.ts";

test("new sessions use the saved footer style, defaulting to native", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-footer-style-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "footer-style");

  assert.equal(readFooterStyle(path), "native");
  writeFooterStyle(path, "claude");
  assert.equal(readFooterStyle(path), "claude");
  writeFooterStyle(path, "native");
  assert.equal(readFooterStyle(path), "native");

  writeFileSync(path, "unknown");
  assert.equal(readFooterStyle(path), "native");
});
