import type {TranslationFiles} from './storage';
import {validateTranslation} from './core';
import {isRecord} from './validation';
import {renderNumeric} from './numeric-template';
import type {UiAttribute} from './ui-context';
export interface DictionaryEntries {strings:Record<string,string>;contexts?:Record<string,Record<string,string>>}
export interface ScopedUiRule {pageKey:string;surface?:string;selector:string;source:string;translation:string;role:string;attribute:UiAttribute;decision:'translate'|'skip'}
function pageRules(value:unknown):ScopedUiRule[]|undefined{
 if(value===undefined)return;
 if(!Array.isArray(value)||value.length>10000)throw new Error('页面规则格式损坏');
 const seen=new Set<string>();
 return (value as unknown[]).map(item=>{
  if(!isRecord(item)||typeof item.pageKey!=='string'||!/^[a-f0-9]{64}$/.test(item.pageKey)||typeof item.selector!=='string'||!item.selector||item.selector.length>300||typeof item.source!=='string'||typeof item.role!=='string'||!['action','option','description','heading','tab','label','placeholder','tooltip'].includes(item.role)||!['text','title','aria-label','placeholder'].includes(String(item.attribute))||!['translate','skip'].includes(String(item.decision)))throw new Error('页面规则格式损坏');
  if(item.surface!==undefined&&(typeof item.surface!=='string'||! /^(?:settings|menu|dialog|view:[\w.-]{1,100})$/.test(item.surface)))throw new Error('页面规则范围损坏');
  const key=JSON.stringify([item.surface??'settings',item.pageKey,item.selector,item.attribute]);if(seen.has(key))throw new Error('页面规则重复');seen.add(key);
  const translation=validateTranslation(item.source,item.translation);
  if(item.decision==='skip'&&translation!==item.source)throw new Error('页面跳过规则格式损坏');
  return {pageKey:item.pageKey,...(item.surface===undefined?{}:{surface:item.surface}),selector:item.selector,source:item.source,role:item.role,attribute:item.attribute as UiAttribute,decision:item.decision as 'translate'|'skip',translation};
 });
}
export interface Pack extends DictionaryEntries {pluginId:string;version:string;sourceHash:string;language:string;enabled:boolean;updatedAt:string;manual?:DictionaryEntries;pageRules?:ScopedUiRule[]}
function manualEntries(value:unknown):DictionaryEntries|undefined{
 if(value===undefined)return;
 if(!isRecord(value)||!isRecord(value.strings))throw new Error('手动修正词典格式损坏');
 return {strings:Object.fromEntries(Object.entries(value.strings).map(([source,target])=>[source,validateTranslation(source,target)])),contexts:contexts(value.contexts)};
}
/** Manual corrections stay separate from generated text, and always win for their scope. */
export function effectiveEntries(pack:Pack|undefined):DictionaryEntries{
 const roles=new Set([...Object.keys(pack?.contexts||{}),...Object.keys(pack?.manual?.contexts||{})]);
 return {strings:{...pack?.strings,...pack?.manual?.strings},contexts:Object.fromEntries([...roles].map(role=>[role,{...pack?.contexts?.[role],...pack?.manual?.strings,...pack?.manual?.contexts?.[role]}]))};
}
/** Count source + UI role; a generic fallback for an existing role is not another entry. */
export function dictionarySize(pack:Pack|undefined):number{
 const roles=new Map<string,Set<string>>();
 const add=(source:string,role:string)=>{const set=roles.get(source)||new Set<string>();set.add(role);roles.set(source,set);};
 for(const entries of [pack?.contexts,pack?.manual?.contexts])for(const [role,values]of Object.entries(entries||{}))for(const source of Object.keys(values))add(source,role);
 for(const rule of pack?.pageRules||[])if(rule.decision==='translate')add(rule.source,rule.role);
 for(const source of [...Object.keys(pack?.strings||{}),...Object.keys(pack?.manual?.strings||{})])if(!roles.has(source))add(source,'');
 return [...roles.values()].reduce((sum,set)=>sum+set.size,0);
}
function contexts(value:unknown):Pack['contexts']{
 if(value===undefined)return;
 if(!isRecord(value))throw new Error('上下文词典格式损坏');
 return Object.fromEntries(Object.entries(value).map(([role,entries])=>{
  if(!['action','option','description','heading','tab','label','placeholder','tooltip'].includes(role)||!isRecord(entries))throw new Error('上下文词典格式损坏');
  return [role,Object.fromEntries(Object.entries(entries).map(([source,target])=>[source,validateTranslation(source,target)]))];
 }));
}
/** Validate and project known fields only; shared by disk loading and portable backups. */
export function parsePacks(data:unknown):Pack[]{
 if(!Array.isArray(data))throw new Error('翻译词典格式损坏，原文件保留');
 const seen=new Set<string>();
 return (data as unknown[]).map(item=>{
  if(!isRecord(item)||typeof item.pluginId!=='string'||!item.pluginId||typeof item.language!=='string'||!item.language||typeof item.version!=='string'||typeof item.sourceHash!=='string'||typeof item.updatedAt!=='string'||!isRecord(item.strings))throw new Error('翻译词典格式损坏，原文件保留');
  const key=JSON.stringify([item.pluginId,item.language]);if(seen.has(key))throw new Error('导入文件包含重复词典');seen.add(key);
  const strings=Object.fromEntries(Object.entries(item.strings).map(([source,value])=>[source,validateTranslation(source,value)]));
  return {pluginId:item.pluginId,language:item.language,version:item.version,sourceHash:item.sourceHash,updatedAt:item.updatedAt,enabled:item.enabled===true,strings,contexts:contexts(item.contexts),manual:manualEntries(item.manual),pageRules:pageRules(item.pageRules)};
 });
}
function variants(pack:Pack,text:string,role?:string):string[]{
 const correction=role?pack.manual?.contexts?.[role]:undefined;if(correction&&Object.hasOwn(correction,text))return [correction[text]];
 if(pack.manual&&Object.hasOwn(pack.manual.strings,text))return [pack.manual.strings[text]];
 const exact=role?pack.contexts?.[role]:undefined;if(exact&&Object.hasOwn(exact,text))return [exact[text]];
 // A role-specific correction must not leak into a different or unknown role.
 const values=Object.values(pack.contexts||{}).filter(entries=>Object.hasOwn(entries,text)).map(entries=>entries[text]);
 return values.length?values:Object.hasOwn(pack.strings,text)?[pack.strings[text]]:[];
}
const agree=(values:string[])=>values.length&&values.every(value=>value===values[0])?values[0]:undefined;
export class Catalog {
  private packs = new Map<string,Pack>();
  private templateSources=new WeakMap<Pack,string[]>();
  private pending=Promise.resolve();
  constructor(private files:TranslationFiles){}
  private key(id:string,language:string){return JSON.stringify([id,language]);}
  get(id:string,language:string){return this.packs.get(this.key(id,language));}
  all(){return [...this.packs.values()];}
  private enqueue(action:()=>Promise<void>){const operation=this.pending.catch(()=>{}).then(action);this.pending=operation;return operation;}
  load(){return this.enqueue(async()=>{
    const raw=await this.files.read('translations.json');
    const packs=raw===undefined?[]:parsePacks(JSON.parse(raw));
    this.packs=new Map(packs.map(pack=>[this.key(pack.pluginId,pack.language),pack]));
  });}
  private mutate(change:(next:Map<string,Pack>)=>void){return this.enqueue(async()=>{
    const raw=await this.files.read('translations.json');
    const latest=raw===undefined?[]:parsePacks(JSON.parse(raw));
    // Do not silently replace externally changed dictionaries with a stale in-memory snapshot.
    if(JSON.stringify(latest)!==JSON.stringify(this.all()))throw new Error('词典已被外部修改，请重新加载词典后重试');
    const next=new Map(this.packs);change(next);
    await this.files.write('translations.json',JSON.stringify([...next.values()],null,2));
    this.packs=next;
  });}
  save(pack:Pack){
    const snapshot=parsePacks([pack])[0];
    return this.mutate(next=>{next.set(this.key(snapshot.pluginId,snapshot.language),snapshot);});
  }
  /** Preserve existing packs (including manual corrections) on every import conflict. */
  importMissing(packs:Pack[]){
    const snapshots=parsePacks(packs);
    return this.mutate(next=>{for(const pack of snapshots){const key=this.key(pack.pluginId,pack.language);if(!next.has(key))next.set(key,pack);}});
  }
  remove(id?:string,language?:string){return this.mutate(next=>{
    for(const [key,pack]of next)if(id===undefined||pack.pluginId===id&&pack.language===language)next.delete(key);
  });}
  lookup(text:string,language:string,pluginId:string|undefined,names:Set<string>,installed:Set<string>,role?:string):string|undefined{
    if(names.has(text))return;
    if(pluginId){
      const p=this.get(pluginId,language);if(!p?.enabled||!installed.has(pluginId))return;
      const exact=variants(p,text,role);if(exact.length)return agree(exact);
      let sources=this.templateSources.get(p);
      if(!sources){sources=[...new Set([...Object.keys(p.strings),...Object.keys(p.manual?.strings||{}),...Object.values(p.manual?.contexts||{}).flatMap(entries=>Object.keys(entries)),...Object.values(p.contexts||{}).flatMap(entries=>Object.keys(entries))])].filter(source=>source.includes('⟦BA0⟧'));this.templateSources.set(p,sources);}
      const matches=sources.flatMap(source=>variants(p,source,role).flatMap(target=>{const value=renderNumeric(source,target,text);return value===undefined?[]:[value];}));
      return agree(matches);
    }
    const matches=this.all().filter(p=>p.enabled&&p.language===language&&installed.has(p.pluginId)).flatMap(p=>variants(p,text,role));
    // Unattributed menus use only unambiguous saved matches, never a network request.
    return agree(matches);
  }
}
