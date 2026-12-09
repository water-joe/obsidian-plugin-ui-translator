// Process fixtures run locally without contacting a model provider.
import {test,expect,vi,afterEach,beforeEach} from 'vitest';
import {mkdtemp,rm,stat,writeFile,readFile,readdir,symlink} from 'node:fs/promises';
import {join,dirname,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {Platform} from 'obsidian';
import {cliArguments,defaultCli,readCliOptions,validateCli,findCliExecutable,localCliTransport,runCliProcess,runCliDictionary,detectCli,codexSafetyArguments,opencodeEnvironment,parseOpencodeOutput,type CliRun} from '../src/local-cli';
const dirs:string[]=[];
async function directory(){const dir=await mkdtemp(join(tmpdir(),'translator-test-'));dirs.push(dir);return dir;}
beforeEach(async()=>{const temp=await directory();for(const name of ['TMPDIR','TEMP','TMP'])vi.stubEnv(name,temp);vi.stubEnv('CODEX_HOME',await directory());});
afterEach(async()=>{
 vi.unstubAllEnvs();vi.useRealTimers();
 // TMP/TEMP overrides create nested fixtures: remove children before their parents.
 for(const dir of dirs.splice(0).reverse())await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100});
});
const body={messages:[{role:'system',content:'Translate into Japanese; preserve ⟦BA0⟧.'},{role:'user',content:JSON.stringify([{id:'0',text:'Label ⟦BA0⟧',context:'UI label'}])}]};
const options=()=>({...defaultCli(),executable:process.execPath});

test('CLI preferences sanitize unknown fields and reject unsafe model/path/timeout values',()=>{
 expect(readCliOptions(null)).toEqual(defaultCli());
 expect(readCliOptions({kind:'shell',executable:[],timeoutSeconds:0})).toEqual(defaultCli());
 expect(readCliOptions({kind:'codex',executable:'  path  ',timeoutSeconds:600})).toEqual({kind:'codex',executable:'path',timeoutSeconds:600});
 for(const timeoutSeconds of [0,14,601,NaN,30.5])expect(()=>validateCli({...options(),timeoutSeconds},'')).toThrow('超时');
 for(const model of ['--help','model name','bad\nname','x'.repeat(201)])expect(()=>validateCli(options(),model)).toThrow('模型');
 expect(()=>validateCli({...options(),executable:'bad\npath'},'')).toThrow('配置');
 expect(()=>validateCli({...options(),kind:'ollama'},'')).toThrow('Ollama');
 expect(()=>validateCli(options(),'')).not.toThrow();
});
test('Claude and Codex requests disable agent customization/tools without bypassing approvals',()=>{
 const claude=cliArguments('claude','','');expect(claude).toContain('--safe-mode');expect(claude).toContain('--tools=');expect(claude).toContain('--strict-mcp-config');expect(claude).not.toContain('--no-session-persistence');expect(claude).not.toContain('--model');
 const codex=cliArguments('codex','chosen-model','/temporary/result.txt');expect(codex).not.toContain('--ignore-user-config');expect(codex).toContain('notify=[]');expect(codex).toContain('read-only');expect(codex).toContain('approval_policy="never"');expect(codex.slice(-3)).toEqual(['--model','chosen-model','-']);
 expect([...claude,...codex].join(' ')).not.toMatch(/dangerously|bypass/);
 expect(cliArguments('ollama','qwen3:8b','')).toEqual(['run','qwen3:8b']);
});
test('Claude and Codex keep default local session persistence for translation calls',async()=>{
 for(const kind of ['claude','codex'] as const){
  const args=cliArguments(kind,'','/temporary/result.txt');
  expect(args).not.toContain('--no-session-persistence');expect(args).not.toContain('--ephemeral');
  const runner=vi.fn(async(_run:CliRun)=>'{"0":"译文"}');
  await localCliTransport({...options(),kind},'',runner)(body,new AbortController().signal);
  const run=runner.mock.calls[0][0];
  expect(run.args).not.toContain('--no-session-persistence');expect(run.args).not.toContain('--ephemeral');
  expect((await stat(run.cwd)).isDirectory()).toBe(true);
 }
});
test('source dictionary runner preserves the complete reviewed prompt and keeps tool-free session settings',async()=>{
 const prompt=JSON.stringify({source:'完整源码'.repeat(20000),instructions:'APPROVED'});
 for(const kind of ['claude','codex','ollama'] as const){
  const calls:CliRun[]=[];const runner=vi.fn(async(run:CliRun)=>{calls.push(run);return '{"strings":{"Open":"打开"}}';});
  await runCliDictionary({...options(),kind},kind==='ollama'?'installed-model':'',prompt,'plugin-fixture',new AbortController().signal,runner,'Dictionary system prompt');
  const run=calls.at(-1)!;expect(run.input).toBe(prompt);expect(run.args).not.toContain('--resume');expect(run.args).not.toContain('--no-session-persistence');expect(run.args).not.toContain('--ephemeral');
  if(kind==='claude'){expect(run.args).toContain('--tools=');expect(run.args[run.args.indexOf('--system-prompt')+1]).toBe('Dictionary system prompt');}
  if(kind==='codex'){expect(run.args).toContain('read-only');await expect(stat(dirname(run.outputFile!))).rejects.toThrow();}
  expect((await stat(run.cwd)).isDirectory()).toBe(true);
 }
});
test('explicit executable paths resolve without a shell; relative paths and arbitrary Windows shims fail',async()=>{
 expect(await findCliExecutable(options())).toBeTruthy();
 await expect(findCliExecutable({...options(),executable:'relative-cli'})).rejects.toThrow('绝对路径');
 await expect(findCliExecutable({...options(),executable:join(await directory(),'missing.exe')})).rejects.toThrow('未找到');
 if(process.platform==='win32')await expect(findCliExecutable({...options(),executable:join(await directory(),'unrelated.cmd')})).rejects.toThrow('原生');
});
test('mobile rejects local process use at the desktop gate',async()=>{
 const saved={...Platform};Object.assign(Platform,{isDesktopApp:false,isMobile:true});
 try{await expect(findCliExecutable(options())).rejects.toThrow('桌面版');}finally{Object.assign(Platform,saved);}
});
test('transport passes only labels/instructions through stdin and reuses its target workspace',async()=>{
 let run!:CliRun;
 const runner=vi.fn(async(value:CliRun)=>{run=value;expect((await stat(run.cwd)).isDirectory()).toBe(true);return ' {"0":"ラベル ⟦BA0⟧"} ';});
 const transport=localCliTransport(options(),'',runner);
 expect(await transport(body,new AbortController().signal)).toEqual({choices:[{message:{content:'{"0":"ラベル ⟦BA0⟧"}'}}]});
 expect(JSON.parse(run.input)).toEqual({instructions:body.messages[0].content,items:JSON.parse(body.messages[1].content)});
 expect(run.timeoutMs).toBe(180000);expect(run.args.join(' ')).not.toContain('Label');expect(run.cwd).not.toBe(process.cwd());
 expect((await stat(run.cwd)).isDirectory()).toBe(true);
});
test('Codex transport uses a private final-message file, and never uses the vault as its cwd',async()=>{
 let run!:CliRun;
 const runner=vi.fn(async(value:CliRun)=>{run=value;return '{"0":"译文 ⟦BA0⟧"}';});
 await localCliTransport({...options(),kind:'codex'},'chosen',runner)(body,new AbortController().signal);
 expect(dirname(run.outputFile!)).not.toBe(run.cwd);expect(dirname(dirname(run.outputFile!))).toBe(run.cwd);expect(run.args).toContain(run.outputFile);await expect(stat(dirname(run.outputFile!))).rejects.toThrow();expect((await stat(run.cwd)).isDirectory()).toBe(true);
});
test('temporary workspaces group repeated batches and new transports by plugin, with safe distinct names',async()=>{
 const runs:CliRun[]=[];const runner=vi.fn(async(run:CliRun)=>{runs.push(run);return '{"0":"译文"}';});
 for(const scope of ['plugin-copilot','plugin-copilot','plugin-other','theme-Copilot','../copilot','..-copilot']){
  await localCliTransport(options(),'',runner,scope)(body,new AbortController().signal);
 }
 expect(runs[0].cwd).toBe(runs[1].cwd);expect(new Set(runs.map(run=>run.cwd)).size).toBe(5);
 for(const run of runs){expect(dirname(run.cwd)).toBe(join(tmpdir(),'obsidian-ui-translator-cli'));expect(basename(run.cwd)).toMatch(/^[a-zA-Z0-9_-]+$/);expect(run.args).not.toContain('--resume');expect(run.args).not.toContain('--continue');}
 expect(await readdir(runs[0].cwd)).toEqual([]);
});
test('concurrent Codex calls share a target cwd but isolate and clean result files',async()=>{
 const runs:CliRun[]=[];let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
 const runner=vi.fn(async(run:CliRun)=>{runs.push(run);const id=runs.length;if(id===2)release();await gate;await writeFile(run.outputFile!,String(id));return await readFile(run.outputFile!,'utf8');});
 const transport=localCliTransport({...options(),kind:'codex'},'',runner,'plugin-copilot');
 const values=await Promise.all([transport(body,new AbortController().signal),transport(body,new AbortController().signal)]);
 expect(values.map((v:any)=>v.choices[0].message.content).sort()).toEqual(['1','2']);expect(runs[0].cwd).toBe(runs[1].cwd);expect(runs[0].outputFile).not.toBe(runs[1].outputFile);
 expect(await readdir(runs[0].cwd)).toEqual([]);
});
test('failed and cancelled Codex calls remove only their result directories',async()=>{
 for(const cancel of [false,true]){
  let run!:CliRun;const controller=new AbortController();
  const runner=vi.fn(async(value:CliRun)=>{run=value;await writeFile(run.outputFile!,'fixture');if(cancel){controller.abort();return 'fixture';}throw new Error('fixture failure');});
  await expect(localCliTransport({...options(),kind:'codex'},'',runner,'plugin-failure')(body,controller.signal)).rejects.toThrow();
  expect(await readdir(run.cwd)).toEqual([]);await expect(stat(dirname(run.outputFile!))).rejects.toThrow();
 }
});
test('reused workspaces reject directory links rather than running in redirected locations',async()=>{
 let cwd='';const runner=vi.fn(async(run:CliRun)=>{cwd=run.cwd;return '{"0":"译文"}';});
 const transport=localCliTransport(options(),'',runner,'plugin-links');await transport(body,new AbortController().signal);
 await rm(cwd,{recursive:true});await symlink(await directory(),cwd,process.platform==='win32'?'junction':'dir');runner.mockClear();
 await expect(transport(body,new AbortController().signal)).rejects.toThrow('临时工作目录');expect(runner).not.toHaveBeenCalled();
});
test('Codex safety overrides disable configured MCP servers without copying provider credentials to arguments',async()=>{
 const config='model="private-model"\nmodel_provider="custom"\n[model_providers.custom]\nbase_url="https://example.invalid"\nexperimental_bearer_token="SECRET-FIXTURE"\n[mcp_servers.first]\ncommand="not-run"\n[mcp_servers."server.with.dots"]\nurl="http://localhost:1111"\n';
 const expected=['--config','mcp_servers."first".enabled=false','--config','mcp_servers."server.with.dots".enabled=false'];
 expect(codexSafetyArguments(config)).toEqual(expected);
 for(const text of ['broken = [','mcp_servers="SECRET-FIXTURE"','x'.repeat(1024*1024+1)])expect(()=>codexSafetyArguments(text)).toThrow('安全读取');
 await writeFile(join(process.env.CODEX_HOME!,'config.toml'),config);
 const runner=vi.fn(async(_run:CliRun)=>'{"0":"译文"}');await localCliTransport({...options(),kind:'codex'},'',runner)(body,new AbortController().signal);
 const args=runner.mock.calls[0][0].args;expect(args.slice(-5,-1)).toEqual(expected);expect(args.join(' ')).not.toContain('SECRET-FIXTURE');expect(args.join(' ')).not.toContain('private-model');
 expect(await readFile(join(process.env.CODEX_HOME!,'config.toml'),'utf8')).toBe(config);
 await writeFile(join(process.env.CODEX_HOME!,'config.toml'),'broken = [');runner.mockClear();
 await expect(localCliTransport({...options(),kind:'codex'},'',runner)(body,new AbortController().signal)).rejects.toThrow('安全读取');expect(runner).not.toHaveBeenCalled();
});
test('OpenCode uses JSON events and process-local deny-all overrides while preserving provider credentials',async()=>{
 const inline=JSON.stringify({provider:{fixture:{options:{apiKey:'PRIVATE-FIXTURE'}}},permission:{bash:'allow'},mcp:{inline:{enabled:true}}});
 const resolved={permission:{read:'allow'},mcp:{global:{command:['not-run'],enabled:true}},agent:{'ui-translator':{permission:{edit:'allow'}}}};
 const env=opencodeEnvironment(inline,'My system prompt',resolved),config=JSON.parse(env.OPENCODE_CONFIG_CONTENT);
 expect(config.provider.fixture.options.apiKey).toBe('PRIVATE-FIXTURE');expect(config.permission).toMatchObject({'*':'deny',read:'deny',bash:'deny',edit:'deny',question:'deny'});expect(config.agent['ui-translator'].prompt).toBe('My system prompt');expect(config.agent['ui-translator'].permission).toEqual(config.permission);
 expect(config.mcp).toEqual({inline:{enabled:false},global:{enabled:false}});expect(config.autoupdate).toBe(false);expect(env.OPENCODE_PURE).toBe('1');expect(env.OPENCODE_DISABLE_PROJECT_CONFIG).toBe('1');
 for(const value of ['not json','[]'])expect(()=>opencodeEnvironment(value,'system')).toThrow('安全读取');expect(()=>opencodeEnvironment(undefined,'system',{mcp:[]})).toThrow('安全读取');
 const args=cliArguments('opencode','fixture/model','');expect(args).toEqual(['run','--pure','--format','json','--agent','ui-translator','--model','fixture/model']);expect(args.join(' ')).not.toMatch(/auto|yolo|dangerously|interactive/);
 vi.stubEnv('OPENCODE_CONFIG_CONTENT',inline);const runs:CliRun[]=[];
 const runner=vi.fn(async(run:CliRun)=>{runs.push(run);return run.args[0]==='debug'?JSON.stringify(resolved):JSON.stringify({type:'text',part:{id:'answer',text:'{"strings":{"Open":"打开"}}'}})+'\n';});
 const prompt=JSON.stringify({source:'COMPLETE SOURCE',instructions:'APPROVED'});
 expect(await runCliDictionary({...options(),kind:'opencode'},'',prompt,'plugin-fixture',new AbortController().signal,runner,'My system prompt')).toBe('{"strings":{"Open":"打开"}}');
 expect(runs).toHaveLength(2);expect(runs[0].args).toEqual(['debug','config','--pure']);expect(runs[0].input).toBe('');expect(runs[1].input).toBe(prompt);expect(JSON.parse(runs[1].env!.OPENCODE_CONFIG_CONTENT).mcp.global.enabled).toBe(false);expect(runs[1].args.join(' ')).not.toContain('PRIVATE-FIXTURE');expect(process.env.OPENCODE_CONFIG_CONTENT).toBe(inline);
 runner.mockReset().mockResolvedValue('invalid config');await expect(runCliDictionary({...options(),kind:'opencode'},'',prompt,'plugin-fixture',new AbortController().signal,runner)).rejects.toThrow('安全读取');expect(runner).toHaveBeenCalledOnce();
});
test('OpenCode event parser extracts text only and rejects tool, error, empty and non-event output',()=>{
 const event=(type:string,part:unknown)=>JSON.stringify({type,part});
 expect(parseOpencodeOutput([event('step_start',{}),event('reasoning',{text:'NOT THE ANSWER'}),event('text',{id:'one',text:'{"0":"译文"}'}),event('text',{id:'one',text:'{"0":"译文"}'}),event('step_finish',{})].join('\n'))).toBe('{"0":"译文"}');
 for(const output of ['plain text','[]','{"0":"译文"}','{"type":"text","part":{}}',event('step_start',{}),event('error',{message:'SECRET-FIXTURE'}),event('tool_use',{text:'not dictionary'})])expect(()=>parseOpencodeOutput(output)).toThrow();
 expect(()=>parseOpencodeOutput('{"type":"error","error":{"message":"SECRET-FIXTURE"}}')).toThrow('已有词典保持不变');
 expect(readCliOptions({kind:'opencode'}).kind).toBe('opencode');
});

test('Ollama checks installed models before run and stops on unavailable models without triggering a pull',async()=>{
 const runner=vi.fn(async(_run:CliRun)=>'{"0":"译文 ⟦BA0⟧"}');
 await localCliTransport({...options(),kind:'ollama'},'qwen3:8b',runner)(body,new AbortController().signal);
 expect(runner.mock.calls.map(([run])=>run.args)).toEqual([['show','qwen3:8b'],['run','qwen3:8b']]);
 runner.mockReset();runner.mockRejectedValue(new Error('unavailable'));
 await expect(localCliTransport({...options(),kind:'ollama'},'missing',runner)(body,new AbortController().signal)).rejects.toThrow('模型不可用');expect(runner).toHaveBeenCalledOnce();
});
test('transport snapshots options; failure, malformed request and cancellation clean up',async()=>{
 const cli=options();let cwd='';const runner=vi.fn(async(run:CliRun)=>{cwd=run.cwd;expect(run.timeoutMs).toBe(180000);throw new Error('fixture failure');});
 const transport=localCliTransport(cli,'',runner);cli.timeoutSeconds=15;
 await expect(transport(body,new AbortController().signal)).rejects.toThrow('fixture failure');expect((await stat(cwd)).isDirectory()).toBe(true);
 await expect(transport({},new AbortController().signal)).rejects.toThrow('请求格式');
 const c=new AbortController();c.abort();await expect(transport(body,c.signal)).rejects.toMatchObject({name:'AbortError'});expect(runner).toHaveBeenCalledOnce();
});
test('real subprocess safely passes Unicode stdin and environment, without shell evaluation',async()=>{
 const cwd=await directory(),input='中文 ⟦BA0⟧ ; $(not-a-command) & "quotes"';
 vi.stubEnv('NODE_OPTIONS','--this-must-not-be-inherited');vi.stubEnv('CLAUDECODE','parent');vi.stubEnv('TRANSLATOR_FIXTURE','preserved');
 const script='let s="";process.stdin.setEncoding("utf8");process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>process.stdout.write(JSON.stringify({s,node:process.env.NODE_OPTIONS,parent:process.env.CLAUDECODE,env:process.env.TRANSLATOR_FIXTURE})));';
 const result=await runCliProcess({executable:process.execPath,args:['-e',script],cwd,input,timeoutMs:5000},new AbortController().signal);
 expect(JSON.parse(result)).toEqual({s:input,env:'preserved'});
});
test('real subprocess final-file mode ignores diagnostic stdout',async()=>{
 const cwd=await directory(),outputFile=join(cwd,'result.txt');
 const text=await runCliProcess({executable:process.execPath,args:['-e','require("fs").writeFileSync(process.argv[1],"final answer");console.log("not the answer")',outputFile],cwd,input:'',timeoutMs:5000,outputFile},new AbortController().signal);
 expect(text).toBe('final answer');
});
test('real subprocess errors never expose arbitrary stderr or credentials',async()=>{
 const cwd=await directory();
 await expect(runCliProcess({executable:process.execPath,args:['-e','console.error("SECRET DIAGNOSTICS");process.exit(7)'],cwd,input:'',timeoutMs:5000},new AbortController().signal)).rejects.toThrow('退出码 7');
 await expect(runCliProcess({executable:join(cwd,'missing.exe'),args:[],cwd,input:'',timeoutMs:5000},new AbortController().signal)).rejects.toThrow('无法启动');
});
test('real subprocess rejects oversized stdout and missing or oversized final files',async()=>{
 const cwd=await directory(),outputFile=join(cwd,'result.txt');
 await expect(runCliProcess({executable:process.execPath,args:['-e','process.stdout.write("x".repeat(600000))'],cwd,input:'',timeoutMs:5000},new AbortController().signal)).rejects.toThrow('输出过大');
 await expect(runCliProcess({executable:process.execPath,args:['-e',''],cwd,input:'',timeoutMs:5000,outputFile},new AbortController().signal)).rejects.toThrow('没有生成');
 await writeFile(outputFile,'x'.repeat(600000));
 await expect(runCliProcess({executable:process.execPath,args:['-e',''],cwd,input:'',timeoutMs:5000,outputFile},new AbortController().signal)).rejects.toThrow('输出过大');
});
test('real subprocess timeout and cancellation stop the child before it can write late output',async()=>{
 const cwd=await directory(),late=join(cwd,'late.txt'),args=['-e','setTimeout(()=>require("fs").writeFileSync(process.argv[1],"late"),1500);setInterval(()=>{},1000)',late];
 await expect(runCliProcess({executable:process.execPath,args,cwd,input:'',timeoutMs:100},new AbortController().signal)).rejects.toThrow('超时');
 const controller=new AbortController();const promise=runCliProcess({executable:process.execPath,args,cwd,input:'',timeoutMs:5000},controller.signal);setTimeout(()=>controller.abort(),100);
 await expect(promise).rejects.toMatchObject({name:'AbortError'});await expect(readFile(late)).rejects.toThrow();
});
test('CLI detection invokes only --version and does not need a model or credentials',async()=>{
 const result=await detectCli(options(),new AbortController().signal);expect(result.executable).toBeTruthy();expect(result.version).toMatch(/^v\d+/);
});
