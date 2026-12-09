import {test,expect,vi} from 'vitest';
import {readFile,readdir,mkdir,stat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import type {DataAdapter} from 'obsidian';
import {resolve,join} from 'node:path';
import {SettingsStore,desktopTranslationFiles,mobileTranslationFiles,migratingTranslationFiles,type TranslationFiles,type SecretCipher} from '../src/storage';
const base=resolve('tests/artifacts','secrets-'+Date.now());
const cipher:SecretCipher={isEncryptionAvailable:()=>true,encryptString:()=>Buffer.from('OS-PROTECTED-BLOB'),decryptString:b=>{if(b.toString()!=='OS-PROTECTED-BLOB')throw new Error('bad cipher');return 'FAKE-KEY-123';}};
test('remembered key is encrypted, reloads, and opting out removes saved ciphertext',async()=>{
 const store=new SettingsStore('remember',base,()=>cipher);
 await store.save({rememberApiKey:true,apiKey:'FAKE-KEY-123',model:'test'});
 const raw=await readFile(join(store.directory,'settings.json'),'utf8');
 expect(raw).not.toContain('FAKE-KEY-123');expect(JSON.parse(raw).encryptedApiKey).toBeTruthy();
 expect((await new SettingsStore('remember',base,()=>cipher).load()).apiKey).toBe('FAKE-KEY-123');
 await store.save({rememberApiKey:false,apiKey:'FAKE-KEY-123'});
 const cleared=await store.load();expect(cleared.apiKey).toBeUndefined();
 expect(await readFile(join(store.directory,'settings.json'),'utf8')).not.toContain('encryptedApiKey');
});
test('unavailable encryption refuses plaintext persistence and preserves previous config',async()=>{
 const store=new SettingsStore('unavailable',base,()=>({...cipher,isEncryptionAvailable:()=>false}));
 await store.save({rememberApiKey:false,model:'old'});
 expect(()=>store.save({rememberApiKey:true,apiKey:'FAKE-KEY-123',model:'new'})).toThrow('系统加密不可用');
 expect((await store.load()).model).toBe('old');
});
test('clear removes ciphertext and session key from stored configuration',async()=>{
 const store=new SettingsStore('clear',base,()=>cipher);
 await store.save({rememberApiKey:true,apiKey:'FAKE-KEY-123'});
 await store.save({rememberApiKey:false,apiKey:'',online:false});
 expect(await store.load()).toEqual({rememberApiKey:false,online:false});
});

function memoryFiles(data:Map<string,string>):TranslationFiles{return {read:async name=>data.get(name),write:async(name,value)=>{data.set(name,value);}};}
test('renamed mobile storage copies dictionaries and progress without changing the old files',async()=>{
 const old=new Map([['translations.json','[{"language":"ja"}]'],['progress-fixture.json','{"completed":12}']]),current=new Map<string,string>();
 const before=[...old];const files=migratingTranslationFiles(memoryFiles(current),[memoryFiles(old)]);
 for(const [name,value] of old)expect(await files.read(name)).toBe(value);
 expect([...current]).toEqual(before);expect([...old]).toEqual(before);
 await files.write('translations.json','[]');
 expect(await files.read('translations.json')).toBe('[]');expect([...old]).toEqual(before);
});
test('renamed storage prefers current data, then the most recent old ID, without resurrecting cleared data',async()=>{
 const current=new Map([['translations.json','[]']]),recent=new Map([['translations.json','old'],['progress.json','recent']]),older=new Map([['progress.json','older'],['fallback.json','fallback']]);
 const files=migratingTranslationFiles(memoryFiles(current),[memoryFiles(recent),memoryFiles(older)]);
 expect(await files.read('translations.json')).toBe('[]');expect(await files.read('progress.json')).toBe('recent');
 expect(await files.read('fallback.json')).toBe('fallback');expect(await files.read('missing.json')).toBeUndefined();
});
test('migration failures preserve old files and do not return success when the new copy cannot be saved',async()=>{
 const old=new Map([['translations.json','old']]);
 const files=migratingTranslationFiles({read:async()=>undefined,write:async()=>{throw new Error('write failed');}},[memoryFiles(old)]);
 await expect(files.read('translations.json')).rejects.toThrow('write failed');expect(old.get('translations.json')).toBe('old');
});

function deferred(){let resolve!:()=>void;const promise=new Promise<void>(done=>{resolve=done;});return {promise,resolve};}
function adapterFiles(data:Map<string,string>){return {
 exists:async(path:string)=>data.has(path),read:async(path:string)=>data.get(path)!,
 write:async(path:string,value:string)=>{data.set(path,value);},
 process:async(path:string,update:(value:string)=>string)=>{const value=update(data.get(path)!);data.set(path,value);return value;},
};}
test('desktop writes serialize across instances and equivalent paths, leaving complete last-saved files',async()=>{
 const dir=join(base,'concurrent'),first=desktopTranslationFiles(dir),second=desktopTranslationFiles(join(dir,'nested','..'));
 const values=Array.from({length:24},(_,i)=>JSON.stringify({i,text:'界'.repeat(8192)}));
 await Promise.all(values.map((value,i)=>(i%2?first:second).write('translations.json',value)));
 expect(await first.read('translations.json')).toBe(values.at(-1));expect(await readdir(dir)).toEqual(['translations.json']);
 if(process.platform!=='win32')expect((await stat(join(dir,'translations.json'))).mode&0o777).toBe(0o600);
});
test('desktop failed replacement preserves the old file, removes its temp file and allows the next save',async()=>{
 const dir=join(base,'failed-replace'),files=desktopTranslationFiles(dir);await files.write('translations.json','old');
 const fs=createRequire(import.meta.url)('node:fs/promises') as typeof import('node:fs/promises');
 const rename=vi.spyOn(fs,'rename').mockRejectedValueOnce(new Error('replacement failed'));
 try{await expect(files.write('translations.json','new')).rejects.toThrow('replacement failed');}
 finally{rename.mockRestore();}
 expect(await files.read('translations.json')).toBe('old');expect(await readdir(dir)).toEqual(['translations.json']);
 await files.write('translations.json','recovered');expect(await files.read('translations.json')).toBe('recovered');
});
test('legacy settings saves share ordered atomic writes across store instances',async()=>{
 const one=new SettingsStore('concurrent-settings',base,()=>cipher),two=new SettingsStore('concurrent-settings',base,()=>cipher);
 await Promise.all(Array.from({length:12},(_,i)=>(i%2?one:two).save({rememberApiKey:false,model:String(i)})));
 expect((await one.load()).model).toBe('11');expect(await readdir(one.directory)).toEqual(['settings.json']);
});
test('desktop write rejects an obstructed directory and recovers without leaving a pending file',async()=>{
 const dir=join(base,'obstructed'),files=desktopTranslationFiles(dir);await mkdir(dir,{recursive:true});await mkdir(join(dir,'translations.json'));
 await expect(files.write('translations.json','new')).rejects.toThrow();
 expect(await readdir(dir)).toEqual(['translations.json']);
 await files.write('progress.json','ok');expect(await files.read('progress.json')).toBe('ok');
});
test('mobile first writes serialize across wrappers of the same adapter',async()=>{
 const data=new Map<string,string>(),adapter=adapterFiles(data),gate=deferred(),started=deferred();
 const original=adapter.write;adapter.write=async(path,value)=>{started.resolve();await gate.promise;await original(path,value);};
 const first=mobileTranslationFiles(adapter as DataAdapter,'plugin'),second=mobileTranslationFiles(adapter as DataAdapter,'plugin');
 const a=first.write('translations.json','first');await started.promise;
 const b=second.write('translations.json','last');gate.resolve();await Promise.all([a,b]);
 expect(data.get('plugin/translations.json')).toBe('last');
});
test('mobile failed save does not poison subsequent writes or block a different file',async()=>{
 const data=new Map<string,string>(),adapter=adapterFiles(data),gate=deferred(),started=deferred();
 const original=adapter.write;adapter.write=async(path,value)=>{if(path.endsWith('/blocked.json')){started.resolve();await gate.promise;throw new Error('failed');}await original(path,value);};
 const files=mobileTranslationFiles(adapter as DataAdapter,'plugin');const failed=expect(files.write('blocked.json','no')).rejects.toThrow('failed');await started.promise;
 try{await files.write('other.json','ok');expect(data.get('plugin/other.json')).toBe('ok');}finally{gate.resolve();}
 await failed;adapter.write=original;await files.write('blocked.json','recovered');expect(data.get('plugin/blocked.json')).toBe('recovered');
});
test('slow migration cannot overwrite a newer explicit save',async()=>{
 const data=new Map<string,string>(),gate=deferred(),started=deferred();let reads=0;
 const old:TranslationFiles={read:async()=>{reads++;started.resolve();await gate.promise;return 'old';},write:async()=>{throw new Error('Old files must not change');}};
 const files=migratingTranslationFiles(memoryFiles(data),[old]);
 const imported=files.read('translations.json');await started.promise;const saved=files.write('translations.json','new');
 gate.resolve();expect(await imported).toBe('old');await saved;expect(await files.read('translations.json')).toBe('new');expect(reads).toBe(1);
});
test('concurrent migration reads copy a missing file once and recover from a failed copy',async()=>{
 const data=new Map<string,string>(),current=memoryFiles(data),write=vi.spyOn(current,'write').mockRejectedValueOnce(new Error('copy failed'));
 const old=memoryFiles(new Map([['translations.json','old']])),read=vi.spyOn(old,'read');const files=migratingTranslationFiles(current,[old]);
 await expect(files.read('translations.json')).rejects.toThrow('copy failed');
 expect(await Promise.all([files.read('translations.json'),files.read('translations.json')])).toEqual(['old','old']);
 expect(write).toHaveBeenCalledTimes(2);expect(read).toHaveBeenCalledTimes(2);expect(data.get('translations.json')).toBe('old');
});
