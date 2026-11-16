import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import test from "node:test";
const root=fileURLToPath(new URL("..",import.meta.url)),out=join(root,".test-position-dist");rmSync(out,{recursive:true,force:true});mkdirSync(out,{recursive:true});
const config=join(out,"tsconfig.json");writeFileSync(config,JSON.stringify({compilerOptions:{target:"ES2022",module:"ESNext",moduleResolution:"Bundler",noEmit:false,noCheck:true,outDir:out,rootDir:root,skipLibCheck:true},include:["../index.ts","../src/**/*.ts","../src/**/*.d.ts"],exclude:["../node_modules","../.test-position-dist","../test"]},null,2)+"\n");
const npx=process.platform==="win32"?(process.env.ComSpec||"cmd.exe"):"npx",args=process.platform==="win32"?["/d","/s","/c",`npx --yes -p typescript@5.7.3 tsc -p ${config}`]:["--yes","-p","typescript@5.7.3","tsc","-p",config];execFileSync(npx,args,{cwd:root,stdio:"pipe"});
const {addPreviewItemsAfterUserMessage,findNewUserMessage}=await import(pathToFileURL(join(out,"src/inline-user-preview.js")).href);
class UserMessageComponent{render(){return [];}}
const item={protocol:"native",mimeType:"image/png",rows:1,maxWidthCells:10,data:"data"};
test("async restored preview stays with its owning user message after later messages arrive",()=>{const before={},owner=new UserMessageComponent(),later=new UserMessageComponent();const mode={chatContainer:{children:[before],addChild(x){this.children.push(x)}}};mode.chatContainer.children.push(owner);const target=findNewUserMessage(mode,1);assert.equal(target,owner);mode.chatContainer.children.push(later);assert.equal(addPreviewItemsAfterUserMessage(mode,target,[item]),true);assert.equal(mode.chatContainer.children.indexOf(target)+1,mode.chatContainer.children.findIndex(x=>x!==owner&&x!==later&&x!==before));assert.equal(mode.chatContainer.children.at(-1),later);});
test("removed owner is not retargeted to a newer user message",()=>{const owner=new UserMessageComponent(),later=new UserMessageComponent();const mode={chatContainer:{children:[owner,later]}};mode.chatContainer.children.shift();assert.equal(addPreviewItemsAfterUserMessage(mode,owner,[item]),false);assert.deepEqual(mode.chatContainer.children,[later]);});
