import {test,expect,vi} from 'vitest';
import {Catalog,parsePacks,type Pack} from '../src/catalog';
import {VaultDataStore} from '../src/vault-data';
import {exportDictionaries,parseDictionaryImport,importSummary,managedLocalFiles} from '../src/data-management';
import type {TranslationFiles} from '../src/storage';
import {TaskHistory} from '../src/task-history';

const pack=(id='fixture',language='ja'):Pack=>({pluginId:id,language,version:'1',sourceHash:'hash',enabled:true,updatedAt:'now',strings:{Open:'開く'},manual:{strings:{Open:'手動修正'}},pageRules:[{pageKey:'a'.repeat(64),selector:'#open',source:'Open',translation:'開く',role:'action',attribute:'text',decision:'translate'}]});
function memory(data=new Map<string,string>()):TranslationFiles{return {read:async name=>data.get(name),write:async(name,value)=>{data.set(name,value);},list:async()=>[...data.keys()],remove:async name=>{data.delete(name);}};}
function host(){let data:unknown={schemaVersion:1,profiles:{},serviceId:'custom'};return {loadData:vi.fn(async()=>structuredClone(data)),saveData:vi.fn(async(value:unknown)=>{data=structuredClone(value);}),get data(){return data as Record<string,any>;},set data(value:Record<string,any>){data=structuredClone(value);}};}

test('vault dictionary migration validates, preserves source and preferences, and never reimports an explicit empty dictionary',async()=>{
 const h=host(),store=new VaultDataStore(h),old=new Map([['translations.json',JSON.stringify([pack()])]]),before=[...old];
 await store.migrateDictionaries([memory(old)]);expect(h.data.translationData.packs).toEqual(parsePacks([pack()]));expect([...old]).toEqual(before);
 const files=store.dictionaries(),catalog=new Catalog(files);await catalog.load();await catalog.remove();
 await store.migrateDictionaries([memory(old)]);expect(h.data.translationData.packs).toEqual([]);expect(h.data.serviceId).toBe('custom');expect([...old]).toEqual(before);
 const fresh=new Catalog(new VaultDataStore(h).dictionaries());await fresh.load();expect(fresh.all()).toEqual([]);
});
test.each(['broken JSON','{"not":"a dictionary"}','[{"pluginId":"broken"}]'])('invalid legacy dictionaries are not copied or marked migrated: %s',async raw=>{
 const h=host(),before=structuredClone(h.data),store=new VaultDataStore(h);
 await expect(store.migrateDictionaries([memory(new Map([['translations.json',raw]]))])).rejects.toThrow();expect(h.data).toEqual(before);
});
test('a failed migration leaves legacy data and current settings unchanged and can be retried',async()=>{
 const h=host(),store=new VaultDataStore(h),old=memory(new Map([['translations.json',JSON.stringify([pack()])]]));
 h.saveData.mockRejectedValueOnce(new Error('disk full'));await expect(store.migrateDictionaries([old])).rejects.toThrow('disk full');expect(h.data).not.toHaveProperty('translationData');
 await store.migrateDictionaries([old]);expect(h.data.translationData.packs).toHaveLength(1);
});
test('remote shared dictionaries arriving during a slow migration win over the legacy copy',async()=>{
 const h=host(),store=new VaultDataStore(h);let finish!:(value:string)=>void,started!:()=>void;const ready=new Promise<void>(resolve=>{started=resolve;});
 const previous:TranslationFiles={read:async()=>{started();return new Promise<string>(resolve=>{finish=resolve;});},write:async()=>{throw new Error('read only');}};
 const pending=store.migrateDictionaries([previous]);await ready;h.data={...h.data,serviceId:'remote-service',translationData:{version:1,packs:parsePacks([pack('remote')])}};finish(JSON.stringify([pack('legacy')]));await pending;
 expect(h.data.serviceId).toBe('remote-service');expect(h.data.translationData.packs[0].pluginId).toBe('remote');
});

test('settings and dictionary writes are serialized without dropping either field, reads do not write',async()=>{
 const h=host(),store=new VaultDataStore(h);await store.migrateDictionaries([]);const catalog=new Catalog(store.dictionaries());await catalog.load();h.saveData.mockClear();
 await Promise.all([store.saveData({schemaVersion:1,serviceId:'deepseek',profiles:{}}),catalog.save(pack()),store.saveData({schemaVersion:1,serviceId:'custom',profiles:{}})]);
 expect(h.data.serviceId).toBe('custom');expect(h.data.translationData.packs).toHaveLength(1);const count=h.saveData.mock.calls.length;await catalog.load();await store.loadData();expect(h.saveData).toHaveBeenCalledTimes(count);
});
test('saving preferences preserves a corrupted dictionary rather than quietly erasing it',async()=>{
 const h=host();h.data={...h.data,translationData:{version:99,packs:'damaged'}};const store=new VaultDataStore(h);
 await store.saveData({schemaVersion:1,serviceId:'deepseek'});expect(h.data.translationData).toEqual({version:99,packs:'damaged'});
 await expect(new Catalog(store.dictionaries()).load()).rejects.toThrow('词典格式损坏');
});
test('a stale catalog cannot overwrite another device dictionary; reload enables a safe retry',async()=>{
 const data=new Map<string,string>(),files=memory(data),a=new Catalog(files),b=new Catalog(files);await a.load();await b.load();await a.save(pack());
 await expect(b.save(pack('other'))).rejects.toThrow('外部修改');expect(b.all()).toEqual([]);expect(parsePacks(JSON.parse(data.get('translations.json')!))).toHaveLength(1);
 await b.load();await b.save(pack('other'));expect(b.all()).toHaveLength(2);
});
test('vault store catches a remote dictionary change between read and commit',async()=>{
 const h=host(),store=new VaultDataStore(h);await store.migrateDictionaries([]);const files=store.dictionaries();await files.read('translations.json');
 h.data={...h.data,translationData:{version:1,packs:parsePacks([pack('remote')])}};
 await expect(files.write('translations.json',JSON.stringify([pack('local')]))).rejects.toThrow('外部修改');expect(h.data.translationData.packs[0].pluginId).toBe('remote');
});
test('portable backups retain every language, manual correction and page rule but project out unknown configuration fields',()=>{
 const raw=exportDictionaries([{...pack(),apiKey:'PRIVATE KEY',absolutePath:'PRIVATE PATH',profiles:{secret:'PRIVATE SETTINGS'}} as Pack]);
 expect(raw).not.toContain('PRIVATE');expect(parseDictionaryImport(raw)).toEqual(parsePacks([pack()]));
 const incoming=[pack(),pack('fixture','fr'),pack('other')];expect(importSummary(incoming,[pack()])).toEqual({plugins:2,languages:2,entries:3,added:2,skipped:1});
});
test.each(['not JSON','[]','{"format":"other","version":1,"packs":[]}','{"format":"ui-translator-dictionaries","version":2,"packs":[]}'])('invalid import does not pass validation: %s',raw=>{expect(()=>parseDictionaryImport(raw)).toThrow();});
test('imports reject duplicate packs, invalid rules and oversized input before modifying a catalog',()=>{
 expect(()=>parsePacks([pack(),pack()])).toThrow('重复');
 expect(()=>parsePacks([{...pack(),pageRules:[{...pack().pageRules![0],selector:''}]}])).toThrow('页面规则');
 expect(()=>parseDictionaryImport(' '.repeat(20*1024*1024+1))).toThrow('20 MB');
});
test('import skips whole conflicting packs, preserving manual entries and enabling only new packs',async()=>{
 const data=new Map<string,string>(),files=memory(data),catalog=new Catalog(files);await catalog.load();await catalog.save(pack());
 await catalog.importMissing([{...pack(),manual:{strings:{Open:'DO NOT REPLACE'}}},pack('other','fr')]);expect(catalog.get('fixture','ja')!.manual!.strings.Open).toBe('手動修正');expect(catalog.get('other','fr')).toBeTruthy();
 await catalog.remove('fixture','ja');expect(catalog.get('fixture','ja')).toBeUndefined();expect(catalog.get('other','fr')).toBeTruthy();
});
test('failed import or delete keeps the in-memory catalog and stored dictionary unchanged',async()=>{
 const files=memory(),catalog=new Catalog(files);await catalog.load();await catalog.save(pack());const before=JSON.stringify(catalog.all());
 const write=vi.spyOn(files,'write').mockRejectedValueOnce(new Error('write failed'));await expect(catalog.importMissing([pack('other')])).rejects.toThrow();expect(JSON.stringify(catalog.all())).toBe(before);
 write.mockRejectedValueOnce(new Error('write failed'));await expect(catalog.remove()).rejects.toThrow();expect(JSON.stringify(catalog.all())).toBe(before);
});
test('progress clearing only removes checkpoints, never backups or other files, and never resurrects old-ID checkpoints',async()=>{
 const name='progress-'+'a'.repeat(64)+'.json',data=new Map([[name,'new'],['translations.json','backup'],['settings.json','private'],['source-dictionary-backup-fixture.json','backup']]),old=new Map([[name,'old']]);
 const local=managedLocalFiles(memory(data),[memory(old)]);await local.clearProgress();expect(data.has(name)).toBe(false);expect(data.get('translations.json')).toBe('backup');expect(data.get('settings.json')).toBe('private');expect(old.get(name)).toBe('old');
 const reload=managedLocalFiles(memory(data),[memory(old)]);expect(await reload.files.read(name)).toBeUndefined();await reload.files.write(name,'fresh');expect(await reload.files.read(name)).toBe('fresh');
});
test('clearing damaged history persists an empty tombstone and enables future recording',async()=>{
 const current=new Map([['translation-tasks.json','damaged']]),old=new Map([['translation-tasks.json','["old"]']]);const files=managedLocalFiles(memory(current),[memory(old)]).files;
 const history=new TaskHistory(files);await history.load();expect(history.warning).toBe(true);await history.clear();expect(history.warning).toBe(false);expect(current.get('translation-tasks.json')).toBe('[]');
 const fresh=new TaskHistory(files);await fresh.load();expect(fresh.all()).toEqual([]);await fresh.start('labels','fixture','ja');expect(fresh.all()).toHaveLength(1);
});
