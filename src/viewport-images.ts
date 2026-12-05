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

interface ScrollViewLike { followEnd?: boolean; isFollowingEnd?: boolean }
interface IndicatorFrame { root?: Box & { scrollView?: unknown }; primaryScrollView?: ScrollViewLike }
interface IndicatorRenderer { scrollToEndIndicator?: () => string; implicitScrollView?: ScrollViewLike }

/** End of a Kitty command starting at `start`, following `m=1` continuation chunks; -1 if malformed. */
function commandEnd(line: string, start: number): number {
  let controlsStart = start + PREFIX.length;
  for (;;) {
    const semicolon = line.indexOf(";", controlsStart);
    const end = semicolon < 0 ? -1 : line.indexOf(END, semicolon);
    if (end < 0) return -1;
    const controls = line.slice(controlsStart, semicolon);
    const next = end + END.length;
    if (!/(?:^|,)m=1(?:,|$)/.test(controls)) return next;
    if (!line.startsWith(PREFIX, next)) return -1;
    controlsStart = next + PREFIX.length;
  }
}

/**
 * Where pi-tui will draw "Jump to latest message": the primary scroll view's bottom row, centred.
 * Mirrors `compositeScrollToEndIndicator`'s own placement; undefined when it is not shown.
 */
export function indicatorRect(layout: unknown, renderer: IndicatorRenderer): { row: number; start: number; end: number } | undefined {
  const frame = layout as IndicatorFrame | undefined;
  const scrollView = frame?.primaryScrollView ?? renderer.implicitScrollView;
  if (!frame?.root || typeof renderer.scrollToEndIndicator !== "function" || !scrollView?.followEnd || scrollView.isFollowingEnd) return undefined;
  const find = (box: Box & { scrollView?: unknown }): (Box & { scrollView?: unknown }) | undefined => {
    if (box.scrollView === scrollView) return box;
    for (const child of box.children ?? []) {
      const match = find(child);
      if (match) return match;
    }
    return undefined;
  };
  const clip = find(frame.root)?.clip;
  if (!clip || clip.width <= 0 || clip.height <= 0) return undefined;
  const width = Math.min(clip.width, visibleWidth(renderer.scrollToEndIndicator()));
  const start = clip.x + Math.floor((clip.width - width) / 2);
  return { row: clip.y + clip.height - 1, start, end: start + width };
}

/**
 * Keep "Jump to latest message" readable and clickable (operator requirements §1). Terminals draw graphics
 * above text, so a Kitty image reaching the indicator row would cover the label. Each such image that
 * overlaps the label's columns is cropped to end on the row above (source-rect crop, composed with any
 * crop it already carries); one whose own row is the indicator row is left out of this frame. pi-tui
 * redraws the full image once the indicator goes away.
 *
 * pi-tui also skips the indicator whenever its row holds *any* image sequence. An image on that row that
 * does not reach the label is therefore lifted out before the indicator is drawn and returned in
 * `reinsert`, to be put back at its own column by {@link reinsertImages}. Nothing else changes.
 */
export interface Reinsert { row: number; column: number; sequence: string }

export function clearIndicatorRow(
  lines: string[],
  rect: { row: number; start: number; end: number } | undefined,
  logger?: Logger,
): { lines: string[]; reinsert: Reinsert[] } {
  const reinsert: Reinsert[] = [];
  if (!rect || rect.row < 0 || rect.row >= lines.length) return { lines, reinsert };
  let result = lines;
  for (let row = Math.max(0, rect.row - MAX_LOOKBACK); row <= rect.row; row++) {
    const line = result[row] ?? "";
    const start = line.indexOf(PREFIX);
    if (start < 0) continue;
    const semicolon = line.indexOf(";", start);
    const end = commandEnd(line, start);
    if (semicolon < 0 || end < 0) continue;
    const controls = line.slice(start + PREFIX.length, semicolon);
    const fields = Object.fromEntries(controls.split(",").map(field => field.split("=")));
    const rows = Number(fields.r);
    if (!Number.isInteger(rows) || rows < 1 || row + rows - 1 < rect.row) continue;
    const column = visibleWidth(line.slice(0, start));
    const columns = Number(fields.c);
    // Without a known width, assume the image may reach the label.
    const besideLabel = column >= rect.end || (Number.isInteger(columns) && column + columns <= rect.start);
    if (besideLabel && row < rect.row) continue;
    if (besideLabel) {
      if (result === lines) result = [...lines];
      result[row] = line.slice(0, start) + line.slice(end);
      reinsert.push({ row, column, sequence: line.slice(start, end) });
      logger?.log("viewport.indicator_lifted", { row, column });
      continue;
    }
    const keep = rect.row - row;
    let replacement = "";
    if (keep > 0) {
      const png = fields.f === "100" && (!fields.a || fields.a === "T") ? getPngDimensions(line.slice(semicolon + 1, semicolon + 33)) : null;
      if (png) {
        const y = Number(fields.y ?? 0);
        const shownHeight = fields.h !== undefined ? Number(fields.h) : png.heightPx - y;
        const height = Math.max(1, Math.round(shownHeight * keep / rows));
        const kept = controls.split(",").filter(field => !/^[yhr]=/.test(field));
        kept.push(`y=${y}`, `h=${height}`, `r=${keep}`);
        replacement = PREFIX + kept.join(",") + line.slice(semicolon, end);
      }
      // An unknown pixel height cannot be cropped exactly; leave the image out of this frame instead.
    }
    if (result === lines) result = [...lines];
    result[row] = line.slice(0, start) + replacement + line.slice(end);
    logger?.log("viewport.indicator_cleared", { row, keptRows: replacement ? keep : 0, rows });
  }
  return { lines: result, reinsert };
}

/** Put lifted images back at their columns, embedded between column slices of the composited row. */
export function reinsertImages(lines: string[], reinsert: readonly Reinsert[]): string[] {
  if (reinsert.length === 0) return lines;
  const result = [...lines];
  for (const { row, column, sequence } of reinsert) {
    const line = result[row] ?? "";
    const width = Math.max(column, visibleWidth(line));
    result[row] = `${sliceByColumn(line, 0, column, true)}${" ".repeat(Math.max(0, column - visibleWidth(line)))}${sequence}${sliceByColumn(line, column, width - column, true)}`;
  }
  return result;
}

type Composite = (lines: string[], layout: unknown, width: number) => string[];
interface Renderer extends IndicatorRenderer { compositeScrollToEndIndicator?: Composite; [BINDING]?: State }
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
          if (!created.active) return base.call(this, lines, layout, width);
          const restored = restoreClippedImages(lines, layout, logger);
          const cleared = clearIndicatorRow(restored, indicatorRect(layout, this), logger);
          return reinsertImages(base.call(this, cleared.lines, layout, width), cleared.reinsert);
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
