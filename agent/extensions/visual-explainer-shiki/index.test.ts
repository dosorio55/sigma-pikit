import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ExtensionAPI, ExtensionContext, ToolCallEvent } from "@earendil-works/pi-coding-agent";
import { defaultTreeAdapter as tree, parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import shiki from "./index.ts";

function excerptTexts(html: string): string[] {
  function collect(node: DefaultTreeAdapterTypes.ChildNode): string {
    if (tree.isTextNode(node)) return node.value;
    if (tree.isElementNode(node)) return node.childNodes.map(collect).join("");
    return "";
  }

  return parseFragment(html).childNodes.filter(tree.isElementNode).map(collect);
}

const source = [
  '<pre tabindex="0" aria-label="Example"><code class="language-tsx">\n\tconst x = &lt;div&gt;&amp;&lt;/div&gt;;  \n\n</code></pre>',
  '<pre><code class="language-ts">const x: number = 1;</code></pre>',
  '<pre><code class="language-unknown">unchanged</code></pre>',
  '<code class="language-ts">inline</code>',
  '<pre><code class="language-ts"><em>already marked up</em></code></pre>',
].join("\n");

test("highlights opted-in code before render without changing excerpt text or other markup", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "sigma-shiki-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const directory = join(root, "diagrams");
  const override = process.env.VISUAL_EXPLAINER_OUTPUT_DIR;
  delete process.env.VISUAL_EXPLAINER_OUTPUT_DIR;
  t.after(() => {
    if (override !== undefined) process.env.VISUAL_EXPLAINER_OUTPUT_DIR = override;
  });
  mkdirSync(directory);
  const file = join(directory, "example.src.html");
  const outside = join(root, "outside.src.html");
  writeFileSync(file, source);
  writeFileSync(outside, source);
  symlinkSync(outside, join(directory, "link.src.html"));

  type Hook = (event: ToolCallEvent, ctx: ExtensionContext) => Promise<unknown>;
  let hook!: Hook;
  shiki({
    on(name: string, handler: Hook) {
      assert.equal(name, "tool_call");
      hook = handler;
    },
    getSettings: () => ({ visualExplainer: { outputDir: directory } }),
  } as unknown as ExtensionAPI);

  const call = (toolName: string, action: string, path: string) => hook(
    { type: "tool_call", toolCallId: "test", toolName, input: { action, path } },
    { cwd: root } as ExtensionContext,
  );

  assert.equal(await call("edit", "render", file), undefined);
  assert.equal(await call("visual_explainer", "prepare", file), undefined);
  assert.equal(await call("visual_explainer", "render", "../outside.src.html"), undefined);
  assert.equal(await call("visual_explainer", "render", "link.src.html"), undefined);
  assert.equal(readFileSync(file, "utf8"), source);
  assert.equal(readFileSync(outside, "utf8"), source);

  assert.equal(await call("visual_explainer", "render", "example.src.html"), undefined);
  const updated = readFileSync(file, "utf8");
  assert.match(updated, /<pre tabindex="0" aria-label="Example"><code class="language-tsx">[\s\S]*?color:light-dark\(/);
  assert.match(updated, /<pre><code class="language-ts">[\s\S]*?color:light-dark\(/);
  assert.ok(updated.endsWith(source.slice(source.indexOf('<pre><code class="language-unknown">'))));
  assert.deepEqual(excerptTexts(updated), excerptTexts(source));

  assert.equal(await call("visual_explainer", "render", file), undefined);
  assert.equal(readFileSync(file, "utf8"), updated);
});
