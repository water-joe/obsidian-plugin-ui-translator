import {parsePacks,dictionarySize,type Pack} from './catalog';
import {isRecord} from './validation';
import {migratingTranslationFiles,type TranslationFiles} from './storage';

export const MAX_IMPORT_BYTES=20*1024*1024;
const format='ui-translator-dictionaries';
export function exportDictionaries(packs:Pack[]):string{
 // Project known dictionary fields, never preferences, credentials, tasks or machine paths.
 return JSON.stringify({format,version:1,packs:parsePacks(packs)},null,2);
}
export function parseDictionaryImport(raw:string):Pack[]{
 if(new TextEncoder().encode(raw).length>MAX_IMPORT_BYTES)throw new Error('导入文件超过 20 MB');
 let data:unknown;try{data=JSON.parse(raw);}catch{throw new Error('导入文件不是有效的 JSON');}
 if(!isRecord(data)||data.format!==format||data.version!==1)throw new Error('不支持的词典备份格式');
 return parsePacks(data.packs);
}
export function importSummary(incoming:Pack[],existing:Pack[]){
 const keys=new Set(existing.map(pack=>JSON.stringify([pack.pluginId,pack.language])));
 return {plugins:new Set(incoming.map(pack=>pack.pluginId)).size,languages:new Set(incoming.map(pack=>pack.language)).size,entries:incoming.reduce((count,pack)=>count+dictionarySize(pack),0),added:incoming.filter(pack=>!keys.has(JSON.stringify([pack.pluginId,pack.language]))).length,skipped:incoming.filter(pack=>keys.has(JSON.stringify([pack.pluginId,pack.language]))).length};
}
/** Progress reset survives restart and bypasses old-ID fallback, without deleting old files. */
export function managedLocalFiles(current:TranslationFiles,previous:TranslationFiles[]){
 const migrating=migratingTranslationFiles(current,previous),marker='progress-reset.json';
 const files:TranslationFiles={
  read:async name=>/^progress-[a-f0-9]{64}\.json$/.test(name)&&await current.read(marker)!==undefined?current.read(name):migrating.read(name),
  write:(name,value)=>migrating.write(name,value),
 };
 return {files,async clearProgress(){
  if(!current.list||!current.remove)throw new Error('此设备不支持清理进度文件');
  await current.write(marker,'{"cleared":true}');
  for(const name of await current.list())if(/^progress-[a-f0-9]{64}\.json$/.test(name))await current.remove(name);
 }};
}
