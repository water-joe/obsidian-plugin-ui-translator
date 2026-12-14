import {createUiTranslator} from './i18n';
import {extractTheme,themeId,ThemeUi,styleSettingsId,type ThemeSource} from './theme-settings';
import {savePreferences,resolveProfile} from './secrets';
import {Plugin,PluginSettingTab,Setting,Notice,SecretComponent,getLanguage,requireApiVersion,Platform,FileSystemAdapter,normalizePath,type PluginManifest,type SettingDefinitionItem} from 'obsidian';
import {sha256Hex} from './hash';
import {Engine,type Config,type Transport} from './core';
import {SettingsStore,desktopTranslationFiles,mobileTranslationFiles,type TranslationFiles} from './storage';
import {VaultDataStore} from './vault-data';
import {managedLocalFiles,exportDictionaries,parseDictionaryImport,importSummary} from './data-management';
import {confirmDataAction,downloadDictionary,chooseDictionaryFile,type DataDeletion} from './data-management-ui';
import {Catalog,effectiveEntries,dictionarySize,type Pack} from './catalog';
import {editDictionary,type DictionaryRow} from './dictionary-editor';
import {extractLabels} from './scanner';
import {LocalUi,collectUiLabels} from './local-ui';
import {settingsLabels,settingsText,chatLabels,chatText} from './settings-adapters';
import {defaultClock,type Clock} from './clock';
import {services,serviceTransport,engineConfig,listServiceModels,DEFAULT_REQUEST_TIMEOUT_SECONDS,MIN_REQUEST_TIMEOUT_SECONDS,MAX_REQUEST_TIMEOUT_SECONDS,validateRequestTimeoutSeconds,type ServiceId,type ServiceProfile} from './services';
import {defaults as preferenceDefaults,loadPreferences,profileFor,type Preferences,type CliTranslationMethod} from './preferences';
import {viewOwner,type UiEntry} from './ui-context';
import {templateSource} from './numeric-template';
import {ProgressStore,type ProgressItem} from './translation-progress';
import {TaskHistory,type TranslationTask,type TaskCounts} from './task-history';
import {confirmLargeTranslation} from './translation-confirm';
import {languageKey,languageName,resolveLanguage,targetLanguages,type LanguagePreference} from './locale';
import {isLabelText} from './scanner';
import {cliNames,readCliOptions,validateCli,detectCli,runCliDictionary,type CliKind,type CliOptions} from './local-cli';
import {dictionarySystemPrompt,dictionaryOriginals,sourceRuleResults,mergeSourceDictionary,parseSourceDictionary,sourceDictionaryRequest,type SourceDictionaryInput} from './source-dictionary';
import {confirmSourcePrompt} from './source-prompt';
import {PageOverlay} from './page-overlay';
import {uiPageKey} from './ui-location';
import {pageInput,pageDecisionRequest,pageDecisionSystem,pageDecisionLabel,parsePageDecisions,type PageDecisionInput} from './page-decisions';
import {confirmPageRequest,confirmPageDecisions} from './page-preview';
import {choosePagePlugin,pageSurface,settingsSurface,type CapturedPage} from './page-target';
import {InterfaceMenu} from './interface-menu';

interface Settings extends Config {uiEnabled:boolean;rememberApiKey:boolean;excludedPlugins:string}
const defaults:Settings={endpoint:'',model:'',apiKey:'',language:'简体中文',online:false,glossary:{},uiEnabled:true,rememberApiKey:false,excludedPlugins:''};
interface Internals {customCss?:{theme?:string};setting?:{activeTab?:{id:string;containerEl:HTMLElement};modalEl?:HTMLElement;open?:()=>void;close?:()=>void;openTabById?:(id:string)=>void};plugins:{manifests:Record<string,PluginManifest & {dir?:string}>;enabledPlugins?:Set<string>;plugins?:Record<string,unknown>};}
const tr=createUiTranslator(()=>getLanguage());
const taskStates={running:'进行中',success:'已完成',failed:'失败',cancelled:'已取消',interrupted:'已中断'} as const;
const taskKinds={labels:'词条分批翻译',theme:'主题设置翻译',source:'源码生成词典',page:'补翻当前界面'} as const;
function progressCounts(items:ProgressItem[],reused:number):TaskCounts{
 const completed=items.filter(item=>item.value!==undefined).length;return {total:items.length,completed,reused,translated:completed-reused};
}
function progressText(counts:TaskCounts,theme=false){
 const {completed,total,translated,reused}=counts;
 return (theme?tr`正在翻译主题：已完成 ${completed}/${total} 条`:tr`正在翻译：已完成 ${completed}/${total} 条`)+tr` · 本次新增 ${translated} 条，复用已有 ${reused} 条`;
}

export default class TranslationManager extends Plugin {
 settings:Settings={...defaults};catalog!:Catalog;taskHistory!:TaskHistory;
 private files!:TranslationFiles;
 private dataStore!:VaultDataStore;
 private localData!:ReturnType<typeof managedLocalFiles>;
 dataDirectory='';localDirectory='';
 private externalPending=false;
 private dataController?:AbortController;
 preferences:Preferences=preferenceDefaults();serviceBusy=false;private preferencesReady=false;
 busyId='';progress='';private job?:AbortController;private closed=false;private stopped=false;
 private serviceJobs=new Set<AbortController>();
 private docs=new Map<Document,MutationObserver>();private sessions=new Map<HTMLElement,{id:string;surface:string;session:LocalUi}>();private hooks:(()=>void)[]=[];private timer?:()=>void;
 private clock:Clock=defaultClock;
 private status?:HTMLElement;private tab!:ManagerSettings;private catalogReady=false;
 private themeUi!:ThemeUi;private theme?:ThemeSource;private themeRevision=0;private themeLoading='';
 currentThemeName(){return this.host.customCss?.theme||'';}
 themeForTranslation(){return this.host.plugins.plugins?.[styleSettingsId]&&this.theme?.name===this.currentThemeName()&&this.theme.entries.length?this.theme:undefined;}
 async readTheme():Promise<ThemeSource>{
  const name=this.currentThemeName();if(!name)throw new Error(tr('当前使用默认主题，无可翻译的主题设置'));
  if(name==='.'||name==='..'||/[\\/:]/.test(name))throw new Error(tr('主题目录名称无效'));
  const path=`${this.app.vault.configDir}/themes/${name}/theme.css`;
  const source=await this.app.vault.adapter.read(path);
  if(name!==this.currentThemeName())throw new Error(tr('当前主题已切换，请重试'));
  return extractTheme(source,name,path);
 }
 private async loadTheme(){
  const revision=++this.themeRevision;this.themeUi.stop();this.theme=undefined;this.themeLoading=this.currentThemeName();
  try{const theme=await this.readTheme();if(!this.stopped&&revision===this.themeRevision)this.theme=theme;}catch{/* No supported theme: keep its original UI. The explicit action reports errors. */}
  if(!this.stopped&&revision===this.themeRevision)this.refresh();
 }
 private observedLabels=new Map<string,Set<string>>();
 private observedContexts=new Map<string,Map<string,UiEntry>>();
 private recentPages=new Map<string,CapturedPage>();
 private lastTarget?:{id?:string;page:CapturedPage};
 private selectingPage=false;
 private pageOwners=new WeakMap<HTMLElement,{id:string;pageKey:string;surface:string}>();
 private targetListeners=new Map<Document,()=>void>();
 private interfaceMenu=new InterfaceMenu();
 recentPage(id:string){const version=this.host.plugins.manifests[id]?.version;return version?this.recentPages.get(id+'@'+version):undefined;}
 private capturePage(root:HTMLElement,id:string,surface:string):CapturedPage{
  const entries=new Map<string,UiEntry>(),session=this.sessions.get(root)?.session;
  const remember=(entry:UiEntry)=>entries.set(JSON.stringify([entry.text,entry.role,entry.selector??null,entry.attribute??'text']),entry);
  const extraLabels=surface===settingsSurface?settingsLabels(id):chatLabels(id,root.dataset.type||'');
  if(session)session.collect(this.names(),remember);else collectUiLabels(root,this.names(),undefined,undefined,remember,extraLabels);
  return {capturedAt:new Date().toISOString(),entries:[...entries.values()],surface,root,extraLabels};
 }
 private targetAt(element:Element):{id?:string;page:CapturedPage}|undefined{
  if(element.closest('[data-ba-ignore],.prompt,.suggestion-container'))return;
  const tab=this.host.setting?.activeTab;
  if(!this.closed&&tab?.containerEl.contains(element)&&this.host.plugins.manifests[tab.id]&&tab.id!==this.manifest.id)return {id:tab.id,page:this.capturePage(tab.containerEl,tab.id,settingsSurface)};
  const root=element.closest<HTMLElement>('.menu:not(.suggestion-container),.modal:not(.mod-settings),[role="dialog"],.workspace-leaf-content[data-type]');
  if(!root||root.querySelector('[data-ba-ignore],.vertical-tab-content-container')||root.matches('.prompt,.suggestion-container'))return;
  const record=this.sessions.get(root);if(!record&&!root.matches('.menu,.modal,[role="dialog"]'))return;
  const id=record?.id||undefined;return {id,page:this.capturePage(root,id||'',pageSurface(root))};
 }
 /** Capture before click handlers close transient menus; command-palette labels are never candidates. */
 private trackTarget(event:Event){
  const element=event.target as Element|null;if(!element?.closest||element.closest('[data-ba-ignore],.prompt,.suggestion-container'))return;
  const target=this.targetAt(element);if(target?.page.entries.length)this.lastTarget=target;else this.lastTarget=undefined;
 }
 private checkInterfaceReview(){
  if(this.stopped)throw new Error(tr('插件已卸载'));
  if(this.selectingPage||this.busyId||this.serviceBusy)throw new Error(tr('已有任务正在进行'));
  if(this.preferences.serviceId!=='local-cli')throw new Error(tr('请先选择并保存本地 CLI 服务'));
 }
 private contextMenu(event:MouseEvent){
  if(this.stopped||!Platform.isDesktopApp||Platform.isMobile)return;
  const element=event.target as Element|null;
  // Preserve editing/note context menus. Only a deliberate UI right-click is eligible.
  if(!element?.closest||element.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),.cm-editor,.markdown-source-view,.markdown-preview-view,.markdown-rendered,pre,code,svg,iframe'))return;
  const target=this.targetAt(element);if(!target?.page.entries.length)return;
  // Capture now, not when the added menu item is clicked (which would capture the menu).
  const doc=element.ownerDocument;
  this.interfaceMenu.add(event,item=>item.setTitle(tr('补翻此界面')).setIcon('languages').setDisabled(this.selectingPage||!!this.busyId||this.serviceBusy).onClick(()=>{void this.reviewInterface(target).catch((error:unknown)=>new Notice(error instanceof Error?error.message:String(error)));}),()=>!this.stopped&&this.docs.has(doc));
 }
 async supplementCurrentInterface(){
  this.checkInterfaceReview();this.refresh();
  let target:{id?:string;page:CapturedPage}|undefined;
  for(const doc of this.docs.keys()){
   const transient=[...doc.querySelectorAll<HTMLElement>('.menu:not(.suggestion-container),.modal:not(.mod-settings):not(.prompt),[role="dialog"]')].reverse().find(root=>!root.querySelector('[data-ba-ignore],.vertical-tab-content-container')&&!root.closest('.prompt,.suggestion-container')&&!root.hidden);
   if(transient){target=this.targetAt(transient);if(target?.page.entries.length)break;}
  }
  if(!target?.page.entries.length&&this.lastTarget&&Date.now()-Date.parse(this.lastTarget.page.capturedAt)<60000){
   const last=this.lastTarget;target=last.page.root?.isConnected?this.targetAt(last.page.root):last;
  }
  if(!target?.page.entries.length){
   const leaf=(this.app.workspace as unknown as {activeLeaf?:{view:{containerEl:HTMLElement}}}).activeLeaf;
   if(leaf)target=this.targetAt(leaf.view.containerEl);
   if(!target?.page.entries.length){const tab=this.host.setting?.activeTab;if(!this.closed&&tab)target=this.targetAt(tab.containerEl);}
  }
  if(!target?.page.entries.length)throw new Error(tr('请先点击需要补翻的插件界面，再运行此命令或快捷键'));
  return this.reviewInterface(target);
 }
 private async reviewInterface(target:{id?:string;page:CapturedPage}){
  this.checkInterfaceReview();
  this.selectingPage=true;const controller=new AbortController();this.serviceJobs.add(controller);
  try{
   const page=target.page,id=target.id||await choosePagePlugin(this.app,this.manifests(),page,controller.signal);
   if(!id||controller.signal.aborted||this.stopped)return;
   const manifest=this.host.plugins.manifests[id];if(!manifest||id===this.manifest.id)throw new Error(tr('未找到目标插件'));
   this.recentPages.set(id+'@'+manifest.version,page);
   const result=await this.translateCurrentPageWithCli(id);
   if(!result.cancelled){if(page.root)this.pageOwners.set(page.root,{id,pageKey:uiPageKey(page.entries),surface:page.surface??settingsSurface});new Notice(tr('页面审校完成，已确认的规则会在匹配界面离线应用'));}
   return result;
  }finally{this.selectingPage=false;this.serviceJobs.delete(controller);}
 }
 private rememberSettings(){
  const tab=this.host.setting?.activeTab;if(this.closed||!tab?.containerEl?.isConnected||(tab.id===this.manifest.id||tab.id===styleSettingsId))return;
  const manifest=this.host.plugins.manifests[tab.id];if(!manifest)return;
  const key=tab.id+'@'+manifest.version;const saved=this.observedLabels.get(key)||new Set<string>();
  const session=this.sessions.get(tab.containerEl)?.session;
  const entries=this.observedContexts.get(key)||new Map<string,UiEntry>(),page=new Map<string,UiEntry>();
  const remember=(entry:UiEntry)=>{const id=JSON.stringify([entry.text,entry.role,entry.selector??null,entry.attribute??'text']);page.set(id,entry);if(entries.size<3000)entries.set(id,entry);};
  for(const label of session?session.collect(this.names(),remember):collectUiLabels(tab.containerEl,this.names(),undefined,undefined,remember,settingsLabels(tab.id))){if(saved.size>=3000)break;saved.add(label);}
  this.observedContexts.set(key,entries);
  const recent=this.recentPages.get(key);
  if(!recent||!recent.surface||recent.surface===settingsSurface)this.recentPages.set(key,{capturedAt:new Date().toISOString(),entries:[...page.values()],surface:settingsSurface,root:tab.containerEl,extraLabels:settingsLabels(tab.id)});
  this.observedLabels.set(key,saved);
 }
 private get host(){return this.app as unknown as Internals;}
 manifests(){return Object.values(this.host.plugins.manifests).filter(m=>m.id!==this.manifest.id&&m.id!=='bilingual-assistant'&&m.id!=='chinese-ui-translator').sort((a,b)=>a.name.localeCompare(b.name));}
 names(){return new Set(this.manifests().flatMap(m=>[m.name,m.id]));}
 async onload(){
  const previousIds=this.manifest.id==='multilingual-ui-translator'?['chinese-ui-translator','bilingual-assistant']:this.manifest.id==='chinese-ui-translator'?['bilingual-assistant']:[];
  if(previousIds.some(id=>this.host.plugins.enabledPlugins?.has(id))){
   new Notice(tr('请先停用旧版翻译插件，再启用插件界面翻译；旧配置和词典会保留。'));
   throw new Error(tr('旧版翻译插件仍启用，已停止加载以避免重复修改界面'));
  }
  const {adapter,configDir}=this.app.vault;
  const desktop=Platform.isDesktopApp&&!Platform.isMobile;
  const legacy=desktop&&adapter instanceof FileSystemAdapter?new SettingsStore(adapter.getBasePath()):undefined;
  this.dataDirectory=normalizePath(this.manifest.dir||`${configDir}/plugins/${this.manifest.id}`);
  const current=legacy?desktopTranslationFiles(legacy.directory):mobileTranslationFiles(adapter,this.dataDirectory);
  const previous=previousIds.map(id=>mobileTranslationFiles(adapter,normalizePath(`${configDir}/plugins/${id}`)));
  this.localDirectory=legacy?.directory??this.dataDirectory;
  this.localData=managedLocalFiles(current,legacy?[]:previous);this.files=this.localData.files;
  this.dataStore=new VaultDataStore(this);
  this.catalog=new Catalog(this.dataStore.dictionaries());this.themeUi=new ThemeUi(this.catalog,this.clock);
  this.taskHistory=new TaskHistory(this.files);await this.taskHistory.load();
  try{this.preferences=await loadPreferences(this.dataStore,async()=>legacy?legacy.load():{},async()=>{
   for(const id of previousIds){
    const oldPath=normalizePath(`${configDir}/plugins/${id}/data.json`);
    if(await adapter.exists(oldPath))return JSON.parse(await adapter.read(oldPath)) as unknown;
   }
   return null;
  },this.app.secretStorage);this.preferencesReady=true;this.syncSettings();}catch(e){new Notice(tr((e as Error).message));}
  try{if(!this.preferencesReady)throw new Error('Preferences unavailable');await this.dataStore.migrateDictionaries(legacy?[current,mobileTranslationFiles(adapter,this.dataDirectory),...previous]:[current,...previous]);await this.catalog.load();this.catalogReady=true;}catch{new Notice(tr('翻译词典读取失败，已保留文件，暂停词典写入'));}
  // Migration deliberately disables the old automatic-network mode.
  this.settings.online=false;
  this.tab=new ManagerSettings(this);this.addSettingTab(this.tab);
  const openSettings=()=>{this.host.setting?.open?.();this.host.setting?.openTabById?.(this.manifest.id);};
  if(desktop){this.status=this.addStatusBarItem();this.updateStatus();this.status.onclick=openSettings;}
  this.addCommand({id:'manage-translations',name:tr('管理插件翻译'),callback:openSettings});
  if(desktop)this.addCommand({id:'supplement-current-interface',name:tr('补翻当前界面'),callback:()=>{void this.supplementCurrentInterface().catch((error:unknown)=>new Notice(error instanceof Error?error.message:String(error)));}});
  this.addCommand({id:'toggle-ui',name:tr('暂停／恢复已保存的译文'),callback:()=>{void this.applySettings({...this.settings,uiEnabled:!this.settings.uiEnabled}).catch((e:unknown)=>new Notice(e instanceof Error?e.message:String(e)));}});
  this.watchLifecycle();
  void this.loadTheme();
  this.registerEvent(this.app.workspace.on('css-change',()=>{void this.loadTheme();}));
  this.registerEvent(this.app.workspace.on('layout-change',()=>this.schedule()));
  if(desktop){
   this.registerEvent(this.app.workspace.on('window-open',(_leaf,win)=>{this.watch(win.document);this.schedule();}));
   this.registerEvent(this.app.workspace.on('window-close',(_leaf,win)=>this.release(win.document)));
  }
  // The main document anchors lifecycle tracking; every popout is registered separately.
  this.app.workspace.onLayoutReady(()=>{if(!this.stopped){this.watch(this.app.workspace.containerEl.ownerDocument);this.refresh();}});
 }
 async onExternalSettingsChange(){
  this.externalPending=true;this.job?.abort();await this.flushExternalChanges();
 }
 async flushExternalChanges(){
  if(!this.externalPending||this.stopped||this.busyId||this.serviceBusy)return;
  this.externalPending=false;
  try{await this.reloadSharedData();}catch{new Notice(tr('同步数据读取失败，已保留文件并暂停译文，请检查后重新加载词典'));}
 }
 async reloadSharedData(){
  if(this.stopped)throw new Error(tr('插件已卸载'));
  if(this.busyId||this.serviceBusy)throw new Error(tr('请先等待当前任务完成'));
  this.serviceBusy=true;
  try{
   const raw=await this.dataStore.loadData();
   if(!raw||typeof raw!=='object'||!('schemaVersion' in raw))throw new Error(tr('插件配置格式不受支持，原文件保留'));
   const preferences=await loadPreferences(this.dataStore,()=>Promise.resolve({}),undefined,this.app.secretStorage);
   await this.catalog.load();if(this.stopped)return;
   this.preferences=preferences;this.preferencesReady=true;this.catalogReady=true;this.syncSettings();this.stopSessions();
  }catch(error){this.catalogReady=false;this.preferencesReady=false;this.stopSessions();throw error;}
  finally{this.serviceBusy=false;if(!this.stopped){this.refresh();if(this.tab?.containerEl?.isConnected)this.tab.refreshSettings();}}
 }
 private async dataOperation(action:(signal:AbortSignal)=>Promise<void>){
  if(this.stopped)throw new Error(tr('插件已卸载'));
  if(this.busyId||this.serviceBusy||this.selectingPage)throw new Error(tr('请先等待当前任务完成'));
  this.serviceBusy=true;const controller=new AbortController();this.dataController=controller;
  try{await action(controller.signal);}finally{this.dataController=undefined;this.serviceBusy=false;if(!this.stopped){this.stopSessions();this.refresh();if(this.tab?.containerEl?.isConnected)this.tab.refreshSettings();}}
 }
 async exportDictionaryData(){
  await this.dataOperation(async()=>{
   if(!this.catalogReady)throw new Error(tr('词典尚未正常加载'));
   const path=await downloadDictionary(this.app,exportDictionaries(this.catalog.all()));new Notice(tr`词典已导出：${path}`);
  });
 }
 async importDictionaryData(){
  await this.dataOperation(async signal=>{
   if(!this.catalogReady)throw new Error(tr('词典尚未正常加载'));
   const raw=await chooseDictionaryFile(this.app,signal);if(raw===undefined||signal.aborted)return;
   const packs=parseDictionaryImport(raw),summary=importSummary(packs,this.catalog.all());
   const description=tr`包含 ${summary.plugins} 个插件／主题、${summary.languages} 种语言、${summary.entries} 条词条。新增 ${summary.added} 份词典，跳过 ${summary.skipped} 份已有词典（不覆盖手动修正）。`;
   if(!await confirmDataAction(this.app,tr('确认导入词典'),description,signal)||signal.aborted)return;
   await this.catalog.importMissing(packs);new Notice(tr('词典导入完成，已有词典保持不变'));
  });
 }
 async deleteTranslationData(kind:DataDeletion,id?:string,language?:string){
  await this.dataOperation(async signal=>{
   if((kind==='dictionary'||kind==='dictionaries'||kind==='all')&&!this.catalogReady)throw new Error(tr('词典尚未正常加载'));
   if(kind==='dictionary'&&(!id||!language))throw new Error(tr('请先选择词典'));
   const descriptions:Record<DataDeletion,string>={dictionary:tr`删除 ${id??''} 的 ${language??''} 词典及手动修正，并恢复原文。`,dictionaries:tr('删除当前库的所有语言词典及手动修正，并恢复原文。'),history:tr('仅清空当前库的任务记录，保留词典和续翻进度。'),progress:tr('仅清除当前库的续翻进度，保留词典和任务记录。'),all:tr('清空当前库的词典、手动修正、任务记录和续翻进度。设置、密钥、导出文件和旧备份不删除。多文件操作失败时可能仅部分清理，请检查后重试。')};
   if(!await confirmDataAction(this.app,tr('确认删除数据'),descriptions[kind]+tr('此操作不可撤销，请先导出备份。旧兼容目录中的词典备份不会删除，也不会自动重新导入。'),signal)||signal.aborted)return;
   if(kind==='dictionary')await this.catalog.remove(id,language);
   if(kind==='dictionaries'||kind==='all')await this.catalog.remove();
   if(kind==='history'||kind==='all')await this.taskHistory.clear();
   if(kind==='progress'||kind==='all')await this.localData.clearProgress();
   new Notice(tr('所选数据已清理'));
  });
 }
 async openDataLocation(local=false){
  if(!Platform.isDesktopApp||Platform.isMobile||!(this.app.vault.adapter instanceof FileSystemAdapter))throw new Error(tr('此设备不支持打开数据文件夹'));
  const adapter=this.app.vault.adapter;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Native folder opening is an explicit desktop-only action.
  const {shell}=require('electron') as {shell:{openPath(path:string):Promise<string>}};
  const path=local?this.localDirectory:adapter.getBasePath()+'/'+this.dataDirectory;
  if(await shell.openPath(path))throw new Error(tr('无法打开文件夹，请复制路径后手动打开'));
 }
 dataPath(local=false){const adapter=this.app.vault.adapter;return local?this.localDirectory:adapter instanceof FileSystemAdapter?adapter.getBasePath()+'/'+this.dataDirectory:this.dataDirectory;}
 private watchLifecycle(){
  const setting=this.host.setting;if(!setting)return;
  // Wrapper must preserve the host method's dynamic this while retaining its plugin owner.
  // eslint-disable-next-line @typescript-eslint/no-this-alias -- Preserve the host method dynamic receiver and plugin owner separately.
  const owner=this;
  for(const name of ['open','close','openTabById'] as const){const original=setting[name];if(typeof original!=='function')continue;
   const wrapped=function(this:unknown,...args:unknown[]){
    owner.rememberSettings();
    // Compare against the main document, never the active popout being closed.
      if(name==='close'){owner.closed=true;const doc=setting.activeTab?.containerEl?.ownerDocument||setting.modalEl?.ownerDocument;if(doc&&doc!==owner.app.workspace.containerEl.ownerDocument)owner.release(doc);else owner.stopSessions();}
    const result:unknown=Reflect.apply(original,this,args);if(name==='open')owner.closed=false;owner.schedule();return result;
   };
   (setting as Record<string,unknown>)[name]=wrapped;this.hooks.push(()=>{if(setting[name]===wrapped)(setting as Record<string,unknown>)[name]=original;});
  }
 }
 private watch(doc:Document){
  if(this.docs.has(doc)||!doc.defaultView)return;
  const track=(event:Event)=>this.trackTarget(event),context=(event:MouseEvent)=>this.contextMenu(event);
  doc.addEventListener('pointerdown',track,true);doc.addEventListener('focusin',track,true);doc.addEventListener('contextmenu',context,true);
  this.targetListeners.set(doc,()=>{doc.removeEventListener('pointerdown',track,true);doc.removeEventListener('focusin',track,true);doc.removeEventListener('contextmenu',context,true);});
  const observer=new doc.defaultView.MutationObserver(records=>{
   // Snapshot a disappearing menu while its original-aware session still exists.
   for(const record of records)for(const node of record.removedNodes)if(node.nodeType===1){
    const root=node as HTMLElement;
    for(const [candidate,session] of this.sessions)if((root===candidate||root.contains(candidate))&&candidate.matches('.menu,.modal:not(.mod-settings),[role="dialog"]')&&!candidate.querySelector('[data-ba-ignore]')){
     const page=this.capturePage(candidate,session.id,pageSurface(candidate));if(page.entries.length)this.lastTarget={id:session.id||undefined,page};
    }
   }
   if(records.some(r=>[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1)))this.schedule();
  });observer.observe(doc.body,{childList:true,subtree:true});this.docs.set(doc,observer);
 }
 private release(doc:Document){this.targetListeners.get(doc)?.();this.targetListeners.delete(doc);this.themeUi?.release(doc);for(const [root,record] of this.sessions)if(root.ownerDocument===doc){record.session.stop();this.sessions.delete(root);}this.docs.get(doc)?.disconnect();this.docs.delete(doc);}
 private schedule(){if(this.stopped||this.timer)return;this.timer=this.clock.set(()=>{this.timer=undefined;this.refresh();},100);}
 private stopSessions(){this.themeUi?.stop();this.sessions.forEach(r=>r.session.stop());this.sessions.clear();}
 refresh(){
  if(this.stopped)return;
  void this.flushExternalChanges();
  if(!this.catalogReady){this.stopSessions();return;}
  const language=this.targetKey();if(language!==this.settings.language){this.rememberSettings();this.job?.abort();this.stopSessions();this.settings.language=language;}
  if(this.themeLoading!==this.currentThemeName())void this.loadTheme();
  this.rememberSettings();
  const roots=new Map<HTMLElement,string>();const tab=this.host.setting?.activeTab;
  if(!this.closed&&tab?.containerEl?.isConnected){this.watch(tab.containerEl.ownerDocument);if(tab.id!==this.manifest.id&&this.host.plugins.manifests[tab.id])roots.set(tab.containerEl,tab.id);}
  const owners=new Map<HTMLElement,string>();
  const installed=new Set(this.manifests().map(m=>m.id));
  this.app.workspace.iterateAllLeaves(leaf=>{
   this.watch(leaf.view.containerEl.ownerDocument);
   const id=viewOwner(leaf.view,this.host.plugins.plugins||{},installed);
   const root=leaf.view.containerEl.closest<HTMLElement>('.workspace-leaf-content[data-type]')||leaf.view.containerEl.querySelector<HTMLElement>('.workspace-leaf-content[data-type]');
   if(id&&root)owners.set(root,id);
  });
  for(const doc of this.docs.keys()){
   doc.querySelectorAll<HTMLElement>('.menu:not(.suggestion-container)').forEach(root=>roots.set(root,''));
   // Dialog ownership is unknown: use only unambiguous saved labels, as for menus.
   doc.querySelectorAll<HTMLElement>('.modal:not(.mod-settings),[role="dialog"]').forEach(root=>{
    if(root.querySelector('.vertical-tab-content-container')||[...roots.keys()].some(existing=>root.contains(existing)||existing.contains(root)))return;
    roots.set(root,'');
   });
   // Only explicit controls in custom plugin views; never Markdown or file titles.
   const builtin=new Set(['markdown','file-explorer','search','backlink','outgoing-link','tag','outline','canvas','graph','localgraph','bookmarks','empty','pdf','image','audio','video']);
   doc.querySelectorAll<HTMLElement>('.workspace-leaf-content[data-type]').forEach(root=>{if(!builtin.has(root.dataset.type||''))roots.set(root,owners.get(root)||'');});
  }
  if(!this.settings.uiEnabled)roots.clear();
  for(const [root,id] of roots)if(!id&&[...roots].some(([parent,owner])=>owner&&parent!==root&&parent.contains(root)))roots.delete(root);
  const names=this.names();
  for(const [root,id] of roots)if(!id&&!root.querySelector('[data-ba-ignore]')){
   const surface=pageSurface(root),page=this.capturePage(root,'',surface),key=uiPageKey(page.entries),bound=this.pageOwners.get(root);
   if(bound&&bound.pageKey===key&&bound.surface===surface&&installed.has(bound.id)){roots.set(root,bound.id);continue;}
   const matches=this.catalog.all().filter(pack=>pack.enabled&&pack.language===this.settings.language&&installed.has(pack.pluginId)&&pack.version===this.host.plugins.manifests[pack.pluginId]?.version&&pack.pageRules?.some(rule=>(rule.surface??settingsSurface)===surface&&rule.pageKey===key));
   if(matches.length===1)roots.set(root,matches[0].pluginId);
  }
  for(const [root,record] of this.sessions)if(!root.isConnected||!roots.has(root)||roots.get(root)!==record.id||record.surface!==(root===tab?.containerEl?settingsSurface:pageSurface(root))){record.session.stop();this.sessions.delete(root);}
  for(const [root,id] of roots)if(!this.sessions.has(root)){
   const surface=root===tab?.containerEl?settingsSurface:pageSurface(root),pack=this.catalog.get(id,this.settings.language);
   const rules=pack?.pageRules?.filter(rule=>(rule.surface??settingsSurface)===surface);
   const scoped=pack?.enabled&&pack.version===this.host.plugins.manifests[id]?.version&&rules?.length?new PageOverlay(root,rules,names):undefined;
   const lookup=(text:string,role:string,element?:Element,attribute?:import('./ui-context').UiAttribute)=>{
    const manual=pack?.enabled&&installed.has(id)&&!names.has(text)?pack.manual:undefined;
    if(manual?.contexts?.[role]&&Object.hasOwn(manual.contexts[role],text))return manual.contexts[role][text];
    if(manual&&Object.hasOwn(manual.strings,text))return manual.strings[text];
    return (scoped&&element?scoped.lookup(text,role,element,attribute??'text'):undefined)??this.catalog.lookup(text,this.settings.language,id||undefined,names,installed,role);
   };
   this.sessions.set(root,{id,surface,session:new LocalUi(root,lookup,this.clock,root===tab?.containerEl?settingsLabels(id):chatLabels(id,root.dataset.type||''),root===tab?.containerEl?(text,el)=>this.settings.language==='简体中文'&&this.catalog.get(id,this.settings.language)?.enabled?settingsText(id,text,el):undefined:text=>this.settings.language==='简体中文'&&this.catalog.get(id,this.settings.language)?.enabled?chatText(id,root.dataset.type||'',text):undefined,id===styleSettingsId?el=>!el.closest('.style-settings-container,.style-settings-heading'):undefined,scoped?session=>scoped.prepare(session):undefined)});
  }
  this.themeUi.refresh([...roots].filter(([,id])=>id===styleSettingsId).map(([root])=>root),this.theme?.name===this.currentThemeName()?this.theme:undefined,this.settings.language);
  this.tab.refreshThemeSettings();
  this.updateStatus();
 }
 private updateStatus(){
  void this.flushExternalChanges();
  if(!this.status)return;
  const last=this.taskHistory?.all()[0];
  this.status.textContent=this.busyId?tr('插件翻译：处理中'):last?tr`插件翻译：${tr(taskStates[last.state])}（点击查看）`:this.settings.uiEnabled?tr('插件翻译：已开启'):tr('插件翻译：已暂停');
 }
 private async finishTask(task:TranslationTask,state:'success'|'failed'|'cancelled',error?:unknown){
  await this.taskHistory.finish(task,state,error);
  const counts=task.counts;
  this.progress=tr(taskStates[state])+(counts?tr`：已保存进度 ${counts.completed}/${counts.total} 条，剩余 ${counts.total-counts.completed} 条`:'')+(task.reason?' · '+tr(task.reason):'');
  this.tab?.refreshTaskSettings();
 }
 appLanguage(){try{return getLanguage();}catch{return 'en';}}
 private targetKey(){return languageKey(resolveLanguage(this.preferences.targetLanguage,this.appLanguage()));}
 async setTargetLanguage(value:LanguagePreference){if(this.busyId||this.serviceBusy)throw new Error(tr('请先等待当前任务完成'));await this.persist({...this.preferences,targetLanguage:value});this.stopSessions();this.refresh();}
 private syncSettings(){const p=profileFor(this.preferences);let endpoint='';try{endpoint=engineConfig(this.preferences.serviceId,p).endpoint;}catch{/* An incomplete draft has no usable endpoint yet. */}this.settings={...this.settings,uiEnabled:this.preferences.uiEnabled,apiKey:p.apiKey,endpoint,model:services[this.preferences.serviceId].kind==='ai'?p.model:this.preferences.serviceId,language:this.targetKey(),online:false};}
 private async persist(preferences:Preferences){if(!this.preferencesReady)throw new Error(tr('配置未成功读取，暂不覆盖原文件'));this.preferences=await savePreferences(this.dataStore,preferences,this.app.secretStorage);this.syncSettings();}
 async applySettings(settings:Settings){if(this.busyId||this.serviceBusy)throw new Error(tr('请先等待当前任务完成'));await this.persist({...this.preferences,uiEnabled:settings.uiEnabled});this.stopSessions();this.refresh();}
 async saveService(id:ServiceId,profile:ServiceProfile){if(this.busyId)throw new Error(tr('请先等待翻译完成'));const saved={...profile};if(id==='local-cli'){saved.cli={...(profile.cli??readCliOptions(undefined))};validateCli(saved.cli,saved.model);saved.apiKey='';delete saved.secretName;}else saved.timeoutSeconds=validateRequestTimeoutSeconds(profile.timeoutSeconds??DEFAULT_REQUEST_TIMEOUT_SECONDS);await this.persist({...this.preferences,serviceId:id,profiles:{...this.preferences.profiles,[id]:saved}});}
 async setCliMethod(value:CliTranslationMethod){
  if(this.busyId||this.serviceBusy)throw new Error(tr('请先等待当前任务完成'));
  this.serviceBusy=true;try{await this.persist({...this.preferences,cliMethod:value});}finally{this.serviceBusy=false;}
 }
 async checkCli(options:CliOptions){if(this.stopped)throw new Error(tr('插件已卸载'));const controller=new AbortController();this.serviceJobs.add(controller);try{return await detectCli({...options},controller.signal);}finally{this.serviceJobs.delete(controller);}}
 cancelService(){this.serviceJobs.forEach(controller=>controller.abort());}
 async setEnabled(id:string,enabled:boolean){if(!this.catalogReady)throw new Error(tr('词典尚未正常加载'));if(this.busyId||this.serviceBusy)throw new Error(tr('请先等待当前翻译完成'));const pack=this.catalog.get(id,this.settings.language);if(!pack)return;await this.catalog.save({...pack,enabled});this.stopSessions();this.refresh();}
 cancel(){this.job?.abort();}
 private transport(language=this.settings.language,workspace='connection-test'):Transport{return serviceTransport(this.preferences.serviceId,resolveProfile(profileFor(this.preferences),this.app.secretStorage),language,workspace);}
 async fetchModels(id:ServiceId,profile:ServiceProfile){if(this.stopped)throw new Error(tr('插件已卸载'));profile=resolveProfile(profile,this.app.secretStorage);const controller=new AbortController();this.serviceJobs.add(controller);try{return await listServiceModels(id,profile,controller.signal);}finally{this.serviceJobs.delete(controller);}}
 async testService(id:ServiceId,profile:ServiceProfile){if(this.stopped)throw new Error(tr('插件已卸载'));profile=resolveProfile(profile,this.app.secretStorage);const config=engineConfig(id,profile,this.settings.language);const engine=new Engine(config,serviceTransport(id,profile,config.language),this.clock);const controller=new AbortController();this.serviceJobs.add(controller);try{return await engine.translate({scope:'ui',text:'The connection works.',context:'Connection test'},controller.signal);}finally{engine.dispose();this.serviceJobs.delete(controller);}}
 async translateTheme(onProgress:(s:string)=>void=()=>{}){
  if(this.busyId||this.serviceBusy)throw new Error(tr('已有任务正在进行'));
  if(!this.catalogReady||!this.preferencesReady)throw new Error(tr('请先检查配置和词典文件'));
  if(!this.host.plugins.plugins?.[styleSettingsId])throw new Error(tr('请先安装并启用 Style Settings'));
  const name=this.currentThemeName();if(!name)throw new Error(tr('当前使用默认主题，无可翻译的主题设置'));
  const id=themeId(name),abort=new AbortController();this.job=abort;this.busyId=id;this.updateStatus();
  const report=(s:string)=>{this.progress=s;onProgress(s);this.tab?.refreshTaskSettings();};let engine:Engine|undefined;
  const task=await this.taskHistory.start('theme',name,this.settings.language,id);
  try{
   report(tr('正在读取当前主题配置…'));const theme=await this.readTheme();
   if(!theme.entries.length)throw new Error(tr('当前主题没有可翻译的 Style Settings 配置项'));
   const config={...this.settings,...engineConfig(this.preferences.serviceId,resolveProfile(profileFor(this.preferences),this.app.secretStorage),this.settings.language),online:true};
   const previous=this.catalog.get(id,config.language);const store=new ProgressStore(this.files,id,config.language);
   const configHash=sha256Hex(JSON.stringify([this.preferences.serviceId,config.endpoint,config.model,config.language,config.glossary]));
   const loaded=await store.load();const checkpoint=loaded?.configHash===configHash?loaded:undefined;
   const strings:Record<string,string>={};
   const items:ProgressItem[]=theme.entries.map(entry=>{
    const saved=previous?.strings[entry.key];const resumed=checkpoint?.items.find(item=>item.key===entry.key&&item.text===entry.text);
    const value=saved??resumed?.value;if(value!==undefined)strings[entry.key]=value;
    return {text:entry.text,role:entry.role,key:entry.key,...(value===undefined?{}:{value})};
   });
   const missing=items.filter(item=>item.value===undefined),reused=items.length-missing.length;
   await this.taskHistory.checkpoint(task,progressCounts(items,reused));
   if(!await confirmLargeTranslation(this.app,missing.length,abort.signal)){abort.abort();throw new Error(tr('已取消翻译，已保存进度可在下次继续'));}
   const check=()=>{if(abort.signal.aborted||this.stopped)throw new Error(tr('已取消翻译，已保存进度可在下次继续'));if(name!==this.currentThemeName())throw new Error(tr('当前主题已切换，请返回后继续翻译'));};check();
   const progress={sourceHash:theme.hash,configHash,items};if(missing.length)await store.save(progress);
   engine=new Engine(config,this.transport(config.language,'theme-'+name),this.clock);
   const byKey=new Map(theme.entries.map(entry=>[entry.key,entry]));
   report(progressText(progressCounts(items,reused),true));
   for(let i=0;i<missing.length;i+=12){
    check();const batch=missing.slice(i,i+12);
    report(progressText(progressCounts(items,reused),true));check();
    const results=await Promise.allSettled(batch.map(item=>engine!.translate({scope:'ui',text:item.text,context:`Theme Style Settings; UI role: ${item.role}; ${byKey.get(item.key!)!.context}; preserve identifiers and product names`},abort.signal)));
    batch.forEach((item,j)=>{const result=results[j];if(result.status==='fulfilled'){item.value=result.value;strings[item.key!]=result.value;}});
    await store.save(progress);const counts=progressCounts(items,reused);await this.taskHistory.checkpoint(task,counts);report(progressText(counts,true));
    const failure=results.find(result=>result.status==='rejected');if(failure?.status==='rejected')throw failure.reason;
   }
   check();const current=await this.readTheme();if(current.hash!==theme.hash)throw new Error(tr('主题配置在翻译期间发生变化，请重新翻译'));check();
   await this.catalog.save({pluginId:id,version:theme.hash,sourceHash:theme.hash,language:config.language,enabled:true,updatedAt:new Date().toISOString(),strings,manual:previous?.manual});
   this.themeRevision++;this.theme=theme;this.themeLoading=name;this.stopSessions();this.refresh();
   await this.finishTask(task,'success');report(tr`已完成 ${items.length}/${items.length} 条；本次新增翻译 ${missing.length} 条`);return {total:items.length,translated:missing.length};
  }catch(error){await this.finishTask(task,abort.signal.aborted?'cancelled':'failed',error);report(this.progress);throw error;
  }finally{engine?.dispose();this.busyId='';this.job=undefined;this.updateStatus();if(!this.stopped&&this.host.setting?.activeTab?.id===this.manifest.id&&this.tab.containerEl?.isConnected)this.tab.refreshSettings();}
 }
 editableDictionaryEntries(id:string):DictionaryRow[]{
  const pack=this.catalog.get(id,this.settings.language),effective=effectiveEntries(pack),rows=new Map<string,DictionaryRow>(),scoped=new Map<string,Set<string>>();
  for(const rule of pack?.pageRules||[]){const key=JSON.stringify([rule.source,rule.role]),values=scoped.get(key)||new Set<string>();values.add(rule.translation);scoped.set(key,values);}
  const add=(source:string,role:string)=>{const key=JSON.stringify([source,role]);if(rows.has(key))return;const manual=role?Object.hasOwn(pack?.manual?.contexts?.[role]||{},source)||Object.hasOwn(pack?.manual?.strings||{},source):Object.hasOwn(pack?.manual?.strings||{},source);const base=(role?effective.contexts?.[role]?.[source]:undefined)??effective.strings[source],values=new Set(scoped.get(key));if(base!==undefined)values.add(base);const conflicting=!manual&&values.size>1;rows.set(key,{source,role,translation:manual?base??'':values.size===1?[...values][0]:'',manual,...(conflicting?{conflicting:true}:{})});};
  for(const text of Object.keys(effective.strings))add(text,'');
  for(const [role,entries]of Object.entries(effective.contexts||{}))for(const text of Object.keys(entries))add(text,role);
  for(const rule of pack?.pageRules||[])if(rule.decision==='translate')add(rule.source,rule.role);
  for(const entry of this.recentPage(id)?.entries||[])add(entry.text,entry.role);
  return [...rows.values()].sort((a,b)=>a.source.localeCompare(b.source)||a.role.localeCompare(b.role));
 }
 async saveManualCorrection(id:string,source:string,role:string,value:string,language=this.settings.language,version=this.host.plugins.manifests[id]?.version,signal?:AbortSignal){
  if(this.busyId||this.serviceBusy)throw new Error(tr('已有任务正在进行'));
  if(!this.catalogReady||!this.preferencesReady)throw new Error(tr('请先检查配置和词典文件'));
  const manifest=this.host.plugins.manifests[id];if(!manifest||id===this.manifest.id)throw new Error(tr('未找到目标插件'));
  const check=()=>{if(this.stopped||signal?.aborted)throw new Error(tr('已取消翻译，已有词典保持不变'));if(this.settings.language!==language||this.host.plugins.manifests[id]?.version!==version)throw new Error(tr('插件代码或目标语言已变化，未保存本次词典'));};check();
  if(!this.editableDictionaryEntries(id).some(row=>row.source===source&&row.role===role))throw new Error(tr('请选择词典或最近采集页面中的词条'));
  parseSourceDictionary(JSON.stringify({strings:role?{}:{[source]:value},...(role?{contexts:{[role]:{[source]:value}}}:{})}),new Set([source]),this.names());
  this.busyId=id;this.progress=tr('正在保存手动修正…');this.updateStatus();
  try{
   const path=`${manifest.dir||`${this.app.vault.configDir}/plugins/${id}`}/main.js`,hash=sha256Hex(await this.app.vault.adapter.read(path));check();
   const previous=this.catalog.get(id,language),manual={strings:{...previous?.manual?.strings},contexts:Object.fromEntries(Object.entries(previous?.manual?.contexts||{}).map(([key,entries])=>[key,{...entries}]))};
   if(role)manual.contexts[role]={...manual.contexts[role],[source]:value};else manual.strings={...manual.strings,[source]:value};
   await this.catalog.save({pluginId:id,version:previous?.version??manifest.version,sourceHash:previous?.sourceHash??hash,language,enabled:previous?.enabled??true,updatedAt:new Date().toISOString(),strings:{...previous?.strings},contexts:previous?.contexts,manual,pageRules:previous?.pageRules});
   this.stopSessions();this.refresh();
  }finally{this.busyId='';this.updateStatus();if(!this.stopped&&this.host.setting?.activeTab?.id===this.manifest.id&&this.tab.containerEl?.isConnected)this.tab.refreshSettings();}
 }
 async editPluginDictionary(id:string){
  if(this.busyId||this.serviceBusy)throw new Error(tr('已有任务正在进行'));
  if(!this.catalogReady||!this.preferencesReady)throw new Error(tr('请先检查配置和词典文件'));
  this.rememberSettings();const manifest=this.host.plugins.manifests[id];if(!manifest||id===this.manifest.id)throw new Error(tr('未找到目标插件'));
  const entries=this.editableDictionaryEntries(id);if(!entries.length)throw new Error(tr('暂无可修正词条，请先生成词典或打开目标插件设置页'));
  const language=this.settings.language,version=manifest.version,controller=new AbortController();this.serviceJobs.add(controller);
  try{await editDictionary(this.app,manifest.name,language,entries,(row,value)=>this.saveManualCorrection(id,row.source,row.role,value,language,version,controller.signal),controller.signal);}finally{controller.abort();this.serviceJobs.delete(controller);}
 }
 private pageDecisionInput(manifest:PluginManifest,previous?:Pack):PageDecisionInput|undefined{
  const page=this.recentPage(manifest.id);if(!page?.entries.length||page.entries.length>3000)return;
  const language=this.settings.language,capturedKey=uiPageKey(page.entries),names=this.names();
  const input=pageInput({id:manifest.id,name:manifest.name,version:manifest.version},language,page,entry=>{
   const manual=previous?.manual?.contexts?.[entry.role];
   if(manual&&Object.hasOwn(manual,entry.text))return manual[entry.text];
   if(previous?.manual&&Object.hasOwn(previous.manual.strings,entry.text))return previous.manual.strings[entry.text];
   const saved=previous?.version===manifest.version?previous.pageRules?.find(rule=>(rule.surface??settingsSurface)===(page.surface??settingsSurface)&&rule.pageKey===capturedKey&&rule.selector===entry.selector&&rule.source===entry.text&&rule.role===entry.role&&rule.attribute===(entry.attribute??'text')):undefined;
   // Review disabled saved dictionaries as well; enabling is only done after confirmation.
   const effective=effectiveEntries(previous);
   return saved?.translation??effective.contexts?.[entry.role]?.[entry.text]??effective.strings[entry.text]??this.catalog.lookup(entry.text,language,manifest.id,names,new Set([manifest.id]),entry.role);
  });
  input.results.forEach(result=>{const entry=input.candidates.find(c=>c.id===result.id)!;if(Object.hasOwn(previous?.manual?.strings||{},entry.text)||Object.hasOwn(previous?.manual?.contexts?.[entry.role]||{},entry.text))result.manual=true;});
  return input;
 }
 private async generatePageDecisions(input:PageDecisionInput,instructions:string,hash:string,previous:Pack|undefined,cli:CliOptions,model:string,abort:AbortController,report:(value:string)=>void){
  const {id,version}=input.plugin,language=input.language,page=this.recentPage(id);
  const check=()=>{
   if(this.stopped||abort.signal.aborted)throw new Error(tr('已取消翻译，已有词典保持不变'));
   const current=page?.root?.isConnected?this.capturePage(page.root,id,page.surface??settingsSurface):page;
   if(this.settings.language!==language||this.host.plugins.manifests[id]?.version!==version||page?.root?.isConnected&&input.surface!==settingsSurface&&pageSurface(page.root)!==input.surface||uiPageKey(current?.entries??[])!==input.pageKey)throw new Error(tr('页面、插件版本或目标语言已变化，未保存本次规则'));
  };
  check();if(!input.candidates.length||input.candidates.length>3000)throw new Error(tr('当前页面没有可唯一定位的候选，未调用模型'));
  const manifest=this.host.plugins.manifests[id],path=`${manifest.dir||`${this.app.vault.configDir}/plugins/${id}`}/main.js`;
  validateCli(cli,model);if(sha256Hex(await this.app.vault.adapter.read(path))!==hash)throw new Error(tr('插件代码或目标语言已变化，未保存本次词典'));
  check();report(tr('CLI 正在生成逐位置决策…'));
  const output=await runCliDictionary(cli,model,pageDecisionRequest(input,instructions),'plugin-'+id,abort.signal,undefined,pageDecisionSystem);check();
  const rules=parsePageDecisions(output,input);
  if(!await confirmPageDecisions(this.app,input,rules,abort.signal)){check();return {total:dictionarySize(previous),translated:0,cancelled:true};}
  check();if(sha256Hex(await this.app.vault.adapter.read(path))!==hash)throw new Error(tr('插件代码或目标语言已变化，未保存本次词典'));check();
  const retained=previous?.version===version&&previous.sourceHash===hash?(previous.pageRules??[]).filter(rule=>rule.pageKey!==input.pageKey||(rule.surface??settingsSurface)!==(input.surface??settingsSurface)):[];
  if(retained.length+rules.length>10000)throw new Error(tr('页面规则超过 10000 条，已有词典保持不变'));
  if(previous)await this.files.write('page-rules-backup-'+sha256Hex(JSON.stringify([id,language])).slice(0,20)+'.json',JSON.stringify(previous,null,2));check();
  await this.catalog.save({pluginId:id,version,sourceHash:hash,language,enabled:true,updatedAt:new Date().toISOString(),strings:{...previous?.strings},contexts:previous?.contexts,manual:previous?.manual,pageRules:[...retained,...rules]});
  this.stopSessions();this.refresh();report(tr('页面规则已保存，打开匹配页面时离线应用'));
  return {total:dictionarySize(this.catalog.get(id,language)),translated:rules.filter(rule=>['补录','修正'].includes(pageDecisionLabel(input,rule))).length,cancelled:false};
 }
 async translateCurrentPageWithCli(id:string,onProgress:(s:string)=>void=()=>{}){return this.translatePluginWithCli(id,onProgress,'page');}
 async translatePlugin(id:string,onProgress:(s:string)=>void=()=>{}){
  if(this.busyId||this.serviceBusy)throw new Error(tr('已有任务正在进行'));if(!this.catalogReady)throw new Error(tr('词典尚未正常加载'));if(!this.preferencesReady)throw new Error(tr('请先检查配置文件'));
  const manifest=this.host.plugins.manifests[id];if(!manifest||id===this.manifest.id)throw new Error(tr('未找到目标插件'));
  if(!this.settings.endpoint||!this.settings.model)throw new Error(tr('请先保存翻译服务地址和模型'));
  const config={...this.settings,...engineConfig(this.preferences.serviceId,resolveProfile(profileFor(this.preferences),this.app.secretStorage),this.settings.language),online:true,glossary:{...this.settings.glossary}};const language=config.language;const abort=new AbortController();this.job=abort;this.busyId=id;this.updateStatus();
  const report=(s:string)=>{this.progress=s;onProgress(s);this.tab?.refreshTaskSettings();};let engine:Engine|undefined;
  const task=await this.taskHistory.start('labels',manifest.name,language,id);
  try{
   report(tr('正在扫描插件界面词条…'));
   const path=`${manifest.dir||`${this.app.vault.configDir}/plugins/${id}`}/main.js`;
   const source=await this.app.vault.adapter.read(path);const hash=sha256Hex(source);
   this.rememberSettings();
   const extracted=await extractLabels(source,this.names(),abort.signal);const templates=extracted.filter(text=>text.includes('⟦BA0⟧'));
   const normalize=(text:string)=>templateSource(text,templates);
   const labels=[...new Set([...extracted,...[...(this.observedLabels.get(id+'@'+manifest.version)||[])].map(normalize)])];const previous=this.catalog.get(id,language);
   const progressStore=new ProgressStore(this.files,id,language);
   const configHash=sha256Hex(JSON.stringify([this.preferences.serviceId,config.endpoint,config.model,language,config.glossary]));
   const loaded=await progressStore.load();
   const checkpoint=loaded?.configHash===configHash?loaded:undefined;
   // Retain genuine observed UI entries, but never resurrect old broad-scan noise.
   if(checkpoint?.sourceHash===hash)for(const item of checkpoint.items)if(item.role&&isLabelText(item.text,this.names())&&!labels.includes(item.text))labels.push(item.text);
   const strings={...previous?.strings};
   const contexts=Object.fromEntries(Object.entries(previous?.contexts||{}).map(([role,entries])=>[role,{...entries}]));
   const roles=new Map<string,Set<string>>();
   for(const entry of this.observedContexts.get(id+'@'+manifest.version)?.values()||[]){const text=normalize(entry.text),set=roles.get(text)||new Set<string>();set.add(entry.role);roles.set(text,set);}
   const candidates=new Set(labels);
   const resumed=(checkpoint?.items||[]).filter(item=>candidates.has(item.text));
   for(const item of resumed){
    if(item.role){const set=roles.get(item.text)||new Set<string>();set.add(item.role);roles.set(item.text,set);}
    if(item.value===undefined)continue;
    if(item.role){contexts[item.role]||={};if(!Object.hasOwn(contexts[item.role],item.text))contexts[item.role][item.text]=item.value;}
    if(!Object.hasOwn(strings,item.text))strings[item.text]=item.value;
   }
   const items:ProgressItem[]=labels.flatMap(text=>{
    const observed=roles.get(text),manual=previous?.manual?.strings[text];
    return observed?.size?[...observed].map(role=>({text,role,value:manual??previous?.manual?.contexts?.[role]?.[text]??contexts[role]?.[text]})):[{text,role:'',value:manual??strings[text]}];
   });
   const missing=items.filter(item=>item.value===undefined),reused=items.length-missing.length;
   if(!labels.length)throw new Error(tr('没有识别到可翻译的界面词条；请先打开目标插件设置页，再返回补翻'));
   await this.taskHistory.checkpoint(task,progressCounts(items,reused));
   if(!await confirmLargeTranslation(this.app,missing.length,abort.signal)){abort.abort();throw new Error(tr('已取消翻译，已保存进度可在下次继续'));}
   if(abort.signal.aborted||this.stopped)throw new Error(tr('已取消翻译，已保存进度可在下次继续'));
   const progress={sourceHash:hash,configHash,items};
   if(missing.length)await progressStore.save(progress);
   engine=new Engine(config,this.transport(config.language,'plugin-'+id),this.clock);
   report(progressText(progressCounts(items,reused)));
   for(let i=0;i<missing.length;i+=12){
    if(abort.signal.aborted)throw new Error(tr('已取消翻译，已保存进度可在下次继续'));
    const batch=missing.slice(i,i+12);const values=await Promise.allSettled(batch.map(({text,role})=>engine!.translate({scope:'ui',text,context:`Plugin interface: ${id}; UI role: ${role||'unspecified'}; keep product names unchanged; preserve numeric placeholder tokens exactly`},abort.signal)));
    batch.forEach((item,j)=>{const result=values[j];if(result.status==='fulfilled'){item.value=result.value;const {text,role}=item;if(role){contexts[role]||={};contexts[role][text]=result.value;}if(!Object.hasOwn(strings,text))strings[text]=result.value;}});
    await progressStore.save(progress);
    const counts=progressCounts(items,reused);await this.taskHistory.checkpoint(task,counts);
    report(progressText(counts));
    const failure=values.find(result=>result.status==='rejected');if(failure?.status==='rejected')throw failure.reason;
   }
   if(abort.signal.aborted||this.stopped)throw new Error(tr('已取消翻译，已保存进度可在下次继续'));
   const currentSource=await this.app.vault.adapter.read(path);if(sha256Hex(currentSource)!==hash)throw new Error(tr('插件代码在翻译期间发生变化，请重新翻译'));
   if(abort.signal.aborted||this.stopped)throw new Error(tr('已取消翻译，已保存进度可在下次继续'));
   await this.catalog.save({pluginId:id,version:manifest.version,sourceHash:hash,language,enabled:true,updatedAt:new Date().toISOString(),strings,contexts,manual:previous?.manual,pageRules:previous?.sourceHash===hash&&previous.version===manifest.version?previous.pageRules:undefined});
   this.stopSessions();this.refresh();const total=dictionarySize(this.catalog.get(id,language));await this.finishTask(task,'success');report(tr`已完成 ${items.length}/${items.length} 条；本次新增翻译 ${missing.length} 条`);return {total,translated:missing.length};
  }catch(error){await this.finishTask(task,abort.signal.aborted?'cancelled':'failed',error);report(this.progress);throw error;
  }finally{engine?.dispose();this.busyId='';this.job=undefined;this.updateStatus();if(!this.stopped&&this.host.setting?.activeTab?.id===this.manifest.id&&this.tab.containerEl?.isConnected)this.tab.refreshSettings();}
 }
 async translatePluginWithCli(id:string,onProgress:(s:string)=>void=()=>{},mode:'source'|'page'='source'){
  if(this.preferences.serviceId!=='local-cli')throw new Error(tr('请先选择并保存本地 CLI 服务，再使用源码生成词典'));
  if(this.busyId||this.serviceBusy)throw new Error(tr('已有任务正在进行'));
  if(!Platform.isDesktopApp||Platform.isMobile)throw new Error(tr('本地 CLI 仅支持桌面版'));
  if(!this.catalogReady||!this.preferencesReady)throw new Error(tr('请先检查配置和词典文件'));
  const manifest=this.host.plugins.manifests[id];if(!manifest||id===this.manifest.id)throw new Error(tr('未找到目标插件'));
  const version=manifest.version,language=this.settings.language,profile=profileFor(this.preferences,'local-cli'),cli={...readCliOptions(profile.cli)};
  const abort=new AbortController();this.job=abort;this.busyId=id;this.updateStatus();
  const report=(text:string)=>{this.progress=text;onProgress(text);this.tab?.refreshTaskSettings();};
  const task=await this.taskHistory.start(mode==='page'?'page':'source',manifest.name,language,id);
  const complete=async<T extends {total:number;translated:number;cancelled:boolean}>(result:T)=>{task.processed=result.translated;await this.finishTask(task,result.cancelled?'cancelled':'success');return result;};
  const check=()=>{if(abort.signal.aborted||this.stopped)throw new Error(tr('已取消翻译，已有词典保持不变'));};
  try{
   report(tr('正在准备 Prompt（不调用模型）…'));
   const path=`${manifest.dir||`${this.app.vault.configDir}/plugins/${id}`}/main.js`,source=await this.app.vault.adapter.read(path);
   if(mode==='source'&&source.length>20_000_000)throw new Error(tr('插件代码超过 20 MB，暂不自动扫描'));
   check();const hash=sha256Hex(source),previous=this.catalog.get(id,language),names=this.names();this.rememberSettings();
   if(mode==='page'){
    const page=this.recentPage(id);
    if(!page?.entries.length)throw new Error(tr('请先打开或点击目标插件界面，再运行补翻当前界面'));
    if(page.entries.length>3000)throw new Error(tr('当前页面词条超过 3000 条，请切换到更小的子页面后重新采集'));
    const input=this.pageDecisionInput(manifest,previous);
    if(!input?.candidates.length)throw new Error(tr('当前页面没有可唯一定位的候选，未调用模型'));
    const instructions=await confirmPageRequest(this.app,input,abort.signal);check();
    if(instructions===undefined)return await complete({total:dictionarySize(previous),translated:0,cancelled:true});
    return await complete(await this.generatePageDecisions(input,instructions,hash,previous,cli,profile.model,abort,report));
   }
   const observed=[...(this.observedContexts.get(id+'@'+version)?.values()||[])].map(({text,role})=>({text,role}));
   const known=new Set(observed.map(entry=>entry.text));for(const text of this.observedLabels.get(id+'@'+version)||[])if(!known.has(text))observed.push({text,role:'label'});
   const existing=effectiveEntries(previous),scanned=await extractLabels(source,names,abort.signal),originals=await dictionaryOriginals(source,observed,names,abort.signal,scanned);check();
   const results=sourceRuleResults(scanned,observed,previous,originals);
   const input:SourceDictionaryInput={mode:'source',plugin:{id,name:manifest.name,version},language,source,observed,results,templates:[...originals].filter(text=>text.includes('⟦BA0⟧')),existing};
   const instructions=await confirmSourcePrompt(this.app,input,cliNames[cli.kind],profile.model,abort.signal);
   if(instructions===undefined){check();return await complete({total:dictionarySize(previous),translated:0,cancelled:true});}
   check();validateCli(cli,profile.model);
   if(sha256Hex(await this.app.vault.adapter.read(path))!==hash||this.host.plugins.manifests[id]?.version!==version||this.settings.language!==language)throw new Error(tr('插件代码或目标语言已变化，未保存本次词典'));
   check();report(tr('CLI 正在审查本地结果并结合源码查漏、修正…'));
   const result=await runCliDictionary(cli,profile.model,sourceDictionaryRequest(input,instructions),'plugin-'+id,abort.signal,undefined,dictionarySystemPrompt);
   check();const generated=parseSourceDictionary(result,originals,names);
   const {strings,contexts,added,replaced}=mergeSourceDictionary(generated,previous),translated=added+replaced;
   const current=await this.app.vault.adapter.read(path);check();
   if(sha256Hex(current)!==hash||this.host.plugins.manifests[id]?.version!==version||this.settings.language!==language)throw new Error(tr('插件代码或目标语言已变化，未保存本次词典'));
   if(!translated){report(tr('没有需要新增或修正的译文，已有词典保持不变'));return await complete({total:dictionarySize(previous),translated:0,cancelled:false});}
   report(tr('正在校验并保存离线词典…'));
   if(previous)await this.files.write('source-dictionary-backup-'+sha256Hex(JSON.stringify([id,language])).slice(0,20)+'.json',JSON.stringify(previous,null,2));
   check();await this.catalog.save({pluginId:id,version,sourceHash:hash,language,enabled:true,updatedAt:new Date().toISOString(),strings,contexts,manual:previous?.manual,pageRules:previous?.sourceHash===hash&&previous.version===manifest.version?previous.pageRules:undefined});
   this.stopSessions();this.refresh();const total=dictionarySize(this.catalog.get(id,language));report(tr`已保存 ${total} 条；新增 ${added} 条，修正 ${replaced} 条`);return await complete({total,translated,cancelled:false});
  }catch(error){await this.finishTask(task,abort.signal.aborted?'cancelled':'failed',error);report(this.progress);throw error;
  }finally{this.busyId='';this.job=undefined;this.updateStatus();if(!this.stopped&&this.host.setting?.activeTab?.id===this.manifest.id&&this.tab.containerEl?.isConnected)this.tab.refreshSettings();}
 }
 onunload(){this.stopped=true;this.dataController?.abort();this.interfaceMenu.stop();this.job?.abort();this.serviceJobs.forEach(c=>c.abort());this.serviceJobs.clear();this.timer?.();this.docs.forEach(o=>o.disconnect());this.docs.clear();this.targetListeners.forEach(remove=>remove());this.targetListeners.clear();this.lastTarget=undefined;this.recentPages.clear();this.stopSessions();this.hooks.forEach(f=>f());}
}

class ManagerSettings extends PluginSettingTab {
 private static nextPanelId=0;
 private activePanel='plugins';
 private opened=new Map<string,boolean>();
 private query='';
 private selected?:ServiceId;
 private drafts=new Map<ServiceId,ServiceProfile>();
 private models=new Map<ServiceId,string[]>();
 private manual=new Set<ServiceId>();
 private actionRenderers:(()=>void)[]=[];
 private themeSource?:ThemeSource;
 private renderTheme?:()=>void;
 private renderPluginTasks?:()=>void;
 private renderThemeTasks?:()=>void;
 refreshTaskSettings(){this.renderPluginTasks?.();this.renderThemeTasks?.();}
 refreshThemeSettings(){if(this.themeSource!==this.manager.themeForTranslation())this.renderTheme?.();}
 private serviceDraftChanged(){return (this.selected??this.manager.preferences.serviceId)!==this.manager.preferences.serviceId;}
 private cliActive(){return this.manager.preferences.serviceId==='local-cli'&&!this.serviceDraftChanged();}
 private sourceSelected(){return this.cliActive()&&this.manager.preferences.cliMethod==='source'&&Platform.isDesktopApp&&!Platform.isMobile;}
 private translationBlocked(){return !!this.manager.busyId||this.manager.serviceBusy||this.serviceDraftChanged()||this.manager.preferences.serviceId==='local-cli'&&(!Platform.isDesktopApp||Platform.isMobile);}
 private updateActions(){this.actionRenderers.forEach(render=>render());}
 constructor(private manager:TranslationManager){super(manager.app,manager);}
 private section(el:HTMLElement,id:string,title:string,description:string){
  const details=el.createDiv({cls:'ba-settings-section'});details.dataset.section=id;
  const header=details.createDiv({cls:'ba-section-header'});const label=header.createDiv({cls:'ba-section-label'});
  label.createEl('h3',{cls:'ba-section-title',text:title});
  const caption=label.createDiv({cls:'ba-section-description',text:description});
  return {details,caption,body:details.createDiv({cls:'ba-section-body'})};
 }
 private panels(el:HTMLElement){
  const items=[['plugins',tr('插件翻译')],['service',tr('翻译服务')],['data',tr('数据管理')],['help',tr('使用说明')]] as const;
  const prefix='ba-settings-'+ManagerSettings.nextPanelId++;
  const nav=el.createDiv({cls:'ba-settings-tabs',attr:{role:'tablist','aria-label':tr('设置栏目')}});
  const content=el.createDiv({cls:'ba-settings-panels'});
  const entries=items.map(([id,label])=>{
   const tab=nav.createEl('button',{cls:'ba-settings-tab',text:label,attr:{type:'button',role:'tab',id:prefix+'-tab-'+id,'aria-controls':prefix+'-panel-'+id}});
   const panel=content.createDiv({cls:'ba-settings-panel',attr:{role:'tabpanel',id:prefix+'-panel-'+id,'aria-labelledby':tab.id,tabindex:'0'}});panel.dataset.panel=id;
   return {id,tab,panel};
  });
  const select=(id:string,focus=false)=>{
   this.activePanel=id;
   for(const entry of entries){const active=entry.id===id;entry.tab.setAttribute('aria-selected',String(active));entry.tab.tabIndex=active?0:-1;entry.panel.hidden=!active;if(active&&focus){entry.tab.focus();entry.tab.scrollIntoView?.({block:'nearest',inline:'nearest'});}}
  };
  entries.forEach((entry,index)=>{
   entry.tab.addEventListener('click',()=>select(entry.id));
   entry.tab.addEventListener('keydown',event=>{
    let next:number;
    const direction=el.ownerDocument.defaultView?.getComputedStyle(nav).direction==='rtl'?-1:1;
    if(event.key==='ArrowRight')next=(index+direction+entries.length)%entries.length;
    else if(event.key==='ArrowLeft')next=(index-direction+entries.length)%entries.length;
    else if(event.key==='Home')next=0;
    else if(event.key==='End')next=entries.length-1;
    else return;
    event.preventDefault();select(entries[next].id,true);
   });
  });
  select(this.activePanel);
  return {plugins:entries[0].panel,service:entries[1].panel,data:entries[2].panel,help:entries[3].panel};
 }
 getSettingDefinitions():SettingDefinitionItem[]{
  return [{name:tr('插件翻译管理'),aliases:[tr('翻译服务'),'API Key',tr('模型'),'DeepSeek','OpenAI','DeepL',tr('词典')],render:setting=>{setting.settingEl.empty();setting.settingEl.addClass('ba-custom-settings');setting.settingEl.parentElement?.classList.add('ba-settings-container');this.renderSettings(setting.settingEl);}}];
 }
 display(){
  this.renderSettings(this.containerEl);
 }
 refreshSettings(){
  void this.manager.flushExternalChanges();
  if(requireApiVersion('1.13.0'))this.update();
  else this.display();
 }
 private themeSettings(el:HTMLElement){
  const p=this.manager;const section=this.section(el,'theme',tr('主题设置翻译'),tr`将当前主题在 Style Settings 中的标题、说明和选项翻译为 ${languageName(p.settings.language)}。`);
  const render=()=>{
   section.body.empty();this.renderThemeTasks=undefined;const theme=p.themeForTranslation();this.themeSource=theme;section.details.hidden=!theme;
   if(!theme)return;
   const name=theme.name,id=themeId(name),pack=p.catalog.get(id,p.settings.language);
   const row=new Setting(section.body).setName(name).setDesc(p.busyId===id?p.progress:pack?tr`${pack.enabled?tr('译文已启用'):tr('已恢复原文')} · 已保存 ${Object.keys(pack.strings).length} 条`:tr('未翻译'));
   row.addButton(b=>b.setButtonText(pack?tr('补翻新增'):tr('翻译')).setDisabled(this.translationBlocked()).onClick(async()=>{
    try{const result=p.translateTheme(()=>render());render();const r=await result;new Notice(tr`${name}：已保存 ${r.total} 条，新增翻译 ${r.translated} 条`);}catch(e){new Notice(tr((e as Error).message));}finally{render();}
   }));
   if(pack)row.addButton(b=>b.setButtonText(pack.enabled?tr('恢复原文'):tr('启用译文')).setDisabled(!!p.busyId).onClick(async()=>{try{await p.setEnabled(id,!pack.enabled);render();}catch(e){new Notice(tr((e as Error).message));}}));
   this.renderThemeTasks=this.taskResult(section.body,id,name,true);
   section.body.createEl('p',{text:tr('主题更新后可补翻新增。仅翻译配置文字，不修改主题文件或选项值；浏览设置不会联网。')});
  };this.renderTheme=render;this.actionRenderers.push(render);render();
 }
 private taskResult(el:HTMLElement,id:string,name:string,theme=false){
  const p=this.manager,result=el.createEl('details',{cls:'ba-task-record'});result.dataset.targetId=id;
  const summary=result.createEl('summary'),title=summary.createEl('strong'),body=result.createDiv({attr:{'aria-live':'polite'}});let taskState='';
  const render=()=>{
   body.empty();const task=p.taskHistory.all().find(task=>task.language===p.settings.language&&(task.kind==='theme')===theme&&(task.targetId?task.targetId===id:task.target===name&&(theme||p.manifests().filter(m=>m.name===name).length===1)));
   result.hidden=!task;if(!task){taskState='';return;}result.dataset.state=task.state;
   const state=task.id+':'+task.state;if(state!==taskState){result.open=task.state==='running';taskState=state;}
   title.textContent=tr`${tr(taskStates[task.state])} · ${task.target} · ${tr(taskKinds[task.kind])}`;
   body.createEl('p',{text:new Date(task.finishedAt??task.startedAt).toLocaleString()});
   if(task.state==='running'&&p.busyId===id)body.createEl('p',{text:p.progress});
   if(task.counts){const c=task.counts;body.createEl('p',{text:task.state==='success'?tr`已完成 ${c.completed}/${c.total} 条；本次新增翻译 ${c.translated} 条`:tr`已保存进度 ${c.completed}/${c.total} 条；本次新增 ${c.translated} 条，复用已有 ${c.reused} 条，剩余 ${c.total-c.completed} 条`});}
   else if(task.processed!==undefined)body.createEl('p',{text:tr`本次新增或修正 ${task.processed} 条`});
   if(task.reason)body.createEl('p',{text:tr(task.reason)});
   if(task.counts&&task.state!=='success')body.createEl('p',{text:tr('分批进度不等于词典已启用，任务成功后才提交词典。')});
   if(task.state==='running'&&p.busyId===id)new Setting(body).addButton(b=>b.setButtonText(tr('取消')).onClick(()=>p.cancel()));
  };render();return render;
 }
 private dataSettings(el:HTMLElement){
  const p=this.manager,section=this.section(el,'data',tr('数据管理'),tr('管理词典备份、数据位置和清理；导入导出不会调用翻译服务。'));
  section.body.createEl('p',{text:tr('词典、手动修正和页面规则保存在下方 data.json 中。要跨设备共享，请在每台设备上启用同步工具的社区插件设置同步，并使用相同的库配置目录。实际密钥需在各设备单独配置。')});
  section.body.createEl('p',{text:tr('不要在多台离线设备同时修改词典。同步工具仍可能产生冲突；本插件检测到外部变更时会拒绝用旧快照覆盖，请先重新加载词典。')});
  const paths=section.body.createDiv();
  for(const [local,label]of [[false,tr('词典与设置位置')],[true,tr('任务与续翻进度位置')]] as const){
   paths.createEl('p',{text:label});paths.createEl('code',{text:p.dataPath(local)+(local?'':'/data.json')});
   const row=new Setting(paths);
   row.addButton(b=>b.setButtonText(tr('复制路径')).onClick(async()=>{try{await el.ownerDocument.defaultView!.navigator.clipboard.writeText(p.dataPath(local)+(local?'':'/data.json'));new Notice(tr('路径已复制'));}catch{new Notice(tr('无法复制路径，请手动复制'));}}));
   if(Platform.isDesktopApp&&!Platform.isMobile)row.addButton(b=>b.setButtonText(tr('打开文件夹')).onClick(async()=>{try{await p.openDataLocation(local);}catch(e){new Notice(tr((e as Error).message));}}));
  }
  section.body.createEl('p',{cls:'ba-settings-note',text:tr('任务与进度不写入共享 data.json；桌面端继续使用库外目录，移动端仍在插件目录。其他同步工具可能同步移动端文件。升级保留旧词典备份，不会自动删除。')});
  const controls=section.body.createDiv();
  const run=async(action:()=>Promise<void>)=>{try{const pending=action();this.updateActions();await pending;}catch(e){new Notice(tr((e as Error).message));}finally{this.updateActions();}};
  const render=()=>{
   controls.empty();const disabled=!!p.busyId||p.serviceBusy;
   new Setting(controls).setName(tr('词典备份')).setDesc(tr('导出全部语言及手动修正到库内 UI Translator exports 文件夹；不导出服务配置或密钥。词条本身可能含私人文本，请妥善保管。')).addButton(b=>b.setButtonText(tr('导出词典')).setDisabled(disabled).onClick(()=>run(()=>p.exportDictionaryData()))).addButton(b=>b.setButtonText(tr('导入词典')).setDisabled(disabled).onClick(()=>run(()=>p.importDictionaryData())));
   new Setting(controls).setName(tr('重新加载词典')).setDesc(tr('重新读取同步到的词典和设置，不调用翻译服务；未保存的服务草稿不会自动提交。')).addButton(b=>b.setButtonText(tr('重新加载')).setDisabled(disabled).onClick(()=>run(()=>p.reloadSharedData())));
   let kind:DataDeletion='history';let selected=p.catalog.all()[0];
   const deletion=new Setting(controls).setName(tr('删除数据')).setDesc(tr('仅影响当前库；设置、密钥、笔记及旧备份保留。删除词典会同步到其他设备，请先导出。'));
   deletion.addDropdown(d=>d.addOptions({history:tr('仅任务记录'),progress:tr('仅续翻进度'),dictionary:tr('选定词典'),dictionaries:tr('所有语言词典'),all:tr('全部翻译数据')}).setValue(kind).setDisabled(disabled).onChange(value=>{kind=value as DataDeletion;selection.hidden=kind!=='dictionary';}));
   const selection=controls.createDiv();selection.hidden=true;
   if(p.catalog.all().length)new Setting(selection).setName(tr('选择词典')).addDropdown(d=>{p.catalog.all().forEach((pack,index)=>{d.addOption(String(index),pack.pluginId+' · '+languageName(pack.language));});d.setValue('0').setDisabled(disabled).onChange(value=>{selected=p.catalog.all()[Number(value)];});});
   deletion.addButton(b=>b.setButtonText(tr('删除数据…')).setDisabled(disabled).onClick(()=>run(()=>p.deleteTranslationData(kind,selected?.pluginId,selected?.language))));
  };
  this.actionRenderers.push(render);render();
 }
 private renderSettings(el:HTMLElement){
  const p=this.manager;this.actionRenderers=[];this.renderPluginTasks=undefined;this.renderThemeTasks=undefined;el.empty();el.dataset.baIgnore='';el.addClass('ba-settings');
  const intro=el.createDiv({cls:'ba-settings-intro'});new Setting(intro).setName(tr('插件翻译管理')).setHeading();intro.createEl('p',{text:tr('离线词典，按需生成。不修改插件源码。')});
  const panels=this.panels(el);
  const status=panels.plugins.createDiv({cls:'ba-settings-status'});
  new Setting(status).setName(tr('显示已保存的译文')).setDesc(tr('影响全部插件和主题；关闭只恢复原文，不删除任何语言的词典。')).addToggle(t=>t.setValue(p.settings.uiEnabled).onChange(async value=>{try{await p.applySettings({...p.settings,uiEnabled:value});}catch(e){new Notice(tr((e as Error).message));this.refreshSettings();}}));
  const general=panels.plugins.createDiv({cls:'ba-general-settings'});
  new Setting(general).setName(tr('目标语言')).setDesc(tr('默认跟随 Obsidian；手动选择只改变翻译目标，不改变本插件的界面语言。各语言的词典与续译进度独立保存。')).addDropdown(d=>{d.addOption('auto',tr('跟随 Obsidian（自动）'));for(const [id,language] of Object.entries(targetLanguages))d.addOption(id,language.name);d.setValue(p.preferences.targetLanguage).setDisabled(!!p.busyId||p.serviceBusy).onChange(async value=>{try{await p.setTargetLanguage(value as LanguagePreference);}catch(e){new Notice(tr((e as Error).message));}this.refreshSettings();});});
  general.createEl('p',{cls:'ba-settings-note',text:tr`当前翻译目标：${languageName(p.settings.language)}`});
  this.serviceSettings(panels.service);
  this.dataSettings(panels.data);
  const plugins=this.section(panels.plugins,'plugins',tr('插件翻译'),tr('查找可翻译的插件，生成或管理当前目标语言的词典。'));
  const method=plugins.body.createDiv({cls:'ba-method-panel'});
  const renderMethod=()=>{
   method.empty();
   if(this.serviceDraftChanged()){method.createEl('p',{cls:'ba-inline-notice',text:tr('服务尚未保存，请先在“翻译服务”栏目保存配置，再开始翻译。')});return;}
   const service=tr(services[p.preferences.serviceId].name);
   const route=method.createDiv({cls:'ba-route'});route.createSpan({cls:'ba-route-label',text:tr('执行服务')});route.createSpan({cls:'ba-route-value',text:p.preferences.serviceId==='local-cli'?service+' · '+cliNames[readCliOptions(profileFor(p.preferences).cli).kind]:service});
   if(this.cliActive()&&Platform.isDesktopApp&&!Platform.isMobile){
    new Setting(method).setName(tr('翻译方式')).addDropdown(d=>d.addOptions({source:tr('源码生成词典（推荐）'),labels:tr('词条分批翻译')}).setValue(p.preferences.cliMethod).setDisabled(!!p.busyId||p.serviceBusy).onChange(async value=>{
     const pending=p.setCliMethod(value as CliTranslationMethod);this.updateActions();
     try{await pending;}catch(e){new Notice(tr((e as Error).message));}finally{this.updateActions();}
    }));
    method.createEl('p',{cls:'ba-method-description',text:this.sourceSelected()?tr('本地规则初筛，CLI 审查结果并结合完整源码查漏、修正。先预览 Prompt，确认后生成离线词典，原 JS 不变。'):tr('只发送提取的界面词条，逐批保存，可中断续译。')});
    method.createEl('p',{cls:'ba-settings-note',text:tr('补翻会按位置审查已有译文并补录、修正或跳过，不发送源码。请在目标插件的设置页、面板、弹窗或菜单中右键选择“补翻此界面”，也可点击目标界面后运行“补翻当前界面”命令或快捷键。修正译文无需调用模型。')});
   }else{
    method.createEl('p',{cls:'ba-method-description',text:tr('词条分批翻译 · 只发送界面词条，逐批保存进度。')});
    if(p.preferences.serviceId==='local-cli')method.createEl('p',{text:tr('本地 CLI 仅支持桌面版')});
   }
  };
  this.actionRenderers.push(renderMethod);renderMethod();
  const taskWarning=plugins.body.createEl('p',{cls:'ba-inline-notice',text:tr('任务记录暂时无法读写；本次结果仅在内存中保留，已有记录文件不会被覆盖。')});taskWarning.hidden=!p.taskHistory.warning;
  const search=new Setting(plugins.body).setName(tr('查找插件'));const summary=plugins.body.createEl('p',{cls:'ba-list-summary'});summary.setAttribute('aria-live','polite');const list=plugins.body.createDiv({cls:'ba-plugin-list'});
  const render=()=>{
   // Browsing uses manifests and saved dictionaries only; source extraction belongs to explicit translation actions.
   list.empty();const taskRenderers:(()=>void)[]=[];this.renderPluginTasks=()=>{taskWarning.hidden=!p.taskHistory.warning;taskRenderers.forEach(render=>render());};const manifests=p.manifests(),query=this.query.trim().toLowerCase();const matching=manifests.filter(m=>(m.name+' '+m.id).toLowerCase().includes(query));
   summary.textContent=tr`显示 ${matching.length} / ${manifests.length} 个已安装插件；仅在主动翻译时处理所选插件，不自动识别或隐藏界面语言。`;
   if(!matching.length)list.createEl('p',{cls:'ba-empty',text:query?tr('没有匹配的插件，试试其他名称。'):tr('没有其他已安装插件。')});
   for(const manifest of matching){
    const pack=p.catalog.get(manifest.id,p.settings.language);const count=dictionarySize(pack);
    const desc=p.busyId===manifest.id?p.progress:!pack?tr('未翻译'):tr`${pack.enabled?tr('译文已启用'):tr('已恢复原文')} · 已保存 ${count} 条${pack.version!==manifest.version?tr(' · 插件版本变化，可补翻'):''}`;
    const row=new Setting(list).setName(manifest.name).setDesc(desc);
    row.settingEl.addClass('ba-plugin-row');row.settingEl.dataset.pluginId=manifest.id;
    const source=this.sourceSelected();
    row.controlEl.addClass('ba-plugin-actions');
    if(source)row.controlEl.addClass('ba-plugin-actions-source');
    const addCorrection=()=>{if(pack||p.recentPage(manifest.id)?.entries.length)row.addButton(b=>b.setButtonText(tr('修正译文')).setDisabled(!!p.busyId||p.serviceBusy).onClick(async()=>{try{await p.editPluginDictionary(manifest.id);}catch(e){new Notice(tr((e as Error).message));}finally{render();}}));};
    if(source)addCorrection();
    row.addButton(b=>b.setButtonText(source?tr('生成翻译'):pack?tr('补翻新增'):tr('翻译')).setTooltip(source?tr('先预览、可编辑提示词，确认后生成翻译。'):'').setCta().setDisabled(this.translationBlocked()).onClick(async()=>{
     if(this.translationBlocked())return;
     const result=source?p.translatePluginWithCli(manifest.id,()=>render()):p.translatePlugin(manifest.id,()=>render());render();
     try{const r=await result;if(!('cancelled' in r&&r.cancelled))new Notice(source?tr`${manifest.name}：已保存 ${r.total} 条，新增或修正 ${r.translated} 条`:tr`${manifest.name}：已保存 ${r.total} 条，新增翻译 ${r.translated} 条`);}catch(e){new Notice(tr((e as Error).message));}finally{render();}
    }));
    if(!source)addCorrection();
    if(pack)row.addButton(b=>b.setButtonText(pack.enabled?tr('恢复原文'):tr('启用译文')).setDisabled(!!p.busyId).onClick(async()=>{try{await p.setEnabled(manifest.id,!pack.enabled);render();}catch(e){new Notice(tr((e as Error).message));}}));
    taskRenderers.push(this.taskResult(list,manifest.id,manifest.name));
   }
  };
  this.actionRenderers.push(render);
  search.settingEl.addClass('ba-plugin-search');
  search.addText(t=>t.setPlaceholder(tr('插件名称或 ID')).setValue(this.query).onChange(v=>{this.query=v;render();}));render();
  this.themeSettings(panels.plugins);
  const help=this.section(panels.help,'help',tr('使用说明'),tr('了解翻译范围、词典保存与原文保护。'));
  help.body.createEl('p',{text:tr('点击“翻译”后才会请求翻译服务。译文保存在本机，之后打开界面直接应用。插件名字、笔记和插件文件保持原样。')});
  help.body.createEl('p',{text:tr('词条翻译仅扫描明确用于显示的静态词条，并补充设置页中观察到的文案；CLI 生成词典则发送完整 JS 源码供模型结合上下文筛选。两种方案都可能漏掉动态文本或图片内文字。菜单匹配存在歧义时保留原文。')});
 }
 private serviceSettings(el:HTMLElement){
  const p=this.manager;let selected=this.selected??p.preferences.serviceId;
  const {drafts,models,manual}=this;
  const {details:serviceSection,caption:summary,body}=this.section(el,'service',tr('翻译服务'),tr`当前服务：${tr(services[p.preferences.serviceId].name)}`);
  const guide=body.createEl('details',{cls:'ba-keychain-guide',attr:{'aria-label':tr('首次配置密钥')}});
  guide.createEl('summary',{text:tr('首次配置密钥')});
  const steps=guide.createEl('ol');
  for(const [title,description] of [
   [tr('添加密钥'),tr('点击 API Key 旁的“链接…”（已关联时为“更改”），再选“添加密钥…”。')],
   [tr('填写并选择'),tr('ID 是密钥名称，例如 deepseek；密钥值粘贴服务商提供的 API Key。保存后选中它，再保存。')],
   [tr('验证连接'),tr('回到这里，点击“保存并测试”，看到“测试成功”即可开始翻译。')]
  ]){const item=steps.createEl('li');item.createEl('strong',{text:title});item.createSpan({text:description});}
  guide.createEl('p',{cls:'ba-keychain-guide-footnote',text:tr('已有密钥？直接从钥匙串中选择即可。解除关联不会删除共享密钥，可在 Obsidian「设置 → 钥匙串」中管理。')});
  const form=body.createDiv({cls:'ba-service-form'});const feedback=body.createEl('p',{cls:'ba-service-feedback'});feedback.setAttribute('aria-live','polite');
  const pending=body.createEl('p',{cls:'ba-inline-notice'});
  const render=()=>{
   form.empty();const id=selected;guide.hidden=id==='local-cli';pending.textContent=this.serviceDraftChanged()?tr('服务尚未保存，请先在“翻译服务”栏目保存配置，再开始翻译。'):'';pending.hidden=!this.serviceDraftChanged();let draft=drafts.get(id);if(!draft){draft=profileFor(p.preferences,id);drafts.set(id,draft);}const profile=draft;
   new Setting(form).setName(tr('翻译服务')).addDropdown(d=>{d.addOptions(Object.fromEntries(Object.entries(services).map(([key,s])=>[key,tr(s.name)]))).setValue(id).setDisabled(p.serviceBusy||!!p.busyId).onChange(value=>{selected=value as ServiceId;this.selected=selected;feedback.textContent='';render();this.updateActions();});});
   if(id==='local-cli'){
    const cli=profile.cli??=readCliOptions(undefined),disabled=p.serviceBusy||!!p.busyId||!Platform.isDesktopApp||Platform.isMobile;
    if(!Platform.isDesktopApp||Platform.isMobile)form.createEl('p',{cls:'ba-settings-note',text:tr('本地 CLI 仅支持桌面版')});
    new Setting(form).setName(tr('CLI 类型')).setDesc(tr('复用终端中已登录的助手，无需在此填写 API Key。')).addDropdown(d=>d.addOptions(cliNames).setValue(cli.kind).setDisabled(disabled).onChange(value=>{cli.kind=value as CliKind;cli.executable='';profile.model='';manual.delete(id);feedback.textContent='';render();}));
    const modelRow=new Setting(form).setName(tr('模型'));
    if(cli.kind==='ollama')modelRow.setDesc(tr('填写已经安装的模型名称；本插件不会自动下载模型。')).addText(t=>t.setValue(profile.model).setPlaceholder(tr('已安装的模型名称')).setDisabled(disabled).onChange(value=>profile.model=value.trim()));
    else{
     const custom=manual.has(id)||!!profile.model;
     modelRow.setDesc(custom?tr('使用你指定的模型；名称须由当前 CLI 支持。'):tr('跟随 CLI 自身的模型与服务商配置，不在这里固定模型版本或价格。')).addDropdown(d=>d.addOptions({default:tr('默认模型（推荐）'),custom:tr('自定义模型…')}).setValue(custom?'custom':'default').setDisabled(disabled).onChange(value=>{
      if(value==='default'){manual.delete(id);profile.model='';}else manual.add(id);render();
     }));
     if(custom)new Setting(form).setName(tr('模型名称')).setDesc(cli.kind==='opencode'?tr('OpenCode 使用 provider/model 格式；留空跟随其默认配置。'):'').addText(t=>t.setValue(profile.model).setPlaceholder(tr('填写 CLI 支持的模型 ID')).setDisabled(disabled).onChange(value=>profile.model=value.trim()));
    }
    const policy=new Setting(form).setName(tr('后台执行权限')).setDesc(tr('不弹出权限询问。仅处理输入文本；工具与 MCP 已关闭，需要审批的操作会被拒绝。'));
    policy.controlEl.createSpan({cls:'ba-cli-policy',text:tr('无工具 · 不询问')});
    const advanced=form.createEl('details',{cls:'ba-cli-advanced'});advanced.open=this.opened.get('cli-advanced')??true;advanced.addEventListener('toggle',()=>this.opened.set('cli-advanced',advanced.open));advanced.createEl('summary',{text:tr('高级设置')});
    new Setting(advanced).setName(tr('程序路径')).setDesc(tr('留空自动检测。填写可执行文件的绝对路径，不要填写整条命令。')).addText(t=>t.setValue(cli.executable).setPlaceholder(tr('自动检测')).setDisabled(disabled).onChange(value=>cli.executable=value.trim())).addButton(b=>b.setButtonText(tr('检测 CLI')).setDisabled(disabled).onClick(async()=>{
     p.serviceBusy=true;feedback.textContent=tr('正在检测 CLI（不翻译）…');render();this.updateActions();
     try{const found=await p.checkCli({...cli});cli.executable=found.executable;feedback.textContent=tr`已检测：${found.version}；${found.executable}`;}catch(e){feedback.textContent=tr((e as Error).message);}finally{p.serviceBusy=false;render();this.updateActions();}
    }));
    new Setting(advanced).setName(tr('超时秒数')).setDesc(tr('15 至 600 秒；CLI 翻译逐批串行运行，取消时会停止子进程。')).addText(t=>t.setValue(String(cli.timeoutSeconds)).setDisabled(disabled).onChange(value=>cli.timeoutSeconds=Number(value)));
    const save=async(test:boolean)=>{
     p.serviceBusy=true;feedback.textContent=tr('正在保存…');render();this.updateActions();let saved=false;
     try{await p.saveService(id,{...profile,cli:{...cli}});saved=true;summary.textContent=tr`当前服务：${tr(services[id].name)}`;
      if(!test){feedback.textContent=tr('配置已保存，未发起翻译');return;}
      feedback.textContent=tr('配置已保存，正在测试真实翻译…');const result=await p.testService(id,{...profile,cli:{...cli}});feedback.textContent=tr`已保存，测试成功：${result}`;
     }catch(e){feedback.textContent=`${saved?tr('配置已保存，但测试失败'):tr('保存失败')}：${tr((e as Error).message)}`;}finally{p.serviceBusy=false;render();this.updateActions();}
    };
    new Setting(form).setName(tr('配置')).setDesc(tr('仅保存不发起请求；保存并测试会发送真实翻译，可能计费。')).addButton(b=>b.setButtonText(tr('仅保存')).setDisabled(disabled).onClick(()=>save(false))).addButton(b=>b.setButtonText(tr('保存并测试')).setCta().setDisabled(disabled).onClick(()=>save(true)));
    const help=form.createEl('details',{cls:'ba-cli-guide'});help.createEl('summary',{text:tr('连接与隐私说明')});
    help.createEl('p',{text:tr('复用本机 CLI 的登录和模型配置，无需 API Key。Claude Code／Codex／OpenCode 仍可能连接云端并计费。')});
    help.createEl('p',{text:tr('请先在终端完成 CLI 登录。检测只运行版本命令，不验证登录或余额；“保存并测试”会发送一句真实翻译并可能计费。')});
    help.createEl('p',{text:tr('词条模式仅发送词条；源码模式经 Prompt 确认后发送完整 JS。按插件复用临时目录，禁用工具和 MCP；这不是系统级沙箱。')});
    if(p.serviceBusy)new Setting(form).setName(tr('CLI 任务进行中')).addButton(b=>b.setButtonText(tr('取消')).onClick(()=>p.cancelService()));
    return;
   }
   new Setting(form).setName(id==='deeplx'?tr('访问密钥（可选）'):'API Key').addComponent(el=>new SecretComponent(p.app,el).setValue(profile.secretName||'').onChange(value=>{if(!p.serviceBusy){profile.secretName=value||'';profile.apiKey='';}}));
   if(id==='deepl')new Setting(form).setName(tr('账户类型')).addDropdown(d=>d.addOptions({free:'DeepL API Free',pro:'DeepL API Pro'}).setValue(profile.plan).setDisabled(p.serviceBusy).onChange(v=>profile.plan=v as 'free'|'pro'));
   if(id==='custom'||id==='deeplx')new Setting(form).setName(tr('服务地址')).setDesc(id==='deeplx'?tr('你的 DeepLX 实例地址'):tr('兼容 OpenAI 的服务地址，可填写完整接口地址')).addText(t=>t.setValue(profile.baseUrl).setDisabled(p.serviceBusy).onChange(v=>profile.baseUrl=v.trim()));
   if(services[id].kind==='ai'){
    const choices=models.get(id)||[];const row=new Setting(form).setName(tr('模型'));
    if(choices.length&&!manual.has(id))row.addDropdown(d=>{const all=Array.from(new Set([profile.model,...choices].filter(Boolean)));if(!profile.model)d.addOption('',tr('请选择模型'));all.forEach(model=>{d.addOption(model,model);});d.addOption('__manual__',tr('手动填写…')).setValue(profile.model).setDisabled(p.serviceBusy).onChange(value=>{if(value==='__manual__'){manual.add(id);render();}else profile.model=value;});});
    else row.addText(t=>t.setValue(profile.model).setPlaceholder(tr('模型名称')).setDisabled(p.serviceBusy).onChange(v=>profile.model=v.trim()));
    row.addButton(b=>b.setButtonText(tr('获取模型')).setDisabled(p.serviceBusy||!!p.busyId).onClick(async()=>{
     p.serviceBusy=true;feedback.textContent=tr('正在获取模型…');render();this.updateActions();
     try{const found=await p.fetchModels(id,{...profile});models.set(id,found);manual.delete(id);feedback.textContent=found.length?tr`已获取 ${found.length} 个模型`:tr('服务没有返回模型，可手动填写');}catch(e){feedback.textContent=tr((e as Error).message);}finally{p.serviceBusy=false;render();this.updateActions();}
    }));
    if(id!=='custom')new Setting(form).setName(tr('服务地址')).setDesc(tr('已预填官方地址，通常无需修改')).addText(t=>t.setValue(profile.baseUrl).setDisabled(p.serviceBusy).onChange(v=>profile.baseUrl=v.trim()));
   }
   new Setting(form).setName(tr('请求超时（秒）')).setDesc(tr('15 至 600 秒，默认 30 秒；适用于翻译请求和获取模型列表。超时后停止等待，但服务端可能仍在处理请求。')).addText(t=>{t.inputEl.type='number';t.inputEl.min=String(MIN_REQUEST_TIMEOUT_SECONDS);t.inputEl.max=String(MAX_REQUEST_TIMEOUT_SECONDS);t.inputEl.step='1';t.setValue(String(profile.timeoutSeconds??DEFAULT_REQUEST_TIMEOUT_SECONDS)).setDisabled(p.serviceBusy||!!p.busyId).onChange(value=>profile.timeoutSeconds=Number(value));});
   const saveApi=async(test:boolean)=>{
    p.serviceBusy=true;feedback.textContent=tr('正在保存…');render();this.updateActions();let saved=false;
    try{
     await p.saveService(id,{...profile});saved=true;summary.textContent=tr`当前服务：${tr(services[id].name)}`;
     if(!test){feedback.textContent=tr('配置已保存，未发起翻译');return;}
     if(!profile.secretName&&!profile.apiKey&&id!=='custom'&&id!=='deeplx'){feedback.textContent=tr('已解除该服务的密钥关联，已保存的译文仍可使用');return;}
     feedback.textContent=tr('配置已保存，正在测试真实翻译…');const result=await p.testService(id,{...profile});feedback.textContent=tr`已保存，测试成功：${result}`;
    }catch(e){feedback.textContent=`${saved?tr('配置已保存，但测试失败'):tr('保存失败')}：${tr((e as Error).message)}`;}finally{p.serviceBusy=false;render();this.updateActions();}
   };
   new Setting(form).setName(tr('配置')).addButton(b=>b.setButtonText(tr('仅保存')).setDisabled(p.serviceBusy||!!p.busyId).onClick(()=>saveApi(false))).addButton(b=>b.setButtonText(tr('保存并测试')).setCta().setDisabled(p.serviceBusy||!!p.busyId).onClick(()=>saveApi(true)));
  };this.actionRenderers.push(()=>{serviceSection.dataset.pending=String(this.serviceDraftChanged());});render();
 }
}
