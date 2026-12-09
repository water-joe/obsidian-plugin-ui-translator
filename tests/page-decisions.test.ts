// @vitest-environment jsdom
import {test,expect} from 'vitest';
import {collectUiLabels,LocalUi} from '../src/local-ui';
import {uiPageKey,stableUiSelector} from '../src/ui-location';
import {pageInput,pageDecisionRequest,pageDecisionInstructions,parsePageDecisions,pageDecisionLabel} from '../src/page-decisions';
import {PageOverlay} from '../src/page-overlay';
import {Catalog,type Pack} from '../src/catalog';
import type {UiEntry} from '../src/ui-context';
import {defaults,loadPreferences} from '../src/preferences';
const clock={set:()=>()=>{}};
function fixture(){
 const root=document.createElement('div');root.innerHTML='<section data-panel="file"><h2>File actions</h2><button>Open</button></section><section data-panel="network"><h2>Network actions</h2><button>Open</button></section><button id="skip">Keep original</button><button id="split">Enable <strong>sync</strong></button><input id="input" placeholder="Access token" value="PRIVATE INPUT"><div class="markdown-rendered"><button>PRIVATE NOTE</button></div><textarea>PRIVATE TEXTAREA</textarea><option>Implicit option</option>';
 const entries:UiEntry[]=[];collectUiLabels(root,new Set(),undefined,undefined,entry=>entries.push(entry));
 const input=pageInput({id:'fixture',name:'Fixture',version:'1'},'简体中文',{capturedAt:'now',entries},()=>undefined);
 const decisions=input.candidates.map(c=>c.text==='Keep original'?{id:c.id,decision:'skip'}:{id:c.id,decision:'translate',translation:c.text==='Open'?(c.context?.headings.includes('File actions')?'打开文件':'开启连接'):c.text==='Enable sync'?'启用同步':c.text==='Access token'?'访问令牌':'标题'});
 return {root,entries,input,decisions,rules:parsePageDecisions(JSON.stringify({decisions}),input)};
}
test('local candidates retain same-word locations and context, exclude protected content, and never send source',()=>{
 const f=fixture(),request=pageDecisionRequest(f.input,pageDecisionInstructions('简体中文'));
 expect(f.input.candidates.filter(c=>c.text==='Open')).toHaveLength(2);expect(f.input.candidates.some(c=>c.text==='sync'||c.text==='Enable')).toBe(false);expect(request).not.toMatch(/PRIVATE|Implicit option/);
 expect(JSON.parse(request)).not.toHaveProperty('source');expect(JSON.parse(request).results).toHaveLength(f.input.candidates.length);
 expect(JSON.parse(request).targetLanguage).toBe('Simplified Chinese');expect(()=>pageDecisionRequest(f.input,' ')).toThrow();
 const root=document.createElement('div');root.innerHTML='<button>Duplicate</button><button>Duplicate</button>';
 expect(stableUiSelector(root,root.firstElementChild!,'Duplicate')).toBeUndefined();
});
test('decisions must cover every candidate once, reject invented ids, locations, malformed JSON and broken placeholders',()=>{
 const f=fixture();
 for(const value of ['bad','{}',JSON.stringify({decisions:f.decisions.slice(1)}),JSON.stringify({decisions:[...f.decisions.slice(1),f.decisions[1]]}),JSON.stringify({decisions:f.decisions.map((d,i)=>i===0?{...d,id:'invented'}:d)}),JSON.stringify({decisions:f.decisions.map((d,i)=>i===0?{...d,selector:'body'}:d)}),JSON.stringify({decisions:f.decisions.map((d,i)=>i===0?{...d,translation:'<script>bad</script>'}:d)})])expect(()=>parsePageDecisions(value,f.input)).toThrow();
 const input={...f.input,candidates:[{id:'c0',selector:'button',text:'Hello {name}',role:'action'}]};
 expect(()=>parsePageDecisions('{"decisions":[{"id":"c0","decision":"translate","translation":"你好"}]}',input)).toThrow('占位符');
 expect(()=>parsePageDecisions('{"decisions":[{"id":"c0","decision":"skip","translation":"你好"}]}',input)).toThrow();
});
test('unified review supports keep/add/replace/skip with protected manual results and local-only locations',()=>{
 const entries:UiEntry[]=Array.from({length:5},(_,i)=>({text:'Label '+i,role:'action',selector:'button[id="b'+i+'"]'}));
 const input=pageInput({id:'fixture',name:'Fixture',version:'1'},'简体中文',{capturedAt:'now',surface:'view:fixture',entries},entry=>entry.text==='Label 1'?undefined:'旧译文');input.results[4].manual=true;
 const decisions=[{id:'c0',decision:'keep'},{id:'c1',decision:'add',translation:'新增译文'},{id:'c2',decision:'replace',translation:'正确译文'},{id:'c3',decision:'skip'},{id:'c4',decision:'replace',translation:'不该覆盖'}];
 const rules=parsePageDecisions(JSON.stringify({decisions}),input);
 expect(rules.map(r=>r.translation)).toEqual(['旧译文','新增译文','正确译文','Label 3','旧译文']);expect(rules.every(r=>r.surface==='view:fixture')).toBe(true);
 expect(rules.map(r=>pageDecisionLabel(input,r))).toEqual(['保留','补录','修正','跳过','保留']);
 for(const decision of [{id:'c1',decision:'keep'},{id:'c1',decision:'replace',translation:'错误'},{id:'c0',decision:'add',translation:'错误'},{id:'c0',decision:'keep',translation:'伪造'}]){
  expect(()=>parsePageDecisions(JSON.stringify({decisions:decisions.map(d=>d.id===decision.id?decision:d)}),input)).toThrow();
 }
});

test('scoped overlay applies same-word decisions independently, blocks fallback for skips and restores exact nodes',()=>{
 const f=fixture(),original=f.root.innerHTML,strong=f.root.querySelector('strong'),overlay=new PageOverlay(f.root,f.rules,new Set());
 const session=new LocalUi(f.root,(text,role,el,attr)=>overlay.lookup(text,role,el!,attr!)??(text==='Keep original'?'不应应用':undefined),clock,'',()=> '不应回退',undefined,s=>overlay.prepare(s));
 expect(f.root.querySelector('[data-panel="file"] button')!.textContent).toBe('打开文件');expect(f.root.querySelector('[data-panel="network"] button')!.textContent).toBe('开启连接');
 expect(f.root.querySelector('#skip')!.textContent).toBe('Keep original');expect(f.root.querySelector('#split')!.textContent).toBe('启用同步');expect(f.root.querySelector('strong')).toBe(strong);
 expect(f.root.querySelector<HTMLInputElement>('input')!.value).toBe('PRIVATE INPUT');expect(f.root.querySelector('input')!.placeholder).toBe('访问令牌');expect(f.root.querySelector('.markdown-rendered')!.textContent).toBe('PRIVATE NOTE');
 session.scan();const entries:UiEntry[]=[];session.collect(new Set(),e=>entries.push(e));expect(uiPageKey(entries)).toBe(f.input.pageKey);
 session.stop();expect(f.root.innerHTML).toBe(original);
});
test('split-label skip keeps every original text node intact and does not leak to nested fragment fallbacks',()=>{
 const root=document.createElement('div');root.innerHTML='<button id="split">Enable <strong>sync</strong></button>';
 const entries:UiEntry[]=[];collectUiLabels(root,new Set(),undefined,undefined,e=>entries.push(e));const input=pageInput({id:'fixture',name:'Fixture',version:'1'},'简体中文',{capturedAt:'now',entries},()=>undefined);
 const rules=parsePageDecisions(JSON.stringify({decisions:input.candidates.map(c=>({id:c.id,decision:'skip'}))}),input),overlay=new PageOverlay(root,rules,new Set()),original=root.innerHTML;
 const session=new LocalUi(root,(text,role,el,attr)=>overlay.lookup(text,role,el!,attr!)??'不应回退',clock,'',undefined,undefined,s=>overlay.prepare(s));expect(root.innerHTML).toBe(original);session.scan();expect(root.innerHTML).toBe(original);session.stop();
});
test('page drift, selector changes and protected-region changes invalidate patches without translating stale locations',()=>{
 const f=fixture(),overlay=new PageOverlay(f.root,f.rules,new Set());
 const session=new LocalUi(f.root,(text,role,el,attr)=>overlay.lookup(text,role,el!,attr!),clock,'',undefined,undefined,s=>overlay.prepare(s));
 const heading=f.root.querySelector('h2')!;heading.textContent='Different page';session.scan();expect(f.root.querySelector('button')!.textContent).toBe('Open');
 heading.textContent='File actions';session.scan();expect(f.root.querySelector('button')!.textContent).toBe('打开文件');
 const button=f.root.querySelector('button')!;button.classList.add('markdown-rendered');session.scan();expect(button.textContent).toBe('Open');
 button.classList.remove('markdown-rendered');session.scan();expect(button.textContent).toBe('打开文件');
 f.root.querySelector('section')!.setAttribute('data-panel','changed');session.scan();expect(button.textContent).toBe('Open');session.stop();
});
test('page rules reload atomically, reject malformed duplicates, never leak into generic lookup, and default off',async()=>{
 const f=fixture();let disk:string|undefined;
 const files={read:async()=>disk,write:async(_path:string,value:string)=>{disk=value;}};
 const catalog=new Catalog(files),pack:Pack={pluginId:'fixture',language:'简体中文',version:'1',sourceHash:'hash',updatedAt:'now',enabled:true,strings:{},pageRules:f.rules};
 await catalog.save(pack);const fresh=new Catalog(files);await fresh.load();expect(fresh.get('fixture','简体中文')!.pageRules).toEqual(f.rules);
 expect(fresh.lookup('Open','简体中文',undefined,new Set(),new Set(['fixture']),'action')).toBeUndefined();
 expect(()=>catalog.save({...pack,pageRules:[...f.rules,f.rules[0]]})).toThrow('重复');
 disk=JSON.stringify([{...pack,pageRules:[{...f.rules[0],attribute:'value'}]}]);await expect(fresh.load()).rejects.toThrow('页面规则');expect(fresh.get('fixture','简体中文')!.pageRules).toEqual(f.rules);
 expect(defaults()).not.toHaveProperty('experimentalPageDecisions');
 const host={loadData:async()=>({...defaults(),experimentalPageDecisions:true}),saveData:async()=>{}};
 expect(await loadPreferences(host,async()=>({}))).not.toHaveProperty('experimentalPageDecisions');
});
