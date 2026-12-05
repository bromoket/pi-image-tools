import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import test from "node:test";
import { HStack, Image, ScrollView, setCapabilities, setCellDimensions, TuiAltScreen, visibleWidth } from "@earendil-works/pi-tui";
const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, ".test-viewport-dist");
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const config = join(out, "tsconfig.json");
writeFileSync(config, JSON.stringify({ compilerOptions: { target:"ES2022", module:"ESNext", moduleResolution:"Bundler", noEmit:false, noCheck:true, outDir:out, rootDir:root, skipLibCheck:true }, include:["../src/viewport-images.ts"], exclude:["../node_modules","../.test-viewport-dist","../test"] }, null, 2)+"\n");
const npx = process.platform === "win32" ? (process.env.ComSpec || "cmd.exe") : "npx";
const args = process.platform === "win32" ? ["/d","/s","/c",`npx --yes -p typescript@5.7.3 tsc -p ${config}`] : ["--yes","-p","typescript@5.7.3","tsc","-p",config];
execFileSync(npx,args,{cwd:root,stdio:"pipe"});
const { bindViewportImages, clearIndicatorRow, indicatorRect, registerViewportImages, reinsertImages, restoreClippedImages } = await import(pathToFileURL(join(out,"src/viewport-images.js")).href);
const req=createRequire(import.meta.url);const host=dirname(req.resolve("@earendil-works/pi-tui"));
const {renderLayoutFrame}=await import(pathToFileURL(join(host,"layout.js")).href);
setCapabilities({images:"kitty",trueColor:true,hyperlinks:true});setCellDimensions({widthPx:8,heightPx:16});
function header(width,height){const b=Buffer.alloc(24);Buffer.from("89504e470d0a1a0a","hex").copy(b);b.writeUInt32BE(13,8);b.write("IHDR",12);b.writeUInt32BE(width,16);b.writeUInt32BE(height,20);return b.toString("base64");}
function fixture(sidebar=true,offset=1){const image=new Image(header(320,240),"image/png",{fallbackColor:s=>s},{maxWidthCells:40});const content={render:w=>[...image.render(w),...Array(30).fill("after")],invalidate(){}};const scroll=new ScrollView(content);const side={render:()=>Array(12).fill("SIDEBAR"),invalidate(){}};const root=sidebar?new HStack([{component:scroll,basis:60,grow:0},{component:side,basis:20,grow:0}]):scroll;renderLayoutFrame(root,80,10,()=>{});scroll.scrollTo(offset);return{frame:renderLayoutFrame(root,80,10,()=>{}),root,scroll};}
const hasImage=s=>s.includes("\x1b_G");
test("recovers the missing top-cropped image inside a sidebar pane without erasing sidebar text",()=>{const{frame}=fixture();assert.equal(hasImage(frame.lines[0]),false);const result=restoreClippedImages(frame.lines,frame);assert.equal(hasImage(result[0]),true);assert.equal(visibleWidth(result[0].slice(0, result[0].indexOf("\x1b_G"))),0);assert.match(result[0],/SIDEBAR/);assert.match(result[0],/y=16,h=160,r=10/);assert.equal(hasImage(frame.lines[0]),false);assert.equal(restoreClippedImages(result,frame),result);});
test("leaves host-handled full-width crops and fully scrolled-away images alone",()=>{const full=fixture(false);assert.equal(hasImage(full.frame.lines[0]),true);assert.equal(restoreClippedImages(full.frame.lines,full.frame),full.frame.lines);const gone=fixture(true,16);assert.equal(restoreClippedImages(gone.frame.lines,gone.frame),gone.frame.lines);});
test("crops to remaining image rows near its end and adapts after resize",()=>{const f=fixture(true,14);assert.match(restoreClippedImages(f.frame.lines,f.frame)[0],/y=224,h=16,r=1/);const smaller=renderLayoutFrame(f.root,70,8,()=>{});assert.equal(restoreClippedImages(smaller.lines,smaller).length,8);});
test("binding is instance-local, idempotent, runs before base indicator and disposes safely",()=>{const f=fixture();let calls=0;const base=lines=>{calls++;assert.equal(hasImage(lines[0]),true);return lines;};const renderer={compositeScrollToEndIndicator:base};const binding=bindViewportImages(renderer);const wrapped=renderer.compositeScrollToEndIndicator;binding.sync();assert.equal(renderer.compositeScrollToEndIndicator,wrapped);const result=renderer.compositeScrollToEndIndicator(f.frame.lines,f.frame,80);assert.equal(calls,1);assert.match(result[0],/SIDEBAR/);binding.dispose();assert.equal(renderer.compositeScrollToEndIndicator,base);binding.dispose();});
test("registration binds only through an empty widget and restores on shutdown",async()=>{const handlers=new Map(),widgets=new Map();const pi={on:(n,f)=>handlers.set(n,f)};const base=lines=>lines;const renderer={compositeScrollToEndIndicator:base};const ctx={hasUI:true,ui:{setWidget:(k,v)=>widgets.set(k,v)}};registerViewportImages(pi);await handlers.get("session_start")({},ctx);const factory=[...widgets.values()][0];const widget=factory(renderer);assert.deepEqual(widget.render(80),[]);assert.notEqual(renderer.compositeScrollToEndIndicator,base);await handlers.get("session_shutdown")({},ctx);assert.equal(renderer.compositeScrollToEndIndicator,base);assert.equal([...widgets.values()][0],undefined);});
test("unknown renderer is inert and a later owner's hook is never overwritten on disposal",()=>{const no=bindViewportImages({});no.sync();no.dispose();const base=x=>x,target={compositeScrollToEndIndicator:base};const b=bindViewportImages(target),later=x=>x;target.compositeScrollToEndIndicator=later;b.dispose();assert.equal(target.compositeScrollToEndIndicator,later);});

// --- §1: "Jump to latest message" must not be covered by images -------------------------------------
const LABEL = " ↓ Jump to latest message · Ctrl+End ";
/** A real pi-tui indicator (TuiAltScreen's own method) on a follow-end scroll view, with the fork's hook. */
function indicatorFixture({ imageAt, maxWidthCells = 40, width = 80 }) {
  const image = new Image(header(320, 240), "image/png", { fallbackColor: (s) => s }, { maxWidthCells });
  const content = { render: (w) => [...Array(imageAt).fill("before"), ...image.render(w), ...Array(40).fill("after")], invalidate() {} };
  const scroll = new ScrollView(content, { follow: "end" });
  renderLayoutFrame(scroll, width, 10, () => {});
  scroll.scrollTo(0);
  const frame = renderLayoutFrame(scroll, width, 10, () => {});
  const renderer = Object.create(TuiAltScreen.prototype);
  renderer.scrollToEndIndicator = () => LABEL;
  renderer.implicitScrollView = scroll;
  const base = TuiAltScreen.prototype.compositeScrollToEndIndicator;
  return { frame, renderer, base, scroll };
}
/** Rows an image line covers, as the terminal draws it. */
const coveredRows = (lines) => lines.flatMap((line, row) => {
  const r = /\x1b_G[^;]*(?:^|,)r=(\d+)/.exec(line)?.[1];
  return r === undefined ? [] : Array.from({ length: Number(r) }, (_, i) => row + i);
});

test("without the fix pi-tui draws the label under an image that reaches the bottom row", () => {
  const { frame, renderer, base, scroll } = indicatorFixture({ imageAt: 3 });
  assert.equal(scroll.isFollowingEnd, false);
  const plain = base.call(renderer, frame.lines, frame, 80);
  assert.match(plain[9], /Jump to latest message/);
  assert.ok(coveredRows(plain).includes(9), "the image covers the label row");
});

test("an image reaching the indicator row is cropped to end just above it; the label stays usable", () => {
  const { frame, renderer } = indicatorFixture({ imageAt: 3 });
  bindViewportImages(renderer);
  const result = renderer.compositeScrollToEndIndicator(frame.lines, frame, 80);
  assert.match(result[9], /Jump to latest message/);
  assert.ok(!coveredRows(result).includes(9));
  assert.match(result[3], /r=6[,;]/, "rows 3..8 of the image stay visible");
  assert.ok(renderer.scrollToEndIndicatorRect, "click target registered");
  assert.equal(renderer.scrollToEndIndicatorRect.row, 9);
});

test("an image starting on the indicator row no longer suppresses the indicator", () => {
  const { frame, renderer, base } = indicatorFixture({ imageAt: 9 });
  assert.doesNotMatch(base.call(renderer, frame.lines, frame, 80)[9] ?? "", /Jump to latest message/, "pi-tui skips image rows");
  bindViewportImages(renderer);
  const result = renderer.compositeScrollToEndIndicator(frame.lines, frame, 80);
  assert.match(result[9], /Jump to latest message/);
  assert.equal(hasImage(result[9]), false);
});

test("images beside the label, or when the indicator is hidden, are left alone", () => {
  const side = indicatorFixture({ imageAt: 3, maxWidthCells: 10 });
  const rect = indicatorRect(side.frame, side.renderer);
  assert.ok(rect && rect.start > 10, `label starts at ${rect?.start}`);
  assert.equal(clearIndicatorRow(side.frame.lines, rect).lines, side.frame.lines);
  const following = indicatorFixture({ imageAt: 3 });
  following.scroll.scrollToEnd();
  const frame = renderLayoutFrame(following.scroll, 80, 10, () => {});
  assert.equal(indicatorRect(frame, following.renderer), undefined);
});

test("a crop composes with an existing source-rect crop", () => {
  const png = header(320, 240);
  const line = `\x1b_Ga=T,f=100,q=2,C=1,c=40,r=8,i=5,y=60,h=120;${png}\x1b\\`;
  const lines = [line, ...Array(9).fill("")];
  const [cropped] = clearIndicatorRow(lines, { row: 4, start: 0, end: 80 }).lines;
  assert.match(cropped, /y=60,h=60,r=4;/);
});

test("an image on the indicator row beside the label keeps its place and the label is drawn (live case)", () => {
  const { frame, renderer, base } = indicatorFixture({ imageAt: 9, maxWidthCells: 10 });
  assert.doesNotMatch(base.call(renderer, frame.lines, frame, 80)[9] ?? "", /Jump to latest message/, "pi-tui skips the row");
  bindViewportImages(renderer);
  const row = renderer.compositeScrollToEndIndicator(frame.lines, frame, 80)[9];
  assert.match(row, /Jump to latest message/);
  assert.equal(hasImage(row), true, "image kept");
  assert.equal(visibleWidth(row.slice(0, row.indexOf("\x1b_G"))), 0, "at its own column");
  assert.equal(frame.lines[9].includes("\x1b_G"), true, "input frame untouched");
});

test("reinsertImages pads short rows and embeds at the column", () => {
  const [row] = reinsertImages(["ab"], [{ row: 0, column: 4, sequence: "\x1b_Gi=1;x\x1b\\" }]);
  assert.equal(row, "ab  \x1b_Gi=1;x\x1b\\");
});
