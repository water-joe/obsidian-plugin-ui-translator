import {test,expect,vi,afterEach} from 'vitest';
vi.mock('obsidian',()=>{
 class Component{
  inputEl:any;buttonEl:any;selectEl:any;callback:any;
  constructor(public el:HTMLElement,kind:string){this.inputEl=document.createElement(kind);this.buttonEl=this.selectEl=this.inputEl;el.append(this.inputEl);}
  setValue(value:any){this.inputEl.value=value;return this;}setPlaceholder(value:string){this.inputEl.placeholder=value;return this;}setDisabled(value:boolean){this.inputEl.disabled=value;return this;}
  setButtonText(value:string){this.inputEl.textContent=value;return this;}setTooltip(value:string){this.inputEl.setAttribute('aria-label',value);return this;}setCta(){return this;}addOption(key:string,value:string){const o=document.createElement('option');o.value=key;o.textContent=value;this.inputEl.append(o);return this;}
  addOptions(options:Record<string,string>){Object.entries(options).forEach(([key,value])=>this.addOption(key,value));return this;}
  onChange(callback:any){this.callback=callback;this.inputEl.addEventListener('change',()=>callback(this.inputEl.value));return this;}
  onClick(callback:any){this.inputEl.addEventListener('click',()=>{void callback();});return this;}
 }
 class Setting{
  settingEl:HTMLElement;controlEl:HTMLElement;
  constructor(parent:HTMLElement){this.settingEl=document.createElement('div');this.settingEl.className='setting-item';this.controlEl=document.createElement('div');this.settingEl.append(this.controlEl);parent.append(this.settingEl);}
  setName(value:string){this.settingEl.dataset.name=value;return this;}setDesc(value:string){this.settingEl.dataset.desc=value;return this;}setHeading(){this.settingEl.classList.add('setting-item-heading');this.settingEl.prepend(this.settingEl.dataset.name??'');return this;}
  addText(callback:any){callback(new Component(this.controlEl,'input'));return this;}addDropdown(callback:any){callback(new Component(this.controlEl,'select'));return this;}addButton(callback:any){callback(new Component(this.controlEl,'button'));return this;}addToggle(callback:any){return this.addText(callback);}addComponent(callback:any){callback(this.controlEl);return this;}
 }
 return {
  Platform:{isDesktop:true,isDesktopApp:true,isMobile:false},getLanguage:vi.fn(()=> 'zh'),parseYaml:JSON.parse,requireApiVersion:()=>false,normalizePath:(s:string)=>s,FileSystemAdapter:class{},Modal:class{},Notice:class{},Setting,
  SecretComponent:class extends Component{constructor(_app:any,el:HTMLElement){super(el,'input');}},requestUrl:vi.fn(),
  PluginSettingTab:class{containerEl=document.createElement('div');},
  Plugin:class{app:any;manifest:any;constructor(app:any,manifest:any){this.app=app;this.manifest=manifest;}async loadData(){return this.app.savedData??null;}async saveData(value:unknown){this.app.savedData=structuredClone(value);}addSettingTab(tab:any){this.app.tab=tab;}addStatusBarItem(){return document.createElement('div');}addCommand(){}registerEvent(){}}
 };
});
vi.mock('../src/local-cli',async importOriginal=>({...await importOriginal<typeof import('../src/local-cli')>(),detectCli:vi.fn(async()=>({executable:'C:\\CLI\\claude.exe',version:'Claude fixture'}))}));
import Manager from '../src/manager';
import {Platform,requestUrl,getLanguage} from 'obsidian';
import {defaultProfile} from '../src/services';
import {detectCli} from '../src/local-cli';

const originals={createEl:HTMLElement.prototype.createEl,createSpan:HTMLElement.prototype.createSpan,createDiv:HTMLElement.prototype.createDiv,empty:HTMLElement.prototype.empty,addClass:HTMLElement.prototype.addClass};
function dom(){
 HTMLElement.prototype.createEl=function(this:HTMLElement,tag:any,options:any={}){const el=document.createElement(tag);if(options.text)el.textContent=options.text;if(options.cls)el.className=options.cls;for(const [key,value]of Object.entries(options.attr??{}))el.setAttribute(key,String(value));this.append(el);return el;}as any;
 HTMLElement.prototype.createSpan=function(options:any){return this.createEl('span',options);};
 HTMLElement.prototype.createDiv=function(options:any){return this.createEl('div',options);};
 HTMLElement.prototype.empty=function(){this.replaceChildren();};HTMLElement.prototype.addClass=function(...names:string[]){this.classList.add(...names);};
}
const managers:Manager[]=[];
afterEach(()=>{managers.forEach(p=>p.onunload());managers.length=0;Object.assign(HTMLElement.prototype,originals);vi.restoreAllMocks();vi.mocked(getLanguage).mockReturnValue('zh');vi.mocked(requestUrl).mockReset();vi.mocked(detectCli).mockClear();});
const themeSource='/* @settings\n'+JSON.stringify({id:'fixture-theme',settings:[{id:'heading',type:'heading',title:'Theme options'}]})+'\n*/';
async function fixture(options:{theme?:string;styleSettings?:boolean;source?:string;manifests?:Record<string,{id:string;name:string;version:string;dir?:string}>}={}){
 dom();const events=new Map<string,()=>void>();const app:any={customCss:{theme:options.theme??''},vault:{configDir:'.obsidian',adapter:{exists:async()=>false,read:vi.fn(async()=>options.source??'body {}')}},plugins:{manifests:options.manifests??{},plugins:options.styleSettings?{'obsidian-style-settings':{}}:{}},workspace:{containerEl:document.body,on(name:string,callback:()=>void){events.set(name,callback);},onLayoutReady(){},iterateAllLeaves(){}}};
 const p=new Manager(app,{id:'multilingual-ui-translator'}as any);managers.push(p);await p.onload();app.tab.display();return {p,app,el:app.tab.containerEl as HTMLElement,events};
}
function row(el:HTMLElement,name:string){const r=[...el.querySelectorAll<HTMLElement>('.setting-item:not(.setting-item-heading)')].find(r=>r.dataset.name===name);if(!r)throw new Error('Missing row '+name);return r;}
function change(el:HTMLElement,value:string){(el as HTMLInputElement).value=value;el.dispatchEvent(new Event('change'));}
function button(el:HTMLElement,text:string){const b=[...el.querySelectorAll('button')].find(b=>b.textContent===text);if(!b)throw new Error('Missing button '+text);return b;}

test('horizontal settings tabs show one panel, group theme with plugins and keep the selected tab on refresh',async()=>{
 const {app,el}=await fixture();const tabs=()=>[...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
 const visible=()=>[...el.querySelectorAll<HTMLElement>('[role="tabpanel"]')].filter(panel=>!panel.hidden).map(panel=>panel.dataset.panel);
 expect(tabs().map(tab=>tab.textContent)).toEqual(['插件翻译','翻译服务','数据管理','使用说明']);expect(visible()).toEqual(['plugins']);
 expect(el.querySelector('[data-section="theme"]')!.closest('[role="tabpanel"]')!.getAttribute('data-panel')).toBe('plugins');
 for(const tab of tabs()){tab.click();const panel=el.querySelector<HTMLElement>('#'+tab.getAttribute('aria-controls'))!;expect(panel.hidden).toBe(false);expect(panel.getAttribute('aria-labelledby')).toBe(tab.id);expect(visible()).toEqual([panel.dataset.panel]);expect(tab.getAttribute('aria-selected')).toBe('true');expect(tabs().filter(button=>button.tabIndex===0)).toEqual([tab]);}
 app.tab.display();expect(visible()).toEqual(['help']);
 vi.mocked(getLanguage).mockReturnValue('en');app.tab.display();expect(tabs()[0].textContent).toBe('Plugin translation');expect(el.querySelector('[role="tablist"]')!.getAttribute('aria-label')).toBe('Settings sections');expect(visible()).toEqual(['help']);expect(requestUrl).not.toHaveBeenCalled();
});
test('plugin homepage starts with global display and target language controls before plugin and theme sections',async()=>{
 const {app,el}=await fixture();const panel=el.querySelector<HTMLElement>('[data-panel="plugins"]')!;
 expect(panel.hidden).toBe(false);expect(el.querySelector('[data-panel="basic"]')).toBeNull();
 expect([...panel.children].map(child=>child.className)).toEqual(['ba-settings-status','ba-general-settings','ba-settings-section','ba-settings-section']);
 const toggle=row(el,'显示已保存的译文'),language=row(el,'目标语言');
 expect(toggle.closest('[role="tabpanel"]')).toBe(panel);expect(language.closest('[role="tabpanel"]')).toBe(panel);
 expect(toggle.dataset.desc).toBe('影响全部插件和主题；关闭只恢复原文，不删除任何语言的词典。');
 expect([...panel.querySelectorAll<HTMLElement>('.setting-item:not(.setting-item-heading)')].slice(0,2)).toEqual([toggle,language]);
 expect([...panel.querySelectorAll<HTMLElement>('[data-section]')].map(section=>section.dataset.section)).toEqual(['plugins','theme']);
 vi.mocked(getLanguage).mockReturnValue('en');app.tab.display();
 expect(row(el,'Show saved translations').dataset.desc).toBe('Applies to all plugins and themes. Turning this off restores original text without deleting dictionaries for any language.');
 expect(row(el,'Target language').closest('[role="tabpanel"]')!.getAttribute('data-panel')).toBe('plugins');
 expect(app.vault.adapter.read).not.toHaveBeenCalled();expect(requestUrl).not.toHaveBeenCalled();
});
test('settings tabs support arrow keys, Home and End with focus following the selected panel',async()=>{
 const {el}=await fixture();document.body.append(el);
 try{
  const tabs=[...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')];const key=(tab:HTMLButtonElement,value:string)=>tab.dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true}));
  tabs[0].focus();key(tabs[0],'ArrowLeft');expect(document.activeElement).toBe(tabs[3]);expect(tabs[3].getAttribute('aria-selected')).toBe('true');
  key(tabs[3],'ArrowRight');expect(document.activeElement).toBe(tabs[0]);key(tabs[0],'End');expect(document.activeElement).toBe(tabs[3]);key(tabs[3],'Home');expect(document.activeElement).toBe(tabs[0]);
  expect(el.querySelectorAll('[role="tabpanel"]:not([hidden])')).toHaveLength(1);
 }finally{el.remove();}
});
test('switching settings tabs preserves service input nodes and unsaved drafts without saving or requesting',async()=>{
 const {p,app,el}=await fixture();const tabs=()=>[...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')];tabs()[1].click();
 change(row(el,'翻译服务').querySelector('select')!,'custom');const input=row(el,'服务地址').querySelector('input')!;change(input,'https://example.invalid/draft');change(row(el,'模型').querySelector('input')!,'unsaved-model');const before=JSON.stringify(app.savedData);
 tabs()[0].click();tabs()[2].click();tabs()[1].click();expect(row(el,'服务地址').querySelector('input')).toBe(input);expect(input.value).toBe('https://example.invalid/draft');expect(JSON.stringify(app.savedData)).toBe(before);expect(p.preferences.serviceId).toBe('deepseek');
 app.tab.display();expect(el.querySelector<HTMLElement>('[data-panel="service"]')!.hidden).toBe(false);expect(row(el,'服务地址').querySelector('input')!.value).toBe('https://example.invalid/draft');expect(row(el,'模型').querySelector('input')!.value).toBe('unsaved-model');expect(requestUrl).not.toHaveBeenCalled();
});

test('data management exposes paths and guarded actions in Chinese and English, with no native folder button on mobile',async()=>{
 const {p,app,el}=await fixture();let section=el.querySelector('[data-section="data"]')!;
 expect(section.textContent).toContain('data.json');expect(section.textContent).toContain('复制路径');expect(section.querySelectorAll('button').length).toBeGreaterThan(5);expect(button(section as HTMLElement,'打开文件夹')).toBeTruthy();
 expect(section.querySelector('select')!.value).toBe('history');
 p.busyId='fixture';app.tab.display();section=el.querySelector('[data-section="data"]')!;expect(button(section as HTMLElement,'删除数据…').disabled).toBe(true);expect(button(section as HTMLElement,'导入词典').disabled).toBe(true);p.busyId='';
 vi.mocked(getLanguage).mockReturnValue('en');app.tab.display();section=el.querySelector('[data-section="data"]')!;expect(section.textContent).toContain('Data management');expect(button(section as HTMLElement,'Export dictionaries')).toBeTruthy();
 const original={...Platform};try{Platform.isMobile=true;Platform.isDesktopApp=false;app.tab.display();section=el.querySelector('[data-section="data"]')!;expect(section.textContent).not.toContain('Open folder');expect(section.textContent).toContain('Copy path');}finally{Object.assign(Platform,original);}
});

test('HTTP timeout input validates before saving and survives reload without requests',async()=>{
 const {p,app,el}=await fixture();
 change(row(el,'翻译服务').querySelector('select')!,'custom');change(row(el,'服务地址').querySelector('input')!,'https://example.invalid');change(row(el,'模型').querySelector('input')!,'fixture');
 const input=()=>row(el,'请求超时（秒）').querySelector('input')!;
 expect(input().value).toBe('30');change(input(),'90');button(el,'仅保存').click();await vi.waitFor(()=>expect(p.preferences.serviceId).toBe('custom'));expect(app.savedData.profiles.custom.timeoutSeconds).toBe(90);
 const before=JSON.stringify(app.savedData);change(input(),'14');button(el,'仅保存').click();await vi.waitFor(()=>expect(el.textContent).toContain('15 至 600 秒'));expect(JSON.stringify(app.savedData)).toBe(before);
 const reload=new Manager(app,{id:'multilingual-ui-translator'}as any);managers.push(reload);await reload.onload();expect(reload.preferences.profiles.custom!.timeoutSeconds).toBe(90);expect(requestUrl).not.toHaveBeenCalled();
});

test('latest plugin result appears below its row, survives reopening and localizes without a task tab',async()=>{
 const {p,app,el}=await fixture({manifests:{fixture:{id:'fixture',name:'Fixture plugin',version:'1'}}});
 const task=await p.taskHistory.start('labels','Fixture plugin',p.settings.language,'fixture');await p.taskHistory.checkpoint(task,{total:100,completed:36,reused:24,translated:12});await p.taskHistory.finish(task,'failed',new Error('请求超时，请稍后重试'));
 app.tab.display();let record=el.querySelector<HTMLElement>('.ba-task-record')!;expect(record.hidden).toBe(false);expect(record.previousElementSibling).toBe(row(el,'Fixture plugin'));expect(record.getAttribute('data-state')).toBe('failed');expect(record.textContent).toContain('已保存进度 36/100 条');expect(record.textContent).toContain('剩余 64 条');expect(record.textContent).toContain('请求超时');expect(el.querySelector('[data-panel="tasks"]')).toBeNull();
 app.tab.display();expect(el.querySelector('.ba-task-record')!.textContent).toContain('Fixture plugin');
 vi.mocked(getLanguage).mockReturnValue('en');app.tab.display();record=el.querySelector<HTMLElement>('.ba-task-record')!;expect(record.textContent).toContain('Failed');expect(record.textContent).toContain('Saved progress 36/100');expect(record.textContent).toContain('timed out');
 expect(requestUrl).not.toHaveBeenCalled();
});
test('task details default to collapsed for finished states, keep manual expansion during updates and collapse on reopening',async()=>{
 const {p,app,el}=await fixture({manifests:{fixture:{id:'fixture',name:'Fixture',version:'1'}}});
 for(const state of ['success','failed','cancelled'] as const){
  const task=await p.taskHistory.start('source','Fixture',p.settings.language,'fixture');await p.taskHistory.finish(task,state);app.tab.display();
  const record=el.querySelector<HTMLDetailsElement>('.ba-task-record')!;expect(record.tagName).toBe('DETAILS');expect(record.open).toBe(false);expect(record.querySelector('summary')!.textContent).toContain('Fixture');
  record.open=true;app.tab.refreshTaskSettings();expect(record.open).toBe(true);app.tab.display();expect(el.querySelector<HTMLDetailsElement>('.ba-task-record')!.open).toBe(false);
 }
});
test('running details expose cancellation and automatically collapse after completion',async()=>{
 const {p,app,el}=await fixture({manifests:{fixture:{id:'fixture',name:'Fixture',version:'1'}}});const task=await p.taskHistory.start('source','Fixture',p.settings.language,'fixture');p.busyId='fixture';app.tab.display();
 const record=el.querySelector<HTMLDetailsElement>('.ba-task-record')!;expect(record.open).toBe(true);expect(button(record,'取消')).toBeTruthy();record.open=false;app.tab.refreshTaskSettings();expect(record.open).toBe(false);
 await p.taskHistory.finish(task,'success');p.busyId='';app.tab.refreshTaskSettings();expect(record.open).toBe(false);expect(record.querySelector('button')).toBeNull();expect(record.querySelector('summary')!.textContent).toContain('已完成');
});
test('inline task progress refreshes and cancels in place without rebuilding unsaved service inputs',async()=>{
 const {p,app,el}=await fixture({manifests:{fixture:{id:'fixture',name:'Fixture',version:'1'}}});
 await p.taskHistory.start('source','Fixture',p.settings.language,'fixture');p.busyId='fixture';p.progress='正在准备 Prompt（不调用模型）…';app.tab.display();
 const record=el.querySelector<HTMLElement>('.ba-task-record')!,input=row(el,'模型').querySelector('input')!,cancel=vi.spyOn(p,'cancel');
 expect(record.textContent).toContain('正在准备 Prompt');expect(button(record,'取消')).toBeTruthy();p.progress='CLI 正在审查本地结果并结合源码查漏、修正…';app.tab.refreshTaskSettings();
 expect(el.querySelector('.ba-task-record')).toBe(record);expect(record.textContent).toContain('CLI 正在审查');expect(row(el,'模型').querySelector('input')).toBe(input);button(record,'取消').click();expect(cancel).toHaveBeenCalledOnce();
 expect(requestUrl).not.toHaveBeenCalled();
});
test('inline results isolate target ids and languages, showing only the latest task even after a rename',async()=>{
 const {p,app,el}=await fixture({manifests:{first:{id:'first',name:'Same name',version:'1'},second:{id:'second',name:'Same name',version:'1'}}});
 const old=await p.taskHistory.start('source','Old name',p.settings.language,'first');old.processed=3;await p.taskHistory.finish(old,'success');
 const recent=await p.taskHistory.start('source','Old name',p.settings.language,'first');recent.processed=7;await p.taskHistory.finish(recent,'success');
 await p.taskHistory.start('source','Same name','ja','first');app.tab.display();
 const records=[...el.querySelectorAll<HTMLElement>('.ba-task-record')];expect(records[0].hidden).toBe(false);expect(records[0].textContent).toContain('本次新增或修正 7 条');expect(records[0].textContent).not.toContain('本次新增或修正 3 条');expect(records[1].hidden).toBe(true);
 expect(p.taskHistory.all()).toHaveLength(3);expect(requestUrl).not.toHaveBeenCalled();
});
test('legacy name-only results remain usable for unique plugins but not ambiguous names or themes',async()=>{
 const {p,app,el}=await fixture({manifests:{first:{id:'first',name:'Same name',version:'1'},second:{id:'second',name:'Same name',version:'1'},unique:{id:'unique',name:'Unique',version:'1'}}});
 await p.taskHistory.start('source','Same name',p.settings.language);const legacy=await p.taskHistory.start('labels','Unique',p.settings.language);await p.taskHistory.finish(legacy,'cancelled');await p.taskHistory.start('theme','Unique',p.settings.language);
 app.tab.display();const visible=[...el.querySelectorAll<HTMLElement>('.ba-task-record')].filter(record=>!record.hidden);expect(visible).toHaveLength(1);expect(visible[0].dataset.targetId).toBe('unique');expect(visible[0].dataset.state).toBe('cancelled');
});
test('theme results stay under the current theme and completed counts do not show a resume warning',async()=>{
 const {p,app,el}=await fixture({theme:'Fixture',styleSettings:true,source:themeSource});await vi.waitFor(()=>expect(el.querySelector<HTMLElement>('[data-section="theme"]')!.hidden).toBe(false));
 const task=await p.taskHistory.start('theme','Fixture',p.settings.language);await p.taskHistory.checkpoint(task,{total:10,completed:10,reused:3,translated:7});await p.taskHistory.finish(task,'success');app.tab.display();
 const section=el.querySelector('[data-section="theme"]')!,record=section.querySelector<HTMLElement>('.ba-task-record')!;expect(record.hidden).toBe(false);expect(record.textContent).toContain('已完成 10/10 条；本次新增翻译 7 条');expect(record.textContent).not.toContain('任务成功后才提交');
});

test('plugin browsing and search use manifests only, never read bundles or hide plugins by language',async()=>{
 const manifests={
  english:{id:'english',name:'English plugin',version:'1'},
  chinese:{id:'chinese',name:'中文插件',version:'1'},
  unreadable:{id:'unreadable',name:'Unreadable plugin',version:'1'},
  'multilingual-ui-translator':{id:'multilingual-ui-translator',name:'Translator',version:'1'},
  'bilingual-assistant':{id:'bilingual-assistant',name:'Legacy translator',version:'1'}
 };
 const {p,app,el}=await fixture({manifests});const read=app.vault.adapter.read;
 read.mockRejectedValue(new Error('Browsing must not read plugin source'));document.body.append(el);
 const ids=()=>[...el.querySelectorAll<HTMLElement>('.ba-plugin-row')].map(row=>row.dataset.pluginId);
 const search=()=>row(el,'查找插件').querySelector('input')!;
 try{
  expect(ids().sort()).toEqual(['chinese','english','unreadable']);expect(read).not.toHaveBeenCalled();
  expect(el.querySelector('.ba-list-summary')!.textContent).toContain('3 / 3');
  change(search(),' ENGLISH ');expect(ids()).toEqual(['english']);expect(el.querySelector('.ba-list-summary')!.textContent).toContain('1 / 3');
  change(search(),'中文');expect(ids()).toEqual(['chinese']);change(search(),'unREADable');expect(ids()).toEqual(['unreadable']);
  change(search(),'missing');expect(ids()).toEqual([]);expect(el.querySelector('.ba-empty')!.textContent).toContain('没有匹配');
  change(search(),'   ');expect(ids()).toHaveLength(3);
  // Allow any accidentally scheduled background work time to run, including while the old tab is detached.
  el.remove();app.tab.display();await new Promise(resolve=>setTimeout(resolve,30));expect(read).not.toHaveBeenCalled();
  await p.setTargetLanguage('en');app.tab.display();expect(ids()).toHaveLength(3);expect(read).not.toHaveBeenCalled();
  vi.spyOn(p.catalog,'get').mockImplementation(id=>id==='english'?{pluginId:id,version:'1',language:p.settings.language,sourceHash:'fixture',enabled:false,updatedAt:'fixture',strings:{Open:'打开'}}:undefined);
  app.tab.display();expect(row(el,'English plugin').dataset.desc).toContain('已恢复原文 · 已保存 1 条');
  vi.mocked(getLanguage).mockReturnValue('en');app.tab.display();expect(el.querySelector('.ba-list-summary')!.textContent).toContain('Showing 3 / 3 installed plugins');
  expect(read).not.toHaveBeenCalled();expect(requestUrl).not.toHaveBeenCalled();
 }finally{el.remove();}
});
test('translation reads only the explicitly selected bundle and reports no candidates without calling a model',async()=>{
 const {p,app,el}=await fixture({manifests:{selected:{id:'selected',name:'Selected plugin',version:'1',dir:'custom/plugins/selected'},other:{id:'other',name:'Other plugin',version:'1'}}});
 app.vault.adapter.read.mockImplementation(async(path:string)=>{if(path!=='custom/plugins/selected/main.js')throw new Error('Unselected plugin must not be read');return 'const internal = 1;';});
 expect(app.vault.adapter.read).not.toHaveBeenCalled();
 await p.saveService('custom',{...defaultProfile('custom'),baseUrl:'https://example.invalid',model:'fixture'});app.tab.display();
 await expect(p.translatePlugin('selected')).rejects.toThrow('没有识别到可翻译的界面词条');
 expect(app.vault.adapter.read.mock.calls).toEqual([['custom/plugins/selected/main.js']]);expect(p.busyId).toBe('');
 app.tab.display();expect(el.querySelectorAll('.ba-plugin-row')).toHaveLength(2);expect(app.vault.adapter.read).toHaveBeenCalledOnce();expect(requestUrl).not.toHaveBeenCalled();
});
test('empty plugin list distinguishes no installations from no search matches in both UI languages',async()=>{
 const {app,el}=await fixture();expect(el.querySelector('.ba-empty')!.textContent).toBe('没有其他已安装插件。');
 change(row(el,'查找插件').querySelector('input')!,'absent');expect(el.querySelector('.ba-empty')!.textContent).toContain('没有匹配');
 change(row(el,'查找插件').querySelector('input')!,'');vi.mocked(getLanguage).mockReturnValue('en');app.tab.display();
 expect(el.querySelector('.ba-empty')!.textContent).toBe('No other plugins are installed.');expect(app.vault.adapter.read).not.toHaveBeenCalled();expect(requestUrl).not.toHaveBeenCalled();
});

test('location-specific generation has no separate settings switch or plugin action',async()=>{
 const {p,app,el}=await fixture({manifests:{fixture:{id:'fixture',name:'Fixture',version:'1'}}});
 await p.saveService('local-cli',defaultProfile('local-cli'));app.tab.display();
 expect(el.querySelector('[data-name="页面逐位置翻译（实验）"]')).toBeNull();expect(el.querySelector('[data-name="逐位置翻译（实验）"]')).toBeNull();
 expect([...row(el,'Fixture').querySelectorAll('button')].map(b=>b.textContent)).toEqual(['生成翻译']);
 vi.mocked(getLanguage).mockReturnValue('en');app.tab.display();expect(el.textContent).not.toContain('Location-specific page translation (experimental)');
 expect([...row(el,'Fixture').querySelectorAll('button')].map(b=>b.textContent)).toEqual(['Generate translations']);expect(requestUrl).not.toHaveBeenCalled();
});

test('settings use neutral translation labels and show the target independently from the UI language',async()=>{
 const {p,app,el}=await fixture({theme:'Fixture',styleSettings:true,source:themeSource});
 await vi.waitFor(()=>expect(el.querySelector<HTMLElement>('[data-section="theme"]')!.hidden).toBe(false));
 const provider=row(el,'翻译服务').querySelector('select')!;
 expect([...provider.options].map(option=>option.value)).toEqual(['local-cli','deepseek','openai','openrouter','custom','deepl','deeplx']);
 expect(provider.options[0].textContent).toBe('AI 助手（CLI）');expect(provider.value).toBe(p.preferences.serviceId);expect(provider.value).toBe('deepseek');
 expect(app.tab.getSettingDefinitions()[0].name).toBe('插件翻译管理');
 expect(el.textContent).toContain('主题设置翻译');expect(el.textContent).not.toContain('当前使用默认主题，无可翻译的主题设置。');
 expect(el.textContent).not.toContain('汉化');
 await p.setTargetLanguage('ja');app.tab.display();
 expect(el.textContent).toContain('将当前主题在 Style Settings 中的标题、说明和选项翻译为 日本語。');
 expect(button(el,'翻译')).toBeTruthy();expect(row(el,'Fixture').dataset.desc).toBe('未翻译');
 vi.mocked(getLanguage).mockReturnValue('en');app.tab.display();
 expect(app.tab.getSettingDefinitions()[0].name).toBe('Plugin translation manager');
 const englishProvider=row(el,'Translation service').querySelector('select')!;expect(englishProvider.options[0].value).toBe('local-cli');expect(englishProvider.options[0].textContent).toBe('AI assistant (CLI)');expect(englishProvider.value).toBe('deepseek');
 expect(el.textContent).toContain('Theme settings translation');
 expect(el.textContent).toContain("Translate the current theme's Style Settings headings, descriptions and options into 日本語.");
 expect(button(el,'Translate')).toBeTruthy();expect(p.preferences.targetLanguage).toBe('ja');
 expect(el.textContent).not.toContain('当前主题翻译');expect(el.textContent).not.toContain('汉化');expect(requestUrl).not.toHaveBeenCalled();
});

test('button changes preserve the original compact help layout in both UI languages',async()=>{
 const {app,el}=await fixture();
 const help=()=>el.querySelector('[data-section="help"]')!;
 const body=()=>help().querySelector('.ba-section-body')!;
 expect([...body().children].map(child=>child.tagName)).toEqual(['P','P']);
 expect(help().querySelector('.ba-help-guide')).toBeNull();
 expect(help().textContent).toContain('了解翻译范围、词典保存与原文保护。');
 expect(body().textContent).toContain('点击“翻译”后才会请求翻译服务。');
 expect(body().textContent).toContain('词条翻译仅扫描明确用于显示的静态词条');
 vi.mocked(getLanguage).mockReturnValue('en');app.tab.display();
 expect([...body().children].map(child=>child.tagName)).toEqual(['P','P']);
 expect(help().textContent).toContain('Translation scope, dictionary storage and preservation of original text.');
 expect(body().textContent).toContain('Only clicking Translate contacts the service.');
 expect(body().textContent).toContain('Label translation scans explicit display text');
 expect(requestUrl).not.toHaveBeenCalled();
});

test('theme translation stays hidden for the default theme and until Style Settings is enabled',async()=>{
 const {p,app,el}=await fixture({source:themeSource});const section=()=>el.querySelector<HTMLElement>('[data-section="theme"]')!;
 expect(section().hidden).toBe(true);expect(section().querySelector('button')).toBeNull();
 app.customCss.theme='Fixture';p.refresh();await vi.waitFor(()=>expect(app.vault.adapter.read).toHaveBeenCalledWith('.obsidian/themes/Fixture/theme.css'));
 expect(section().hidden).toBe(true);
 app.plugins.plugins['obsidian-style-settings']={};await vi.waitFor(()=>{p.refresh();expect(section().hidden).toBe(false);});
 delete app.plugins.plugins['obsidian-style-settings'];p.refresh();expect(section().hidden).toBe(true);expect(section().querySelector('button')).toBeNull();
 expect(requestUrl).not.toHaveBeenCalled();
});
test('theme translation follows supported settings, theme changes and unreadable CSS without model requests',async()=>{
 const {p,app,el,events}=await fixture({theme:'Fixture',styleSettings:true});const section=()=>el.querySelector<HTMLElement>('[data-section="theme"]')!;
 await vi.waitFor(()=>expect(app.vault.adapter.read).toHaveBeenCalled());expect(section().hidden).toBe(true);
 app.vault.adapter.read.mockResolvedValue(themeSource);events.get('css-change')!();
 await vi.waitFor(()=>expect(section().hidden).toBe(false));expect(row(el,'Fixture').dataset.desc).toBe('未翻译');
 const supported=p.themeForTranslation();p.refresh();expect(p.themeForTranslation()).toBe(supported);
 app.customCss.theme='Other';app.vault.adapter.read.mockResolvedValue('/* @settings\nnot JSON\n*/');p.refresh();expect(section().hidden).toBe(true);
 await vi.waitFor(()=>expect(app.vault.adapter.read).toHaveBeenCalledWith('.obsidian/themes/Other/theme.css'));expect(section().querySelector('button')).toBeNull();
 app.vault.adapter.read.mockRejectedValue(new Error('Unreadable CSS'));events.get('css-change')!();
 await vi.waitFor(()=>expect(p.themeForTranslation()).toBeUndefined());expect(section().hidden).toBe(true);
 app.customCss.theme='';p.refresh();expect(section().hidden).toBe(true);expect(requestUrl).not.toHaveBeenCalled();
});
test('CLI model picker follows the CLI by default, keeps custom IDs separate, and expands advanced settings by default',async()=>{
 const {p,el}=await fixture();change(row(el,'翻译服务').querySelector('select')!,'local-cli');
 const model=()=>row(el,'模型').querySelector('select')!;
 expect(model().value).toBe('default');expect([...model().options].map(o=>o.textContent)).toEqual(['默认模型（推荐）','自定义模型…']);
 expect(el.querySelector<HTMLDetailsElement>('.ba-cli-advanced')!.open).toBe(true);expect(row(el,'后台执行权限').dataset.desc).toContain('不弹出权限询问');expect(row(el,'后台执行权限').textContent).toContain('无工具 · 不询问');
 change(model(),'custom');change(row(el,'模型名称').querySelector('input')!,'my-provider-model');button(el,'仅保存').click();await vi.waitFor(()=>expect(p.serviceBusy).toBe(false));expect(p.preferences.profiles['local-cli']!.model).toBe('my-provider-model');
 change(model(),'default');expect([...el.querySelectorAll<HTMLElement>('.setting-item:not(.setting-item-heading)')].some(r=>r.dataset.name==='模型名称')).toBe(false);button(el,'仅保存').click();await vi.waitFor(()=>expect(p.serviceBusy).toBe(false));expect(p.preferences.profiles['local-cli']!.model).toBe('');
 expect(requestUrl).not.toHaveBeenCalled();
});

test('OpenCode appears beside other CLIs, saves its own model ID, and preserves the advanced panel choice',async()=>{
 const {p,el}=await fixture();change(row(el,'翻译服务').querySelector('select')!,'local-cli');const kinds=row(el,'CLI 类型').querySelector('select')!;
 expect([...kinds.options].map(o=>o.textContent)).toEqual(['Claude Code','Codex','OpenCode','Ollama']);change(kinds,'opencode');
 let advanced=el.querySelector<HTMLDetailsElement>('.ba-cli-advanced')!;expect(advanced.open).toBe(true);advanced.open=false;advanced.dispatchEvent(new Event('toggle'));
 change(row(el,'模型').querySelector('select')!,'custom');expect(row(el,'模型名称').dataset.desc).toContain('provider/model');change(row(el,'模型名称').querySelector('input')!,'fixture/model');
 advanced=el.querySelector<HTMLDetailsElement>('.ba-cli-advanced')!;expect(advanced.open).toBe(false);button(el,'仅保存').click();await vi.waitFor(()=>expect(p.serviceBusy).toBe(false));expect(p.preferences.profiles['local-cli']).toMatchObject({model:'fixture/model',cli:{kind:'opencode'}});expect(requestUrl).not.toHaveBeenCalled();
});

test('CLI guidance uses compact setting descriptions and collapsed connection details',async()=>{
 const {app,el}=await fixture();change(row(el,'翻译服务').querySelector('select')!,'local-cli');
 const help=el.querySelector<HTMLDetailsElement>('.ba-cli-guide')!;expect(help.open).toBe(false);expect(help.querySelector('summary')!.textContent).toBe('连接与隐私说明');
 expect(help.textContent).toContain('请先在终端完成 CLI 登录');expect(help.textContent).toContain('仍可能连接云端并计费');expect(help.textContent).toContain('这不是系统级沙箱');
 expect(row(el,'CLI 类型').dataset.desc).toBe('复用终端中已登录的助手，无需在此填写 API Key。');expect(row(el,'配置').dataset.desc).toContain('可能计费');
 expect(el.querySelectorAll('.ba-service-form > p').length).toBe(0);
 vi.mocked(getLanguage).mockReturnValue('en');app.tab.display();change(row(el,'Translation service').querySelector('select')!,'local-cli');
 expect(el.querySelector('.ba-cli-guide summary')!.textContent).toBe('Connection and privacy details');expect(row(el,'Configuration').dataset.desc).toContain('may incur charges');expect(requestUrl).not.toHaveBeenCalled();
});

test('provider selection gates source mode and each plugin has one matching primary action',async()=>{
 const {p,app,el}=await fixture();const manifest={id:'fixture',name:'Fixture',version:'1'};app.plugins.manifests.fixture=manifest;
 document.body.append(el);
 const source=vi.spyOn(p,'translatePluginWithCli').mockResolvedValue({total:0,translated:0,cancelled:true});
 const labels=vi.spyOn(p,'translatePlugin').mockResolvedValue({total:1,translated:1});
 try{
  app.tab.display();await vi.waitFor(()=>expect(el.querySelector('[data-plugin-id="fixture"]')).not.toBeNull());
  expect(row(el,'Fixture').querySelectorAll('button').length).toBe(1);expect(button(row(el,'Fixture'),'翻译')).toBeTruthy();
  expect([...el.querySelectorAll('button')].some(b=>b.textContent==='生成翻译'||b.textContent==='CLI 生成词典')).toBe(false);
  expect([...el.querySelectorAll<HTMLElement>('.setting-item:not(.setting-item-heading)')].some(r=>r.dataset.name==='翻译方式')).toBe(false);
  change(row(el,'翻译服务').querySelector('select')!,'local-cli');expect(button(row(el,'Fixture'),'翻译').disabled).toBe(true);expect(el.textContent).toContain('服务尚未保存');
  button(el,'仅保存').click();await vi.waitFor(()=>expect(p.serviceBusy).toBe(false));
  expect(p.preferences.serviceId).toBe('local-cli');expect(button(row(el,'Fixture'),'生成翻译').disabled).toBe(false);expect([...row(el,'Fixture').querySelectorAll('button')].map(b=>b.textContent)).toEqual(['生成翻译']);
  button(row(el,'Fixture'),'生成翻译').click();await vi.waitFor(()=>expect(source).toHaveBeenCalledWith('fixture',expect.any(Function)));expect(labels).not.toHaveBeenCalled();
  change(row(el,'翻译方式').querySelector('select')!,'labels');await vi.waitFor(()=>expect(p.serviceBusy).toBe(false));
  expect(p.preferences.cliMethod).toBe('labels');expect(app.savedData.cliMethod).toBe('labels');expect(row(el,'Fixture').querySelectorAll('button').length).toBe(1);
  button(row(el,'Fixture'),'翻译').click();await vi.waitFor(()=>expect(labels).toHaveBeenCalledWith('fixture',expect.any(Function)));
  const reload=new Manager(app,{id:'multilingual-ui-translator'}as any);managers.push(reload);await reload.onload();expect(reload.preferences.cliMethod).toBe('labels');
  change(row(el,'翻译方式').querySelector('select')!,'source');await vi.waitFor(()=>expect(p.serviceBusy).toBe(false));
  change(row(el,'翻译服务').querySelector('select')!,'custom');expect([...row(el,'Fixture').querySelectorAll('button')].some(b=>b.textContent==='生成翻译')).toBe(false);expect(button(row(el,'Fixture'),'翻译').disabled).toBe(true);
  const serviceTest=vi.spyOn(p,'testService');button(el,'仅保存').click();await vi.waitFor(()=>expect(p.preferences.serviceId).toBe('custom'));await vi.waitFor(()=>expect(p.serviceBusy).toBe(false));
  expect(serviceTest).not.toHaveBeenCalled();expect(button(row(el,'Fixture'),'翻译').disabled).toBe(false);expect([...el.querySelectorAll<HTMLElement>('.setting-item:not(.setting-item-heading)')].some(r=>r.dataset.name==='翻译方式')).toBe(false);
  expect(requestUrl).not.toHaveBeenCalled();
 }finally{el.remove();}
});
test('source actions put correction before generation and keep restore last in both UI languages',async()=>{
 const {p,app,el}=await fixture();const manifest={id:'fixture',name:'Fixture',version:'1'};app.plugins.manifests.fixture=manifest;
 document.body.append(el);
 try{
  await p.saveService('local-cli',defaultProfile('local-cli'));
  vi.spyOn(p.catalog,'get').mockReturnValue({pluginId:'fixture',language:p.settings.language,version:'1',sourceHash:'fixture',enabled:true,updatedAt:'fixture',strings:{'Open panel':'打开面板'}});
  app.tab.display();await vi.waitFor(()=>expect(el.querySelector('[data-plugin-id="fixture"]')).not.toBeNull());
  const actions=()=>row(el,'Fixture').querySelector<HTMLElement>('.ba-plugin-actions')!;
  expect([...actions().querySelectorAll('button')].map(b=>b.textContent)).toEqual(['修正译文','生成翻译','恢复原文']);
  expect(button(actions(),'生成翻译').getAttribute('aria-label')).toBe('先预览、可编辑提示词，确认后生成翻译。');
  expect(button(actions(),'修正译文').disabled).toBe(false);
  vi.mocked(getLanguage).mockReturnValue('en');app.tab.display();await vi.waitFor(()=>expect(el.querySelector('[data-plugin-id="fixture"]')).not.toBeNull());
  expect([...actions().querySelectorAll('button')].map(b=>b.textContent)).toEqual(['Correct translations','Generate translations','Restore original']);
  expect(button(actions(),'Generate translations').getAttribute('aria-label')).toBe('Preview and edit the prompt first, then confirm to generate translations.');
  expect(actions().classList.contains('ba-plugin-actions-source')).toBe(true);
  vi.mocked(getLanguage).mockReturnValue('zh');await p.setCliMethod('labels');app.tab.display();
  await vi.waitFor(()=>expect(el.querySelector('[data-plugin-id="fixture"]')).not.toBeNull());
  expect(actions().classList.contains('ba-plugin-actions-source')).toBe(false);
  expect([...actions().querySelectorAll('button')].map(b=>b.textContent)).toEqual(['补翻新增','修正译文','恢复原文']);
  await p.setCliMethod('source');app.tab.display();
  expect(actions().classList.contains('ba-plugin-actions-source')).toBe(true);
  expect(requestUrl).not.toHaveBeenCalled();
 }finally{el.remove();}
});

test('captured page review stays out of plugin settings while dictionary editing remains available',async()=>{
 const {p,app,el}=await fixture();const manifest={id:'fixture',name:'Fixture',version:'1'};app.plugins.manifests.fixture=manifest;
 document.body.append(el);
 const source=vi.spyOn(p,'translatePluginWithCli'),editor=vi.spyOn(p,'editPluginDictionary').mockResolvedValue();
 const target=document.createElement('div');target.innerHTML='<button>Open panel</button>';document.body.append(target);
 try{
  await p.saveService('local-cli',defaultProfile('local-cli'));app.setting={activeTab:{id:'fixture',containerEl:target}};p.refresh();app.setting.activeTab={id:'multilingual-ui-translator',containerEl:el};
  vi.spyOn(p.catalog,'get').mockReturnValue({pluginId:'fixture',language:p.settings.language,version:'1',sourceHash:'fixture',enabled:true,updatedAt:'fixture',strings:{'Open panel':'打开面板'}});
  app.tab.display();await vi.waitFor(()=>expect(el.querySelector('[data-plugin-id="fixture"]')).not.toBeNull());
  expect([...row(el,'Fixture').querySelectorAll('button')].map(b=>b.textContent)).toEqual(['修正译文','生成翻译','恢复原文']);
  expect(button(row(el,'Fixture'),'修正译文').disabled).toBe(false);
  button(row(el,'Fixture'),'修正译文').click();await vi.waitFor(()=>expect(editor).toHaveBeenCalledOnce());expect(source).not.toHaveBeenCalled();
  vi.mocked(getLanguage).mockReturnValue('en');app.tab.display();await vi.waitFor(()=>expect(el.querySelector('[data-plugin-id="fixture"]')).not.toBeNull());
  expect([...row(el,'Fixture').querySelectorAll('button')].map(b=>b.textContent)).toEqual(['Correct translations','Generate translations','Restore original']);
  expect(el.textContent).not.toContain('Review the current interface by location');expect(requestUrl).not.toHaveBeenCalled();
 }finally{el.remove();target.remove();}
});

test('mobile keeps CLI-only actions unavailable while API label translation remains usable',async()=>{
 const {p,app,el}=await fixture();const manifest={id:'fixture',name:'Fixture',version:'1'};app.plugins.manifests.fixture=manifest;
 document.body.append(el);
 try{
  await p.saveService('local-cli',defaultProfile('local-cli'));Object.assign(Platform,{isDesktopApp:false,isMobile:true});app.tab.display();
  await vi.waitFor(()=>expect(el.querySelector('[data-plugin-id="fixture"]')).not.toBeNull());
  expect(button(row(el,'Fixture'),'翻译').disabled).toBe(true);expect(el.textContent).not.toContain('源码生成词典（推荐）');
  await p.saveService('custom',defaultProfile('custom'));app.tab.display();await vi.waitFor(()=>expect(el.querySelector('[data-plugin-id="fixture"]')).not.toBeNull());expect(button(row(el,'Fixture'),'翻译').disabled).toBe(false);
 }finally{el.remove();Object.assign(Platform,{isDesktopApp:true,isMobile:false});}
});

test('settings switch to CLI, detect without translation, save-only, reload, and explicitly test separately',async()=>{
 const {p,app,el}=await fixture();change(row(el,'翻译服务').querySelector('select')!,'local-cli');
 expect(el.querySelector<HTMLElement>('.ba-keychain-guide')!.hidden).toBe(true);expect([...el.querySelectorAll<HTMLElement>('.setting-item:not(.setting-item-heading)')].some(r=>r.dataset.name==='API Key')).toBe(false);
 button(el,'检测 CLI').click();await vi.waitFor(()=>expect(p.serviceBusy).toBe(false));
 expect(detectCli).toHaveBeenCalledOnce();expect(row(el,'程序路径').querySelector('input')!.value).toBe('C:\\CLI\\claude.exe');expect(requestUrl).not.toHaveBeenCalled();
 change(row(el,'超时秒数').querySelector('input')!,'300');button(el,'仅保存').click();await vi.waitFor(()=>expect(el.textContent).toContain('配置已保存，未发起翻译'));
 expect(app.savedData.profiles['local-cli'].cli.timeoutSeconds).toBe(300);expect(p.preferences.serviceId).toBe('local-cli');expect(requestUrl).not.toHaveBeenCalled();
 const test=vi.spyOn(p,'testService').mockResolvedValue('连接成功');button(el,'保存并测试').click();await vi.waitFor(()=>expect(el.textContent).toContain('测试成功：连接成功'));expect(test).toHaveBeenCalledOnce();
 const reload=new Manager(app,{id:'multilingual-ui-translator'}as any);managers.push(reload);await reload.onload();expect(reload.preferences.profiles['local-cli']!.cli!.timeoutSeconds).toBe(300);
});
test('CLI draft edits never mutate saved settings; changing type clears stale executable and model',async()=>{
 const {p,el}=await fixture();await p.saveService('local-cli',{...defaultProfile('local-cli'),model:'old-model',cli:{kind:'claude',executable:'C:\\old.exe',timeoutSeconds:180}});
 // Recreate the tab display after selecting the saved profile.
 (p as any).tab.display();change(row(el,'超时秒数').querySelector('input')!,'240');expect(p.preferences.profiles['local-cli']!.cli!.timeoutSeconds).toBe(180);
 change(row(el,'CLI 类型').querySelector('select')!,'ollama');expect(row(el,'程序路径').querySelector('input')!.value).toBe('');expect(row(el,'模型').querySelector('input')!.value).toBe('');
 button(el,'仅保存').click();await vi.waitFor(()=>expect(el.textContent).toContain('Ollama 需要填写'));expect(p.preferences.profiles['local-cli']!.cli!.kind).toBe('claude');
});
test('mobile CLI controls are disabled and API configuration remains available',async()=>{
 const {p,el}=await fixture();Object.assign(Platform,{isDesktopApp:false,isMobile:true});
 try{change(row(el,'翻译服务').querySelector('select')!,'local-cli');expect(el.textContent).toContain('本地 CLI 仅支持桌面版');expect(button(el,'仅保存').disabled).toBe(true);expect(button(el,'检测 CLI').disabled).toBe(true);expect(p.serviceBusy).toBe(false);
  change(row(el,'翻译服务').querySelector('select')!,'custom');expect(el.querySelector<HTMLElement>('.ba-keychain-guide')!.hidden).toBe(false);expect(row(el,'API Key')).toBeTruthy();
 }finally{Object.assign(Platform,{isDesktopApp:true,isMobile:false});}
});
