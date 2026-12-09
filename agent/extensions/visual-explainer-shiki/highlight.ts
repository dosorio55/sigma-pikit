import { defaultTreeAdapter as tree, parse, parseFragment, type DefaultTreeAdapterTypes } from "parse5";

function* codeBlocks(parent: DefaultTreeAdapterTypes.ParentNode): Generator<DefaultTreeAdapterTypes.Element> {
  for (const node of parent.childNodes) {
    if (!tree.isElementNode(node)) continue;

    if (node.tagName === "code" && "tagName" in parent && parent.tagName === "pre") {
      yield node;
    } else {
      yield* codeBlocks(node);
    }
  }
}

function textContent(node: DefaultTreeAdapterTypes.ChildNode): string {
  if (tree.isTextNode(node)) return node.value;
  if (tree.isElementNode(node)) return node.childNodes.map(textContent).join("");
  return "";
}

export async function highlight(source: string): Promise<string> {
  const blocks = [];
  const document = parse(source, { sourceCodeLocationInfo: true });

  for (const code of codeBlocks(document)) {
    const classes = code.attrs.find(({ name }) => name === "class")?.value.split(/\s+/) ?? [];
    const lang = classes.includes("language-tsx") ? "tsx" : classes.includes("language-ts") ? "typescript" : undefined;
    const { startTag, endTag } = code.sourceCodeLocation ?? {};
    if (!lang || !startTag || !endTag || !code.childNodes.length || !code.childNodes.every(tree.isTextNode)) continue;

    blocks.push({ lang, text: textContent(code), start: startTag.endOffset, end: endTag.startOffset });
  }

  if (!blocks.length) return source;

  const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
    import("@shikijs/core"),
    import("@shikijs/engine-javascript"),
  ]);
  const highlighter = await createHighlighterCore({
    engine: createJavaScriptRegexEngine(),
    langs: [...new Set(blocks.map(({ lang }) => lang))].map((lang) => lang === "tsx"
      ? import("@shikijs/langs/tsx")
      : import("@shikijs/langs/typescript")),
    themes: [import("@shikijs/themes/light-plus"), import("@shikijs/themes/dark-plus")],
  });

  try {
    let result = source;
    for (const { lang, text, start, end } of blocks.sort((a, b) => b.start - a.start)) {
      const rendered = highlighter.codeToHtml(text, {
        lang,
        themes: { light: "light-plus", dark: "dark-plus" },
        defaultColor: "light-dark()",
      });
      const [code] = codeBlocks(parseFragment(rendered, { sourceCodeLocationInfo: true }));
      const { startTag, endTag } = code?.sourceCodeLocation ?? {};
      if (!startTag || !endTag || textContent(code) !== text) {
        throw new Error("Shiki did not preserve the excerpt text.");
      }

      result = result.slice(0, start) + rendered.slice(startTag.endOffset, endTag.startOffset) + result.slice(end);
    }

    return result;
  } finally {
    highlighter.dispose();
  }
}
