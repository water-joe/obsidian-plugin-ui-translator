import type {DataHost} from './preferences';
import type {TranslationFiles} from './storage';
import {parsePacks} from './catalog';
import {isRecord} from './validation';

const field='translationData';
/** One queue for preferences and dictionaries: neither save may erase the other. */
export class VaultDataStore implements DataHost {
 private pending=Promise.resolve();
 constructor(private host:DataHost){}
 loadData(){return this.host.loadData();}
 private update(change:(data:Record<string,unknown>)=>Record<string,unknown>){
  const operation=this.pending.catch(()=>{}).then(async()=>{
   const raw=await this.host.loadData();
   if(raw!==null&&raw!==undefined&&!isRecord(raw))throw new Error('插件配置格式不受支持，原文件保留');
   await this.host.saveData(change(raw??{}));
  });this.pending=operation;return operation;
 }
 saveData(value:unknown){
  if(!isRecord(value))return Promise.reject(new Error('插件配置格式不受支持，原文件保留'));
  return this.update(data=>({...value,...(Object.hasOwn(data,field)?{[field]:data[field]}:{})}));
 }
 /** A persisted empty array is also the migration tombstone; never resurrect old packs. */
 dictionaries():TranslationFiles{
  let seen:string|undefined;
  const readPacks=(data:Record<string,unknown>)=>{
   const saved=data[field];
   if(!isRecord(saved)||saved.version!==1)throw new Error('翻译词典格式损坏，原文件保留');
   return parsePacks(saved.packs);
  };
  return {
   read:async name=>{
    if(name!=='translations.json')throw new Error('不支持的数据文件');
    await this.pending.catch(()=>{});
    const data=await this.host.loadData();
    if(!isRecord(data))throw new Error('插件配置格式不受支持，原文件保留');
    seen=JSON.stringify(readPacks(data));return seen;
   },
   write:async(name,raw)=>{
    if(name!=='translations.json')throw new Error('不支持的数据文件');
    const packs=parsePacks(JSON.parse(raw));
    await this.update(data=>{
     if(seen===undefined||JSON.stringify(readPacks(data))!==seen)throw new Error('词典已被外部修改，请重新加载词典后重试');
     return {...data,[field]:{version:1,packs}};
    });seen=JSON.stringify(packs);
   },
  };
 }
 async migrateDictionaries(previous:TranslationFiles[]){
  // Serialize migration with settings saves and validate before committing any old content.
  const operation=this.pending.catch(()=>{}).then(async()=>{
   const raw=await this.host.loadData();
   if(!isRecord(raw))throw new Error('插件配置格式不受支持，原文件保留');
   if(Object.hasOwn(raw,field))return;
   let packs:ReturnType<typeof parsePacks>=[];
   for(const files of previous){const old=await files.read('translations.json');if(old!==undefined){packs=parsePacks(JSON.parse(old));break;}}
   const latest=await this.host.loadData();
   if(!isRecord(latest))throw new Error('插件配置格式不受支持，原文件保留');
   if(Object.hasOwn(latest,field))return;
   await this.host.saveData({...latest,[field]:{version:1,packs}});
  });this.pending=operation;await operation;
 }
}
