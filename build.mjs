import { build } from 'esbuild';
import { mkdir, copyFile,readFile,writeFile,rm } from 'node:fs/promises';
const manifest=JSON.parse(await readFile('manifest.json','utf8'));
if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.id))throw new Error('Invalid plugin ID');
const output=`dist/${manifest.id}`;
// dist is generated output only; remove previous-version packages before rebuilding.
await rm('dist',{recursive:true,force:true});
await mkdir(output, { recursive: true });
const license=await readFile('LICENSE','utf8');
const acornLicense=await readFile('node_modules/acorn/LICENSE','utf8');
const hashesLicense=await readFile('node_modules/@noble/hashes/LICENSE','utf8');
const tomlLicense=await readFile('node_modules/smol-toml/LICENSE','utf8');
const result=await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2022', 'safari15.6', 'chrome100'],
  metafile: true,
  banner: {js: `/*! ${manifest.name}\n${license}\nBundled Acorn (https://github.com/acornjs/acorn):\n${acornLicense}\nBundled @noble/hashes (https://github.com/paulmillr/noble-hashes):\n${hashesLicense}\nBundled smol-toml (https://github.com/squirrelchat/smol-toml):\n${tomlLicense}*/`},
  external: ['obsidian', 'node:child_process', 'node:fs/promises', 'node:path', 'node:os', 'node:crypto', 'electron', '@electron/remote'],
  outfile: `${output}/main.js`
});
await writeFile('dist/build-meta.json',JSON.stringify(result.metafile,null,2)+'\n');
for (const name of ['manifest.json', 'styles.css']) await copyFile(name, `${output}/${name}`);
