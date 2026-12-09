import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir,homedir} from 'node:os';
const require=createRequire(import.meta.url);
const bundle=await build({entryPoints:['src/local-cli.ts'],bundle:true,write:false,platform:'node',format:'cjs',external:['obsidian']});
const module={exports:{}};
runInNewContext(bundle.outputFiles[0].text,{module,exports:module.exports,process,Buffer,AbortController,DOMException,window:{setTimeout,clearTimeout},require:name=>name==='obsidian'?{Platform:{isDesktopApp:true,isMobile:false}}:require(name)});
const cli=module.exports;
const results=[];
for(const kind of ['claude','codex']){
 const options={...cli.defaultCli(),kind};
 const found=await cli.detectCli(options,new AbortController().signal);
 const cwd=await mkdtemp(join(tmpdir(),'translator-help-check-'));
 try{
  // --help always exits before authentication, model requests or translation.
  const args=cli.cliArguments(kind,'',join(cwd,'unused-result.txt'));let disabledMcpServers=0;
  if(kind==='codex'){
   const path=join(process.env.CODEX_HOME||join(homedir(),'.codex'),'config.toml');let config='';
   try{config=await readFile(path,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
   const guards=cli.codexSafetyArguments(config);disabledMcpServers=guards.length/2;args.splice(args.length-1,0,...guards);
  }
  const help=await cli.runCliProcess({executable:found.executable,args:[...args,'--help'],cwd,input:'',timeoutMs:10000},new AbortController().signal);
  if(!/Usage:/.test(help))throw new Error(kind+' did not return command help');
  results.push({kind,...found,argumentHelpCheck:true,...kind==='codex'?{disabledMcpServers,providerConfigPreserved:!args.includes('--ignore-user-config')}:{},translationRequested:false});
 }finally{await rm(cwd,{recursive:true,force:true});}
}
console.log(JSON.stringify(results,null,2));
