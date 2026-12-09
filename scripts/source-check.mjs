import {readdir,readFile,lstat,access} from 'node:fs/promises';
import {dirname,resolve,relative} from 'node:path';
import {pathToFileURL} from 'node:url';

const rootFiles=['.gitattributes','.gitignore','package.json','package-lock.json','manifest.json','versions.json','LICENSE','THIRD-PARTY-NOTICES.md','README.md','CHANGELOG.md','RELEASE-CHECKLIST.md','build.mjs','styles.css','tsconfig.json','vitest.config.ts','eslint.config.mjs'];
/** The same source allowlist is used by the publication audit and clean-build reproduction. */
export async function sourceFiles(){
 const files=[...rootFiles];
 async function walk(dir){
  for(const entry of await readdir(dir,{withFileTypes:true})){
   const file=dir+'/'+entry.name;
   if(file==='tests/artifacts')continue;
   if(entry.isSymbolicLink())throw new Error('Source symlink is not allowed: '+file);
   if(entry.isDirectory())await walk(file);else files.push(file);
  }
 }
 for(const dir of ['src','tests','scripts','docs','.github'])await walk(dir);
 return files.sort();
}

async function check(){
 const files=await sourceFiles();
 for(const file of files){
  if(!(await lstat(file)).isFile())throw new Error('Missing source file: '+file);
  if(/(?:^|\/)(?:\.env(?:\..*)?|data\.json|translations\.json|credentials\.json|settings\.local\.json)$|\.(?:log|pending|zip)$/i.test(file))throw new Error('Private/generated file in source allowlist: '+file);
  const text=await readFile(file,'utf8');
  if(/\bsk-ant-[A-Za-z0-9_-]{30,}|\bghp_[A-Za-z0-9]{30,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text))throw new Error('Possible credential in '+file);
  if(/[A-Z]:[\\/](?:Users|Documents and Settings)[\\/]/i.test(text))throw new Error('Personal absolute path in '+file);
  if(file.endsWith('.md'))for(const match of text.matchAll(/!?\[[^\]]*\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g)){
   const target=match[1].split('#')[0];if(!target||/^[a-z][a-z\d+.-]*:/i.test(target))continue;
   const path=resolve(dirname(file),decodeURIComponent(target));
   if(relative(resolve('.'),path).startsWith('..'))throw new Error('Documentation link leaves source tree: '+file+' → '+target);
   try{await access(path);}catch{throw new Error('Broken documentation link: '+file+' → '+target);}
  }
 }
 console.log('Source publication checks passed: '+files.length+' allowlisted files.');
 console.log('Only this allowlist belongs in the public source repository; node_modules, dist and local test outputs do not.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await check();
