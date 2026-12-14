// @vitest-environment jsdom
import {test,expect,vi} from 'vitest';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
vi.mock('../src/translation-confirm',()=>({confirmLargeTranslation:vi.fn(async()=>true)}));
vi.mock('../src/data-management-ui',async importOriginal=>({...await importOriginal<typeof import('../src/data-management-ui')>(),confirmDataAction:vi.fn(async()=>true),chooseDictionaryFile:vi.fn(async()=>undefined as string|undefined)}));
import {confirmDataAction,chooseDictionaryFile} from '../src/data-management-ui';
import {exportDictionaries} from '../src/data-management';
vi.mock('../src/source-prompt',()=>({confirmSourcePrompt:vi.fn(async()=> 'APPROVED-PROMPT')}));
vi.mock('../src/page-preview',()=>({confirmPageRequest:vi.fn(async()=> 'APPROVED-PAGE-PROMPT'),confirmPageDecisions:vi.fn(async()=>true)}));
vi.mock('../src/page-target',async importOriginal=>({...await importOriginal<typeof import('../src/page-target')>(),choosePagePlugin:vi.fn(async()=> 'fixture')}));
import {choosePagePlugin} from '../src/page-target';
import {confirmPageRequest,confirmPageDecisions} from '../src/page-preview';
import {confirmSourcePrompt} from '../src/source-prompt';
import {confirmLargeTranslation} from '../src/translation-confirm';
vi.mock('obsidian',()=>({
 Menu:class{
  static events=new WeakMap<MouseEvent,any>();items:any[]=[];
  static forEvent(event:MouseEvent){event.preventDefault();let menu=this.events.get(event);if(!menu){menu=new this();this.events.set(event,menu);}return menu;}
  addItem(configure:any){const item:any={title:'',disabled:false,setTitle(value:string){this.title=value;return this;},setIcon(){return this;},setDisabled(value:boolean){this.disabled=value;return this;},onClick(callback:any){this.click=callback;return this;}};configure(item);this.items.push(item);return this;}
  showAtMouseEvent(event:MouseEvent){return this.showAtPosition({x:event.clientX,y:event.clientY});}showAtPosition(_position:unknown){return this;}
 },
 getLanguage:vi.fn(()=> 'zh'),
 Plugin:class{app:any;manifest:any;constructor(app:any,manifest:any){this.app=app;this.manifest=manifest;}async loadData(){return this.app.savedData??null;}async saveData(value:unknown){this.app.savedData=structuredClone(value);}addStatusBarItem(){if(this.app.mobile)throw new Error('No status bar on mobile');return document.createElement('div');}addSettingTab(){}addCommand(command:{id:string;callback:()=>void}){this.app.commands?.set(command.id,command.callback);}registerEvent(){}},
 Platform:{isDesktop:true,isDesktopApp:true,isMobile:false},FileSystemAdapter:class{static [Symbol.hasInstance](value:unknown){return !!value&&typeof (value as {getBasePath?:unknown}).getBasePath==='function';}},normalizePath:(path:string)=>path,
 PluginSettingTab:class{},Modal:class{},Setting:class{},Notice:vi.fn(),requestUrl:vi.fn(),parseYaml:(text:string)=>createRequire(import.meta.url)('js-yaml').load(text)
}));
import Manager from '../src/manager';import {Menu,Notice,Platform,requestUrl,getLanguage} from 'obsidian';
import * as localCli from '../src/local-cli';
import {defaultProfile} from '../src/services';
import {SettingsStore,desktopTranslationFiles} from '../src/storage';

test('desktop migrates legacy dictionaries into data.json without changing or deleting the original file',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','manager-desktop-migration-'+Date.now());
 const identity='/manager-desktop-migration',legacy=new SettingsStore(identity),files=desktopTranslationFiles(legacy.directory);
 const dictionary=JSON.stringify([{pluginId:'fixture',language:'ja',version:'1',sourceHash:'old',enabled:true,updatedAt:'now',strings:{Open:'開く'},manual:{strings:{Open:'手動'}}}]);await files.write('translations.json',dictionary);
 const app:any={vault:{configDir:'.profile',adapter:{getBasePath:()=>identity,exists:async()=>false}},plugins:{manifests:{}},workspace:{on:()=>({}),onLayoutReady:()=>{},iterateAllLeaves:()=>{}}};let p=new Manager(app,{id:'multilingual-ui-translator'}as any);
 try{
  await p.onload();expect(app.savedData.translationData.packs[0].manual.strings.Open).toBe('手動');expect(await files.read('translations.json')).toBe(dictionary);expect(p.dataDirectory).toBe('.profile/plugins/multilingual-ui-translator');
  await p.deleteTranslationData('dictionaries');expect(await files.read('translations.json')).toBe(dictionary);p.onunload();p=new Manager(app,{id:'multilingual-ui-translator'}as any);await p.onload();expect(p.catalog.all()).toEqual([]);expect(await files.read('translations.json')).toBe(dictionary);
 }finally{p.onunload();if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;}
});

test('dictionary deletion restores original UI, preserves credentials and never reimports legacy dictionaries on restart',async()=>{
 const f=await supplementFixture('manager-data-deletion','<button>Open panel</button>');let reload:Manager|undefined;
 try{
  await f.p.catalog.save({pluginId:'fixture',language:'简体中文',version:'1',sourceHash:'hash',enabled:true,updatedAt:'now',strings:{'Open panel':'打开面板'},manual:{strings:{'Open panel':'手动修正'}}});await f.p.setEnabled('fixture',true);expect(f.root.textContent).toBe('手动修正');
  vi.mocked(confirmDataAction).mockResolvedValueOnce(false);await f.p.deleteTranslationData('dictionaries');expect(f.root.textContent).toBe('手动修正');
  const profiles=structuredClone(f.app.savedData.profiles);await f.p.deleteTranslationData('dictionary','fixture','简体中文');expect(f.root.textContent).toBe('Open panel');expect(f.app.savedData.translationData.packs).toEqual([]);expect(f.app.savedData.profiles).toEqual(profiles);
  f.p.onunload();reload=new Manager(f.app,{id:'multilingual-ui-translator'}as any);await reload.onload();expect(reload.catalog.all()).toEqual([]);expect(f.root.textContent).toBe('Open panel');expect(f.run).not.toHaveBeenCalled();expect(requestUrl).not.toHaveBeenCalled();
 }finally{reload?.onunload();vi.mocked(confirmDataAction).mockResolvedValue(true);f.cleanup();}
});
test('dictionary import validates and previews before writing, cancellation leaves UI unchanged, and import keeps existing corrections',async()=>{
 const f=await supplementFixture('manager-data-import','<button>Open panel</button>');
 try{
  const incoming={pluginId:'fixture',language:'简体中文',version:'1',sourceHash:'hash',enabled:true,updatedAt:'now',strings:{'Open panel':'打开面板'}};
  vi.mocked(chooseDictionaryFile).mockResolvedValueOnce('not json');const before=JSON.stringify(f.app.savedData);await expect(f.p.importDictionaryData()).rejects.toThrow('JSON');expect(JSON.stringify(f.app.savedData)).toBe(before);
  vi.mocked(chooseDictionaryFile).mockResolvedValueOnce(exportDictionaries([incoming]));vi.mocked(confirmDataAction).mockResolvedValueOnce(false);await f.p.importDictionaryData();expect(JSON.stringify(f.app.savedData)).toBe(before);
  vi.mocked(chooseDictionaryFile).mockResolvedValueOnce(exportDictionaries([incoming]));await f.p.importDictionaryData();expect(f.root.textContent).toBe('打开面板');expect(confirmDataAction).toHaveBeenLastCalledWith(f.app,'确认导入词典',expect.stringContaining('新增 1 份词典'),expect.any(AbortSignal));
  await f.p.saveManualCorrection('fixture','Open panel','action','我的修正');vi.mocked(chooseDictionaryFile).mockResolvedValueOnce(exportDictionaries([incoming]));await f.p.importDictionaryData();expect(f.root.textContent).toBe('我的修正');expect(f.run).not.toHaveBeenCalled();
 }finally{vi.mocked(chooseDictionaryFile).mockResolvedValue(undefined);vi.mocked(confirmDataAction).mockResolvedValue(true);f.cleanup();}
});
test('external settings changes reload dictionaries offline and malformed synced dictionaries pause display without replacing files',async()=>{
 const f=await supplementFixture('manager-external-data','<button>Open panel</button>');
 try{
  const incoming={pluginId:'fixture',language:'简体中文',version:'1',sourceHash:'hash',enabled:true,updatedAt:'now',strings:{'Open panel':'同步译文'}};
  f.app.savedData.translationData.packs=[incoming];await f.p.onExternalSettingsChange();expect(f.root.textContent).toBe('同步译文');
  f.app.savedData.translationData.packs=[];await f.p.onExternalSettingsChange();expect(f.root.textContent).toBe('Open panel');
  f.app.savedData.translationData.packs=[incoming];await f.p.onExternalSettingsChange();expect(f.root.textContent).toBe('同步译文');
  f.app.savedData.translationData={version:99,packs:'damaged'};const before=JSON.stringify(f.app.savedData);await f.p.onExternalSettingsChange();expect(f.root.textContent).toBe('Open panel');expect(JSON.stringify(f.app.savedData)).toBe(before);await expect(f.p.setEnabled('fixture',true)).rejects.toThrow('尚未正常加载');expect(requestUrl).not.toHaveBeenCalled();
 }finally{f.cleanup();}
});
test('data management refuses to race a running translation, and unload cancels a pending confirmation',async()=>{
 const f=await supplementFixture('manager-data-cancel');
 try{
  f.p.busyId='fixture';await expect(f.p.deleteTranslationData('all')).rejects.toThrow('当前任务');f.p.busyId='';
  const before=JSON.stringify(f.app.savedData);let abort:AbortSignal|undefined;
  vi.mocked(confirmDataAction).mockImplementationOnce(async(_app,_title,_description,signal)=>new Promise(resolve=>{abort=signal;signal.addEventListener('abort',()=>resolve(false),{once:true});}));
  const action=f.p.deleteTranslationData('dictionaries');await vi.waitFor(()=>expect(abort).toBeDefined());f.p.onunload();await action;expect(abort!.aborted).toBe(true);expect(JSON.stringify(f.app.savedData)).toBe(before);
 }finally{vi.mocked(confirmDataAction).mockResolvedValue(true);f.cleanup();}
});

async function supplementFixture(name:string,html='<h2>Page heading</h2><button>Runtime action</button><div class="setting-item-description">Runtime guidance</div>'){
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts',name+'-'+Date.now());
 let source='x.setName("Source-only feature");const secret="PRIVATE SOURCE CONSTANT";';
 const root=document.createElement('div');root.innerHTML=html;document.body.append(root);const write=vi.fn();
 const managerRoot=document.createElement('div');document.body.append(managerRoot);
 const app:any={commands:new Map<string,()=>void>(),vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/'+name,exists:async()=>false,read:async()=>source,write}},plugins:{manifests:{fixture:{id:'fixture',name:'Fixture',version:'1'}}},setting:{activeTab:{id:'fixture',containerEl:root},openTabById(id:string){this.activeTab={id,containerEl:managerRoot};}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:(f:()=>void)=>f(),iterateAllLeaves:()=>{}}};
 const p=new Manager(app,{id:'multilingual-ui-translator'}as any);await p.onload();await p.saveService('local-cli',defaultProfile('local-cli'));
 const run=vi.spyOn(localCli,'runCliDictionary');vi.mocked(requestUrl).mockReset();vi.mocked(confirmPageRequest).mockReset().mockResolvedValue('APPROVED-PAGE-PROMPT');vi.mocked(confirmPageDecisions).mockReset().mockResolvedValue(true);vi.mocked(choosePagePlugin).mockReset().mockResolvedValue('fixture');vi.mocked(confirmSourcePrompt).mockReset().mockResolvedValue('APPROVED-PROMPT');
 return {p,app,root,write,run,setSource:(value:string)=>{source=value;},leave:()=>app.setting.openTabById('multilingual-ui-translator'),cleanup:()=>{p.onunload();root.remove();managerRoot.remove();run.mockRestore();vi.mocked(confirmSourcePrompt).mockReset().mockResolvedValue('APPROVED-PROMPT');vi.mocked(requestUrl).mockReset();if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;}};
}
test('experimental page decisions require both approvals, save scoped rules and reload offline without touching vault files',async()=>{
 const f=await supplementFixture('manager-page-decisions','<section data-panel="file"><h2>File actions</h2><button>Open</button></section><section data-panel="net"><h2>Network actions</h2><button>Open</button></section><button id="skip">Keep original</button><input value="PRIVATE INPUT">');let reload:Manager|undefined;
 vi.mocked(confirmPageDecisions).mockClear();
 try{
  f.leave();
  let approve!:(value:boolean)=>void;vi.mocked(confirmPageDecisions).mockImplementationOnce(()=>new Promise(resolve=>{approve=resolve;}));
  f.run.mockImplementation(async(_cli,_model,request)=>{const input=JSON.parse(request);expect(request).not.toMatch(/PRIVATE|Source-only/);expect(input).not.toHaveProperty('source');expect(input.results).toHaveLength(input.candidates.length);return JSON.stringify({decisions:input.candidates.map((c:any)=>c.text==='Keep original'?{id:c.id,decision:'skip'}:{id:c.id,decision:'translate',translation:c.text==='Open'?(c.context.headings.includes('File actions')?'打开文件':'开启连接'):'标题'})});});
  const pending=f.p.translateCurrentPageWithCli('fixture');await vi.waitFor(()=>expect(confirmPageDecisions).toHaveBeenCalledOnce());
  expect(confirmPageRequest).toHaveBeenCalledOnce();expect(vi.mocked(confirmPageRequest).mock.calls[0][1].candidates).toHaveLength(5);expect(f.p.catalog.get('fixture','简体中文')).toBeUndefined();approve(true);
  expect(await pending).toMatchObject({cancelled:false,translated:4});expect(f.p.catalog.get('fixture','简体中文')!.strings).toEqual({});
  f.app.setting.activeTab={id:'fixture',containerEl:f.root};f.p.refresh();expect(f.root.querySelector('button')!.textContent).toBe('打开文件');expect(f.root.querySelector('[data-panel="net"] button')!.textContent).toBe('开启连接');
  f.p.onunload();reload=new Manager(f.app,{id:'multilingual-ui-translator'}as any);await reload.onload();expect(f.root.querySelector('button')!.textContent).toBe('打开文件');expect(f.run).toHaveBeenCalledOnce();
  await reload.setEnabled('fixture',false);expect(f.root.querySelector('button')!.textContent).toBe('Open');await reload.setEnabled('fixture',true);expect(f.root.querySelector('button')!.textContent).toBe('打开文件');
  await reload.setTargetLanguage('ja');expect(f.root.querySelector('button')!.textContent).toBe('Open');await reload.setTargetLanguage('zh');expect(f.root.querySelector('button')!.textContent).toBe('打开文件');
  f.app.plugins.manifests.fixture.version='2';await reload.setEnabled('fixture',false);await reload.setEnabled('fixture',true);expect(f.root.querySelector('button')!.textContent).toBe('Open');f.app.plugins.manifests.fixture.version='1';await reload.setEnabled('fixture',false);await reload.setEnabled('fixture',true);expect(f.root.querySelector('button')!.textContent).toBe('打开文件');
  await reload.saveManualCorrection('fixture','Open','action','手动修正');expect(f.root.querySelector('button')!.textContent).toBe('手动修正');
  await reload.setEnabled('fixture',false);expect(f.root.querySelector('button')!.textContent).toBe('Open');expect(f.write).not.toHaveBeenCalled();expect(requestUrl).not.toHaveBeenCalled();
 }finally{reload?.onunload();f.cleanup();}
});
test('experimental page cancellation, incomplete decisions, stale pages and code changes leave packs unchanged',async()=>{
 const f=await supplementFixture('manager-page-decision-errors','<h2 id="heading">Page heading</h2><button id="action">Runtime action</button>');
 try{
  f.leave();const before=JSON.stringify(f.p.catalog.all());
  vi.mocked(confirmPageRequest).mockResolvedValueOnce(undefined);expect((await f.p.translateCurrentPageWithCli('fixture')).cancelled).toBe(true);expect(f.run).not.toHaveBeenCalled();
  f.run.mockResolvedValueOnce('{"decisions":[]}');await expect(f.p.translateCurrentPageWithCli('fixture')).rejects.toThrow('完整覆盖');expect(JSON.stringify(f.p.catalog.all())).toBe(before);
  const valid=async(_cli:unknown,_model:unknown,request:string)=>JSON.stringify({decisions:JSON.parse(request).candidates.map((c:any)=>({id:c.id,decision:'translate',translation:'译文'}))});
  f.run.mockImplementation(valid);vi.mocked(confirmPageDecisions).mockResolvedValueOnce(false);expect((await f.p.translateCurrentPageWithCli('fixture')).cancelled).toBe(true);expect(JSON.stringify(f.p.catalog.all())).toBe(before);
  vi.mocked(confirmPageDecisions).mockImplementationOnce(async()=>{f.app.setting.activeTab={id:'fixture',containerEl:f.root};f.root.querySelector('h2')!.textContent='Changed page';return true;});
  await expect(f.p.translateCurrentPageWithCli('fixture')).rejects.toThrow('页面、插件版本');expect(JSON.stringify(f.p.catalog.all())).toBe(before);
  f.leave();f.run.mockImplementationOnce(async(...args)=>{f.setSource('x.setName("Changed code");');return valid(...args.slice(0,3)as [unknown,unknown,string]);});
  await expect(f.p.translateCurrentPageWithCli('fixture')).rejects.toThrow('已变化');expect(JSON.stringify(f.p.catalog.all())).toBe(before);expect(f.p.busyId).toBe('');expect(f.write).not.toHaveBeenCalled();
 }finally{f.cleanup();}
});

test('page review includes existing results, fixes incorrect translations, and protects manual entries',async()=>{
 const f=await supplementFixture('manager-page','<h2>Page heading</h2><button id="saved">Saved label</button><button id="runtime">Runtime action</button><button id="manual">Manual label</button><div class="setting-item-description">Runtime guidance</div><input value="PRIVATE INPUT"><textarea>PRIVATE TEXTAREA</textarea><div class="markdown-rendered">PRIVATE NOTE</div>');
 try{
  await f.p.catalog.save({pluginId:'fixture',version:'1',sourceHash:'before',language:'简体中文',enabled:true,updatedAt:'before',strings:{'Saved label':'错误译文','Other page':'其他页面'},manual:{strings:{},contexts:{action:{'Manual label':'手动译文'}}}});
  f.p.refresh();f.leave();const captured=f.p.recentPage('fixture')!;
  let approve!:(value:string)=>void;vi.mocked(confirmPageRequest).mockImplementationOnce(()=>new Promise(resolve=>{approve=resolve;}));
  f.run.mockImplementation(async(_cli,_model,text)=>{const input=JSON.parse(text);return JSON.stringify({decisions:input.candidates.map((c:any)=>({id:c.id,decision:c.text==='Saved label'?'replace':c.text==='Manual label'?'keep':'add',...c.text==='Manual label'?{}:{translation:c.text==='Saved label'?'正确译文':'新增译文'}}))});});
  const pending=f.p.translateCurrentPageWithCli('fixture');await vi.waitFor(()=>expect(confirmPageRequest).toHaveBeenCalledOnce());expect(f.run).not.toHaveBeenCalled();approve('MY PAGE PROMPT');
  expect(await pending).toMatchObject({cancelled:false,translated:4});expect(f.run).toHaveBeenCalledOnce();
  const request=JSON.parse(f.run.mock.calls[0][2]);expect(request.mode).toBe('page-decisions');expect(request.capturedAt).toBe(captured.capturedAt);expect(request.instructions).toBe('MY PAGE PROMPT');expect(request).not.toHaveProperty('source');
  expect(JSON.stringify(request)).not.toMatch(/PRIVATE|Source-only|Other page/);expect(request.results.find((r:any)=>r.translation==='手动译文').manual).toBe(true);
  const saved=f.p.catalog.get('fixture','简体中文')!;expect(saved.strings['Saved label']).toBe('错误译文');expect(saved.manual?.contexts?.action['Manual label']).toBe('手动译文');
  f.app.setting.activeTab={id:'fixture',containerEl:f.root};f.p.refresh();expect(f.root.querySelector('#saved')!.textContent).toBe('正确译文');expect(f.root.querySelector('#manual')!.textContent).toBe('手动译文');
  f.leave();f.run.mockImplementation(async(_cli,_model,text)=>JSON.stringify({decisions:JSON.parse(text).candidates.map((c:any)=>({id:c.id,decision:'keep'}))}));
  expect((await f.p.translateCurrentPageWithCli('fixture')).translated).toBe(0);expect(f.run).toHaveBeenCalledTimes(2);expect(requestUrl).not.toHaveBeenCalled();expect(f.write).not.toHaveBeenCalled();
 }finally{f.cleanup();}
});
test('page review rejects unknown decisions, handles cancellation and changed source without replacing packs',async()=>{
 const f=await supplementFixture('manager-page-errors');
 try{
  f.leave();await f.p.catalog.save({pluginId:'fixture',version:'1',sourceHash:'before',language:'简体中文',enabled:false,updatedAt:'before',strings:{'Other page':'其他页面'}});const saved=JSON.stringify(f.p.catalog.all());
  vi.mocked(confirmPageRequest).mockResolvedValueOnce(undefined);expect((await f.p.translateCurrentPageWithCli('fixture')).cancelled).toBe(true);expect(f.run).not.toHaveBeenCalled();
  for(const output of ['not JSON','{"decisions":[{"id":"fabricated","decision":"skip"}]}','{"decisions":[]}']){
   f.run.mockResolvedValueOnce(output);await expect(f.p.translateCurrentPageWithCli('fixture')).rejects.toThrow();expect(JSON.stringify(f.p.catalog.all())).toBe(saved);
  }
  const valid=(text:string)=>JSON.stringify({decisions:JSON.parse(text).candidates.map((c:any)=>({id:c.id,decision:'add',translation:'译文'}))});
  f.run.mockImplementationOnce(async(_cli,_model,text)=>{f.p.cancel();return valid(text);});await expect(f.p.translateCurrentPageWithCli('fixture')).rejects.toThrow('已取消');expect(JSON.stringify(f.p.catalog.all())).toBe(saved);
  f.run.mockImplementationOnce(async(_cli,_model,text)=>{f.setSource('x.setName("Changed code");');return valid(text);});await expect(f.p.translateCurrentPageWithCli('fixture')).rejects.toThrow('已变化');expect(JSON.stringify(f.p.catalog.all())).toBe(saved);
  f.app.plugins.manifests.fixture.version='2';await expect(f.p.translateCurrentPageWithCli('fixture')).rejects.toThrow('请先打开');expect(f.p.busyId).toBe('');
  expect(requestUrl).not.toHaveBeenCalled();expect(f.write).not.toHaveBeenCalled();
 }finally{f.cleanup();}
});
test('command reviews an owned plugin panel instead of the already translated settings page and reapplies offline',async()=>{
 const f=await supplementFixture('manager-runtime-panel'),panel=document.createElement('div');panel.className='workspace-leaf-content';panel.dataset.type='fixture-panel';panel.innerHTML='<section data-panel="files"><h2>Files panel</h2><button>Open</button></section><section data-panel="network"><h2>Network panel</h2><button>Open</button></section><div class="markdown-rendered"><button>PRIVATE NOTE</button></div><input value="PRIVATE INPUT">';document.body.append(panel);
 let reload:Manager|undefined;
 try{
  f.leave();const plugin={};f.app.plugins.plugins={fixture:plugin};f.app.workspace.iterateAllLeaves=(visit:any)=>visit({view:{plugin,containerEl:panel}});f.app.workspace.activeLeaf={view:{plugin,containerEl:panel}};f.p.refresh();
  panel.querySelector('button')!.dispatchEvent(new Event('pointerdown',{bubbles:true}));
  f.run.mockImplementation(async(_cli,_model,text)=>{const input=JSON.parse(text);expect(input.surface).toBe('view:fixture-panel');expect(text).not.toMatch(/Runtime action|PRIVATE/);return JSON.stringify({decisions:input.candidates.map((c:any)=>({id:c.id,decision:'add',translation:c.text==='Open'?(c.context.headings.includes('Files panel')?'打开文件':'开启连接'):'面板'}))});});
  expect(f.app.commands.has('supplement-current-interface')).toBe(true);f.app.commands.get('supplement-current-interface')!();await vi.waitFor(()=>expect(f.p.busyId).toBe(''));
  await vi.waitFor(()=>expect(panel.querySelector('button')!.textContent).toBe('打开文件'));expect(panel.querySelector('[data-panel="network"] button')!.textContent).toBe('开启连接');expect(choosePagePlugin).not.toHaveBeenCalled();
  expect(f.root.querySelector('button')!.textContent).toBe('Runtime action');expect(f.p.catalog.get('fixture','简体中文')!.pageRules?.every(r=>r.surface==='view:fixture-panel')).toBe(true);
  f.p.onunload();reload=new Manager(f.app,{id:'multilingual-ui-translator'}as any);await reload.onload();expect(panel.querySelector('button')!.textContent).toBe('打开文件');expect(f.run).toHaveBeenCalledOnce();
  panel.querySelector('h2')!.textContent='Changed view';reload.refresh();await vi.waitFor(()=>expect(panel.querySelector('button')!.textContent).toBe('Open'));expect(f.write).not.toHaveBeenCalled();
 }finally{reload?.onunload();panel.remove();f.cleanup();}
});
for(const kind of ['menu','dialog'])test(`unattributed ${kind} asks for owner, supports skip and reapplies only a matching surface`,async()=>{
 const f=await supplementFixture('manager-runtime-'+kind),root=document.createElement('div');root.className=kind==='menu'?'menu':'modal';root.innerHTML='<button id="open">Open runtime</button><button id="skip">Keep original</button>';document.body.append(root);let reload:Manager|undefined;
 try{
  f.leave();f.p.refresh();f.run.mockImplementation(async(_cli,_model,text)=>JSON.stringify({decisions:JSON.parse(text).candidates.map((c:any)=>c.text==='Keep original'?{id:c.id,decision:'skip'}:{id:c.id,decision:'add',translation:'打开运行界面'})}));
  await f.p.supplementCurrentInterface();expect(choosePagePlugin).toHaveBeenCalledOnce();expect(root.querySelector('#open')!.textContent).toBe('打开运行界面');expect(root.querySelector('#skip')!.textContent).toBe('Keep original');
  f.p.onunload();reload=new Manager(f.app,{id:'multilingual-ui-translator'}as any);await reload.onload();expect(root.querySelector('#open')!.textContent).toBe('打开运行界面');
  root.className=kind==='menu'?'modal':'menu';reload.refresh();expect(root.querySelector('#open')!.textContent).toBe('Open runtime');expect(f.run).toHaveBeenCalledOnce();
 }finally{reload?.onunload();root.remove();f.cleanup();}
});
test('closed menu is captured before disappearing, owner selection can cancel without calling CLI',async()=>{
 const f=await supplementFixture('manager-closed-menu'),menu=document.createElement('div');menu.className='menu';menu.innerHTML='<button id="action">Menu action</button>';document.body.append(menu);
 try{
  f.leave();f.p.refresh();menu.querySelector('button')!.dispatchEvent(new Event('pointerdown',{bubbles:true}));menu.remove();
  vi.mocked(choosePagePlugin).mockResolvedValueOnce(undefined);await f.p.supplementCurrentInterface();expect(f.run).not.toHaveBeenCalled();
  f.run.mockImplementation(async(_cli,_model,text)=>JSON.stringify({decisions:JSON.parse(text).candidates.map((c:any)=>({id:c.id,decision:'add',translation:'菜单操作'}))}));
  await f.p.supplementCurrentInterface();document.body.append(menu);f.p.refresh();expect(menu.textContent).toBe('菜单操作');expect(f.run).toHaveBeenCalledOnce();
 }finally{menu.remove();f.cleanup();}
});
test('runtime page mutation during preview rejects the entire save',async()=>{
 const f=await supplementFixture('manager-runtime-stale'),dialog=document.createElement('div');dialog.className='modal';dialog.innerHTML='<button id="action">Dialog action</button>';document.body.append(dialog);
 try{
  f.leave();f.p.refresh();f.run.mockImplementation(async(_cli,_model,text)=>JSON.stringify({decisions:JSON.parse(text).candidates.map((c:any)=>({id:c.id,decision:'add',translation:'弹窗操作'}))}));
  vi.mocked(confirmPageDecisions).mockImplementationOnce(async()=>{dialog.querySelector('button')!.textContent='Changed action';return true;});
  await expect(f.p.supplementCurrentInterface()).rejects.toThrow('页面、插件版本');expect(f.p.catalog.get('fixture','简体中文')).toBeUndefined();expect(dialog.textContent).toBe('Changed action');
 }finally{dialog.remove();f.cleanup();}
});

const rightClick=async(element:Element)=>{
 const event=new MouseEvent('contextmenu',{bubbles:true,cancelable:true});element.dispatchEvent(event);await Promise.resolve();return event;
};
const menuItems=(menu:Menu):any[]=>(menu as any).items;
test('right-click binds the original settings page, not the resulting menu or most recent target',async()=>{
 const f=await supplementFixture('manager-context-settings','<h2>Right clicked settings</h2><button id="settings-action">Settings action</button><input value="PRIVATE INPUT"><div class="markdown-rendered"><button>PRIVATE NOTE</button></div>');
 const other=document.createElement('div');other.className='modal';other.innerHTML='<button>Unrelated dialog action</button>';
 try{
  const event=await rightClick(f.root.querySelector('button')!);const item=menuItems(Menu.forEvent(event)).find(i=>i.title==='补翻此界面');expect(item).toBeDefined();expect(event.defaultPrevented).toBe(true);expect(f.run).not.toHaveBeenCalled();
  document.body.append(other);f.leave();f.p.refresh();other.querySelector('button')!.dispatchEvent(new Event('pointerdown',{bubbles:true}));
  f.run.mockImplementation(async(_cli,_model,text)=>{const input=JSON.parse(text);expect(input.surface).toBe('settings');expect(text,text).toContain('Settings action');expect(text).not.toMatch(/补翻此界面|Unrelated dialog|PRIVATE|Source-only/);return JSON.stringify({decisions:input.candidates.map((c:any)=>({id:c.id,decision:'add',translation:'设置译文'}))});});
  item.click();await vi.waitFor(()=>expect(f.run).toHaveBeenCalledOnce());await vi.waitFor(()=>expect(f.p.busyId).toBe(''));expect(choosePagePlugin).not.toHaveBeenCalled();expect(f.p.catalog.get('fixture','简体中文')?.pageRules?.every(r=>r.surface==='settings'),JSON.stringify(vi.mocked(Notice).mock.calls)).toBe(true);expect(f.write).not.toHaveBeenCalled();
 }finally{other.remove();f.cleanup();}
});
for(const style of ['shared','mouse','position'])test(`right-click appends to an existing ${style} menu without replacing its action`,async()=>{
 const f=await supplementFixture('manager-context-'+style);let original:Menu|undefined;const click=vi.fn();
 const existing=(event:MouseEvent)=>{original=style==='shared'?Menu.forEvent(event):new Menu();original.addItem(i=>i.setTitle('Original plugin action').onClick(click));if(style==='mouse')original.showAtMouseEvent(event);if(style==='position')original.showAtPosition({x:20,y:30});};
 try{
  const button=f.root.querySelector('button')!;button.addEventListener('contextmenu',existing);await rightClick(button);expect(menuItems(original!).map(i=>i.title)).toEqual(['Original plugin action','补翻此界面']);menuItems(original!)[0].click();expect(click).toHaveBeenCalledOnce();expect(f.run).not.toHaveBeenCalled();
 }finally{f.cleanup();}
});
for(const surface of ['menu','modal'])test(`right-click snapshots a disappearing ${surface} and owner selection can cancel`,async()=>{
 const f=await supplementFixture('manager-context-'+surface),root=document.createElement('div');root.className=surface;root.innerHTML='<button>Transient action</button>';document.body.append(root);
 try{
  f.leave();f.p.refresh();const event=await rightClick(root.querySelector('button')!),item=menuItems(Menu.forEvent(event)).find(i=>i.title==='补翻此界面');root.remove();vi.mocked(choosePagePlugin).mockResolvedValueOnce(undefined);item.click();await vi.waitFor(()=>expect(choosePagePlugin).toHaveBeenCalledOnce());expect(vi.mocked(choosePagePlugin).mock.calls[0][2].entries.map(e=>e.text)).toEqual(['Transient action']);expect(f.run).not.toHaveBeenCalled();expect(f.p.catalog.all()).toEqual([]);
 }finally{root.remove();f.cleanup();}
});
test('right-click does not intercept editable, note, translator, command palette or builtin surfaces',async()=>{
 const f=await supplementFixture('manager-context-exclusions','<button>Settings action</button><input><textarea></textarea><div contenteditable="plaintext-only"><button>Editor action</button></div><div class="markdown-rendered"><button>Note action</button></div><div data-ba-ignore><button>Translator action</button></div><div class="prompt"><button>Palette action</button></div>'),builtin=document.createElement('div');builtin.className='workspace-leaf-content';builtin.dataset.type='markdown';builtin.innerHTML='<button>Note control</button>';document.body.append(builtin);
 try{
  for(const element of [...f.root.querySelectorAll('input,textarea,[contenteditable] button,.markdown-rendered button,[data-ba-ignore] button,.prompt button'),builtin.querySelector('button')!]){const event=await rightClick(element);expect(event.defaultPrevented).toBe(false);}
  expect(f.run).not.toHaveBeenCalled();
 }finally{builtin.remove();f.cleanup();}
});
test('right-click disables busy actions, cancels pending fallback and restores menu hooks on unload',async()=>{
 const f=await supplementFixture('manager-context-cleanup'),show=Menu.prototype.showAtMouseEvent,position=Menu.prototype.showAtPosition;
 try{
  f.p.serviceBusy=true;const busy=await rightClick(f.root.querySelector('button')!);expect(menuItems(Menu.forEvent(busy)).find(i=>i.title==='补翻此界面').disabled).toBe(true);f.p.serviceBusy=false;
  const event=new MouseEvent('contextmenu',{bubbles:true,cancelable:true});f.root.querySelector('button')!.dispatchEvent(event);f.p.onunload();await Promise.resolve();expect(event.defaultPrevented).toBe(false);expect(Menu.prototype.showAtMouseEvent).toBe(show);expect(Menu.prototype.showAtPosition).toBe(position);const after=await rightClick(f.root.querySelector('button')!);expect(after.defaultPrevented).toBe(false);expect(f.run).not.toHaveBeenCalled();
 }finally{f.cleanup();}
});

test('manual corrections save and reload offline, keep role and language scope, and survive source and batched generation',async()=>{
 const f=await supplementFixture('manager-manual','<button>Open panel</button><div class="setting-item-description">Open panel</div>');
 let reload:Manager|undefined;
 try{
  await f.p.catalog.save({pluginId:'fixture',version:'old',sourceHash:'old-hash',language:'简体中文',enabled:true,updatedAt:'before',strings:{'Open panel':'打开面板'},contexts:{action:{'Open panel':'打开面板'},description:{'Open panel':'开启状态'}}});f.p.refresh();
  await f.p.saveManualCorrection('fixture','Open panel','action','打开控制台');expect(f.root.querySelector('button')!.textContent).toBe('打开控制台');expect(f.root.querySelector('.setting-item-description')!.textContent).toBe('开启状态');
  expect(f.p.catalog.get('fixture','简体中文')).toMatchObject({version:'old',sourceHash:'old-hash',manual:{contexts:{action:{'Open panel':'打开控制台'}}}});expect(f.p.editableDictionaryEntries('fixture').find(e=>e.role==='action')?.manual).toBe(true);expect(f.run).not.toHaveBeenCalled();expect(requestUrl).not.toHaveBeenCalled();
  f.setSource('x.setName("Open panel");');f.run.mockResolvedValueOnce('{"strings":{"Open panel":"模型改写"},"contexts":{"action":{"Open panel":"模型改写"}}}');await f.p.translatePluginWithCli('fixture');expect(f.root.querySelector('button')!.textContent).toBe('打开控制台');
  expect((await f.p.translatePlugin('fixture')).translated).toBe(0);expect(requestUrl).not.toHaveBeenCalled();
  f.p.onunload();reload=new Manager(f.app,{id:'multilingual-ui-translator'}as any);await reload.onload();expect(f.root.querySelector('button')!.textContent).toBe('打开控制台');expect(f.root.querySelector('.setting-item-description')!.textContent).toBe('开启状态');
  await reload.setTargetLanguage('ja');expect(f.root.querySelector('button')!.textContent).toBe('Open panel');await reload.setTargetLanguage('zh');expect(f.root.querySelector('button')!.textContent).toBe('打开控制台');
  await reload.setEnabled('fixture',false);expect(f.root.querySelector('button')!.textContent).toBe('Open panel');expect(f.write).not.toHaveBeenCalled();
 }finally{reload?.onunload();f.cleanup();}
});
test('page-only saved entries remain editable after restart without recapturing their page',async()=>{
 const f=await supplementFixture('manager-page-only-editor');let reload:Manager|undefined;
 try{
  f.leave();f.root.remove();
  await f.p.catalog.save({pluginId:'fixture',version:'1',sourceHash:'before',language:'简体中文',enabled:true,updatedAt:'before',strings:{},pageRules:[{pageKey:'a'.repeat(64),selector:'#saved',source:'Saved page label',translation:'已保存页面译文',role:'action',attribute:'text',decision:'translate'}]});
  f.p.onunload();reload=new Manager(f.app,{id:'multilingual-ui-translator'}as any);await reload.onload();expect(reload.recentPage('fixture')).toBeUndefined();
  expect(reload.editableDictionaryEntries('fixture')).toEqual([{source:'Saved page label',role:'action',translation:'已保存页面译文',manual:false}]);
  await reload.saveManualCorrection('fixture','Saved page label','action','离线修正');
  expect(reload.editableDictionaryEntries('fixture')).toEqual([{source:'Saved page label',role:'action',translation:'离线修正',manual:true}]);
  expect(reload.catalog.get('fixture','简体中文')!.pageRules![0].translation).toBe('已保存页面译文');expect(f.run).not.toHaveBeenCalled();expect(requestUrl).not.toHaveBeenCalled();expect(f.write).not.toHaveBeenCalled();
 }finally{reload?.onunload();f.cleanup();}
});
test('editor never chooses an arbitrary scoped translation and manual role corrections resolve ambiguity',async()=>{
 const f=await supplementFixture('manager-scoped-editor');
 try{
  f.leave();f.root.remove();
  const rule={pageKey:'a'.repeat(64),source:'Open panel',role:'action',attribute:'text' as const,decision:'translate' as const};
  await f.p.catalog.save({pluginId:'fixture',version:'1',sourceHash:'before',language:'简体中文',enabled:true,updatedAt:'before',strings:{},pageRules:[{...rule,selector:'#one',translation:'打开文件'},{...rule,selector:'#two',translation:'开启连接'},{...rule,selector:'#three',source:'Same label',translation:'一致译文'},{...rule,selector:'#four',source:'Same label',translation:'一致译文'},{...rule,selector:'#description',role:'description',translation:'开启状态'}]});
  expect(f.p.editableDictionaryEntries('fixture')).toEqual(expect.arrayContaining([{source:'Open panel',role:'action',translation:'',manual:false,conflicting:true},{source:'Open panel',role:'description',translation:'开启状态',manual:false},{source:'Same label',role:'action',translation:'一致译文',manual:false}]));
  await f.p.saveManualCorrection('fixture','Open panel','action','打开面板');
  expect(f.p.editableDictionaryEntries('fixture').find(row=>row.source==='Open panel'&&row.role==='action')).toEqual({source:'Open panel',role:'action',translation:'打开面板',manual:true});
  expect(f.p.editableDictionaryEntries('fixture').find(row=>row.source==='Open panel'&&row.role==='description')!.translation).toBe('开启状态');expect(f.run).not.toHaveBeenCalled();expect(requestUrl).not.toHaveBeenCalled();
 }finally{f.cleanup();}
});
test('manual corrections reject unknown entries, broken placeholders and stale editors without writing or calling a model',async()=>{
 const f=await supplementFixture('manager-manual-errors','<button>Hello {name}</button>');
 try{
  await f.p.saveManualCorrection('fixture','Hello {name}','action','你好 {name}');const saved=JSON.stringify(f.p.catalog.all());
  for(const [source,role,value]of [['Hello {name}','action','你好'],['Unknown label','action','未知'],['Hello {name}','description','你好 {name}'],['Hello {name}','action','<script>bad</script>']]){
   await expect(f.p.saveManualCorrection('fixture',source,role,value)).rejects.toThrow();expect(JSON.stringify(f.p.catalog.all())).toBe(saved);
  }
  await expect(f.p.saveManualCorrection('fixture','Hello {name}','action','您好 {name}','ja','1')).rejects.toThrow('已变化');
  await expect(f.p.saveManualCorrection('fixture','Hello {name}','action','您好 {name}','简体中文','old')).rejects.toThrow('已变化');
  const controller=new AbortController();controller.abort();await expect(f.p.saveManualCorrection('fixture','Hello {name}','action','您好 {name}','简体中文','1',controller.signal)).rejects.toThrow('已取消');
  expect(JSON.stringify(f.p.catalog.all())).toBe(saved);expect(f.run).not.toHaveBeenCalled();expect(requestUrl).not.toHaveBeenCalled();expect(f.write).not.toHaveBeenCalled();
 }finally{f.cleanup();}
});

test('CLI source mode waits for prompt approval, merges offline dictionaries, preserves JS, and reloads without requests',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','manager-source-cli-'+Date.now());
 const source='x.setName("Open feature");x.setName("Saved label");const internal="Model-only instructions";';
 const root=document.createElement('div');root.innerHTML='<button>Open feature</button>';document.body.append(root);const write=vi.fn();
 const app:any={vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/fixture-source-cli',exists:async()=>false,read:async()=>source,write}},plugins:{manifests:{fixture:{id:'fixture',name:'Fixture',version:'1'}}},setting:{activeTab:{id:'fixture',containerEl:root}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:(f:()=>void)=>f(),iterateAllLeaves:()=>{}}};
 const run=vi.spyOn(localCli,'runCliDictionary').mockResolvedValue('{"strings":{"Open feature":"打开功能","Saved label":"修正后的标签"}}');
 vi.mocked(requestUrl).mockReset();vi.mocked(confirmSourcePrompt).mockClear();let approve!:(value:string)=>void;
 vi.mocked(confirmSourcePrompt).mockImplementationOnce(()=>new Promise(resolve=>{approve=resolve;}));
 let p=new Manager(app,{id:'multilingual-ui-translator'}as any);
 try{
  await p.onload();await p.saveService('custom',{baseUrl:'https://example.invalid',model:'test',apiKey:'',plan:'free'});
  await p.catalog.save({pluginId:'fixture',version:'1',sourceHash:'before',language:'简体中文',enabled:true,updatedAt:'before',strings:{'Saved label':'已保存标签'}});
  await expect(p.translatePluginWithCli('fixture')).rejects.toThrow('本地 CLI 服务');expect(run).not.toHaveBeenCalled();
  await p.saveService('local-cli',defaultProfile('local-cli'));
  const pending=p.translatePluginWithCli('fixture');await vi.waitFor(()=>expect(confirmSourcePrompt).toHaveBeenCalledOnce());
  expect(run).not.toHaveBeenCalled();expect(p.busyId).toBe('fixture');approve('MY REVIEWED PROMPT');
  expect(await pending).toMatchObject({total:2,translated:2,cancelled:false});
  const call=run.mock.calls[0];expect(JSON.parse(call[2])).toMatchObject({source,instructions:'MY REVIEWED PROMPT',targetLanguage:'Simplified Chinese',existing:{strings:{'Saved label':'已保存标签'}}});
  expect(JSON.parse(call[2]).results).toEqual(expect.arrayContaining([expect.objectContaining({text:'Open feature',translation:null,origins:['scanner'],manual:false}),expect.objectContaining({text:'Saved label',translation:'已保存标签',origins:['scanner','saved'],manual:false})]));
  expect(JSON.parse(call[2]).results.some((r:any)=>r.text==='Model-only instructions')).toBe(false);
  expect(call[3]).toBe('plugin-fixture');expect(p.preferences.serviceId).toBe('local-cli');
  expect(p.catalog.get('fixture','简体中文')!.strings).toEqual({'Open feature':'打开功能','Saved label':'修正后的标签'});expect(root.textContent).toBe('打开功能');
  expect(write).not.toHaveBeenCalled();expect(requestUrl).not.toHaveBeenCalled();
  p.onunload();p=new Manager(app,{id:'multilingual-ui-translator'}as any);await p.onload();expect(root.textContent).toBe('打开功能');expect(run).toHaveBeenCalledOnce();
  await p.setTargetLanguage('ja');run.mockResolvedValueOnce('{"strings":{"Open feature":"機能を開く"}}');await p.translatePluginWithCli('fixture');
  expect(JSON.parse(run.mock.calls[1][2]).targetLanguage).toBe('Japanese');expect(p.catalog.get('fixture','ja')!.strings['Open feature']).toBe('機能を開く');expect(p.catalog.get('fixture','简体中文')!.strings['Open feature']).toBe('打开功能');
 }finally{p.onunload();root.remove();run.mockRestore();vi.mocked(confirmSourcePrompt).mockReset().mockResolvedValue('APPROVED-PROMPT');if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;}
});
test('source CLI reviews local results, finds scanner misses and corrects automatic text while preserving manual, inputs and notes',async()=>{
 const f=await supplementFixture('manager-source-results','<button>Wrong label</button><button>Manual label</button><input value="PRIVATE INPUT"><div class="markdown-rendered">PRIVATE NOTE</div>');
 f.setSource('x.setName("Wrong label");x.setName("Manual label");x.setName("Good label");customRender({caption:"Outside scanner"});const internal="Do not translate this model prompt";');
 let reload:Manager|undefined;
 try{
  await f.p.catalog.save({pluginId:'fixture',version:'1',sourceHash:'before',language:'简体中文',enabled:true,updatedAt:'before',strings:{'Wrong label':'错误译文','Manual label':'自动译文','Good label':'保留正确译文'},manual:{strings:{'Manual label':'手动保护'}}});f.p.refresh();
  f.run.mockImplementation(async(_cli,_model,request)=>{
   const input=JSON.parse(request);
   expect(input.results).toEqual(expect.arrayContaining([expect.objectContaining({text:'Wrong label',translation:'错误译文',manual:false}),expect.objectContaining({text:'Manual label',translation:'手动保护',manual:true}),expect.objectContaining({text:'Good label',translation:'保留正确译文'})]));
   expect(input.results.some((r:any)=>r.text==='Outside scanner'||r.text==='Do not translate this model prompt')).toBe(false);
   expect(input.source).toContain('Outside scanner');expect(request).not.toMatch(/PRIVATE INPUT|PRIVATE NOTE/);
   return '{"strings":{"Wrong label":"修正译文","Outside scanner":"规则漏掉的新译文","Manual label":"禁止覆盖"},"contexts":{"action":{"Manual label":"也禁止覆盖"}}}';
  });
  const progress:string[]=[];expect(await f.p.translatePluginWithCli('fixture',s=>progress.push(s))).toMatchObject({total:4,translated:2,cancelled:false});
  expect(progress.at(-1)).toContain('新增 1 条，修正 1 条');
  const pack=f.p.catalog.get('fixture','简体中文')!;
  expect(pack.strings).toEqual({'Wrong label':'修正译文','Manual label':'自动译文','Good label':'保留正确译文','Outside scanner':'规则漏掉的新译文'});
  expect(pack.manual?.strings).toEqual({'Manual label':'手动保护'});expect(pack.contexts?.action).toBeUndefined();
  expect([...f.root.querySelectorAll('button')].map(b=>b.textContent)).toEqual(['修正译文','手动保护']);
  expect(f.root.querySelector('input')!.value).toBe('PRIVATE INPUT');expect(f.root.querySelector('.markdown-rendered')!.textContent).toBe('PRIVATE NOTE');
  f.p.onunload();reload=new Manager(f.app,{id:'multilingual-ui-translator'}as any);await reload.onload();expect(f.root.textContent).toContain('修正译文');expect(f.root.textContent).toContain('手动保护');expect(f.run).toHaveBeenCalledOnce();expect(f.write).not.toHaveBeenCalled();expect(requestUrl).not.toHaveBeenCalled();
 }finally{reload?.onunload();f.cleanup();}
});
test('empty or unchanged source CLI patches are successful no-ops and never rewrite saved dictionaries',async()=>{
 const f=await supplementFixture('manager-source-no-op');
 try{
  f.run.mockResolvedValue('{"strings":{}}');expect(await f.p.translatePluginWithCli('fixture')).toMatchObject({total:0,translated:0,cancelled:false});expect(f.p.catalog.all()).toEqual([]);
  await f.p.catalog.save({pluginId:'fixture',version:'1',sourceHash:'before',language:'简体中文',enabled:false,updatedAt:'before',strings:{'Source-only feature':'已有译文'}});
  const before=JSON.stringify(f.p.catalog.all()),save=vi.spyOn(f.p.catalog,'save');
  expect(await f.p.translatePluginWithCli('fixture')).toMatchObject({total:1,translated:0,cancelled:false});
  f.run.mockResolvedValue('{"strings":{"Source-only feature":"已有译文"}}');expect((await f.p.translatePluginWithCli('fixture')).translated).toBe(0);
  expect(JSON.stringify(f.p.catalog.all())).toBe(before);expect(save).not.toHaveBeenCalled();expect(f.write).not.toHaveBeenCalled();expect(requestUrl).not.toHaveBeenCalled();
 }finally{f.cleanup();}
});
test('source mode cancellation, malformed output and source changes preserve the saved dictionary',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','manager-source-fail-'+Date.now());let source='x.setName("New feature");';
 const write=vi.fn();const app:any={vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/fixture-source-fail',exists:async()=>false,read:async()=>source,write}},plugins:{manifests:{fixture:{id:'fixture',name:'Fixture',version:'1'}}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:()=>{},iterateAllLeaves:()=>{}}};
 const run=vi.spyOn(localCli,'runCliDictionary');const p=new Manager(app,{id:'multilingual-ui-translator'}as any);
 try{
  await p.onload();await p.saveService('local-cli',defaultProfile('local-cli'));await p.catalog.save({pluginId:'fixture',version:'1',sourceHash:'before',language:'简体中文',enabled:true,updatedAt:'before',strings:{'Existing label':'已有标签'}});const saved=JSON.stringify(p.catalog.all());
  vi.mocked(confirmSourcePrompt).mockResolvedValueOnce(undefined);expect((await p.translatePluginWithCli('fixture')).cancelled).toBe(true);expect(run).not.toHaveBeenCalled();
  run.mockResolvedValueOnce('not-json');await expect(p.translatePluginWithCli('fixture')).rejects.toThrow('JSON');expect(JSON.stringify(p.catalog.all())).toBe(saved);
  run.mockImplementationOnce(async()=>{source+='x.setName("Changed");';return '{"strings":{"New feature":"新功能"}}';});
  await expect(p.translatePluginWithCli('fixture')).rejects.toThrow('已变化');expect(JSON.stringify(p.catalog.all())).toBe(saved);
  run.mockImplementationOnce(async()=>{p.cancel();return '{"strings":{"New feature":"新功能"}}';});await expect(p.translatePluginWithCli('fixture')).rejects.toThrow('已取消');expect(JSON.stringify(p.catalog.all())).toBe(saved);
  expect(p.busyId).toBe('');expect(write).not.toHaveBeenCalled();
 }finally{p.onunload();run.mockRestore();vi.mocked(confirmSourcePrompt).mockReset().mockResolvedValue('APPROVED-PROMPT');if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;}
});

test('CLI plugin translation resumes after cancellation, reloads offline, and never calls an API transport',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','manager-cli-'+Date.now());
 const labels=Array.from({length:25},(_,i)=>`CLI feature ${i}`),source=labels.map(text=>`x.setName(${JSON.stringify(text)});`).join('');
 const app:any={vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/fixture-cli',exists:async()=>false,read:async()=>source}},plugins:{manifests:{fixture:{id:'fixture',name:'Fixture',version:'1'}}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:()=>{},iterateAllLeaves:()=>{}}};
 const sent:string[]=[];const transport=vi.spyOn(localCli,'localCliTransport').mockImplementation(()=>async(body:any)=>{const items=JSON.parse(body.messages[1].content);sent.push(...items.map((i:any)=>i.text));return {choices:[{message:{content:JSON.stringify(Object.fromEntries(items.map((i:any)=>[i.id,'译文 '+i.text])))}}]};});
 vi.mocked(requestUrl).mockReset();let p=new Manager(app,{id:'multilingual-ui-translator'}as any);
 try{
  await p.onload();await p.saveService('local-cli',{...defaultProfile('local-cli'),cli:{kind:'codex',executable:'C:\\fixture\\codex.exe',timeoutSeconds:300}});
  await expect(p.translatePlugin('fixture',progress=>{if(progress.startsWith('正在翻译：已完成 12/25 条'))p.cancel();})).rejects.toThrow('已取消');expect(sent).toEqual(labels.slice(0,12));
  p.onunload();p=new Manager(app,{id:'multilingual-ui-translator'}as any);await p.onload();sent.length=0;
  const continued:string[]=[];expect(p.preferences.profiles['local-cli']!.cli!.timeoutSeconds).toBe(300);expect(await p.translatePlugin('fixture',s=>continued.push(s))).toEqual({total:25,translated:13});expect(sent).toEqual(labels.slice(12));
  expect(continued.filter(s=>s.startsWith('正在翻译：')).map(s=>s.match(/已完成 (\d+)\/(\d+)/)!.slice(1))).toEqual([['12','25'],['24','25'],['25','25']]);
  expect(transport).toHaveBeenCalledWith({kind:'codex',executable:'C:\\fixture\\codex.exe',timeoutSeconds:300},'',undefined,'plugin-fixture');
  p.onunload();p=new Manager(app,{id:'multilingual-ui-translator'}as any);await p.onload();sent.length=0;expect(await p.translatePlugin('fixture')).toEqual({total:25,translated:0});expect(sent).toEqual([]);expect(requestUrl).not.toHaveBeenCalled();
 }finally{p.onunload();transport.mockRestore();if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;}
});

test('mobile opens settings without a status bar and keeps completed translations and checkpoints in its vault',async()=>{
 const root=document.createElement('div');root.innerHTML='<button>Open</button>';document.body.append(root);
 const target='custom-profile/plugins/fixture/main.js';
 const dir='custom-profile/plugins/multilingual-ui-translator';
 const files=new Map([[target,'x.setName("Open");']]);
 const write=vi.fn(async(path:string,data:string)=>{files.set(path,data);});
 const process=vi.fn(async(path:string,update:(data:string)=>string)=>{
  const current=files.get(path);if(current===undefined)throw new Error('File missing');
  const updated=update(current);files.set(path,updated);return updated;
 });
 const openTabById=vi.fn();
 const commands=new Map<string,()=>void>();
 const app:any={
  mobile:true,commands,
  vault:{configDir:'custom-profile',adapter:{exists:async(path:string)=>files.has(path),read:async(path:string)=>files.get(path),write,process}},
  setting:{activeTab:{id:'fixture',containerEl:root},open:vi.fn(),openTabById},
  plugins:{manifests:{fixture:{id:'fixture',name:'Fixture',version:'1'}}},
  workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:(f:()=>void)=>f(),iterateAllLeaves:()=>{}}
 };
 const platform={...Platform};
 Platform.isDesktop=false;Platform.isDesktopApp=false;Platform.isMobile=true;
 const request=vi.mocked(requestUrl);
 request.mockReset();
 request.mockResolvedValue({status:200,json:{choices:[{message:{content:'{"0":"打开"}'}}]}} as any);
 const manifest={id:'multilingual-ui-translator'} as any;
 let plugin=new Manager(app,manifest);
 try{
  await plugin.onload();
  commands.get('manage-translations')!();
  expect(openTabById).toHaveBeenCalledWith(manifest.id);
  await plugin.saveService('custom',{baseUrl:'https://example.invalid',model:'fixture',apiKey:'',plan:'free'});
  await expect(plugin.translatePlugin('fixture')).resolves.toEqual({total:1,translated:1});
  expect(root.textContent).toBe('打开');
  expect(write.mock.calls.map(([path])=>path)).toEqual([dir+'/translation-tasks.json',expect.stringMatching(new RegExp('^'+dir+'/progress-'))]);
  expect(app.savedData.translationData.packs[0].strings).toEqual({Open:'打开'});
  expect(files.has(dir+'/translations.json')).toBe(false);
  expect(process.mock.calls.map(([path])=>path).filter(path=>!path.endsWith('translation-tasks.json'))).toEqual([expect.stringMatching(new RegExp('^'+dir+'/progress-'))]);
  expect(plugin.taskHistory.all()[0]).toMatchObject({targetId:'fixture',state:'success',counts:{total:1,completed:1}});
  plugin.onunload();
  plugin=new Manager(app,manifest);await plugin.onload();
  expect(root.textContent).toBe('打开');
  await plugin.setEnabled('fixture',false);expect(root.textContent).toBe('Open');
  await plugin.setEnabled('fixture',true);expect(root.textContent).toBe('打开');
  expect(request).toHaveBeenCalledTimes(1);
  vi.spyOn(plugin,'saveData').mockRejectedValueOnce(new Error('write failed'));
  await expect(plugin.setEnabled('fixture',false)).rejects.toThrow('write failed');
  expect(root.textContent).toBe('打开');
  expect(app.savedData.translationData.packs[0].enabled).toBe(true);
  expect(files.get(target)).toBe('x.setName("Open");');
 }finally{plugin.onunload();root.remove();Object.assign(Platform,platform);request.mockReset();}
});

test('settings translations use saved dictionary entries only and never require a network request',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','manager-fallback-'+Date.now());
 const root=document.createElement('div');root.innerHTML='<span class="tw-text-xs tw-text-muted">3 loaded</span>';document.body.append(root);
 const app:any={vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/fixture-fallback',exists:async()=>false,read:async()=>''}},plugins:{manifests:{copilot:{id:'copilot',name:'Copilot',version:'1'}}},setting:{activeTab:{id:'copilot',containerEl:root}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:(f:()=>void)=>f(),iterateAllLeaves:()=>{}}};
 const p=new Manager(app,{id:'multilingual-ui-translator'}as any);vi.mocked(requestUrl).mockReset();
 try{
  await p.onload();expect(root.textContent).toBe('3 loaded');
  await p.catalog.save({pluginId:'copilot',version:'1',sourceHash:'test',language:'简体中文',enabled:true,updatedAt:'now',strings:{'3 loaded':'3 项已加载'}});
  await p.setEnabled('copilot',true);expect(root.textContent).toBe('3 项已加载');
  await p.setEnabled('copilot',false);expect(root.textContent).toBe('3 loaded');
  await p.setEnabled('copilot',true);expect(root.textContent).toBe('3 项已加载');expect(requestUrl).not.toHaveBeenCalled();
 }finally{p.onunload();root.remove();if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;}
});
test('checkpoints resume after cancellation, reload, source changes and partial response failure',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','manager-resume-'+Date.now());
 let labels=Array.from({length:25},(_,i)=>`Resume feature ${i}`);
 const app:any={vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/fixture-resume',exists:async()=>false,read:async()=>labels.map(text=>`x.setName(${JSON.stringify(text)});`).join('')}},plugins:{manifests:{fixture:{id:'fixture',name:'Fixture Plugin',version:'1'}}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:(f:()=>void)=>f(),iterateAllLeaves:()=>{}}};
 let fail=false;const sent:string[]=[];
 vi.mocked(requestUrl).mockReset();vi.mocked(confirmLargeTranslation).mockClear();
 vi.mocked(requestUrl).mockImplementation((async(args:any)=>{
  const items=JSON.parse(JSON.parse(args.body).messages[1].content);sent.push(...items.map((item:any)=>item.text));
  return {status:200,json:{choices:[{message:{content:JSON.stringify(Object.fromEntries(items.map((item:any,index:number)=>[item.id,fail&&index===0?'':'译文 '+item.text])))}}]}};
 })as any);
 let p=new Manager(app,{id:'multilingual-ui-translator'}as any);
 try{
  await p.onload();await p.saveService('custom',{baseUrl:'https://example.invalid',model:'test',apiKey:'',plan:'free'});
  await expect(p.translatePlugin('fixture',s=>{if(s.startsWith('正在翻译：已完成 12/25 条'))p.cancel();})).rejects.toThrow('已取消');
  expect(sent).toEqual(labels.slice(0,12));expect(p.catalog.get('fixture','简体中文')).toBeUndefined();
  expect(p.taskHistory.all()[0]).toMatchObject({state:'cancelled',counts:{total:25,completed:12,reused:0,translated:12}});
  p.onunload();p=new Manager(app,{id:'multilingual-ui-translator'}as any);await p.onload();
  expect(p.taskHistory.all()[0].state).toBe('cancelled');
  labels=[...labels.slice(1),'Resume feature 25'];app.plugins.manifests.fixture.version='2';sent.length=0;fail=true;
  const resumedProgress:string[]=[];
  await expect(p.translatePlugin('fixture',s=>resumedProgress.push(s))).rejects.toThrow('格式无效');
  expect(resumedProgress.find(s=>s.startsWith('正在翻译：'))).toContain('已完成 11/25 条');
  expect(p.taskHistory.all()[0]).toMatchObject({state:'failed',counts:{total:25,completed:22,reused:11,translated:11}});
  expect(sent).toEqual(labels.slice(11,23));expect(p.catalog.get('fixture','简体中文')).toBeUndefined();
  p.onunload();p=new Manager(app,{id:'multilingual-ui-translator'}as any);await p.onload();sent.length=0;fail=false;
  const continued:string[]=[];expect(await p.translatePlugin('fixture',s=>continued.push(s))).toEqual({total:25,translated:3});
  expect(continued.find(s=>s.startsWith('正在翻译：'))).toContain('已完成 22/25 条');
  expect(p.taskHistory.all()[0]).toMatchObject({state:'success',counts:{total:25,completed:25,reused:22,translated:3}});
  expect(p.taskHistory.all().slice(0,3).map(task=>task.state)).toEqual(['success','failed','cancelled']);
  expect(sent).toEqual(['Resume feature 12','Resume feature 24','Resume feature 25']);
  expect(Object.keys(p.catalog.get('fixture','简体中文')!.strings).sort()).toEqual([...labels].sort());
  expect(vi.mocked(confirmLargeTranslation).mock.calls.map(call=>call[1])).toEqual([25,14,3]);
 }finally{p.onunload();if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;vi.mocked(requestUrl).mockReset();}
});
test('large plugins translate in bounded batches, reload offline, and preserve the dictionary on cancellation or failure',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','manager-large-'+Date.now());
 const labels=Array.from({length:3001},(_,i)=>`Feature label ${i}`);
 let source=labels.map(text=>`x.setName(${JSON.stringify(text)});`).join('');
 const read=vi.fn(async()=>source),write=vi.fn();
 const app:any={vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/fixture-large',read,write,exists:async()=>false}},plugins:{manifests:{fixture:{id:'fixture',name:'Fixture Plugin',version:'1'}}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:(f:()=>void)=>f(),iterateAllLeaves:()=>{}}};
 vi.mocked(requestUrl).mockReset();
 vi.mocked(requestUrl).mockImplementation((async(args:any)=>{
  const items=JSON.parse(JSON.parse(args.body).messages[1].content);
  expect(items.length).toBeLessThanOrEqual(12);
  return {status:200,json:{choices:[{message:{content:JSON.stringify(Object.fromEntries(items.map((item:any)=>[item.id,'功能 '+item.text])))}}]}};
 })as any);
 let p=new Manager(app,{id:'multilingual-ui-translator'}as any);
 try{
  await p.onload();await p.saveService('custom',{baseUrl:'https://example.invalid',model:'test',apiKey:'',plan:'free'});
  vi.mocked(confirmLargeTranslation).mockResolvedValueOnce(false);
  await expect(p.translatePlugin('fixture')).rejects.toThrow('已取消翻译');expect(requestUrl).not.toHaveBeenCalled();
  expect(await p.translatePlugin('fixture')).toEqual({total:3001,translated:3001});
  expect(Object.keys(p.catalog.get('fixture','简体中文')!.strings)).toEqual(labels);
  const calls=vi.mocked(requestUrl).mock.calls.length;p.onunload();
  p=new Manager(app,{id:'multilingual-ui-translator'}as any);await p.onload();
  expect(await p.translatePlugin('fixture')).toEqual({total:3001,translated:0});expect(requestUrl).toHaveBeenCalledTimes(calls);
  const saved=JSON.stringify(p.catalog.get('fixture','简体中文'));
  source+='x.setName("New feature label");';
  await expect(p.translatePlugin('fixture',progress=>{if(progress.startsWith('正在翻译'))p.cancel();})).rejects.toThrow();
  expect(JSON.stringify(p.catalog.get('fixture','简体中文'))).toBe(saved);
  vi.mocked(requestUrl).mockRejectedValue(new Error('offline'));
  await expect(p.translatePlugin('fixture')).rejects.toThrow('无法连接');
  expect(JSON.stringify(p.catalog.get('fixture','简体中文'))).toBe(saved);expect(write).not.toHaveBeenCalled();
 }finally{p.onunload();if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;vi.mocked(requestUrl).mockReset();}
},30000);
test('role-aware translation and numeric templates persist, scope owned views, and reject broken model placeholders',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','manager-context-'+Date.now());
 const root=document.createElement('div');root.innerHTML='<button>Open</button><div class="setting-item-description">Open</div><div class="setting-item-description">Found 3 results</div>';document.body.append(root);
 const owned=document.createElement('div');owned.className='workspace-leaf-content';owned.dataset.type='fixture-view';owned.innerHTML='<button>Open</button>';
 const unknown=owned.cloneNode(true)as HTMLElement;document.body.append(owned,unknown);
 const instance={};const read=vi.fn().mockResolvedValue('x.setName("Open");x.setDesc(`Found ${count} results`);');
 const app:any={vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/fixture-context',exists:async()=>false,read}},plugins:{plugins:{fixture:instance},manifests:{fixture:{id:'fixture',name:'Fixture Plugin',version:'1'},other:{id:'other',name:'Other Plugin',version:'1'}}},setting:{activeTab:{id:'fixture',containerEl:root}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:(f:()=>void)=>f(),iterateAllLeaves:(f:(leaf:any)=>void)=>{f({view:{containerEl:owned,plugin:instance}});f({view:{containerEl:unknown}});}}};
 vi.mocked(requestUrl).mockReset();
 vi.mocked(requestUrl).mockImplementation((async(args:any)=>{
  const items=JSON.parse(JSON.parse(args.body).messages[1].content);
  return {status:200,json:{choices:[{message:{content:JSON.stringify(Object.fromEntries(items.map((item:any)=>[item.id,item.text.startsWith('Found ')?'找到 ⟦BA0⟧ 个结果':item.text.startsWith('Processed ')?'错误的无占位符译文':item.context.includes('UI role: description')?'开启状态':'打开'])))}}]}};
 })as any);
 let p=new Manager(app,{id:'bilingual-assistant'}as any);
 try{
  await p.onload();await p.saveService('custom',{baseUrl:'https://example.invalid',model:'test',apiKey:'',plan:'free'});
  expect(app.savedData.translationData).toEqual({version:1,packs:[]});
  await p.catalog.save({pluginId:'other',version:'1',sourceHash:'test',language:'简体中文',enabled:true,updatedAt:'now',strings:{Open:'展开'}});
  expect(await p.translatePlugin('fixture')).toEqual({total:3,translated:3});
  expect(root.querySelector('button')!.textContent).toBe('打开');expect(root.querySelector('.setting-item-description')!.textContent).toBe('开启状态');
  expect(owned.textContent).toBe('打开');expect(unknown.textContent).toBe('Open');
  const count=root.querySelectorAll('.setting-item-description')[1];count.textContent='Found 15 results';
  const calls=vi.mocked(requestUrl).mock.calls.length;p.onunload();
  p=new Manager(app,{id:'bilingual-assistant'}as any);await p.onload();
  expect(count.textContent).toBe('找到 15 个结果');expect(root.querySelector('.setting-item-description')!.textContent).toBe('开启状态');
  expect(await p.translatePlugin('fixture')).toEqual({total:3,translated:0});expect(requestUrl).toHaveBeenCalledTimes(calls);
  const saved=JSON.stringify(p.catalog.get('fixture','简体中文'));
  read.mockResolvedValue('x.setName("Open");x.setDesc(`Found ${count} results`);x.setDesc(`Processed ${count} items`);');
  await expect(p.translatePlugin('fixture')).rejects.toThrow('占位符');expect(JSON.stringify(p.catalog.get('fixture','简体中文'))).toBe(saved);
 }finally{p.onunload();root.remove();owned.remove();unknown.remove();if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;vi.mocked(requestUrl).mockReset();}
});
test.each(['chinese-ui-translator','bilingual-assistant'])('renamed mobile plugin migrates %s settings and dictionaries without modifying the old installation',async oldId=>{
 const dir='custom-profile/plugins/',oldData=JSON.stringify({schemaVersion:1,serviceId:'custom',targetLanguage:'ja',profiles:{custom:{baseUrl:'https://example.invalid',model:'saved',apiKey:'',plan:'free'}}});
 const dictionary=JSON.stringify([{pluginId:'fixture',version:'1',sourceHash:'fixture',language:'ja',enabled:true,updatedAt:'now',strings:{Open:'開く'}}]);
 const files=new Map([[dir+oldId+'/data.json',oldData],[dir+oldId+'/translations.json',dictionary]]);
 const app:any={mobile:true,vault:{configDir:'custom-profile',adapter:{exists:async(path:string)=>files.has(path),read:async(path:string)=>files.get(path),write:async(path:string,value:string)=>{files.set(path,value);}}},plugins:{manifests:{}},workspace:{on:()=>({}),onLayoutReady:()=>{},iterateAllLeaves:()=>{}}};
 const platform={...Platform};Object.assign(Platform,{isDesktop:false,isDesktopApp:false,isMobile:true});
 let p=new Manager(app,{id:'multilingual-ui-translator'}as any);const before=vi.mocked(requestUrl).mock.calls.length;
 try{
  await p.onload();expect(p.preferences.targetLanguage).toBe('ja');expect(p.preferences.profiles.custom!.model).toBe('saved');
  expect(p.catalog.get('fixture','ja')!.strings.Open).toBe('開く');expect(app.savedData.translationData.packs[0].strings.Open).toBe('開く');expect(files.has(dir+'multilingual-ui-translator/translations.json')).toBe(false);
  expect(files.get(dir+oldId+'/data.json')).toBe(oldData);expect(files.get(dir+oldId+'/translations.json')).toBe(dictionary);
  app.savedData.targetLanguage='fr';p.onunload();p=new Manager(app,{id:'multilingual-ui-translator'}as any);await p.onload();expect(p.preferences.targetLanguage).toBe('fr');
  expect(requestUrl).toHaveBeenCalledTimes(before);
 }finally{p.onunload();Object.assign(Platform,platform);}
});
test.each(['chinese-ui-translator','bilingual-assistant'])('new plugin refuses to run alongside the enabled old ID: %s',async oldId=>{
 const p=new Manager({plugins:{enabledPlugins:new Set([oldId])}}as any,{id:'multilingual-ui-translator'}as any);
 await expect(p.onload()).rejects.toThrow('旧版翻译插件仍启用');p.onunload();
});
test('unloading cancels in-flight model discovery without waiting for the server',async()=>{
 vi.mocked(requestUrl).mockImplementation((()=>new Promise(()=>{}))as any);
 const p=new Manager({}as any,{id:'bilingual-assistant'}as any);
 const pending=p.fetchModels('custom',{apiKey:'',baseUrl:'http://localhost:18765/v1',model:'qa',plan:'free'}).catch(e=>e.name);
 p.onunload();expect(await pending).toBe('AbortError');
 await expect(p.fetchModels('custom',{apiKey:'',baseUrl:'http://localhost',model:'qa',plan:'free'})).rejects.toThrow('已卸载');
 vi.mocked(requestUrl).mockReset();
});
test('one-click persists translations; reopen, reload and incremental scan make no network requests; source never written',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','manager-'+Date.now());
 const root=document.createElement('div');root.innerHTML='<h2>Fixture Plugin</h2><div class="setting-item-name">Enable feature</div>';document.body.append(root);
 const source='new Setting(el).setName("Enable feature"); const name="Fixture Plugin";';
 const read=vi.fn().mockResolvedValue(source),write=vi.fn(()=>{throw new Error('Must not write plugin or notes');});
 const app:any={vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/fixture-manager',exists:async()=>false,read,write}},plugins:{manifests:{fixture:{id:'fixture',name:'Fixture Plugin',version:'1',dir:'.obsidian/plugins/fixture'}}},setting:{activeTab:{id:'fixture',containerEl:root}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:(f:(...args: any[]) => any)=>f(),iterateAllLeaves:()=>{}}};
 vi.mocked(requestUrl).mockImplementation((async(args:any)=>{const body=JSON.parse(args.body);const items=JSON.parse(body.messages[1].content);return{status:200,json:{choices:[{message:{content:JSON.stringify(Object.fromEntries(items.map((i:any)=>[i.id,'启用功能'])))}}]}};})as any);
 let p=new Manager(app,{id:'bilingual-assistant'}as any);
 try{
  await p.onload();await p.saveService('custom',{baseUrl:'https://example.invalid',model:'test',apiKey:'',plan:'free'});
  expect(app.savedData.translationData).toEqual({version:1,packs:[]});
  expect(requestUrl).not.toHaveBeenCalled();expect(root.textContent).toContain('Enable feature');
  expect(await p.translatePlugin('fixture')).toEqual({total:1,translated:1});expect(root.textContent).toContain('启用功能');expect(root.querySelector('h2')!.textContent).toBe('Fixture Plugin');
  const calls=vi.mocked(requestUrl).mock.calls.length;p.onunload();expect(root.textContent).toContain('Enable feature');
  p=new Manager(app,{id:'bilingual-assistant'}as any);await p.onload();expect(root.textContent).toContain('启用功能');expect(requestUrl).toHaveBeenCalledTimes(calls);
  expect(await p.translatePlugin('fixture')).toEqual({total:1,translated:0});expect(requestUrl).toHaveBeenCalledTimes(calls);
  await p.setEnabled('fixture',false);expect(root.textContent).toContain('Enable feature');
  await p.setEnabled('fixture',true);expect(root.textContent).toContain('启用功能');expect(write).not.toHaveBeenCalled();
  // A runtime-only label must survive leaving the settings tab to click supplement.
  const runtime=document.createElement('div');runtime.className='setting-item-description';runtime.textContent='Runtime connection status';root.append(runtime);
  const input=document.createElement('input');input.value='Private credential';root.append(input);
  p.refresh();expect(requestUrl).toHaveBeenCalledTimes(calls);
  app.setting.activeTab={id:'bilingual-assistant',containerEl:document.createElement('div')};p.refresh();
  expect(await p.translatePlugin('fixture')).toEqual({total:2,translated:1});
  expect(p.catalog.get('fixture','简体中文')!.strings).not.toHaveProperty('Private credential');
  runtime.remove();const afterSupplement=vi.mocked(requestUrl).mock.calls.length;
  expect(await p.translatePlugin('fixture')).toEqual({total:2,translated:0});expect(requestUrl).toHaveBeenCalledTimes(afterSupplement);
  const modal=document.createElement('div');modal.className='modal';modal.innerHTML='<div class="modal-title">Enable feature</div><input value="Enable feature">';document.body.append(modal);
  p.refresh();expect(modal.querySelector('.modal-title')!.textContent).toBe('启用功能');expect(modal.querySelector('input')!.value).toBe('Enable feature');
  await p.setEnabled('fixture',false);expect(modal.querySelector('.modal-title')!.textContent).toBe('Enable feature');modal.remove();
 }finally{p.onunload();root.remove();if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;}
});


test('manager migrates saved keys and resolves the current keychain value for every model request',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','manager-keychain-'+Date.now());
 const secrets=new Map<string,string>();
 const app:any={
  secretStorage:{getSecret:(name:string)=>secrets.get(name)??null,setSecret:(name:string,value:string)=>secrets.set(name,value)},
  savedData:{schemaVersion:1,serviceId:'custom',uiEnabled:true,profiles:{custom:{apiKey:'OLD-KEY',baseUrl:'https://example.invalid/v1',model:'test',plan:'free'}}},
  vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/fixture-keychain',exists:async()=>false}},
  plugins:{manifests:{}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:(f:()=>void)=>f(),iterateAllLeaves:()=>{}}
 };
 const p=new Manager(app,{id:'multilingual-ui-translator'}as any);
 vi.mocked(requestUrl).mockReset();vi.mocked(requestUrl).mockResolvedValue({status:200,json:{data:[{id:'test'}]}}as any);
 try{
  await p.onload();
  expect(JSON.stringify(app.savedData)).not.toContain('OLD-KEY');
  expect(app.savedData.profiles.custom.apiKey).toBeUndefined();
  const profile=p.preferences.profiles.custom!;
  await p.fetchModels('custom',profile);
  expect((vi.mocked(requestUrl).mock.calls[0][0]as any).headers.Authorization).toBe('Bearer OLD-KEY');
  secrets.set(profile.secretName!,'ROTATED-KEY');
  await p.fetchModels('custom',profile);
  expect((vi.mocked(requestUrl).mock.calls[1][0]as any).headers.Authorization).toBe('Bearer ROTATED-KEY');
  secrets.clear();
  await expect(p.fetchModels('custom',profile)).rejects.toThrow('不存在');
  expect(requestUrl).toHaveBeenCalledTimes(2);
 }finally{p.onunload();if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;}
});


test('language overrides isolate dictionaries and checkpoints, restore offline, and follow host changes',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','manager-languages-'+Date.now());
 const root=document.createElement('div');root.innerHTML='<button>Open panel</button><input value="PRIVATE">';document.body.append(root);
 const source='x.setName("Open panel");x.setDesc("Choose a layout");';
 const app:any={vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/fixture-languages',exists:async()=>false,read:async()=>source}},plugins:{manifests:{fixture:{id:'fixture',name:'Fixture',version:'1'}}},setting:{activeTab:{id:'fixture',containerEl:root}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:(f:()=>void)=>f(),iterateAllLeaves:()=>{}}};
 const request=vi.mocked(requestUrl);request.mockReset();let fail=true;
 request.mockImplementation((async(args:any)=>{const body=JSON.parse(args.body),items=JSON.parse(body.messages[1].content),japanese=body.messages[0].content.includes('Japanese');return {status:200,json:{choices:[{message:{content:JSON.stringify(Object.fromEntries(items.map((item:any,index:number)=>[item.id,japanese&&fail&&index===1?'':(japanese?'日本語 ':'中文 ')+item.text])))}}]}};})as any);
 let p=new Manager(app,{id:'multilingual-ui-translator'}as any);
 try{
  await p.onload();expect(p.settings.language).toBe('简体中文');
  await p.saveService('custom',{baseUrl:'https://example.invalid',model:'test',apiKey:'',plan:'free'});
  await p.translatePlugin('fixture');expect(root.querySelector('button')!.textContent).toBe('中文 Open panel');
  await p.setTargetLanguage('ja');expect(root.querySelector('button')!.textContent).toBe('Open panel');
  await expect(p.translatePlugin('fixture')).rejects.toThrow('格式无效');expect(p.catalog.get('fixture','ja')).toBeUndefined();
  await p.setTargetLanguage('zh');const calls=request.mock.calls.length;
  expect(root.querySelector('button')!.textContent).toBe('中文 Open panel');
  expect((await p.translatePlugin('fixture')).translated).toBe(0);expect(request).toHaveBeenCalledTimes(calls);
  await p.setTargetLanguage('ja');fail=false;
  expect((await p.translatePlugin('fixture')).translated).toBe(1);expect(root.querySelector('button')!.textContent).toBe('日本語 Open panel');
  const after=request.mock.calls.length;p.onunload();p=new Manager(app,{id:'multilingual-ui-translator'}as any);await p.onload();
  expect(p.preferences.targetLanguage).toBe('ja');expect(root.querySelector('button')!.textContent).toBe('日本語 Open panel');expect(request).toHaveBeenCalledTimes(after);
  await p.setTargetLanguage('auto');expect(root.querySelector('button')!.textContent).toBe('中文 Open panel');
  vi.mocked(getLanguage).mockReturnValue('en');p.refresh();expect(p.settings.language).toBe('en');expect(root.querySelector('button')!.textContent).toBe('Open panel');
  expect(root.querySelector('input')!.value).toBe('PRIVATE');expect(p.catalog.get('fixture','简体中文')).toBeDefined();expect(p.catalog.get('fixture','ja')).toBeDefined();
  expect(request).toHaveBeenCalledTimes(after);
 }finally{p.onunload();root.remove();vi.mocked(getLanguage).mockReturnValue('zh');request.mockReset();if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;}
});

test('CLI theme translations use the theme grouping key without changing theme source',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','theme-cli-'+Date.now());
 const source='/* @settings\n'+JSON.stringify({id:'fixture',name:'Fixture',settings:[{id:'title',type:'heading',title:'Theme options'}]})+'\n*/';
 const write=vi.fn();const app:any={customCss:{theme:'Fixture'},vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/theme-cli-fixture',exists:async()=>false,read:async()=>source,write}},plugins:{plugins:{'obsidian-style-settings':{}},manifests:{}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:()=>{},iterateAllLeaves:()=>{}}};
 const transport=vi.spyOn(localCli,'localCliTransport').mockImplementation(()=>async()=>({choices:[{message:{content:'{"0":"主题选项"}'}}]}));
 const p=new Manager(app,{id:'multilingual-ui-translator'}as any);
 try{await p.onload();await p.saveService('local-cli',defaultProfile('local-cli'));expect(await p.translateTheme()).toEqual({total:1,translated:1});expect(transport).toHaveBeenCalledWith(expect.anything(),'',undefined,'theme-Fixture');expect(write).not.toHaveBeenCalled();}
 finally{p.onunload();transport.mockRestore();if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;}
});

test('theme translation isolates settings, resumes failure, preserves values and invalidates on theme changes',async()=>{
 const old=process.env.APPDATA;process.env.APPDATA=resolve('tests/artifacts','theme-manager-'+Date.now());
 const config={name:'Fixture',id:'fixture-style',settings:[{id:'one',type:'variable-text',title:'Compact layout',description:'Keep text unchanged'},{id:'two',type:'heading',title:'Compact layout'}]};
 let source='/* @settings\n'+JSON.stringify(config)+'\n*/';
 const write=vi.fn();const root=document.createElement('div');document.body.append(root);
 root.innerHTML='<div class="style-settings-heading setting-item" data-level="0" data-id="fixture-style"><div class="setting-item-name">Fixture</div></div><div class="style-settings-container"><div class="setting-item" data-id="one"><div class="setting-item-name">Compact layout</div><div class="setting-item-description">Keep text unchanged</div><input value="PRIVATE"></div><div class="setting-item style-settings-heading" data-id="two"><div class="setting-item-name">Compact layout</div></div></div>';
 const app:any={customCss:{theme:'Fixture'},vault:{configDir:'.obsidian',adapter:{getBasePath:()=>'/theme-fixture',exists:async()=>false,read:async()=>source,write}},plugins:{plugins:{'obsidian-style-settings':{}},manifests:{'obsidian-style-settings':{id:'obsidian-style-settings',version:'1',name:'Style Settings'}}},setting:{activeTab:{id:'obsidian-style-settings',containerEl:root}},workspace:{containerEl:document.body,on:()=>({}),onLayoutReady:(f:()=>void)=>f(),iterateAllLeaves:()=>{}}};
 let fail=false;const sent:any[]=[];vi.mocked(requestUrl).mockReset();
 vi.mocked(requestUrl).mockImplementation((async(args:any)=>{const items=JSON.parse(JSON.parse(args.body).messages[1].content);sent.push(...items);return {status:200,json:{choices:[{message:{content:JSON.stringify(Object.fromEntries(items.map((item:any,i:number)=>[item.id,fail&&i===0?'':item.context.includes('"setting":"two"')?'紧凑分组':'译文 '+item.text])))}}]}};})as any);
 let p=new Manager(app,{id:'multilingual-ui-translator'}as any);
 try{
  await p.onload();await p.saveService('custom',{baseUrl:'https://example.invalid',model:'test',apiKey:'',plan:'free'});
  expect(requestUrl).not.toHaveBeenCalled();expect(await p.translateTheme()).toEqual({total:3,translated:3});
  expect(root.textContent).toContain('译文 Compact layout');expect(root.textContent).toContain('紧凑分组');expect(root.querySelector('input')!.value).toBe('PRIVATE');expect(write).not.toHaveBeenCalled();
  const pack=p.catalog.all()[0];expect(pack.pluginId).toMatch(/^theme:/);const count=sent.length;
  await p.setEnabled(pack.pluginId,false);expect(root.textContent).not.toContain('译文');
  await p.setEnabled(pack.pluginId,true);expect(root.textContent).toContain('紧凑分组');
  expect(await p.translateTheme()).toEqual({total:3,translated:0});expect(sent.length).toBe(count);
  const saved=JSON.stringify(p.catalog.all());config.settings.push({id:'new',type:'variable-text',title:'Fresh setting',description:'Fresh description'});source='/* @settings\n'+JSON.stringify(config)+'\n*/';fail=true;
  await expect(p.translateTheme()).rejects.toThrow('格式无效');expect(JSON.stringify(p.catalog.all())).toBe(saved);
  fail=false;expect(await p.translateTheme()).toEqual({total:5,translated:1});
  p.onunload();p=new Manager(app,{id:'multilingual-ui-translator'}as any);await p.onload();await new Promise(r=>setTimeout(r,1));p.refresh();expect(root.textContent).toContain('紧凑分组');
  const before=sent.length;app.customCss.theme='Other';p.refresh();expect(root.textContent).not.toContain('紧凑分组');expect(sent.length).toBe(before);
  app.customCss.theme='Fixture';config.settings.push({id:'last',type:'variable-text',title:'Last setting'});source='/* @settings\n'+JSON.stringify(config)+'\n*/';
  await expect(p.translateTheme(status=>{if(status.startsWith('正在翻译主题'))app.customCss.theme='Other';})).rejects.toThrow('主题已切换');
  expect(Object.keys(p.catalog.all()[0].strings)).toHaveLength(5);
  app.customCss.theme='Fixture';const stable=JSON.stringify(p.catalog.all());
  await expect(p.translateTheme(status=>{if(status.startsWith('正在翻译主题'))p.cancel();})).rejects.toThrow('已取消');
  expect(JSON.stringify(p.catalog.all())).toBe(stable);
  await expect(p.translateTheme(status=>{if(status.startsWith('正在翻译主题'))source+='\n';})).rejects.toThrow('发生变化');
  expect(JSON.stringify(p.catalog.all())).toBe(stable);
 }finally{p.onunload();root.remove();if(old===undefined)delete process.env.APPDATA;else process.env.APPDATA=old;vi.mocked(requestUrl).mockReset();}
});
