// The artifact host's contract for the draft build (2026-11-29). The draft is published as a claude.ai artifact, and
// the host refused the first publish on 2026-11-29: it serves only the file types listed below (a file of any other
// type is refused, whatever content type it is sent with), it reserves every published path whose top-level name
// starts with "_", and it caps each file's size. This module holds those rules once, for the build (draft/pages.mjs,
// draft/vite.config.ts, draft/map-assets.ts), the page (draft/index.ts, draft/pack-load.ts), draft:check
// (draft/check-static.mjs, draft/pack-check.mjs) and the pack script's size budget (scripts/draft-pack.mjs). Pure code
// with no imports, so plain Node scripts can import it as it stands.

/**
 * 2026-11-29 (session choice, after the host's refusal of that day): the file types the artifact host serves. Pages
 * .html; styles .css; scripts .js .mjs .wasm; data .json .map .geojson .webmanifest .txt .md .csv .xml; images .svg
 * .png .jpg .jpeg .gif .webp .avif .ico; fonts .woff .woff2 .ttf .otf; media .mp3 .wav .ogg .mp4 .webm; documents
 * .pdf. Nothing else: no .pack, no .bin.
 */
export const HOST_SERVED_EXTENSIONS: readonly string[] = [
  ".html",
  ".css",
  ".js", ".mjs", ".wasm",
  ".json", ".map", ".geojson", ".webmanifest", ".txt", ".md", ".csv", ".xml",
  ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico",
  ".woff", ".woff2", ".ttf", ".otf",
  ".mp3", ".wav", ".ogg", ".mp4", ".webm",
  ".pdf",
];

/** The types the host counts as text: each such file (the page included) may be up to 16 MB. */
export const HOST_TEXT_EXTENSIONS: readonly string[] = [".html", ".css", ".js", ".mjs", ".json", ".txt", ".md", ".csv", ".xml", ".svg", ".map", ".geojson", ".webmanifest"];

// The host's limits, read as decimal megabytes (the stricter reading).
export const HOST_TEXT_MAX_BYTES = 16_000_000;
export const HOST_BINARY_MAX_BYTES = 15_000_000;
export const HOST_MAX_FILES = 255;
export const HOST_MAX_TOTAL_BYTES = 64_000_000;
/**
 * The largest binary file whose base64 text (4 characters for every 3 bytes, the last group padded) fits the host's
 * text limit: 12,000,000 bytes. The build writes each binary map pack as base64 text (draft/map-assets.ts), so this,
 * not the 15 MB binary limit, is the budget for a .pack or .bin that scripts/draft-pack.mjs writes.
 */
export const BASE64_SOURCE_MAX_BYTES = Math.floor(HOST_TEXT_MAX_BYTES / 4) * 3;

/** A path's extension, lower case, with its dot ("" when it has none). */
export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

/** The most bytes the host takes for one file at this path: 16 MB for a text type, 15 MB for any other. */
export function hostLimit(path: string): number {
  return HOST_TEXT_EXTENSIONS.includes(extensionOf(path)) ? HOST_TEXT_MAX_BYTES : HOST_BINARY_MAX_BYTES;
}

/**
 * The host guard: every reason the host would refuse this set of files, as one line each (none means it serves them
 * all). `path` is the published path, relative and with "/" separators. A file is refused when its type is not served,
 * when its top-level name starts with "_", or when it is over its size limit; the set is refused over 255 files or
 * 64 MB in all.
 */
export function hostProblems(files: ReadonlyArray<{ path: string; bytes: number }>): string[] {
  const out: string[] = [];
  let total = 0;
  for (const f of files) {
    total += f.bytes;
    const ext = extensionOf(f.path);
    if (!HOST_SERVED_EXTENSIONS.includes(ext)) out.push(`${f.path}: the artifact host does not serve ${ext ? `${ext} files` : "files with no extension"}`);
    if (f.path.split("/")[0]!.startsWith("_")) out.push(`${f.path}: the artifact host reserves top-level names that start with "_"`);
    const max = hostLimit(f.path);
    if (f.bytes > max) out.push(`${f.path}: ${f.bytes} bytes, over the artifact host's ${max / 1_000_000} MB limit for a ${max === HOST_TEXT_MAX_BYTES ? "text" : "binary"} file`);
  }
  if (files.length > HOST_MAX_FILES) out.push(`${files.length} files, over the artifact host's ${HOST_MAX_FILES} per publish`);
  if (total > HOST_MAX_TOTAL_BYTES) out.push(`${total} bytes in all, over the artifact host's ${HOST_MAX_TOTAL_BYTES / 1_000_000} MB per publish`);
  return out;
}

/**
 * The draft page file of a board: `<board>.dc.html`, with one leading "_" left out of the file name, because the host
 * reserves top-level names that start with "_" (the shell template board "_Shell" is written as Shell.dc.html). The
 * board id, the page's dc-file meta and everything the generated code reads keep the board's own name.
 */
export function pageFile(board: string): string {
  return board.replace(/^_/, "") + ".dc.html";
}

/**
 * The built name of a binary map pack file: the build writes it as base64 text in a .txt file, since the host serves
 * no .pack or .bin ("street.pack" -> "street.b64.txt", "buildings.bin" -> "buildings.b64.txt").
 */
export function textCopyName(name: string): string {
  return name.replace(/\.[^./]+$/, "") + ".b64.txt";
}
