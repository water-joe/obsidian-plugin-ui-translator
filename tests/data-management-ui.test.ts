import {test,expect,vi} from 'vitest';
import type {App} from 'obsidian';
vi.mock('obsidian',()=>({
 getLanguage:()=> 'zh',Notice:vi.fn(),
 Modal:class{
  contentEl=document.createElement('div');onOpen(){}onClose(){}
  setTitle(title:string){this.contentEl.setAttribute('aria-label',title);}
  open(){document.body.append(this.contentEl);this.onOpen();}
  close(){this.contentEl.remove();this.onClose();}
 },
 Setting:class{
  constructor(private el:HTMLElement){}
  addButton(callback:(button:any)=>void){const el=document.createElement('button');this.el.append(el);const button={setButtonText(text:string){el.textContent=text;return button;},setCta(){return button;},onClick(fn:()=>void){el.onclick=fn;return button;}};callback(button);return this;}
 }
}));
import {confirmDataAction,chooseDictionaryFile,downloadDictionary} from '../src/data-management-ui';
import {Notice} from 'obsidian';
import {beforeEach,afterEach} from 'vitest';
const originalCreateEl=HTMLElement.prototype.createEl;
beforeEach(()=>{HTMLElement.prototype.createEl=function(this:HTMLElement,tag:any,options:any={}){const el=document.createElement(tag);if(options.text)el.textContent=options.text;for(const [key,value]of Object.entries(options.attr??{}))el.setAttribute(key,String(value));this.append(el);return el;}as typeof originalCreateEl;});
afterEach(()=>{HTMLElement.prototype.createEl=originalCreateEl;document.body.replaceChildren();});

test('destructive confirmation defaults to cancel and respects abort and explicit approval',async()=>{
 const controller=new AbortController();const first=confirmDataAction({}as App,'Delete','Backup first',controller.signal);
 expect(document.body.textContent).toContain('Backup first');document.querySelectorAll('button')[0].click();expect(await first).toBe(false);
 const next=confirmDataAction({}as App,'Delete','Backup first',controller.signal);document.querySelectorAll('button')[1].click();expect(await next).toBe(true);
 const aborted=confirmDataAction({}as App,'Delete','Backup first',controller.signal);controller.abort();expect(await aborted).toBe(false);expect(document.body.querySelector('button')).toBeNull();
 expect(await confirmDataAction({}as App,'Delete','Backup first',controller.signal)).toBe(false);
});
test('file picker reads only a selected bounded file, and cancellation does not return a file',async()=>{
 const controller=new AbortController(),pending=chooseDictionaryFile({}as App,controller.signal),input=document.querySelector('input')!;
 const oversized={size:20*1024*1024+1,text:vi.fn()};Object.defineProperty(input,'files',{value:[oversized],configurable:true});input.dispatchEvent(new Event('change'));expect(oversized.text).not.toHaveBeenCalled();expect(Notice).toHaveBeenCalledWith('导入文件超过 20 MB');
 Object.defineProperty(input,'files',{value:[{size:2,text:async()=> '[]'}],configurable:true});input.dispatchEvent(new Event('change'));expect(await pending).toBe('[]');
 const cancelled=chooseDictionaryFile({}as App,controller.signal);controller.abort();expect(await cancelled).toBeUndefined();expect(document.querySelector('input')).toBeNull();
});
test('a slow file read completing after cancellation cannot reopen or approve the import',async()=>{
 const controller=new AbortController(),pending=chooseDictionaryFile({}as App,controller.signal);let finish!:(value:string)=>void;
 const input=document.querySelector('input')!;Object.defineProperty(input,'files',{value:[{size:2,text:()=>new Promise<string>(resolve=>{finish=resolve;})}]});input.dispatchEvent(new Event('change'));controller.abort();expect(await pending).toBeUndefined();finish('[]');await Promise.resolve();expect(document.querySelector('input')).toBeNull();
});
test('export writes a visible vault file, never overwrites an existing export and propagates write failures',async()=>{
 const files=new Map<string,string>(),directories=new Set<string>();const app={vault:{adapter:{exists:async(path:string)=>files.has(path)||directories.has(path),mkdir:async(path:string)=>{directories.add(path);},write:vi.fn(async(path:string,value:string)=>{files.set(path,value);})}}}as unknown as App;
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
 try{
  const a=await downloadDictionary(app,'first'),b=await downloadDictionary(app,'second');expect(a).toMatch(/^UI Translator exports\//);expect(b).not.toBe(a);expect(files.get(a)).toBe('first');expect(files.get(b)).toBe('second');
  vi.mocked(app.vault.adapter.write).mockRejectedValueOnce(new Error('disk full'));await expect(downloadDictionary(app,'third')).rejects.toThrow('disk full');expect(files.size).toBe(2);
 }finally{vi.useRealTimers();}
});
