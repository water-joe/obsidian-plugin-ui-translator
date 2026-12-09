import {test,expect,vi,beforeEach,afterEach} from 'vitest';
import type {App} from 'obsidian';
vi.mock('obsidian',()=>({
 getLanguage:()=> 'zh',
 Modal:class{
  contentEl=document.createElement('div');onOpen(){}onClose(){}
  setTitle(title:string){this.contentEl.setAttribute('aria-label',title);}
  open(){document.body.append(this.contentEl);this.onOpen();}
  close(){this.contentEl.remove();this.onClose();}
 },
 Setting:class{
  constructor(private el:HTMLElement){}
  setName(value:string){this.el.dataset.name=value;return this;}setDesc(value:string){this.el.dataset.desc=value;return this;}
  addToggle(callback:(t:any)=>void){const el=document.createElement('input');el.type='checkbox';this.el.append(el);const t={setValue(value:boolean){el.checked=value;return t;},setDisabled(value:boolean){el.disabled=value;return t;},onChange(fn:(value:boolean)=>void){el.onchange=()=>fn(el.checked);return t;}};callback(t);return this;}
  addButton(callback:(b:any)=>void){const el=document.createElement('button');this.el.append(el);const b={setButtonText(value:string){el.textContent=value;return b;},setCta(){return b;},onClick(fn:()=>void){el.onclick=fn;return b;}};callback(b);return this;}
 }
}));
import {confirmSourcePrompt} from '../src/source-prompt';
import {confirmPageRequest,confirmPageDecisions} from '../src/page-preview';
import {pageInput,parsePageDecisions} from '../src/page-decisions';
import {sourceDictionaryRequest,defaultSourceInstructions,type SourceDictionaryInput} from '../src/source-dictionary';
const originals={createEl:HTMLElement.prototype.createEl,createDiv:HTMLElement.prototype.createDiv,addClass:HTMLElement.prototype.addClass};
beforeEach(()=>{
 HTMLElement.prototype.createEl=function(this:HTMLElement,tag:any,options:any={}){const el=document.createElement(tag);if(options.text)el.textContent=options.text;if(options.cls)el.className=options.cls;for(const [key,value]of Object.entries(options.attr||{}))el.setAttribute(key,String(value));this.append(el);return el;}as any;
 HTMLElement.prototype.createDiv=function(options:any){return this.createEl('div',options);};
 HTMLElement.prototype.addClass=function(...names:string[]){this.classList.add(...names);};
});
afterEach(()=>{document.body.replaceChildren();Object.assign(HTMLElement.prototype,originals);});
const input:SourceDictionaryInput={plugin:{id:'fixture',name:'Fixture',version:'1'},language:'fr',source:'x.setName("Open feature");',observed:[],existing:{strings:{}}};
function button(text:string){const b=[...document.querySelectorAll('button')].find(b=>b.textContent===text);if(!b)throw new Error('Missing button '+text);return b;}

test('experimental prompt and decision preview require separate explicit approvals and render model text safely',async()=>{
 const controller=new AbortController(),page=pageInput(input.plugin,'fr',{capturedAt:'now',entries:[{text:'Open feature',role:'action',selector:'button',attribute:'text'}]},()=>undefined);
 const pending=confirmPageRequest({}as App,page,controller.signal);
 const editor=document.querySelector<HTMLTextAreaElement>('.ba-prompt-editor')!;
 expect(document.querySelector('.ba-captured-info')?.textContent).toContain('Open feature');
 expect(document.querySelector('label[for="ba-page-instructions"]')?.textContent).toBe('Prompt（可编辑）');
 expect(document.querySelector('#ba-page-instructions-help')?.textContent).toContain('这段提示词用于指导 CLI 审校上方已采集的信息');
 expect(editor.getAttribute('aria-describedby')).toBe('ba-page-instructions-help');
 expect(document.querySelector('.ba-request-preview')).toBeNull();expect(document.body.textContent).not.toContain('完整 CLI 请求');
 const defaultPrompt=editor.value;editor.value='Changed';button('恢复默认 Prompt').click();expect(editor.value).toBe(defaultPrompt);
 editor.value='';button('确认并生成决策').click();expect(document.body.textContent).toContain('Prompt 不能为空');
 editor.value='Approved page instructions';editor.dispatchEvent(new Event('input'));button('确认并生成决策').click();expect(await pending).toBe(editor.value);
 const rules=parsePageDecisions('{"decisions":[{"id":"c0","decision":"translate","translation":"Ouvrir"}]}',page);
 const declined=confirmPageDecisions({}as App,page,rules,controller.signal);expect(document.body.textContent).toContain('Open feature → Ouvrir');button('取消').click();expect(await declined).toBe(false);
 const approved=confirmPageDecisions({}as App,page,rules,controller.signal);button('确认保存并应用').click();expect(await approved).toBe(true);
 const aborted=confirmPageDecisions({}as App,page,rules,controller.signal);controller.abort();expect(await aborted).toBe(false);
 expect(await confirmPageRequest({}as App,page,controller.signal)).toBeUndefined();
});

test('source prompt previews the same protected local results sent to the CLI',async()=>{
 const results=[{text:'Open feature',origins:['scanner' as const],translation:'手动译文',manual:true}];
 const pending=confirmSourcePrompt({}as App,{...input,results},'Claude Code','',new AbortController().signal);
 expect(document.body.textContent).toContain('本地规则结果（1 条，只读）');expect(document.body.textContent).toContain('手动修正不覆盖');
 const local=document.querySelector<HTMLDetailsElement>('.ba-source-results')!;local.open=true;local.dispatchEvent(new Event('toggle'));
 expect(JSON.parse(local.querySelector('pre')!.textContent!)).toEqual(results);
 expect(document.querySelector('.ba-request-preview')).toBeNull();expect(document.body.textContent).not.toContain('完整 CLI 请求');
 const editor=document.querySelector<HTMLTextAreaElement>('.ba-prompt-editor')!;button('确认并生成词典').click();
 const approved=await pending;expect(approved).toBe(editor.value);expect(JSON.parse(sourceDictionaryRequest({...input,results},approved!)).results).toEqual(results);
});
test('source generation no longer exposes a location toggle or requires a captured page',async()=>{
 const pending=confirmSourcePrompt({}as App,input,'Claude Code','',new AbortController().signal);
 expect(document.querySelector('input[type="checkbox"]')).toBeNull();expect(document.body.textContent).not.toContain('逐位置翻译（实验）');
 const editor=document.querySelector<HTMLTextAreaElement>('.ba-prompt-editor')!;
 expect(document.querySelector('.ba-request-preview')).toBeNull();editor.value='My source prompt';editor.dispatchEvent(new Event('input'));
 button('确认并生成词典').click();expect(await pending).toBe('My source prompt');
});

test('source prompt keeps instructions and disclosures without exposing the complete CLI request',async()=>{
 const pending=confirmSourcePrompt({}as App,input,'Claude Code','chosen-model',new AbortController().signal);
 expect(document.body.textContent).toContain('完整 JS 源码');expect(document.body.textContent).toContain('chosen-model');
 expect(document.body.textContent).toContain('系统提示词（只读）');expect(document.body.textContent).toContain('源码可能包含敏感常量');
 expect(document.querySelector('.ba-request-preview')).toBeNull();expect(document.body.textContent).not.toContain('完整 CLI 请求');
 expect(document.querySelectorAll('textarea')).toHaveLength(1);
 const editor=document.querySelector<HTMLTextAreaElement>('.ba-prompt-editor')!;expect(editor.value).toBe(defaultSourceInstructions('fr'));
 editor.value='';button('确认并生成词典').click();expect(document.querySelector('.ba-service-feedback')?.textContent).toContain('Prompt 不能为空');
 editor.value='Use my glossary and return the required JSON.';editor.dispatchEvent(new Event('input'));
 expect(document.querySelector('.ba-service-feedback')?.textContent).toBe('');
 button('恢复默认 Prompt').click();expect(editor.value).toBe(defaultSourceInstructions('fr'));
 editor.value='My final instructions';editor.dispatchEvent(new Event('input'));button('确认并生成词典').click();
 const approved=await pending;expect(approved).toBe('My final instructions');
 const outgoing=JSON.parse(sourceDictionaryRequest(input,approved!));expect(outgoing.source).toBe(input.source);expect(outgoing.instructions).toBe(approved);
});
test('captured page information is readable and searchable without exposing the serialized CLI request',async()=>{
 const page=pageInput(input.plugin,'fr',{capturedAt:'2026-12-07T10:00:00Z',surface:'view:fixture',entries:[
  {text:'Open feature',role:'action',selector:'button#open',attribute:'text',context:{headings:['File actions'],descriptions:['Changes the current file']}},
  {text:'Connect',role:'action',selector:'button#connect',attribute:'aria-label',context:{headings:['Network actions'],descriptions:['Connects securely']}},
 ]},entry=>entry.text==='Open feature'?'Ouvrir':undefined);
 page.results[0].manual=true;
 const pending=confirmPageRequest({}as App,page,new AbortController().signal);
 const captured=document.querySelector<HTMLDetailsElement>('.ba-captured-info')!;
 expect(captured.open).toBe(true);expect(captured.querySelectorAll('.ba-captured-entry')).toHaveLength(2);
 expect(document.body.textContent).toContain('Open feature');expect(document.body.textContent).toContain('Ouvrir');
 expect(document.body.textContent).toContain('已手动修正');expect(document.body.textContent).toContain('button#open');
 expect(document.body.textContent).toContain('aria-label');expect(document.body.textContent).toContain('File actions');
 expect(document.body.textContent).toContain('Changes the current file');
 expect(document.querySelector('.ba-request-preview')).toBeNull();expect(document.body.textContent).not.toContain('完整 CLI 请求');
 const search=captured.querySelector<HTMLInputElement>('.ba-captured-search')!,rows=[...captured.querySelectorAll<HTMLElement>('.ba-captured-entry')];
 search.value='Connects securely';search.dispatchEvent(new Event('input'));
 expect(rows.map(row=>row.hidden)).toEqual([true,false]);
 search.value='aria-label';search.dispatchEvent(new Event('input'));expect(rows.map(row=>row.hidden)).toEqual([true,false]);
 search.value='no such entry';search.dispatchEvent(new Event('input'));
 expect(rows.every(row=>row.hidden)).toBe(true);expect(captured.textContent).toContain('没有匹配的词条');
 button('取消').click();expect(await pending).toBeUndefined();
});
test('invalid prompts stay open; closing or cancellation does not authorize a model request',async()=>{
 const controller=new AbortController();const pending=confirmSourcePrompt({}as App,input,'Codex','',controller.signal);
 const editor=document.querySelector<HTMLTextAreaElement>('.ba-prompt-editor')!;editor.value='';button('确认并生成词典').click();expect(document.body.textContent).toContain('Prompt 不能为空');
 button('取消').click();expect(await pending).toBeUndefined();
 const next=confirmSourcePrompt({}as App,input,'Ollama','model',controller.signal);controller.abort();expect(await next).toBeUndefined();expect(document.querySelector('button')).toBeNull();
 expect(await confirmSourcePrompt({}as App,input,'Claude Code','',controller.signal)).toBeUndefined();
});
