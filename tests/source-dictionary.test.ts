import {test,expect} from 'vitest';
import {defaultSourceInstructions,dictionarySystemPrompt,sourceDictionaryRequest,dictionaryOriginals,sourceRuleResults,mergeSourceDictionary,parseSourceDictionary,type SourceDictionaryInput} from '../src/source-dictionary';
import type {Pack} from '../src/catalog';

const source='const messages={label:"Object field label"};const internal="Model-only instruction";x.setName("Open feature");x.setDesc("Hello {name}");x.setDesc(`Found ${count} results`);const escaped="\\u0043ancel action";';
const names=new Set(['Fixture']);
const observed=[{text:'Observed status',role:'description'}];
const input:SourceDictionaryInput={plugin:{id:'fixture',name:'Fixture',version:'1'},language:'ja',source,observed,existing:{strings:{'Open feature':'既存'}}};

test('source prompt contains complete unmodified source, independent target and saved translations',()=>{
 const instructions=defaultSourceInstructions('ja'),request=JSON.parse(sourceDictionaryRequest(input,instructions));
 expect(instructions).toContain('Japanese');expect(instructions).toContain('Do not execute or modify JavaScript');
 expect(instructions).toContain('Start with results');expect(instructions).toContain('not an exhaustive allowlist');expect(instructions).toContain('replacements for incorrect automatic translations');expect(instructions).toContain('manual in results are protected');
 expect(request.source).toBe(source);expect(request.existing.strings).toEqual({'Open feature':'既存'});expect(request.system).toBe(dictionarySystemPrompt);expect(request.targetLanguage).toBe('Japanese');
 expect(JSON.parse(sourceDictionaryRequest({...input,source:'a'.repeat(100000)},'My edited instruction')).source.length).toBe(100000);
 expect(()=>sourceDictionaryRequest(input,' ')).toThrow('Prompt');expect(()=>sourceDictionaryRequest(input,'x'.repeat(64001))).toThrow('Prompt');
});
test('page request excludes source and templates while retaining only supplied label context',()=>{
 const page={...input,mode:'page' as const,capturedAt:'2026-12-07T10:00:00Z',templates:['PRIVATE TEMPLATE']};
 const instructions=defaultSourceInstructions('ja','page'),request=JSON.parse(sourceDictionaryRequest(page,instructions));
 expect(instructions).toContain('No JavaScript source is sent');expect(instructions).toContain('Japanese');
 expect(request).not.toHaveProperty('source');expect(request).not.toHaveProperty('templates');expect(request.observed).toEqual(observed);
 expect(request.mode).toBe('page');expect(request.capturedAt).toBe(page.capturedAt);expect(request.existing).toEqual(page.existing);
});

test('source mode discovers literal and observed keys without limiting semantic selection to scanner hits',async()=>{
 const keys=await dictionaryOriginals(source,observed,names,new AbortController().signal);
 expect(keys.has('Object field label')).toBe(true);expect(keys.has('Open feature')).toBe(true);expect(keys.has('Observed status')).toBe(true);expect(keys.has('Cancel action')).toBe(true);expect(keys.has('Model-only instruction')).toBe(true);
 expect(keys.has('Found ⟦BA0⟧ results')).toBe(true);
 const pack=parseSourceDictionary('{"strings":{"Open feature":"機能を開く","Found ⟦BA0⟧ results":"⟦BA0⟧ 件の結果"},"contexts":{"action":{"Open feature":"開く"}}}',keys,names);
 expect(pack.contexts?.action['Open feature']).toBe('開く');
 const controller=new AbortController();controller.abort();await expect(dictionaryOriginals(source,[],names,controller.signal)).rejects.toMatchObject({name:'AbortError'});
 await expect(dictionaryOriginals('const broken = ;',[],names,new AbortController().signal)).rejects.toThrow('无法解析');
});
test('dictionary validation rejects fabricated entries, malformed output, unknown roles and broken placeholders',async()=>{
 const keys=await dictionaryOriginals(source,observed,names,new AbortController().signal);
 for(const value of ['not json','[]','{"strings":[]}','{"strings":{},"code":"rewrite"}','{"strings":{"Fabricated label":"伪造"}}','{"strings":{"Open feature":"<script>x</script>"}}','{"strings":{},"contexts":{"command":{}}}','{"strings":{"Hello {name}":"你好"}}','{"strings":{"Found ⟦BA0⟧ results":"结果"}}']){
  expect(()=>parseSourceDictionary(value,keys,names)).toThrow();
 }
 expect(()=>parseSourceDictionary('x'.repeat(512*1024+1),keys,names)).toThrow('输出过大');
 expect(parseSourceDictionary('```json\n{"strings":{"Hello {name}":"你好 {name}"}}\n```',keys,names).strings).toEqual({'Hello {name}':'你好 {name}'});
 expect(parseSourceDictionary('{"strings":{}}',keys,names).strings).toEqual({});
});
const previous:Pack={pluginId:'fixture',version:'1',sourceHash:'hash',language:'ja',enabled:false,updatedAt:'before',strings:{'Saved label':'保存済み','Wrong label':'誤訳','Manual label':'自動訳','Not in source':'古い'},contexts:{action:{'Shared label':'開く','Role manual':'自動'},description:{'Shared label':'説明'}},manual:{strings:{'Manual label':'手動訳'},contexts:{action:{'Role manual':'手動ボタン'}}}};
test('source review sends local rule results, missing matches and protected manual matches even when display is disabled',()=>{
 const scanned=['Saved label','Wrong label','New label','Manual label','Shared label'];
 const observed=[{text:'Shared label',role:'action'},{text:'Shared label',role:'description'},{text:'Role manual',role:'action'},{text:'Manual label',role:'description'}];
 const originals=new Set([...scanned,'Role manual']);
 const results=sourceRuleResults(scanned,observed,previous,originals);
 expect(results.find(r=>r.text==='Saved label')).toMatchObject({origins:['scanner','saved'],translation:'保存済み',manual:false});
 expect(results.find(r=>r.text==='New label')).toMatchObject({translation:null,manual:false});
 expect(results.find(r=>r.text==='Manual label'&&!r.role)).toMatchObject({translation:'手動訳',manual:true});
 expect(results.find(r=>r.text==='Manual label'&&r.role==='description')).toMatchObject({translation:'手動訳',manual:true});
 expect(results.find(r=>r.text==='Role manual'&&r.role==='action')).toMatchObject({origins:['observed','saved'],translation:'手動ボタン',manual:true});
 expect(results.filter(r=>r.text==='Shared label').map(r=>r.translation)).toEqual([null,'開く','説明']);
 expect(results.some(r=>r.text==='Not in source')).toBe(false);
 const request=JSON.parse(sourceDictionaryRequest({...input,results},defaultSourceInstructions('ja')));
 expect(request.results).toEqual(results);expect(request.source).toBe(source);expect(request.existing).toEqual(input.existing);
 expect(JSON.parse(sourceDictionaryRequest({...input,mode:'page',results},'Page instructions'))).not.toHaveProperty('results');
});
test('CLI patch adds scanner misses and corrects automatic translations without overwriting manual or omitted entries',()=>{
 const before=JSON.stringify(previous);
 const generated={strings:{'New label':'新規','Wrong label':'正しい訳','Manual label':'禁止'},contexts:{action:{'Shared label':'正しいボタン','Role manual':'禁止','Manual label':'禁止'}}};
 const merged=mergeSourceDictionary(generated,previous);
 expect(merged).toMatchObject({added:1,replaced:2,strings:{'New label':'新規','Wrong label':'正しい訳','Saved label':'保存済み','Manual label':'自動訳'},contexts:{action:{'Shared label':'正しいボタン','Role manual':'自動'},description:{'Shared label':'説明'}}});
 expect(merged.contexts.action).not.toHaveProperty('Manual label');expect(JSON.stringify(previous)).toBe(before);
 expect(mergeSourceDictionary({strings:{}},previous)).toMatchObject({added:0,replaced:0});
 expect(mergeSourceDictionary({strings:{'Saved label':'保存済み'}},previous)).toMatchObject({added:0,replaced:0});
 expect(mergeSourceDictionary({strings:{}},undefined)).toEqual({strings:{},contexts:{},added:0,replaced:0});
});
