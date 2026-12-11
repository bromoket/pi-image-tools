import assert from "node:assert/strict";
import { test } from "bun:test";
const {addPreviewItemsAfterUserMessage,findNewUserMessage}=(await import("../src/inline-user-preview.ts") as any);
class UserMessageComponent{render(){return [];}}
const item={protocol:"native",mimeType:"image/png",rows:1,maxWidthCells:10,data:"data"};
test("async restored preview stays with its owning user message after later messages arrive",()=>{const before={},owner=new UserMessageComponent(),later=new UserMessageComponent();const mode={chatContainer:{children:[before],addChild(x){this.children.push(x)}}};mode.chatContainer.children.push(owner);const target=findNewUserMessage(mode,1);assert.equal(target,owner);mode.chatContainer.children.push(later);assert.equal(addPreviewItemsAfterUserMessage(mode,target,[item]),true);assert.equal(mode.chatContainer.children.indexOf(target)+1,mode.chatContainer.children.findIndex(x=>x!==owner&&x!==later&&x!==before));assert.equal(mode.chatContainer.children.at(-1),later);});
test("removed owner is not retargeted to a newer user message",()=>{const owner=new UserMessageComponent(),later=new UserMessageComponent();const mode={chatContainer:{children:[owner,later]}};mode.chatContainer.children.shift();assert.equal(addPreviewItemsAfterUserMessage(mode,owner,[item]),false);assert.deepEqual(mode.chatContainer.children,[later]);});
