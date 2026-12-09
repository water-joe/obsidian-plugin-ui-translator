import {test,expect,vi,beforeEach,afterEach} from 'vitest';
import type {App} from 'obsidian';
vi.mock('obsidian',()=>({
 getLanguage:vi.fn(()=> 'zh'),
 Modal:class{
  contentEl=document.createElement('div');onOpen(){}onClose(){}
  setTitle(title:string){this.contentEl.setAttribute('aria-label',title);}
  open(){document.body.append(this.contentEl);this.onOpen();}
  close(){this.contentEl.remove();this.onClose();}
 },
 Setting:class{
  constructor(private el:HTMLElement){}
  addButton(callback:(b:any)=>void){const el=document.createElement('button');this.el.append(el);const b={setButtonText(value:string){el.textContent=value;return b;},setCta(){return b;},setDisabled(value:boolean){el.disabled=value;return b;},onClick(fn:()=>void){el.onclick=fn;return b;}};callback(b);return this;}
 }
}));
import {editDictionary,type DictionaryRow} from '../src/dictionary-editor';
import {getLanguage} from 'obsidian';
const originals={createEl:HTMLElement.prototype.createEl,addClass:HTMLElement.prototype.addClass};
beforeEach(()=>{
 HTMLElement.prototype.createEl=function(this:HTMLElement,tag:any,options:any={}){const el=document.createElement(tag);if(options.text)el.textContent=options.text;if(options.cls)el.className=options.cls;for(const [key,value]of Object.entries(options.attr||{}))el.setAttribute(key,String(value));this.append(el);return el;}as any;
 HTMLElement.prototype.addClass=function(...names:string[]){this.classList.add(...names);};
});
afterEach(()=>{document.body.replaceChildren();Object.assign(HTMLElement.prototype,originals);vi.mocked(getLanguage).mockReturnValue('zh');});
function button(text:string){const value=[...document.querySelectorAll('button')].find(b=>b.textContent===text);if(!value)throw new Error('Missing button '+text);return value;}
const entries=():DictionaryRow[]=>[{source:'Open panel',role:'action',translation:'打开面板',manual:false},{source:'Open panel',role:'description',translation:'开启状态',manual:false},{source:'Close panel',role:'action',translation:'关闭面板',manual:true}];
test('offline editor searches source, translation and role, saves one selected entry and shows honest scope',async()=>{
 const rows=entries(),save=vi.fn(async()=>{}),pending=editDictionary({}as App,'Fixture','简体中文',rows,save,new AbortController().signal);
 expect(document.body.textContent).toContain('同一原文和同一角色');expect(document.body.textContent).toContain('手动修正离线保存');expect(save).not.toHaveBeenCalled();
 const search=document.querySelector<HTMLInputElement>('.ba-dictionary-search')!,list=document.querySelector<HTMLSelectElement>('.ba-dictionary-list')!,editor=document.querySelector<HTMLTextAreaElement>('.ba-dictionary-value')!;
 search.value='开启状态';search.dispatchEvent(new Event('input'));expect(list.options).toHaveLength(1);expect(editor.value).toBe('开启状态');expect(document.querySelector('.ba-dictionary-source')!.textContent).toBe('Open panel');
 editor.value='面板开启状态';button('保存修正').click();await vi.waitFor(()=>expect(document.body.textContent).toContain('修正已保存，未调用模型'));
 expect(save).toHaveBeenCalledOnce();expect(save).toHaveBeenCalledWith(rows[1],'面板开启状态');expect(rows[0].translation).toBe('打开面板');expect(rows[1].manual).toBe(true);
 search.value='no such entry';search.dispatchEvent(new Event('input'));expect(list.options).toHaveLength(0);expect(editor.disabled).toBe(true);expect(button('保存修正').disabled).toBe(true);expect(document.body.textContent).toContain('没有匹配');
 button('关闭').click();await pending;
});
test('offline editor disables duplicate saves, keeps failed edits available, and closes on unload',async()=>{
 let fail!:(error:Error)=>void;const save=vi.fn(()=>new Promise<void>((_resolve,reject)=>{fail=reject;})),controller=new AbortController();
 const pending=editDictionary({}as App,'Fixture','ja',entries(),save,controller.signal),editor=document.querySelector<HTMLTextAreaElement>('.ba-dictionary-value')!;
 editor.value='開く';button('保存修正').click();button('保存修正').click();expect(save).toHaveBeenCalledOnce();expect(editor.disabled).toBe(true);
 fail(new Error('Disk write failed'));await vi.waitFor(()=>expect(document.body.textContent).toContain('Disk write failed'));expect(editor.value).toBe('開く');expect(editor.disabled).toBe(false);
 controller.abort();await pending;expect(document.querySelector('.ba-dictionary-editor')).toBeNull();
 expect(await editDictionary({}as App,'Fixture','ja',[],save,controller.signal)).toBeUndefined();expect(save).toHaveBeenCalledOnce();
});
test('conflicting page translations are blank with an explicit scope warning until manually saved',async()=>{
 vi.mocked(getLanguage).mockReturnValue('en');const rows:DictionaryRow[]=[{source:'Open panel',role:'action',translation:'',manual:false,conflicting:true}],save=vi.fn(async()=>{});
 const pending=editDictionary({}as App,'Fixture','fr',rows,save,new AbortController().signal);
 const editor=document.querySelector<HTMLTextAreaElement>('.ba-dictionary-value')!;
 expect(editor.value).toBe('');expect(document.body.textContent).toContain('different translations at different locations');expect(document.body.textContent).toContain('throughout this plugin');expect(save).not.toHaveBeenCalled();
 editor.value='Open workspace';button('Save correction').click();await vi.waitFor(()=>expect(rows[0].manual).toBe(true));expect(rows[0].conflicting).toBe(false);
 document.querySelector('.ba-dictionary-list')!.dispatchEvent(new Event('change'));expect(document.body.textContent).not.toContain('different translations at different locations');button('Close').click();await pending;
});
test('English editor uses English controls and displays literal text instead of rendering dictionary HTML',async()=>{
 vi.mocked(getLanguage).mockReturnValue('en');const rows=[{source:'<img src=x onerror=bad> label',role:'action',translation:'Literal translation',manual:false}];
 const pending=editDictionary({}as App,'Fixture','fr',rows,vi.fn(),new AbortController().signal);
 expect(document.querySelector('[aria-label="Correct translations"]')).not.toBeNull();expect(document.body.textContent).toContain('Button / menu');expect(document.querySelector('img')).toBeNull();
 expect(document.querySelector('.ba-dictionary-source')!.textContent).toBe(rows[0].source);button('Close').click();await pending;
});
