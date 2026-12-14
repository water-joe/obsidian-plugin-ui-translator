import { Platform, type DataAdapter } from 'obsidian';
import { sha256Hex } from './hash';

export interface TranslationFiles {
  read(name: string): Promise<string | undefined>;
  write(name: string, data: string): Promise<void>;
  list?():Promise<string[]>;
  remove?(name:string):Promise<void>;
}

function desktopRuntime() {
  if (!Platform.isDesktopApp) throw new Error('桌面存储在此设备不可用');
  if (Platform.isDesktop) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Load only after the desktop check.
    const fs = require('node:fs/promises') as typeof import('node:fs/promises');
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Load only after the desktop check.
    const paths = require('node:path') as typeof import('node:path');
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Load only after the desktop check.
    const os = require('node:os') as typeof import('node:os');
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Unique temporary files are a desktop-only storage detail.
    const {randomUUID} = require('node:crypto') as typeof import('node:crypto');
    return {fs, paths, os, randomUUID};
  }
  throw new Error('移动界面请使用 Obsidian 文件接口');
}

type WriteQueue = Map<string, Promise<void>>;
const desktopWrites: WriteQueue = new Map();
const mobileWrites = new WeakMap<DataAdapter, WriteQueue>();

/** Order writes to the same file, including across store instances; release idle entries. */
function queueWrite(queue: WriteQueue, path: string, write: () => Promise<void>): Promise<void> {
  const pending = (queue.get(path) ?? Promise.resolve()).catch(() => {}).then(write);
  queue.set(path, pending);
  const release = () => { if (queue.get(path) === pending) queue.delete(path); };
  void pending.then(release, release);
  return pending;
}

export function desktopTranslationFiles(directory: string): TranslationFiles {
  const {fs, paths, randomUUID} = desktopRuntime();
  const root = paths.resolve(directory);
  return {
    async list(){try{return (await fs.readdir(root,{withFileTypes:true})).filter(entry=>entry.isFile()).map(entry=>entry.name);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;return [];}},
    remove(name){return queueWrite(desktopWrites,paths.join(root,name),()=>fs.rm(paths.join(root,name),{force:true}));},
    async read(name) {
      try { return await fs.readFile(paths.join(root, name), 'utf8'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    },
    write(name, data) {
      const path = paths.join(root, name);
      return queueWrite(desktopWrites, path, async () => {
        await fs.mkdir(root, { recursive: true });
        const temporary = path + '.' + randomUUID() + '.pending';
        // Exclusive creation prevents interference with another process's temporary file.
        const handle = await fs.open(temporary, 'wx', 0o600);
        try {
          try { await handle.writeFile(data, 'utf8'); }
          finally { await handle.close(); }
          await fs.rename(temporary, path);
        } finally {
          await fs.rm(temporary, {force: true});
        }
      });
    },
  };
}

export function mobileTranslationFiles(adapter: DataAdapter, directory: string): TranslationFiles {
  let queue = mobileWrites.get(adapter);
  if (!queue) { queue = new Map(); mobileWrites.set(adapter, queue); }
  const writes = queue;
  return {
    async list(){if(!await adapter.exists(directory))return [];return (await adapter.list(directory)).files.map(path=>path.slice(directory.length+1));},
    remove(name){const path=directory+'/'+name;return queueWrite(writes,path,async()=>{if(await adapter.exists(path))await adapter.remove(path);});},
    async read(name) {
      const path = directory + '/' + name;
      if (await adapter.exists(path)) return adapter.read(path);
    },
    write(name, data) {
      const path = directory + '/' + name;
      return queueWrite(writes, path, async () => {
        if (await adapter.exists(path)) await adapter.process(path, () => data);
        else await adapter.write(path, data);
      });
    },
  };
}

/** Copy missing files on first read; never overwrite current data or modify the old installation. */
export function migratingTranslationFiles(current: TranslationFiles, previous: TranslationFiles[]): TranslationFiles {
  const operations: WriteQueue = new Map();
  return {
    async read(name) {
      let result: string | undefined;
      // A slow import must finish before a newer save, not overwrite it afterwards.
      await queueWrite(operations, name, async () => {
        result = await current.read(name);
        if (result !== undefined) return;
        for (const old of previous) {
          const data = await old.read(name);
          if (data === undefined) continue;
          await current.write(name, data);
          result = data;
          return;
        }
      });
      return result;
    },
    write: (name, data) => queueWrite(operations, name, () => current.write(name, data)),
  };
}

export interface SecretCipher { isEncryptionAvailable(): boolean; encryptString(value: string): Buffer; decryptString(value: Buffer): string }
function systemCipher(): SecretCipher {
  if (!Platform.isDesktopApp) throw new Error('旧版密钥只能在桌面端迁移');
  // Lazy desktop import: loading saved plaintext settings must not require Electron in tests.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Electron is available only inside the desktop host; load its cipher only for legacy encrypted settings.
  const cipher = (require('@electron/remote') as {safeStorage: SecretCipher}).safeStorage;
  if (!cipher?.isEncryptionAvailable()) throw new Error('系统加密不可用，未保存密钥；可关闭“记住 API Key”使用会话模式');
  return cipher;
}
/** Desktop-only; settings and OS-encrypted secrets stay outside every vault. */
export class SettingsStore {
  readonly directory: string;
  private files: TranslationFiles;
  private runtime = desktopRuntime();
  constructor(vaultIdentity: string, base?: string, private cipher = systemCipher) {
    const {paths, os} = this.runtime;
    const config = base ?? (process.env.APPDATA || paths.join(os.homedir(), '.config'));
    this.directory = paths.join(config, 'ObsidianBilingualAssistant', sha256Hex(vaultIdentity).slice(0, 20));
    this.files = desktopTranslationFiles(this.directory);
  }
  async load(): Promise<Record<string, unknown>> {
    const {fs, paths} = this.runtime;
    try {
      const data = JSON.parse(await fs.readFile(paths.join(this.directory, 'settings.json'), 'utf8')) as Record<string, unknown>;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
      const { encryptedApiKey, apiKey: _ignoredPlaintext, ...settings } = data;
      if (settings.rememberApiKey === true && typeof encryptedApiKey === 'string') {
        settings.apiKey = this.cipher().decryptString(Buffer.from(encryptedApiKey, 'base64'));
      }
      return settings;
    }
    catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw new Error('配置读取失败，原文件保留；请检查配置目录'); }
  }
  save(settings: Record<string, unknown>) {
    const { apiKey, encryptedApiKey: _ignored, ...safe } = settings;
    if (safe.rememberApiKey === true && typeof apiKey === 'string' && apiKey) {
      const cipher = this.cipher();
      if (!cipher.isEncryptionAvailable()) throw new Error('系统加密不可用，未保存密钥');
      safe.encryptedApiKey = cipher.encryptString(apiKey).toString('base64');
    }
    return this.files.write('settings.json', JSON.stringify(safe, null, 2));
  }
}
