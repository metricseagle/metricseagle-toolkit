import { init, parse } from "es-module-lexer";

let ready: Promise<void> | null = null;

/**
 * Research R4: same-origin specifiers that a script literally names in static `import`/`export … from`
 * or `import("literal")`. Bare specifiers (`react`) are skipped: resolving them would be a guess.
 */
export async function findImports(source: string, scriptUrl: URL, origin: string): Promise<URL[]> {
  await (ready ??= init());
  let imports: ReturnType<typeof parse>[0];
  try {
    [imports] = parse(source);
  } catch {
    return [];
  }
  const out: URL[] = [];
  const seen = new Set<string>();
  for (const imp of imports) {
    if (imp.type === "import-meta") continue;
    const spec = imp.specifier;
    // undefined: a dynamic import of a non-literal; `*`: a template-literal glob. Both are guesses.
    if (!spec || spec.includes("*")) continue;
    const isPathLike = /^(\/|\.\.?\/)/.test(spec) || /^https?:\/\//i.test(spec);
    if (!isPathLike || spec.startsWith("//")) continue;
    let url: URL;
    try {
      url = new URL(spec, scriptUrl);
    } catch {
      continue;
    }
    url.hash = "";
    if (url.origin !== origin || seen.has(url.href)) continue;
    seen.add(url.href);
    out.push(url);
  }
  return out;
}
