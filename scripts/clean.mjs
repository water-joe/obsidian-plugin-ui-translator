import {rm} from 'node:fs/promises';
const testOnly=process.argv[2]==='test';
if(process.argv.length>3||process.argv[2]&&!testOnly)throw new Error('Use: node scripts/clean.mjs [test]');
for(const dir of testOnly?['tests/artifacts','coverage']:['dist','tests/artifacts','coverage']){
 await rm(dir,{recursive:true,force:true});console.log('Removed generated directory: '+dir);
}
