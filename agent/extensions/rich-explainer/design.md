# Rich Explainer — design and research handoff

**Status:** Design only; no implementation authorized or started as of 2026-12-23.
**Working name:** `rich-explainer` (provisional).
**Target:** Sigma extension at `agent/extensions/rich-explainer/`, independently installable.
**Purpose of this document:** Resume this project with zero prior conversation context. It records the motivation, research, proposed architecture, competing approaches, implementation boundaries, and open questions. Recheck upstream versions and APIs when implementation begins.

## 1. The actual user problem

The owner uses Pi Code in Herdr and likes the way ChatGPT explains technical systems: a direct answer, natural prose, a diagram or table at exactly the point it makes something easier to understand, and then more prose referring to the preceding visual. The goal is faster comprehension of code, not a document generator or more verbosity.

A concrete use case is reasoning about the alarm pipeline: events enter Redis Streams; alarm analysis produces transitions; independent consumers deliver to Sofia API/PostgreSQL and Azure Data Explorer (ADX). An explanation should introduce the stream, show a small branch diagram with the relevant events/workers, then explain acknowledgements and retries in the same conversation. Another recurring use case is understanding source-code execution, asynchronous callbacks, state changes, or a proposed diff with real code next to each relevant step. Data-model relations, small comparisons and quantitative charts are other good cases.

The user previously tried Visual Explainer, Archify and similar skills. A standalone HTML page can be beautiful for a large architecture review, but it breaks the narrative flow and is disproportionate for ordinary questions. The user explicitly does not want that to be the default. They installed Pi Rich Content, which proved that Pi can display richer content inline, but found the diagram aesthetic unsatisfying. HTML alone is not good design, and generating complete HTML/CSS for every figure wastes output tokens.

Desired experience:

```text
Pi: The stream stores the event once. Each consumer group tracks delivery separately.

          [a compact, well-designed flow diagram inline]

Pi: Notice that the ADX worker has its own pending state. If ADX is down,
    Sofia can acknowledge independently. This is the important difference...
```

Not: "I generated a report; open this file." Not: five figures for a one-sentence clarification. Not: a mandatory visual response format or fixed template.

## 2. Separate the three responsibilities

| Layer | Responsibility |
| --- | --- |
| Narrative Technical Explainer skill | Decides what to communicate, in what order, at what depth, and whether a visual is justified. |
| Visual Explainer (Nico Bailon) design kit/compiler | Converts concise declarative visual source into consistently styled HTML/SVG using reusable assets. |
| Pi Rich Content / Sigma integration | Detects inline visual source, schedules rendering, rasterizes to a terminal-compatible image, caches/repaints, and preserves normal conversation flow. Herdr is the terminal environment, not the HTML compiler. |

Keep these concerns independent. The skill is already being developed; the new extension should not reinvent it or impose its own verbosity. Pi should continue to emit ordinary Markdown, code fences, tables, Mermaid or text whenever those are sufficient.

## 3. Narrative behavior to preserve

The separate skill is named `narrative-technical-explainer`. Its intent is a natural explanation from a knowledgeable teammate, not a report generator. It already has automatic adaptive levels, inspired by the flexible intensity of other agent skills (e.g. Caveman/Ponytail), but not rigid modes or mandatory sections:

- **Light:** resolve the specific doubt directly; a sentence can be enough; visual/code only if helpful.
- **Medium:** causal explanation, relevant context, concrete examples, and focused visual/code where it reduces effort.
- **Deep:** build a complete relevant mental model, with execution order, relationships, state changes, tradeoffs, failure cases and progressive detail where necessary.

Select based on the actual question and the reader's existing knowledge, not the system's inherent complexity or the prompt length. A follow-up about a complex architecture may be Light. Never announce the level or prescribe a number of sections/charts. Honor an explicitly requested depth. Move between levels naturally.

Tell the story in actual runtime order, from the relevant entry point; zoom out for orientation and zoom in where it matters. Follow a concrete event, record, key or ID across states where useful. For bugs and changes, compare equivalent before/after states and distinguish what changed from what did not. Explain causality, not just component inventories. Put the smallest real code excerpt at the step where it matters. Inspect source before asserting implementation details; preserve actual names, values, symbols and references. Distinguish observed facts, inference and proposed examples. Distinguish delivery, processing, acknowledgement and persistence. Explain ordering, retries, concurrency and failures only when relevant.

Use prose for simple answers; tables for genuine comparisons; flow/sequence diagrams for execution and async boundaries; records/JSON for data/state; charts for quantitative patterns; relationship diagrams for data models; focused code for implementation. Place the visual beside the paragraph introducing it, then continue explaining from it. Avoid duplicating information across three formats. No external files, viewers or reports by default. If a rich format is unavailable, choose a readable alternative. The current skill explicitly prefers existing Rich Content Markdown, Mermaid and local inline images; it does not pretend arbitrary HTML can already be rendered inline. Update that guidance only after the new capability exists and is discoverable. Full-page Visual Explainer remains available for explicitly requested deliverables.

## 4. Upstream research: Pi Rich Content

### Provenance and availability

- npm: [@orbit-labs-ai/pi-rich-content](https://www.npmjs.com/package/@orbit-labs-ai/pi-rich-content)
- Pi package directory: [pi.dev/packages/@orbit-labs-ai/pi-rich-content](https://pi.dev/packages/@orbit-labs-ai/pi-rich-content).
- Current public upstream: [Orbit-Labs-AI/Orbit-in-Pi](https://github.com/Orbit-Labs-AI/Orbit-in-Pi), package in [Pi/pi-rich-content](https://github.com/Orbit-Labs-AI/Orbit-in-Pi/tree/main/Pi/pi-rich-content).
- [Architecture guide](https://github.com/Orbit-Labs-AI/Orbit-in-Pi/blob/main/Pi/pi-rich-content/docs/architecture.md). Research also saw the revision `68b95a0af88e22113513f8a4db9b1745c9801b6c`; verify the package/version/commit match before pinning.
- Research snapshot on 2026-12-23: package manifest and Pi directory both showed 0.1.0, MIT, Node >=22.19.0, `puppeteer-core` 26.2.0, `grok-mermaid` 0.2.3 and dev/vendor Mermaid 12.4.1. Check the installed version locally; upstream is changing rapidly.
- Install command: `pi install npm:@orbit-labs-ai/pi-rich-content`. The user already installed it; do not reinstall or modify their settings without approval.
- Earlier in the conversation, a previous project/repository (referred to as PiBridge Content / Pi Rich Content, with an older Orbit-Tools location) became unavailable, and the user asked if the package disappeared and whether code could be recovered. The exact reason for that disappearance or rename was not established. Do not claim deletion motives, continuity or licensing without evidence. Current source is accessible in the monorepo. If a URL disappears again, consult the npm registry's package metadata and versioned tarball, Pi package directory, and any previously installed copy; verify identity, version/integrity and licenses. CDN (content delivery network) such as jsDelivr can serve versioned npm files/assets, not proof of a Git repository's availability or an authoritative archive of its complete history. Example asset URL in package manifest: `https://cdn.jsdelivr.net/npm/@orbit-labs-ai/pi-rich-content/assets/screen.dark.png`. There is no need to depend on a CDN during rendering.

### Confirmed current functionality vs proposed functionality

Rich Content decorates the existing Pi transcript: math, Mermaid diagrams, framed tables/code, basic HTML, standalone local image thumbnails, attachments and optional interactive artifact viewer. It offers a private Chrome/Chromium side viewer for local documents or generated HTML via `artifact(html)`. Existing HTML rendering is not a guarantee of full browser-rendered arbitrary HTML fragments inline; the side viewer is not the desired transcript experience. The new proposal is a distinct block type that reuses its image pipeline.

Mermaid is currently drawn in its own offline Chrome worker; do not conflate this with Visual Explainer's Pele-based Mermaid-to-SVG compiler. Terminal image transport uses Kitty graphics/Unicode placeholders where supported; other terminals can fall back to text. Upstream explicitly documents support for Ghostty, Kitty and Rex; Herdr must be verified in the user's environment (they report seeing inline images, but expansion/click behavior was unsatisfactory). Click support depends on mouse handling and fullscreen mode. Do not promise zoom, selection or interaction just because the renderer produces an image.

Useful existing commands/settings: `/rich settings`, `/rich demo [math|blocks]`, `/rich source`, `/rich copy`, `/rich preview`, `/rich export`, `/rich setup`, `render.diagrams`, `render.html`, `render.images`, `render.layout`. Verify exact names for installed version. Upstream's optional artifact settings `artifacts.libraries` and `artifacts.picture` are separate from our proposed offline inline pipeline. The side viewer may allow nearby-file reads and approved CDN hosts for generated HTML; this is not a permission model we should blindly inherit.

### Code map (inspected architecture guide and selected source files)

All paths relative to `Pi/pi-rich-content/`:
- `src/extension.ts` registers Pi events, commands, shortcuts.
- `src/app/session.ts`: TUI-only RichSession owns feature lifecycle and cleanup; viewer is lazy.
- `src/markdown/adapter.ts`: receives MarkdownTransformContext; tracks message type, streaming state, available width, terminal geometry/capabilities and theme. Binds native Markdown hooks; reuses components and schedules repaint. Source stays unchanged. Streaming completion revisits blocks; private Pi APIs are wrapped/checked. Click mapping uses image IDs and optional openVisual callback.
- `src/markdown/markdown-hooks.ts`, `src/markdown/block-renderer.ts`, `src/markdown/inline-renderer.ts`, `src/markdown/render-frame.ts`, `src/markdown/repaints.ts`: inspect exact hook contracts and block dispatch here before editing. The adapter constructs a BlockRenderer and FormulaRenderer.
- `src/pictures/worker-queue.ts`: WorkerQueue owns admission, bounded pending jobs and bytes, priority/visibility, deduplication, attempts, timeout, cancellation, retirement, and byte-bounded cache. Admission precedes file reads. `fingerprint(request)` hashes the validated snapshot. Do not duplicate queues or render synchronously in Markdown.
- `src/terminal/kitty.ts` and terminal layer: image IDs, Kitty transfer, pixel/byte budgets, placeholder rows and writer. `src/markdown/selection.ts`: copy roles preserve original content.
- `src/browser/page-server.ts`, `src/browser/page.ts`, `src/browser/pages.ts`, `src/viewer/session-viewer.ts`: separate viewer lifecycle, page assets, private Chrome, navigation, stream/input, window eviction. Keep arbitrary inline rendering isolated from interactive/attached pages.
- `src/settings.ts`: defaults, parsing, presentation. `architecture.json`: module dependency rules. Inspect before reusing code.
- Upstream test references: `test/integration/session-hooks.test.mjs`, `streaming.test.mjs`, `kitty-lifecycle.test.mjs`, `visual-scheduling.test.mjs`, `pages-lifecycle.test.mjs`, `pages.test.mjs`, `test/package/visual-mermaid.test.mjs`. Reuse their contracts where applicable: streamed and one-shot results agree, shutdown cannot leave hooks or workers, pixels survive resize, copy returns original content, visible work progresses without starvation.

Existing rendering path: Markdown adapter -> block detection (complete fence) -> bounded worker queue/cache -> diagram worker (offline Chromium) -> notify/repaint -> terminal pixel uploads and placeholder cells. Pending work may show text or a pending preview; completed images replace the corresponding block without replacing the message. This is the infrastructure worth reusing; inspect actual public/private extension points rather than assuming it exposes an API.

## 5. Upstream research: Visual Explainer

The specific project is [nicobailon/visual-explainer](https://github.com/nicobailon/visual-explainer), MIT. It is an agent skill/package for styled HTML visual explanations, diagrams, tables, diff reviews, plans, recaps, slides and more, not an inline terminal engine. It already has a native Pi `visual_explainer` tool. Links:
- [README](https://github.com/nicobailon/visual-explainer/blob/main/README.md)
- [SKILL.md](https://github.com/nicobailon/visual-explainer/blob/main/plugins/visual-explainer/SKILL.md)
- [kit reference](https://github.com/nicobailon/visual-explainer/blob/main/plugins/visual-explainer/references/kit.md)
- [compiler render.mjs](https://github.com/nicobailon/visual-explainer/blob/main/plugins/visual-explainer/kit/render.mjs)
- [kit folder](https://github.com/nicobailon/visual-explainer/tree/main/plugins/visual-explainer/kit)
- Related references in `plugins/visual-explainer/references/`: style-guide.md, diagrams.md, motion.md, machines.md, plans.md. Read current versions before implementing.

The user specifically asked whether we could reuse its MJS render stage and styles, not simply send arbitrary HTML to Chromium. Answer: yes, there is a concrete reusable compiler boundary.

### Actual compiler API (source inspected 2026-12-23)

The source format is a `.src.html` with a `<html data-register="...">` register and a single marker `<link rel="stylesheet" href="kit.css" data-ve-kit>`. The compiler inserts the shared kit instead of requiring the model to emit all CSS, script, font links, SVG definitions, and drawing conventions. It expands custom tags to SVG/HTML, checks errors, numbers figures and references. `kit.css` styles plain HTML as well as diagram nodes, edge types, tables, chips, KPIs, etc. Registers are `instrument` (default), `blueprint`, `paper`, `editorial`.

**Important discovery: the MJS file exports in-process functions.** Verified signatures (not proposed):
- `renderPage(source, { sendBack = false, root = process.cwd(), models = true } = {})` returns HTML, kit flag, errors, warnings and report.
- `prepareRenderedHtml(html)`: host preparation stage; inspect exact transformations and decide what the inline pipeline needs.
- `renderPageForHost(html, { root, filename, sendBack = false, models = true })`: handles plan or ordinary page, checks errors, returns compiled HTML and metadata; not necessarily the best fit for fragments.
- `reportPage(html)`, `reportLine(report)`, `readSourcePath(input, dir)`.
- `render.mjs` imports `html.mjs`, `flow.mjs`, `machine.mjs`, `ask.mjs`, `tags.mjs`, vendored `vendor/pele.mjs`, and `../plan/render.mjs`; copying one file alone will not work. The upstream implementation describes itself as dependency-free at install time because Pele is vendored; that is not zero CPU/heap at runtime. Audit transitive modules before deciding how to package.
- Full CLI: `node render.mjs page.src.html [-o page.html] [--root <repo>] [--lint] [--open] [--no-check]`. It reads source, compiles, writes atomically, normally runs `look.mjs` visual browser checks on ordinary kit pages, and can launch an external browser. Native Pi uses `visual_explainer` prepare -> render with a source path. These whole-page workflows are intentionally *not* our default inline path.
- Prefer lazy import of the in-process compiler in the rendering worker, rather than spawn Node for every block, write repeated source/final files, run the full visual checking process and open a viewer. The output is a final HTML document in memory, then Chromium takes an image of the relevant figure. It may be kept privately for troubleshooting or an explicit open/export action only.
- **Security: the upstream API defaults `models: true`, and some flow/machine sources can invoke model code. Never pass this default for transcript content. Explicitly use `models: false`; disallow model/script tags and arbitrary code in the inline grammar. The CLI's default cannot simply be treated as safe.** `sendBack: false` for static figures. Audit all tag expansion and imported modules. Do not expose host paths or execute repo modules.
- The compiler inserts Google Fonts stylesheet/preconnect links; a nominally self-contained HTML page is not necessarily fully network-independent. Ensure the inline pipeline denies all remote requests and uses local, appropriately licensed fonts or system fallback. If vendor fonts, preserve notices; don't fetch at first render.

### Compact authoring: the confirmed token-saving mechanism

This is stronger than just sharing CSS: actual declarative tags produce charts/flows without the model writing SVG coordinates, layout and styles. The docs call these data tags. Examples and capabilities:
- `<ve-flow>` with `<ve-node id="..." at="column row">` and `<ve-edge from="..." to="..." label="..."/>` arranges a grid without per-node SVG geometry. A `<ve-flow auto>` can use computed Mermaid-like layout via Pele; validate exact syntax and limits.
- `<ve-bars>` / `<ve-bar>`, `<ve-waffle>`, `<ve-stack>` expand into labeled data SVGs.
- `<pre class="mermaid" aria-label="...">` can be converted by the compiler's vendored Pele renderer to plain, styled SVG on kit pages; responsive wide and narrow layouts are attempted. This offers an alternate way to improve Mermaid appearance without abandoning Mermaid authoring. It is not identical to Rich Content's own Mermaid engine and supported syntax may differ.
- Lower-level SVG primitives: `ve-n` node group with `sh` shape and optional `sub`, `ve-e` edge with optional `is-hot`/`is-async`, `ve-el` labels, `ve-bnd` boundaries, `ve-tag` labels; shared defs and themed CSS. Use when declarative tags lack expressiveness.
- HTML tables in `.ve-table`, metrics in `.kpis` / `.kpi`, `.chip` status labels, `.cases` small multiples, `.frame` for figures. Actual markup semantics and text limits are documented in kit.md.
- Motion/interactive features (`ve-steps`, `data-s`, `data-ref`, replay, `ve-ask`) are designed for pages. Static images cannot carry their behavior; defer interactivity, render a stable state only, and use optional HTML viewer for truly interactive visuals.
- CSS tokens (design variables) are not language-model tokens. Preinstalled CSS, fonts, SVG and compiler work save model *output* tokens by avoiding repeated detailed markup, while local Chromium work still consumes time/CPU/RAM. A large skill reference or tool schema can consume *input* tokens; don't preload all Visual Explainer docs into every turn. Measure total context and output instead of inventing a percentage reduction or claiming the upstream has a magic tokenizer. Use small capability docs/examples only when necessary.

## 6. Proposed user-facing format

A dedicated, closed Markdown fence (name provisional: `visual`) in an assistant answer. No separate tool invocation, file generation or screenshot upload is required from the model for routine visuals. Keep source in original transcript and use it for replay/copy/fallback. The parser sees complete supported fences in assistant text only. Existing Mermaid, Markdown and code fences continue to work.

Illustrative answer using real upstream custom-tag syntax (the `visual` fence itself is proposed, not implemented):

````markdown
Redis stores one event. Both consumer groups can process it independently.

```visual
<figure>
  <ve-flow label="One event delivered to two independent consumers">
    <ve-node id="stream" at="2 1" key>Redis Streams</ve-node>
    <ve-node id="api" at="1 2" sub="Sofia API">Postgres worker</ve-node>
    <ve-node id="adx" at="3 2">ADX worker</ve-node>
    <ve-edge from="stream" to="api" label="deliver"/>
    <ve-edge from="stream" to="adx" label="deliver" async/>
  </ve-flow>
  <figcaption>One stream, separate consumer-group progress.</figcaption>
</figure>
```

If ADX fails, Sofia can still acknowledge its own delivery. The event stays
pending for ADX, not for both groups.
````

This is an illustrative simplified architecture, not a verified source-code description of the owner's production system. Confirm the graph positions, label lengths and compiler schema with a real smoke test. An earlier discussion used invented classes such as `flow`, `node`, `arrow`, `branch` as a conceptual sketch only. Prefer real `ve-*` tags and compiler-supported markup rather than treating those classes as upstream APIs.

Other sample fragment:
```html
<figure>
  <ve-bars unit="ms" max="9" label="Illustrative hit and miss latency">
    <ve-bar value="1" hot>hit</ve-bar>
    <ve-bar value="9">miss</ve-bar>
  </ve-bars>
  <figcaption>Example numbers, not measurements.</figcaption>
</figure>
```

For visual comparisons, use .ve-table or minimal styled HTML. Avoid giant full-document headings, page nav, footers, empty captions and duplicate prose. Inside a figure, design constraints are readability, relevant labels, enough contrast, visual semantics, actual viewport width and no decorative clutter. The default aesthetic should feel like a compact inline figure, not a screenshot of a website with margins. Use terminal theme where possible. HTML is an escape hatch for visuals the declarative vocabulary cannot express, not permission to run arbitrary JavaScript. Keep the visual vocabulary extensible.

## 7. Proposed architecture / execution order

```text
Pi assistant response (ordinary Markdown + closed visual fence)
  -> transcript renderer recognizes visual block, keeps original text
  -> detect capabilities, streaming completeness, viewport/theme
  -> bounded cache lookup / worker admission
  -> lazy import pinned Visual Explainer compiler + kit
  -> validate fragment; wrap in minimal html/head/body/main and marker
  -> renderPage(source, { models: false, sendBack: false, ... })
  -> final HTML/SVG in memory, compiler errors surfaced if any
  -> isolated offline Chromium page (existing infrastructure if possible)
  -> stable layout at target terminal pixel width, capture figure bounds
  -> PNG bytes + dimensions -> byte-bounded cache
  -> Rich Content repaint + Kitty placeholder/image transport
  -> continuation prose stays in transcript as ordinary text
```

Use a minimal wrapper from the plugin (not the model), with one kit marker, theme/register, and enough context for compiler validation. Adapt CSS for a standalone figure (no page-width header/nav or unneeded padding); preserve upstream visual semantics. Investigate `prepareRenderedHtml` for final host adjustments. Do not duplicate the kit in every prompt or on every re-render. Prefer in-memory HTML; controlled temporary files only if an API requires them and clean them up. Capture the visual itself, not browser chrome or a giant page. Wait for bounded layout/font readiness with deterministic static state. Size for readable labels, avoid blindly downscaling wide diagrams; consider narrow layout/scroll/zoom separately.

Use a cache key based on validated fragment, compiler/kit version, theme/register, pixel geometry/scale and relevant rendering settings. No source dumps in logs or network. Repaint on completion only, dedupe pending jobs, prefer visible work without starving older jobs, retire old-size jobs on resize. Keep original message content intact for copy, session history, model context and accessibility/fallback. A picture is client display, not an extra image returned to the model every time. No tool-result image loop. Provide native fallback (raw source optionally available, readable textual summary or ordinary code/Markdown) when compile fails, browser is missing, unsupported terminal or limits exceeded. Avoid crashing or blocking the transcript. No repair-model call by default.

## 8. Integration options (decision not finalized)

A. **Extend/fork Pi Rich Content (earlier recommended path if private hooks are needed).** Add a new block renderer/worker request type next to Mermaid and reuse queues, cache, image upload, selection and click mapping. Least duplicate infrastructure, but upstream/private API coupling; need pinned revision, license notices, rebasing strategy and control of package distribution. If this path replaces the upstream package, never load both renderer hooks at once; make installation instructions and migration explicit. Keep patch narrow, do not import the entire Orbit suite into Sigma.

B. **Independent Sigma companion extension (preferred packaging goal if technically possible).** Register a supported Pi/Rich Content hook or provider for the new block type; reuse image transport/queue via a documented adapter or upstream contribution. The user's plugins remain opt-in individually. Research whether there is an actual public plugin API; no such integration API was established in this investigation. Avoid monkey-patching two private Markdown implementations or detecting the extension by arbitrary filesystem walks. If only private hooks exist, favor narrow upstream patch/fork over a fragile competing renderer.

C. **Tool-based HTML -> image -> existing standalone image markdown.** Fastest proof of concept without intrusive Markdown hooks: compile/render a small figure, then let Rich Content display a local image link in the conversation. Requires tool calls (potentially extra model latency/context), controlled files, image association/cleanup, and ensuring the generated image lands in the desired message ordering. Could validate visual quality before investing in full fence rendering. Not the preferred final UX if it makes every figure a separate tool interaction. Do not silently use arbitrary paths or screenshot a whole page.

D. **Mermaid-only upgrade.** Use Visual Explainer kit/Pele SVG for existing Mermaid fences with themed rendering. Small, good token economy, familiar model source; not enough for rich tables, charts, custom figures and layout freedom. Could be an independent first milestone, not a replacement for compact HTML/ve-tags.

E. **Full Visual Explainer CLI per figure.** Technically possible using source + render.mjs -> final HTML -> browser; excessive process startup, file churn and browser checks for tiny visuals. Not recommended as normal pipeline. Keep full tool for explicitly requested standalone documents.

Do not force a new JSON DSL initially: the upstream already provides compact declarative HTML, CSS and charts. Revisit a small schema if needed for strict validation or token profiling. Provide raw trusted-format HTML/SVG escape hatch only within an explicitly constrained renderer.

No fork, implementation or dependency update was approved in this design phase. The owner asked to preserve the investigation on a new Sigma branch so it can be resumed later. Before implementing, confirm A vs B (possibly prototype C or D first) and discuss limits/resources.

## 9. Sigma integration and non-negotiable lightness

Read Sigma's root AGENTS.md first. It requires English docs/code comments/commits, independent extensions under `agent/extensions/<name>/index.ts`, TypeScript check via `npm run check`. Current package manifest discovers `./agent/extensions/*/index.ts`. This folder intentionally has only design.md, so no extension is registered.

The user values Pi's light idle RAM and CPU vs OpenCode and Claude Code much more than disk size. Required before coding if any approach adds residency, polling, eager dependencies or indirect persistent costs: explicitly warn the owner about the concrete cost and get their decision. This is not permission to silently keep Chromium alive to save launch time.

Proposed idle declaration (must verify before claiming): no new browser/worker processes, intervals, watchers, servers, connections or eager compiler imports while unused. Only the minimal capability/hook registration needed by the chosen integration. Reuse an existing queue/worker when safe; otherwise spawn lazily for actual render and close promptly. A bounded burst lease, if necessary, must be explicit, measured, cancellable, and approved by the owner; never leave Chromium alive indefinitely. Respect session shutdown, abort, reload, tab/viewer close and errors. Limit pending job count, bytes, source size, nodes/edges, pixels, render time and cache bytes; no repeat disk I/O or scanning in message_update/context/before_agent_start. Cache metadata; only load active profile resources. Set actual thresholds after measurements. A memory cache retained between visual uses must be bounded and disclosed in README. The existing Rich Content may itself have baseline idle costs; measure baseline vs integration rather than claiming the whole stack has no processes.

Existing Sigma extension `visual-explainer-shiki`: independently installable; `agent/extensions/visual-explainer-shiki/index.ts` intercepts `visual_explainer` tool_call with `action: render` and path (not HTML/filename), checks output jail, reads only eligible source, lazily imports highlighter to transform escaped TypeScript/TSX code blocks, checks for source changes and atomically writes. `highlight.ts` handles highlighting; Shiki loads on demand and is disposed. CLI renders do not trigger this hook; the new direct compiler route won't either. Do not change or break it; optionally reuse the pure highlighting helper on fragment content after checking compatibility and only if needed. No mandatory Shiki path for diagrams. Existing full-page Visual Explainer behavior should continue unchanged.

## 10. Security, privacy, compatibility and licensing

- Assistant-generated HTML is untrusted data. Start with a small allowlist of needed tags/attributes and safe CSS/SVG; deny scripts, event handlers, inline model execution, iframe/object/embed, navigation, external fetches, file URLs, forms, unsafe CSS url/import and remote font requests. Validate again after expansion and isolate Chromium; trusted upstream kit scripts only if strictly necessary and audited. Consider disabling JS entirely for static figures; not every upstream feature will work then. Keep CSP/request interception and no browser profile, credentials, cookies, workspace or unrelated file access; use memory or empty confined temp root. No unsandboxed browser flags by default. No user/assistant source should trigger process/script execution or path reads. models:false is necessary but not sufficient.
- Disable network for inline rendering, including CDN/Google Fonts. Use local system font or versioned licensed vendor assets. Use explicit offline behavior even if upstream artifact viewer allows CDN or nearby file reads.
- Preserve MIT attribution for both projects and all applicable third-party notices, fonts, scripts, Pele, Mermaid and any reused terminal code. Pin versions/commits, check licenses of transitive assets, document exact provenance and update/reference procedure. Do not copy giant upstream source trees blindly; if using external installed packages, document compatibility/absence behavior.
- Pi/Herdr environment: test native Linux, actual user's WSL if relevant, supported graphics capability and fullscreen/mouse interactions. Browser discovery should be lazy and use approved local Chrome/Chromium; no auto installation or network on startup. Support readable fallback without it. Terminal resizing, scrolling, reload, narrow columns and light/dark themes must work. The screenshot cannot itself support text selection, animation, clickable branches or charts; preserve source and optionally open compiled artifact on explicit gesture (subject to secure viewer constraints). Herdr zoom behavior remains a separate capability question. Don't require changes to Herdr unless actual tests identify a missing feature.
- No changes to Pi model provider, token quota, sessions, agents or unrelated Sigma settings/extensions.

## 11. Implementation plan for later (proposed, not executed)

1. Re-read AGENTS.md and this handoff. Confirm target Pi version, installed Rich Content/Visual Explainer versions, Herdr/terminal capability, browser location, and current upstream source revision. Verify compiler and licenses offline. Choose integration route before editing.
2. Isolated proof: compile example `ve-flow`, `ve-bars`, .ve-table and themed Mermaid in memory with models:false. Test actual export API, kit marker, generated markup, failure cases and safe network-independent output; inspect screenshots for readability. Compare upstream Mermaid rendering, Pele and HTML/ve-tags. Confirm no processes remain after idle. Do not implement full file-based reports.
3. Minimal transcript integration: complete visual fence, worker admission, deterministic snapshot, cache key, Chromium image, native repaint/transport, fallback and cancellation. Avoid changing other Markdown handlers. If companion API impossible, evaluate narrow fork/patch. Document conflict/migration and user approval before replacing installed Rich Content.
4. Polish compact CSS/layout (readability, spacing, theme, local fonts, figure size, narrow layout), source/copy and optional deliberate zoom/open if supported. Validate multiple visuals interleaved with prose, scrolling and resizing; no external viewer opens automatically.
5. Profile token economy (same example compiled from full HTML/CSS vs kit markup vs Mermaid; compare model output and any added prompt context), cold/warm latency, queue behavior, idle RAM/CPU/process count and cleanup. Avoid declaring token savings until measured. If a repeated render costs too much, optimize compiler loading/cache and request sizing before introducing a persistent process.
6. Only after capability is stable, adapt the narrative skill's rich format section so it knows the compact fence vocabulary and when to prefer it. Keep levels and existing prose-first behavior. Add small demo/prompt and README with opt-in local testing, compatibility, security, license and concrete idle-cost declaration. `npm run check`; future single plugin test `pi -ne -e ./agent/extensions/rich-explainer/index.ts` (load any required dependencies explicitly in accordance with chosen route).

### Acceptance tests

- A light clarification produces no unnecessary visual or render work. Medium/deep narrative can mix text -> diagram -> text -> table/chart -> text, all inline in order. Regular Markdown and code unaffected.
- Streamed/incomplete fence never triggers repeated compilation; when complete/renderable the result appears once without rewriting surrounding text. Streaming completion and one-shot output agree.
- Visual compiler error, unknown tag, missing browser or unsupported terminal results in readable fallback. No infinite retries or model screenshot loops.
- Theme change/resize triggers correct bounded cache invalidation; scrolling/repaint/reopened session doesn't lose image pixels or source; copy returns original source, not a terminal escape sequence.
- Offline network denied, no arbitrary local file reads, model scripts disabled, no unsafe JavaScript generated by model, bounded malformed/oversize input handled. Explicit viewer/export opt-in only.
- Idle baseline compared with plugin loaded but unused, after rendering and after session close: no unexplained additional processes/timers/watchers/connections; worker and browser teardown verified under abort, timeout and failure. Measure queue/cache resource limits.
- Preserve upstream functionality, user settings, existing Shiki extension, and normal terminal keyboard/mouse handling. Verify on the actual Herdr setup before promising click/zoom.
- Visually compare at real terminal column widths, both light/dark; labels remain legible; charts accurately represent data; flow labels/arrows clear; no excessive margins or decoration.
- Quantify model-token and render resource costs using repeatable examples; document tradeoff, don't assume all HTML costs less than Mermaid.

## 12. Remaining decisions and risks

- Is there a supported public adapter/provider in the installed Rich Content/Pi APIs, or must we fork/patch an internal block renderer? Upstream's code shows architecture, not a stable third-party extension API. Recheck.
- Pin/vendor just enough Visual Explainer compiler/kit, consume installed compatible package, or upstream reusable module? Avoid hard-coded paths to another user's machine and broad dependency duplication. Confirm license and font assets.
- Is the preferred syntax `visual`, `ve`, another fence name, or existing Mermaid for common cases? Naming provisional; ensure no collision. Keep code fence quoting/escaping robust.
- Which subset of tags/CSS and which static JS (if any) are necessary? Determine sanitization and browser policy before allowing arbitrary HTML. Some rich upstream interactive features need JS or filesystem semantics that we do not want inline.
- How to handle mismatch between page design and compact terminal layout, theme selection, width constraints, fonts and accessibility? Static images cannot replace selectable text; preserve original content.
- Could the Mermaid/Pele path deliver most improvements with least implementation? Compare its fidelity and performance, especially unsupported Mermaid syntax.
- What is the actual cost of cold Chromium launches per visual? Is a short bounded burst worker lease beneficial enough to justify background residency? Must discuss before coding.
- Herdr click and zoom were a desire, not a confirmed API. Verify graphics protocol and mouse mode before promising.
- The recommended architecture is feasible based on inspected source; **no functional integration, real browser screenshot test, token benchmark, compatibility test, or security audit has been performed yet**. No actual code should be represented as already working.

## 13. Handoff summary

Build a light, opt-in Sigma Rich Explainer plugin that makes explanations feel natural, not more verbose. Keep Pi Rich Content's proven inline image path and Visual Explainer's compact source-to-HTML compiler/design kit. In particular, use real declarative tags (`ve-flow`, `ve-bars`, etc.) and shared styles instead of reinventing full CSS or writing large HTML every time. Prefer in-process `renderPage` with explicit safe options, then capture the visual offline via existing Chromium infrastructure. Leave text before and after untouched. Do not open an external file by default. Do not replace the adaptive Narrative Technical Explainer skill; it tells the model when to use visual representations. Preserve Sigma's lightness rule and require evidence rather than assumptions about tokens, renderer quality, compatibility and idle resource cost. The next agent should start with the integration decision and proof of concept, not a broad rewrite.


## 14. Follow-up design decision: one primary visual engine

The owner liked the idea of going beyond an additional HTML renderer: make Visual Explainer the primary visual design/compiler engine for Rich Explainer, rather than keep several competing visual styles. This is the preferred direction for subsequent design work (not implementation authorization). Sections 7–8 retain the earlier options and research; the choice of a companion extension versus a narrow fork is still open.

### Scope: unify visualizations, not all transcript rendering

Use HTML/SVG as the common *compiled output* for diagrams, flowcharts, sequence/state diagrams, quantitative charts, architecture diagrams, visual comparisons and richer custom layouts.

- The agent should normally author compact upstream declarative HTML (`ve-flow`, `ve-node`, `ve-edge`, `ve-bars`, etc.) rather than Mermaid or a full hand-styled document. Use shared kit classes for richer HTML and a constrained HTML/SVG escape hatch where the compact vocabulary cannot express the idea.
- Keep Mermaid for compatibility with historical messages and other skills; investigate the kit's existing Pele-based Mermaid-to-SVG support to converge style when appropriate. Do not remove support or silently break existing sessions. Mermaid need not be the preferred syntax for our skill.
- Keep ordinary prose, Markdown tables, code blocks, inline syntax highlighting, math where appropriate, and existing image display native; do not start a browser for a simple table or code snippet. Existing Rich Content attachments and artifact features are outside this replacement scope.
- Visual Explainer supplies the reusable design system, compiler and compact authoring language; Rich Content supplies inline detection, worker scheduling/cache, repaint, terminal image transport, and compatibility/fallback. Chromium is the rasterizer, not the design system. Herdr displays the resulting terminal images.

```text
             Assistant visual source
        (ve-tags / constrained HTML / SVG)
                         |
      Mermaid compatibility adapter (optional)
                         |
          Visual Explainer compiler + kit
                         |
             Final styled HTML / SVG
                         |
              Offline Chromium rasterizer
                         |
             Rich Content image pipeline
                         |
                Pi transcript in Herdr

  Ordinary Markdown/code/tables/math -> existing native path
```

This does not mean inventing separate renderers for each chart type, nor replacing every Rich Content renderer with Chromium. The desired consolidation is at the visual compiler/design layer; ordinary transcript rendering stays cheap.

### Token economy: source vs compiled output

HTML as the final format does not imply the model emits the entire document. The compiler expands declarative tags, injects CSS/font/diagram assets and handles geometry locally. This is the main reason the unified visual approach is plausible.

| Authoring format | Relative model output cost (hypothesis, not benchmark) | Visual flexibility |
| --- | --- | --- |
| Mermaid | Very low for simple graphs | Constrained grammar |
| Visual Explainer declarative tags | Low to medium, often more verbose than simple Mermaid | High with shared design |
| Minimal HTML with shared kit | Medium, varies by figure | Very high |
| Complete HTML with regenerated CSS/SVG | High | Very high, but inconsistent unless constrained |

No measured token counts exist yet. Mermaid is likely cheaper for many tiny graphs; it would be misleading to claim the new syntax always saves tokens. Compare equivalent diagrams (same labels, relationships, and detail) and charts, including any extra prompt context, using the target model's tokenizer or actual provider usage. Include output size and latency separately from host costs. Keep the skill's adaptive Light/Medium/Deep behavior so additional visuals are never forced simply because the renderer supports them. Do not include generated HTML, CSS, PNG or repeated compiler output in the model's context.

The primary anticipated engineering challenge is browser/worker latency and resource management, especially during bursts of multiple visuals, not necessarily token cost alone. This is a hypothesis to test, not a measured result. Keep the existing Sigma principle: no additional resident Chromium, polling or unbounded caches when idle; any proposed warm process lease needs explicit discussion/approval and measurements.

### Next milestone

Prototype the unified compiler path with at least one flow, one chart, one rich comparison, one existing Mermaid example, and one plain-text/table answer that performs zero visual work. Compare output readability in the actual Herdr setup and model token cost against the existing Rich Content Mermaid path. Then finalize the integration boundary and compatibility policy. No code, dependency changes, installation, or runtime testing has been done in this documentation update.


## 15. Follow-up investigation: fork boundary and repository ownership

The owner asked how we would remain able to benefit from future Rich Content releases while changing its visual engine. The source inspection supports a **small, upstream-compatible fork initially**, rather than an independent extension that monkey-patches another extension's private renderer. This is the current recommended direction; no fork or implementation has been authorized or created by this documentation update. Keep Sections 8 and 14 as the prior alternatives and visual-engine decision.

### Evidence from the newer Rich Content source

The upstream package manifest inspected on 2026-12-25 showed version **0.1.2**, whereas the original investigation on 2026-12-23 found 0.1.0. Recheck before implementing; the upstream is actively evolving. The following paths are under `Pi/pi-rich-content/` in [Orbit-Labs-AI/Orbit-in-Pi](https://github.com/Orbit-Labs-AI/Orbit-in-Pi):

- [src/pictures/visual-types.ts](https://github.com/Orbit-Labs-AI/Orbit-in-Pi/blob/main/Pi/pi-rich-content/src/pictures/visual-types.ts): line 4 defines `VisualSource = { kind: "mermaid" | "image"; source: string }`.
- [src/markdown/block-renderer.ts](https://github.com/Orbit-Labs-AI/Orbit-in-Pi/blob/main/Pi/pi-rich-content/src/markdown/block-renderer.ts): the private code-block handler detects a closed Mermaid fence, passes a Mermaid source to the host visual callback, and has a text/source fallback. A regular HTML block is converted to Markdown, not rendered as a general HTML picture. A generic third-party visual-provider registration mechanism was not found in the inspected source.
- [src/app/renderer.ts](https://github.com/Orbit-Labs-AI/Orbit-in-Pi/blob/main/Pi/pi-rich-content/src/app/renderer.ts): creates the visual subsystem and wires its render and open-visual callbacks into the Markdown adapter (around lines 207–213).
- [src/pictures/visual-request.mjs](https://github.com/Orbit-Labs-AI/Orbit-in-Pi/blob/main/Pi/pi-rich-content/src/pictures/visual-request.mjs): explicitly validates only the existing Mermaid and image request types. A new visual source type requires validation, not just a fence alias.
- [src/pictures/visual-browser.mjs](https://github.com/Orbit-Labs-AI/Orbit-in-Pi/blob/main/Pi/pi-rich-content/src/pictures/visual-browser.mjs): lines 143–195 show rendering dispatch, browser launch, timeout, idle close, and Mermaid layout cache. The image branch is primarily a WebP path here; the diagram branch loads Mermaid and draws its geometry. Keep process ownership/guard, network isolation, timeouts, cache limits, cancellation, and browser close barriers. Integrate a new render strategy beside the diagram path, rather than replacing the browser/transport system.
- [src/pictures/visual-cache.ts](https://github.com/Orbit-Labs-AI/Orbit-in-Pi/blob/main/Pi/pi-rich-content/src/pictures/visual-cache.ts), [visual-worker.mjs](https://github.com/Orbit-Labs-AI/Orbit-in-Pi/blob/main/Pi/pi-rich-content/src/pictures/visual-worker.mjs), [visuals.ts](https://github.com/Orbit-Labs-AI/Orbit-in-Pi/blob/main/Pi/pi-rich-content/src/pictures/visuals.ts): handle bounded requests, worker and browser lifetime, image frames and collecting supported visuals. Update all affected dispatch, collection, request validation and viewer paths consistently; preserve the ability to open/zoom visuals where the host supports it.
- [src/markdown/markdown-hooks.ts](https://github.com/Orbit-Labs-AI/Orbit-in-Pi/blob/main/Pi/pi-rich-content/src/markdown/markdown-hooks.ts): checks host method compatibility, patches the Markdown prototype's render/token/inline/invalidate methods, avoids competing renderers and restores hooks on disposal. Thus a second extension that patches these same methods would depend on internal implementation and load order. Avoid that.
- Pi itself has a public display-only [Markdown transformer API](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/extensions.md) (`registerMarkdownTransformer`), useful for synchronous inexpensive Markdown transformations. It does not by itself expose Rich Content's async picture worker, cache or repaint API. A companion-only prototype could still render a cached local image and transform a visual fence into an image reference, but must validate asynchronous invalidation, path authorization, session restore, resizing, and ordering. It is not a demonstrated drop-in visual provider.
- [Visual Explainer's render.mjs](https://github.com/nicobailon/visual-explainer/blob/main/plugins/visual-explainer/kit/render.mjs) still exposes `renderPage()` (line 59 in inspected source), `prepareRenderedHtml()` and `renderPageForHost()`. Use the pure compilation boundary where possible; keep `models: false`, disable external resources and enforce the security policy in Section 10. The actual UI integration remains untested.

A narrowly scoped fork should introduce an extension point/provider contract at the appropriate visual boundary: detect a supported source, validate a serializable request, compile/render it in the controlled worker, return a compatible image frame, and optionally expose source/viewer behavior. This is a proposed interface, not an API already provided by upstream. The compiler backend must not become a second independent transcript renderer. Do not prescribe an interface before checking which hooks can realistically execute across worker boundaries and how they are versioned.

### Repository strategy: separate upstream fork from Sigma

**Preferred organization: a real GitHub fork of Orbit-Labs-AI/Orbit-in-Pi under the owner's account, linked to upstream, plus Sigma as the home of our custom extension and design.** The Rich Content package lives inside that upstream monorepo; GitHub forks a repository, not just a subdirectory. Keep the package at `Pi/pi-rich-content/`, retain upstream history and license notices. A fork is a new repository in the owner's account but is not an unrelated repo initialized from a snapshot. Do not vendor the whole monorepo into Sigma or create a divergent copy of Rich Content there.

- **Upstream fork:** hold only the minimal changes needed to make the visual engine pluggable and, if necessary for the first working prototype, the adapter wiring to the Visual Explainer backend. Preserve unrelated Rich Content behavior, particularly Markdown, native tables/code/math, image handling, attachments, viewers, worker lifecycle and security. Avoid mass deletions, reformats or broad rewrites. Keep those changes in a small topic branch/commits distinguishable from upstream; keep a clean upstream-tracking branch. Do not rename package identity or change distribution/install assumptions until the actual Pi packaging path has been verified.
- **Sigma:** keep `agent/extensions/rich-explainer/design.md` and ideally the independently installable Rich Explainer provider/compiler integration, configuration and small usage guidance. If the worker boundary prevents a provider from living entirely in Sigma, keep the smallest necessary backend code in the fork, and clearly document ownership instead of maintaining duplicate implementations. The adaptive narrative skill stays in pi-config; no instructions in the skill should pretend the future render capability already exists.
- **Distribution:** the upstream fork may temporarily replace official Rich Content in Pi's package list; use a documented, verified installable package/revision of the relevant subpackage (not the entire Orbit suite accidentally). Do not load both renderer owners simultaneously. No changes to existing installations, Sigma package manifest, or pi-config until a working route is explicitly approved.
- **Sync:** updates from upstream do not automatically enter the fork. Fetch and review upstream changes, merge/rebase the small patch series, rerun relevant upstream and new regression tests, then deliberately release/update the pinned installation. Keeping the patch small lowers rebase cost; it does not guarantee zero conflicts. No automatic uncontrolled synchronization or update checks at idle.
- **Longer term:** propose the generic visual-provider interface to Rich Content maintainers as a focused upstream PR once it has been tested. If accepted and released, switch back to official Rich Content and keep only Sigma's provider. If rejected or incompatible, maintain the narrow fork. Upstream acceptance is not guaranteed.

```text
Orbit-Labs-AI/Orbit-in-Pi (upstream)
            | fetch + reviewed sync
            v
Owner's GitHub fork (small renderer registration/worker patch)
            | provider integration, no competing Markdown hooks
            v
Sigma rich-explainer (Visual Explainer compiler + kit)
            |
            v
Rich Content shared pipeline -> inline visuals in Pi / Herdr

Future: upstream accepts extension point -> official Rich Content + Sigma provider
```

An independent repo initialized by copying only Rich Content is less attractive: it would lose the convenient fork relationship and may lose the monorepo scripts/shared packaging and history. A nested copy in Sigma would similarly couple unrelated plugins to upstream infrastructure updates. Neither is recommended as the initial approach.

### Implementation checkpoints (still design only)

1. Pin a known upstream commit/version and inspect monorepo packaging, public/private host APIs, worker module loading and the relevant integration tests. Compare the companion transformer proof-of-concept with a minimal fork patch before choosing implementation details.
2. Prototype the new visual kind and safe compiler-to-frame path on a small isolated branch. Add an offline, deterministic Visual Explainer flow and chart; preserve original Mermaid/image regression behavior. No second Chromium instance or extra persistent process without explicit justification and approval.
3. Decide the smallest provider contract that can be proposed upstream, including versioning, validation, worker isolation, ownership, cancellation, caching and source fallback. Measure actual RAM/CPU/idle behavior against official Rich Content; current browser code already uses a bounded idle close timer, so verify that the fork does not increase residency.
4. Only after the prototype succeeds, confirm installation/distribution, package compatibility, source licensing and security. Decide if/when to ask upstream maintainers for the extensibility change.

No new repository, fork, code, installed package, or upstream PR was created as part of recording this decision. The source findings support the direction but do not establish working integration, benchmark results or a stable provider API.
