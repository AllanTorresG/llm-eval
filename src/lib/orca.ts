import { mkdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Orca does not render Markdown images (`![alt](file:///...)`) inline in the chat.
 * It shows a self-contained HTML page that lives in `ORCA_CHAT_SCRATCH_DIR` and is
 * referenced from the reply with a `::orca-visual{file="..."}` directive. This
 * module builds that page from evidence artifacts so screenshots captured by the
 * harness rules appear directly in the assistant's message instead of a collapsed
 * tool-call dropdown.
 *
 * Requirements (from the orca-chat-visuals skill):
 * - page saved in `ORCA_CHAT_SCRATCH_DIR`, under 512 KB, name matching
 *   `[A-Za-z0-9._-]+.html`, a fresh name each time;
 * - local images referenced by path (`file://` URLs are supported), never base64;
 * - no external CDN libraries/scripts when local images are referenced;
 * - the directive sits on its own line, `file` is a bare filename, at most 8 per
 *   reply.
 */

/** Marker + env var Orca sets for chats that can render inline visuals. */
const ORCA_SCRATCH_ENV = "ORCA_CHAT_SCRATCH_DIR";

/** Returns the Orca chat scratch dir when inline visuals are available, else null. */
export function getOrcaScratchDir(): string | null {
  const dir = process.env[ORCA_SCRATCH_ENV];
  return dir && dir.trim() !== "" ? dir : null;
}

/** True when the current session can render Orca inline visuals. */
export function isOrcaVisualsEnabled(): boolean {
  return getOrcaScratchDir() !== null;
}

/** Escapes text for safe embedding in HTML text/attribute content. */
function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Sanitizes a value for use in the `::orca-visual` directive title attribute. */
function sanitizeDirectiveTitle(value: string): string {
  return value
    .replace(/["\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Reduces an arbitrary string to a safe Orca page filename stem. */
function sanitizeFileStem(value: string): string {
  const stem = value.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return stem === "" ? "evidence" : stem.slice(0, 80);
}

export interface OrcaVisualImage {
  /** Absolute path to the image file. */
  absPath: string;
  /** Caption shown under the image (usually `AC-<n> — <file>`). */
  caption: string;
}

export interface OrcaVisualInput {
  /** Human title shown in the chat frame. */
  title: string;
  /** Used to derive a readable, unique page filename stem. */
  slug?: string;
  /** Acceptance criterion id, used in the filename/title. */
  acId: string;
  images: OrcaVisualImage[];
  /** Non-image artifacts (e.g. recordings) that can only be referenced by path. */
  videos?: string[];
}

/** Builds the self-contained HTML page that embeds the given evidence images. */
function renderOrcaVisualHtml(input: OrcaVisualInput): string {
  const figures = input.images
    .map((image) => {
      const url = escapeHtml(pathToFileURL(image.absPath).href);
      const caption = escapeHtml(image.caption);
      const alt = escapeHtml(image.caption);
      return `      <figure>\n        <img src="${url}" alt="${alt}" loading="lazy">\n        <figcaption>${caption}</figcaption>\n      </figure>`;
    })
    .join("\n");

  const videos = input.videos ?? [];
  const videoNote =
    videos.length > 0
      ? `\n    <p class="recordings">${escapeHtml("Recordings (open by path):")} ${videos
          .map((v) => `<code>${escapeHtml(v)}</code>`)
          .join(", ")}</p>`
      : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>${escapeHtml(input.title)}</title>
    <style>
      html, body { margin: 0; }
      body {
        font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
        color: var(--foreground, #171717);
        background: transparent;
      }
      .evidence {
        display: grid;
        gap: 16px;
        grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      }
      .evidence figure {
        margin: 0;
        padding: 16px;
        background: var(--card, #fff);
        border: 1px solid var(--border, #e5e5e5);
        border-radius: var(--radius, 8px);
      }
      .evidence img {
        display: block;
        width: 100%;
        height: auto;
        border-radius: calc(var(--radius, 8px) - 4px);
      }
      figcaption {
        margin-top: 8px;
        font-size: 13px;
        line-height: 1.4;
        color: var(--muted-foreground, #666);
      }
      .recordings {
        margin: 16px 0 0;
        font-size: 13px;
        line-height: 1.5;
        color: var(--muted-foreground, #666);
        font-family: var(--font-mono, ui-monospace, monospace);
      }
    </style>
  </head>
  <body>
    <div class="evidence">
${figures}
    </div>${videoNote}
  </body>
</html>
`;
}

/**
 * Writes an Orca inline-visual page for the given evidence images and returns the
 * `::orca-visual{file="..." title="..."}` directive to paste on its own line in the
 * reply. Returns `null` when Orca is unavailable (env var unset) or the page cannot
 * be written, so callers can fall back to Markdown embeds.
 */
export async function writeOrcaVisualPage(input: OrcaVisualInput): Promise<string | null> {
  const scratchDir = getOrcaScratchDir();
  if (!scratchDir || input.images.length === 0) return null;

  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const stem = sanitizeFileStem(`harness-evidence-${input.slug ?? "evidence"}-${input.acId}`);
  const fileName = `${stem}-${stamp}.html`;
  const absPath = path.join(scratchDir, fileName);

  try {
    await mkdir(scratchDir, { recursive: true });
    await Bun.write(absPath, renderOrcaVisualHtml(input));
  } catch {
    return null;
  }

  const title = sanitizeDirectiveTitle(input.title);
  const titleAttr = title ? ` title="${title}"` : "";
  return `::orca-visual{file="${fileName}"${titleAttr}}`;
}
