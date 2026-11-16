import { getPngDimensions, sliceByColumn, visibleWidth } from "@earendil-works/pi-tui";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Pi currently drops top-clipped Kitty anchors in non-full-width ScrollViews. This adapter
 * repairs the fresh frame before scroll indicators, Atelier's modal compositor and selection.
 * No installed files, terminal writes, global prototypes or editor/footer factories are replaced.
 */
interface Rect { x: number; y: number; width: number; height: number }
interface Box {
  rect: Rect; clip: Rect; children: Box[];
  scrollView?: { scrollTop: number };
  scrollContentLines?: readonly string[];
}
interface Frame { root: Box; width: number; height: number }
interface Anchor { sequence: string; controls: string; rows: number; columns: number; height: number; column: number; id: string }
interface Logger { log(event: string, fields?: Record<string, unknown>): void }
const PREFIX = "\x1b_G";
const END = "\x1b\\";
const MAX_LOOKBACK = 256;
const MAX_ANCHORS = 64;
// Stable image ids survive chat-container line-array rebuilds. Bound retained encoded transmissions.
const anchors = new Map<string, { line: string; anchor: Anchor }>();

function anchorAt(lines: readonly string[], row: number): Anchor | undefined {
  const line = lines[row] ?? "";
  const start = line.indexOf(PREFIX);
  if (start < 0) return undefined;
  const semicolon = line.indexOf(";", start);
  if (semicolon < 0 || semicolon - start > 512) return undefined;
  const controls = line.slice(start + PREFIX.length, semicolon);
  const fields = Object.fromEntries(controls.split(",").map(field => field.split("=")));
  const id = fields.i;
  if (typeof id !== "string" || !/^\d+$/.test(id)) return undefined;
  const cached = anchors.get(id);
  if (cached?.line === line) {
    anchors.delete(id); anchors.set(id, cached);
    return cached.anchor;
  }
  // Only direct PNG transmissions carry dimensions we can safely recover without decoding pixels.
  if (fields.f !== "100" || (fields.a && fields.a !== "T") || (fields.t && fields.t !== "d")) return undefined;
  const rows = Number(fields.r), columns = Number(fields.c);
  const dimensions = getPngDimensions(line.slice(semicolon + 1, semicolon + 33));
  if (!dimensions || !Number.isInteger(rows) || rows < 1
      || !Number.isInteger(columns) || columns < 1) return undefined;
  let end = line.indexOf(END, semicolon);
  let chunk = controls;
  while (end >= 0 && /(?:^|,)m=1(?:,|$)/.test(chunk)) {
    const next = end + END.length;
    if (!line.startsWith(PREFIX, next)) return undefined;
    const nextSep = line.indexOf(";", next);
    if (nextSep < 0 || nextSep - next > 512) return undefined;
    chunk = line.slice(next + PREFIX.length, nextSep);
    end = line.indexOf(END, nextSep);
  }
  if (end < 0) return undefined;
  const anchor = { sequence: line.slice(start, end + END.length), controls, rows, columns,
    height: dimensions.heightPx, column: visibleWidth(line.slice(0, start)), id };
  anchors.delete(id); anchors.set(id, { line, anchor });
  if (anchors.size > MAX_ANCHORS) {
    const oldest = anchors.keys().next().value;
    if (oldest !== undefined) anchors.delete(oldest);
  }
  return anchor;
}

/** Recover missing top anchors only. Existing/native placements and all text remain untouched. */
export function restoreClippedImages(lines: string[], layout: unknown, logger?: Logger): string[] {
  const frame = layout as Frame | undefined;
  if (!frame?.root || !Number.isFinite(frame.width) || !Number.isFinite(frame.height)) return lines;
  let result = lines;
  const visit = (box: Box): void => {
    const top = box.scrollView?.scrollTop;
    const content = box.scrollContentLines;
    if (content && top !== undefined && top > 0 && box.rect.height > 0) {
      const dest = Math.max(0, box.rect.y, box.clip.y);
      const bottom = Math.min(lines.length, frame.height, box.rect.y + box.rect.height, box.clip.y + box.clip.height);
      for (let row = Math.floor(top) - 1; row >= Math.max(0, top - MAX_LOOKBACK); row--) {
        const anchor = anchorAt(content, row);
        if (!anchor) continue;
        const hidden = top - row + dest - box.rect.y;
        const shown = Math.min(bottom - dest, anchor.rows - hidden);
        const column = box.rect.x + anchor.column;
        // Horizontal cropping is intentionally delegated to the native renderer. Never overlap sidebar cells.
        if (hidden > 0 && shown > 0 && column >= box.clip.x && column >= 0
            && column + anchor.columns <= Math.min(frame.width, box.clip.x + box.clip.width, box.rect.x + box.rect.width)) {
          const existing = result[dest] ?? "";
          if (!existing.includes(`i=${anchor.id},`) && !existing.includes(`i=${anchor.id};`)) {
            const y = Math.floor(anchor.height * hidden / anchor.rows);
            const end = Math.ceil(anchor.height * (hidden + shown) / anchor.rows);
            const controls = anchor.controls.split(",").filter(field => !/^[yhr]=/.test(field));
            controls.push(`y=${y}`, `h=${Math.min(anchor.height, end) - y}`, `r=${shown}`);
            const cropped = PREFIX + controls.join(",") + anchor.sequence.slice(PREFIX.length + anchor.controls.length);
            if (result === lines) result = [...lines];
            // Embed between short text slices. compositeTuiLine scans the graphics payload as
            // overlay text; a large base64 transmission made every partial-image repaint costly.
            const before = sliceByColumn(existing, 0, column, true);
            const after = sliceByColumn(existing, column, frame.width, true);
            result[dest] = `${before}${cropped}${after}`;
            logger?.log("viewport.recovered", { imageId: anchor.id, hiddenRows: hidden, visibleRows: shown, column, paneWidth: box.rect.width });
          }
        }
        break;
      }
    }
    for (const child of box.children ?? []) visit(child);
  };
  visit(frame.root);
  return result;
}

type Composite = (lines: string[], layout: unknown, width: number) => string[];
interface Renderer { compositeScrollToEndIndicator?: Composite; [BINDING]?: State }
interface State { users: number; base: Composite; hook: Composite; concrete: Renderer; active: boolean }
const BINDING = Symbol.for("bromoket.pi-image-tools.viewport-images");

function ownMethod(renderer: Renderer): Composite | undefined {
  for (let obj: object | null = renderer; obj; obj = Object.getPrototypeOf(obj)) {
    const fn = Object.getOwnPropertyDescriptor(obj, "compositeScrollToEndIndicator")?.value;
    if (typeof fn === "function") return fn;
  }
}

/** Accept the stable TUI proxy; sync rebinds if Pi changes the concrete renderer. */
export function bindViewportImages(value: unknown, logger?: Logger): { sync(): void; dispose(): void } {
  const renderer = value as Renderer;
  let owned: State | undefined;
  let disposed = false;
  const release = () => {
    if (!owned) return;
    const state = owned; owned = undefined;
    if (--state.users > 0) return;
    state.active = false;
    if (state.concrete.compositeScrollToEndIndicator === state.hook) state.concrete.compositeScrollToEndIndicator = state.base;
    if (state.concrete[BINDING] === state) delete state.concrete[BINDING];
  };
  const sync = () => {
    if (disposed || !renderer || typeof renderer.compositeScrollToEndIndicator !== "function") {
      logger?.log("viewport.binding_unavailable", { hasRenderer: Boolean(renderer), methodType: typeof renderer?.compositeScrollToEndIndicator });
      return;
    }
    if (owned && renderer[BINDING] === owned) return;
    release();
    let state = renderer[BINDING];
    if (!state) {
      const base = ownMethod(renderer);
      if (!base) return;
      const created: State = {
        users: 0, base, concrete: renderer, active: true,
        hook(this: Renderer, lines, layout, width) {
          created.concrete = this;
          return base.call(this, created.active ? restoreClippedImages(lines, layout, logger) : lines, layout, width);
        },
      };
      renderer.compositeScrollToEndIndicator = created.hook;
      renderer[BINDING] = created;
      state = created;
      logger?.log("viewport.bound");
    }
    state.users++;
    owned = state;
  };
  sync();
  return { sync, dispose() { if (disposed) return; disposed = true; release(); } };
}

/** Empty widget supplies Pi's live TUI without taking editor, footer or input ownership. */
export function registerViewportImages(pi: ExtensionAPI, logger?: Logger): void {
  let binding: ReturnType<typeof bindViewportImages> | undefined;
  const key = "pi-image-tools:viewport-binding";
  pi.on("session_start", (_event, ctx) => {
    logger?.log("viewport.session_start", { hasUI: ctx.hasUI });
    binding?.dispose();
    binding = undefined;
    if (!ctx.hasUI) return;
    ctx.ui.setWidget(key, (tui) => {
      logger?.log("viewport.widget_factory");
      binding?.dispose();
      binding = bindViewportImages(tui, logger);
      return { render() { binding?.sync(); return []; }, invalidate() {} };
    });
  });
  pi.on("session_shutdown", (_event, ctx) => {
    logger?.log("viewport.session_shutdown");
    binding?.dispose(); binding = undefined;
    if (ctx.hasUI) ctx.ui.setWidget(key, undefined);
  });
}
