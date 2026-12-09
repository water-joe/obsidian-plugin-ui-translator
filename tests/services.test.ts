import {test,expect,vi,beforeEach,afterEach} from 'vitest';
vi.mock('obsidian',()=>({requestUrl:vi.fn()}));
import {requestUrl} from 'obsidian';
import {defaultProfile,serviceTransport,serviceUrl,listServiceModels,validateProfile,engineConfig,readRequestTimeoutSeconds,validateRequestTimeoutSeconds,DEFAULT_REQUEST_TIMEOUT_SECONDS} from '../src/services';
import {Engine} from '../src/core';
import {savePreferences} from '../src/secrets';
import {loadPreferences,profileFor} from '../src/preferences';
const keys=new Map<string,string>();
const keychain={getSecret:(id:string)=>keys.get(id)??null,setSecret:(id:string,value:string)=>{keys.set(id,value);}};
beforeEach(()=>{vi.mocked(requestUrl).mockReset();vi.useFakeTimers();});
afterEach(()=>vi.useRealTimers());
test('HTTP provider timeout defaults, validates and survives preference reload',async()=>{
 expect(DEFAULT_REQUEST_TIMEOUT_SECONDS).toBe(30);expect(defaultProfile('custom').timeoutSeconds).toBe(30);expect(defaultProfile('local-cli').timeoutSeconds).toBeUndefined();
 for(const value of [undefined,0,14,601,30.5,'60'])expect(readRequestTimeoutSeconds(value)).toBe(30);
 for(const value of [15,30,600])expect(validateRequestTimeoutSeconds(value)).toBe(value);
 for(const value of [0,14,601,30.5,NaN,'30'])expect(()=>validateRequestTimeoutSeconds(value)).toThrow('超时');
 const data={schemaVersion:1,serviceId:'custom',profiles:{custom:{...defaultProfile('custom'),timeoutSeconds:90},deepseek:{...defaultProfile('deepseek'),timeoutSeconds:999}}};
 const prefs=await loadPreferences({loadData:async()=>data,saveData:vi.fn()},vi.fn());expect(profileFor(prefs,'custom').timeoutSeconds).toBe(90);expect(profileFor(prefs,'deepseek').timeoutSeconds).toBe(30);
 expect(engineConfig('custom',{...defaultProfile('custom'),baseUrl:'https://example.invalid',timeoutSeconds:90},'zh').timeoutMs).toBe(95000);
});
test.each([15,60,600])('HTTP translation request times out at the configured %i seconds',async timeoutSeconds=>{
 vi.mocked(requestUrl).mockImplementation((()=>new Promise(()=>{})) as any);
 const pending=serviceTransport('deepseek',{...defaultProfile('deepseek'),apiKey:'FAKE',model:'fixture',timeoutSeconds})(request,new AbortController().signal).catch((error:Error)=>error.message);
 let settled=false;const observed=pending.then(value=>{settled=true;return value;});await vi.advanceTimersByTimeAsync(timeoutSeconds*1000-1);expect(settled).toBe(false);await vi.advanceTimersByTimeAsync(1);expect(await observed).toBe('请求超时，请稍后重试');
});
test('model discovery respects custom timeouts, cancellation and ignores late responses',async()=>{
 let done!:(value:any)=>void;vi.mocked(requestUrl).mockImplementation((()=>new Promise(resolve=>{done=resolve;}))as any);
 const profile={...defaultProfile('custom'),baseUrl:'https://example.invalid',timeoutSeconds:90};
 const pending=listServiceModels('custom',profile,new AbortController().signal).catch((e:Error)=>e.message);
 await vi.advanceTimersByTimeAsync(89999);await vi.advanceTimersByTimeAsync(1);expect(await pending).toContain('超时');done({status:200,json:{data:[{id:'late'}]}});await Promise.resolve();expect(await pending).toContain('超时');
 const abort=new AbortController(),cancelled=listServiceModels('custom',profile,abort.signal).catch((e:Error)=>e.name);abort.abort();expect(await cancelled).toBe('AbortError');expect(vi.getTimerCount()).toBe(0);
});
test('long HTTP requests and sequential DeepLX batches are not cut off by the old 45-second batch limit',async()=>{
 vi.mocked(requestUrl).mockReset();const engines:Engine[]=[];try{
  for(const id of ['custom','deeplx']as const){
   vi.mocked(requestUrl).mockReset();
   vi.mocked(requestUrl).mockImplementation((async(args:any)=>{
    await new Promise(resolve=>setTimeout(resolve,id==='custom'?60000:20000));
    if(id==='deeplx')return {status:200,json:{code:200,data:'译文'}};
    const items=JSON.parse(JSON.parse(args.body).messages[1].content);
    return {status:200,json:{choices:[{message:{content:JSON.stringify(Object.fromEntries(items.map((item:any)=>[item.id,'译文'])))}}]}};
   })as any);
   const profile={...defaultProfile(id),baseUrl:'https://example.invalid',model:'fixture',timeoutSeconds:id==='custom'?90:30};const config=engineConfig(id,profile);const engine=new Engine(config,serviceTransport(id,profile));engines.push(engine);
   const count=id==='custom'?1:3,pending=Promise.all(Array.from({length:count},(_,i)=>engine.translate({scope:'ui',text:'Long feature '+i,context:'fixture'},new AbortController().signal)));
   await vi.advanceTimersByTimeAsync(61000);expect(await pending).toEqual(Array(count).fill('译文'));expect(vi.getTimerCount()).toBe(0);
  }
 }finally{engines.forEach(engine=>engine.dispose());}
});

test('local CLI settings round-trip without credentials, isolate drafts and keep separate API profiles',async()=>{
 let data:any={schemaVersion:1,serviceId:'local-cli',profiles:{'local-cli':{...defaultProfile('local-cli'),secretName:'not-used',model:'chosen',cli:{kind:'codex',executable:'C:\\CLI\\codex.exe',timeoutSeconds:300}},custom:{...defaultProfile('custom'),model:'keep-me',baseUrl:'https://example.invalid'}}};
 const host={loadData:async()=>data,saveData:async(value:unknown)=>{data=structuredClone(value);}};
 let prefs=await loadPreferences(host,vi.fn());const profile=profileFor(prefs);expect(profile.secretName).toBeUndefined();
 profile.cli!.kind='ollama';expect(profileFor(prefs).cli!.kind).toBe('codex');
 prefs=await savePreferences(host,prefs);prefs=await loadPreferences(host,vi.fn());expect(profileFor(prefs).cli).toEqual({kind:'codex',executable:'C:\\CLI\\codex.exe',timeoutSeconds:300});expect(profileFor(prefs,'custom').model).toBe('keep-me');
 expect(()=>validateProfile('local-cli',profileFor(prefs))).not.toThrow();
 const config=engineConfig('local-cli',profileFor(prefs),'ja');expect(config).toMatchObject({model:'chosen',language:'ja',timeoutMs:300000,concurrency:1,apiKey:''});
 const hash=config.endpoint;expect(engineConfig('local-cli',{...profileFor(prefs),cli:{...profileFor(prefs).cli!,timeoutSeconds:180}}).endpoint).not.toBe(hash);
 expect(await listServiceModels('local-cli',profileFor(prefs),new AbortController().signal)).toEqual([]);expect(requestUrl).not.toHaveBeenCalled();
});
test('malformed persisted CLI options use safe defaults',async()=>{
 const prefs=await loadPreferences({loadData:async()=>({schemaVersion:1,serviceId:'local-cli',profiles:{'local-cli':{cli:{kind:'shell',executable:12,timeoutSeconds:99999}}}}),saveData:vi.fn()},vi.fn());
 expect(profileFor(prefs).cli).toEqual(defaultProfile('local-cli').cli);
});
test.each([null, [], {translations:[null, {text:'ok'}]}, {translations:[{text:4},{text:'ok'}]}])('rejects malformed DeepL responses without leaking raw data: %j',async json=>{
 vi.mocked(requestUrl).mockResolvedValue({status:200,json} as any);
 await expect(serviceTransport('deepl',{...defaultProfile('deepl'),apiKey:'FAKE'})(request,new AbortController().signal)).rejects.toThrow('翻译服务');
});
test('invalid nested profile values cannot become credentials or endpoints',async()=>{
 const p=await loadPreferences({loadData:async()=>({schemaVersion:1,serviceId:[],profiles:{deepseek:{apiKey:{secret:'do-not-use'},baseUrl:9,model:null},openai:[]}}),saveData:vi.fn()},vi.fn());
 expect(profileFor(p)).toEqual(defaultProfile('deepseek'));expect(p.profiles.openai).toBeUndefined();
});
const request={messages:[{role:'user',content:JSON.stringify([{id:'0',text:'First label'},{id:'1',text:'Second label'}])}]};
test('plugin ID migration preserves profiles and writes once; clearing never reimports old data',async()=>{
 let data:any=null;
 const previous=vi.fn().mockResolvedValue({schemaVersion:1,serviceId:'custom',uiEnabled:false,profiles:{custom:{...defaultProfile('custom'),apiKey:'MIGRATION-FIXTURE',model:'saved-model'}}});
 const host={loadData:async()=>data,saveData:async(value:unknown)=>{data=structuredClone(value);}};
 const p=await loadPreferences(host,vi.fn(),previous,keychain);expect(p.uiEnabled).toBe(false);expect(profileFor(p).model).toBe('saved-model');expect(keychain.getSecret(data.profiles.custom.secretName)).toBe('MIGRATION-FIXTURE');expect(data.profiles.custom.apiKey).toBeUndefined();
 data.profiles.custom.apiKey='';expect(profileFor(await loadPreferences(host,vi.fn(),previous,keychain)).apiKey).toBe('');expect(previous).toHaveBeenCalledTimes(1);
});
test('malformed old ID configuration is preserved and never replaced with defaults',async()=>{
 const saveData=vi.fn();await expect(loadPreferences({loadData:async()=>null,saveData},vi.fn(),async()=>({schemaVersion:99}))).rejects.toThrow('格式不受支持');expect(saveData).not.toHaveBeenCalled();
});
test('migrate once to keychain references; clearing key never resurrects old encrypted settings',async()=>{
 let data:any=null;const legacy=vi.fn().mockResolvedValue({endpoint:'https://api.deepseek.com/chat/completions',apiKey:'FAKE-LEGACY-KEY',model:'old-model'});
 const host={loadData:async()=>data,saveData:async(value:unknown)=>{data=structuredClone(value);}};
 const prefs=await loadPreferences(host,legacy,undefined,keychain);expect(profileFor(prefs).apiKey).toBe('');expect(keychain.getSecret(data.profiles.deepseek.secretName)).toBe('FAKE-LEGACY-KEY');expect(data.profiles.deepseek.apiKey).toBeUndefined();
 data.profiles.deepseek.apiKey='';const cleared=await loadPreferences(host,legacy,undefined,keychain);expect(profileFor(cleared).apiKey).toBe('');expect(legacy).toHaveBeenCalledTimes(1);
});
test('provider profiles are isolated and full chat endpoint is normalized for model discovery',async()=>{
 const data={schemaVersion:1,serviceId:'custom',uiEnabled:true,profiles:{deepseek:{...defaultProfile('deepseek'),apiKey:'FIRST'},custom:{...defaultProfile('custom'),apiKey:'SECOND',baseUrl:'https://example.com/v1/chat/completions',model:'chosen'}}};
 const prefs=await loadPreferences({loadData:async()=>data,saveData:vi.fn()},vi.fn(),undefined,keychain);
 expect(keychain.getSecret(profileFor(prefs,'deepseek').secretName!)).toBe('FIRST');expect(keychain.getSecret(profileFor(prefs,'custom').secretName!)).toBe('SECOND');expect(serviceUrl('custom',profileFor(prefs),true)).toBe('https://example.com/v1/models');
});
test('DeepL batches plain text and preserves returned order without model or prompt fields',async()=>{
 vi.mocked(requestUrl).mockResolvedValue({status:200,json:{translations:[{text:'第一项'},{text:'第二项'}]}}as any);
 const transport=serviceTransport('deepl',{...defaultProfile('deepl'),apiKey:'FAKE'});
 const result:any=await transport(request,new AbortController().signal);expect(JSON.parse(result.choices[0].message.content)).toEqual({'0':'第一项','1':'第二项'});
 const args=vi.mocked(requestUrl).mock.calls[0][0]as any;expect(args.url).toBe('https://api-free.deepl.com/v2/translate');expect(JSON.parse(args.body)).toEqual({text:['First label','Second label'],target_lang:'ZH-HANS'});
});
test('DeepLX uses its own protocol and optional bearer token; cancellation stops remaining items',async()=>{
 const controller=new AbortController();vi.mocked(requestUrl).mockImplementation((async()=>{controller.abort();return {status:200,json:{code:200,data:'译文'}};})as any);
 await expect(serviceTransport('deeplx',{...defaultProfile('deeplx'),apiKey:'TOKEN'})(request,controller.signal)).rejects.toThrow();
 expect(requestUrl).toHaveBeenCalledTimes(1);expect((vi.mocked(requestUrl).mock.calls[0][0]as any).headers.Authorization).toBe('Bearer TOKEN');
});
test('model listing deduplicates IDs and HTTP failures do not echo credentials',async()=>{
 vi.mocked(requestUrl).mockResolvedValueOnce({status:200,json:{data:[null,{}, {id:''},{id:'b'},{id:'a'},{id:'b'}]}}as any);
 expect(await listServiceModels('deepseek',{...defaultProfile('deepseek'),apiKey:'SECRET'},new AbortController().signal)).toEqual(['a','b']);
 vi.mocked(requestUrl).mockResolvedValueOnce({status:401,json:{error:{message:'SECRET'}}}as any);
 await expect(listServiceModels('deepseek',{...defaultProfile('deepseek'),apiKey:'SECRET'},new AbortController().signal)).rejects.toThrow('密钥无效');
});
