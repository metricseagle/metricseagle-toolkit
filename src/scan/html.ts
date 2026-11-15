import { Parser } from "htmlparser2";

export interface InlineScript {
  text: string;
  /** 1-based line in the HTML where the script text starts. */
  startLine: number;
}

export interface HtmlExtract {
  /** Absolute URLs from `<script src>` and `<link rel="modulepreload">`, in document order, deduplicated. */
  scriptUrls: URL[];
  inlineScripts: InlineScript[];
  metaCsp: string | null;
}

export function isHtmlResponse(contentType: string | undefined, body: Buffer): boolean {
  const ct = (contentType ?? "").toLowerCase();
  if (ct.includes("text/html") || ct.includes("application/xhtml")) return true;
  if (ct) return false;
  const head = body.subarray(0, 512).toString("utf8").trimStart().toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html");
}

function lineIndex(text: string): (offset: number) => number {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] ?? 0) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

function tryUrl(value: string, base: URL): URL | null {
  try {
    const url = new URL(value.trim(), base);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** Research R3: everything the scan needs from the page's HTML. */
export function extractHtml(html: string, pageUrl: URL): HtmlExtract {
  const lineOf = lineIndex(html);
  let base = pageUrl;
  let baseSeen = false;
  const rawRefs: string[] = [];
  const inlineScripts: InlineScript[] = [];
  let metaCsp: string | null = null;

  let inScript = false;
  let scriptText = "";
  let scriptStart = -1;

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        if (name === "base" && !baseSeen && attribs.href) {
          const b = tryUrl(attribs.href, pageUrl);
          if (b) base = b;
          baseSeen = true;
        } else if (name === "script") {
          if (attribs.src !== undefined) {
            rawRefs.push(attribs.src);
          } else {
            inScript = true;
            scriptText = "";
            scriptStart = -1;
          }
        } else if (name === "link") {
          const rel = (attribs.rel ?? "").toLowerCase().split(/\s+/);
          if (rel.includes("modulepreload") && attribs.href) rawRefs.push(attribs.href);
        } else if (name === "meta") {
          const equiv = (attribs["http-equiv"] ?? "").toLowerCase();
          if (equiv === "content-security-policy" && attribs.content && metaCsp === null) {
            metaCsp = attribs.content;
          }
        }
      },
      ontext(text) {
        if (!inScript) return;
        if (scriptStart < 0) scriptStart = parser.startIndex;
        scriptText += text;
      },
      onclosetag(name) {
        if (name === "script" && inScript) {
          inScript = false;
          if (scriptText.trim()) {
            inlineScripts.push({ text: scriptText, startLine: lineOf(Math.max(scriptStart, 0)) });
          }
        }
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.write(html);
  parser.end();

  const seen = new Set<string>();
  const scriptUrls: URL[] = [];
  for (const ref of rawRefs) {
    const url = tryUrl(ref, base);
    if (url && !seen.has(url.href)) {
      seen.add(url.href);
      scriptUrls.push(url);
    }
  }
  return { scriptUrls, inlineScripts, metaCsp };
}
