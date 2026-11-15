// Research R9: follow only the source map references a site publishes itself.

export type MapReference =
  { kind: "inline"; json: string } | { kind: "remote"; url: URL } | { kind: "none" };

const COMMENT = /(?:\/\/|\/\*)[#@][ \t]*sourceMappingURL=([^\s*'"]+)/g;

export function findMapReference(
  scriptText: string,
  scriptUrl: URL,
  headers: Record<string, string | string[] | undefined>,
): MapReference {
  // Only the tail of the file can hold the trailing comment; scan the last 64 KB.
  const tail = scriptText.slice(-65536);
  let value: string | null = null;
  for (const m of tail.matchAll(COMMENT)) value = m[1] ?? null;
  if (value === null) {
    const header = headers["sourcemap"] ?? headers["x-sourcemap"];
    value = Array.isArray(header) ? (header[0] ?? null) : (header ?? null);
  }
  if (!value) return { kind: "none" };
  if (value.startsWith("data:")) {
    const json = decodeDataUrl(value);
    return json === null ? { kind: "none" } : { kind: "inline", json };
  }
  try {
    const url = new URL(value, scriptUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return { kind: "none" };
    url.hash = "";
    return { kind: "remote", url };
  } catch {
    return { kind: "none" };
  }
}

export function decodeDataUrl(value: string): string | null {
  const comma = value.indexOf(",");
  if (comma < 0) return null;
  const meta = value.slice(5, comma).toLowerCase();
  const data = value.slice(comma + 1);
  try {
    return meta.split(";").includes("base64")
      ? Buffer.from(data, "base64").toString("utf8")
      : decodeURIComponent(data);
  } catch {
    return null;
  }
}

export interface MapSource {
  source: string;
  content: string;
}

interface RawMap {
  version?: unknown;
  mappings?: unknown;
  sections?: unknown;
  sources?: unknown;
  sourcesContent?: unknown;
}

/** Returns the embedded sources when `text` is a valid source map, otherwise null. */
export function parseSourceMap(text: string): MapSource[] | null {
  let map: RawMap;
  try {
    map = JSON.parse(text.replace(/^\)\]\}'[^\n]*\n/, "")) as RawMap;
  } catch {
    return null;
  }
  if (!map || typeof map !== "object" || map.version !== 3) return null;
  if (typeof map.mappings !== "string" && !Array.isArray(map.sections)) return null;
  return collect(map, 0);
}

function collect(map: RawMap, depth: number): MapSource[] {
  const out: MapSource[] = [];
  if (depth > 3) return out;
  if (Array.isArray(map.sources) && Array.isArray(map.sourcesContent)) {
    map.sources.forEach((source, i) => {
      const content = (map.sourcesContent as unknown[])[i];
      if (typeof content === "string" && content.length > 0) {
        out.push({ source: typeof source === "string" ? source : `source-${i}`, content });
      }
    });
  }
  if (Array.isArray(map.sections)) {
    for (const section of map.sections) {
      const inner = (section as { map?: RawMap })?.map;
      if (inner && typeof inner === "object") out.push(...collect(inner, depth + 1));
    }
  }
  return out;
}
