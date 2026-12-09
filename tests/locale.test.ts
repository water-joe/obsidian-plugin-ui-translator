import {test,expect,vi} from 'vitest';
vi.mock('obsidian',()=>({requestUrl:vi.fn()}));
import {requestUrl} from 'obsidian';
import {languageId,resolveLanguage,languageKey,languageName,languagePrompt,providerLanguage} from '../src/locale';
import {translateUi} from '../src/i18n';
import {english} from '../src/ui-english';
import {defaultProfile,serviceTransport} from '../src/services';
import {defaults,loadPreferences} from '../src/preferences';

test('target language follows Obsidian, allows an override, and preserves Chinese dictionary keys',()=>{
 expect(defaults().targetLanguage).toBe('auto');
 for(const locale of ['zh','zh-CN','zh_Hans'])expect(resolveLanguage('auto',locale)).toBe('zh');
 expect(resolveLanguage('auto','zh-TW')).toBe('zh-TW');
 expect(resolveLanguage('auto','pt_BR')).toBe('pt-BR');
 expect(resolveLanguage('auto','fr-CA')).toBe('fr');
 expect(resolveLanguage('auto','unknown')).toBe('en');
 expect(resolveLanguage('ja','zh')).toBe('ja');
 expect(languageKey('zh')).toBe('简体中文');expect(languageKey('ja')).toBe('ja');
 expect(languageId('繁体中文')).toBe('zh-TW');expect(languageId('__proto__')).toBeUndefined();
 expect(languageName('fr')).toBe('Français');expect(languagePrompt('zh-TW')).toBe('Traditional Chinese');
});
test('own UI follows Obsidian rather than the selected translation target, with English fallback',()=>{
 expect(translateUi('zh','目标语言')).toBe('目标语言');
 expect(translateUi('en','目标语言')).toBe('Target language');
 expect(translateUi('ja','目标语言')).toBe('Target language');
 expect(translateUi('en','已保存 3 条；新增翻译 2 条')).toBe('Saved 3 entries; translated 2 new entries');
 expect(translateUi('zh','已保存 3 条；新增翻译 2 条')).toBe('已保存 3 条；新增翻译 2 条');
});
test('translation labels and theme descriptions remain target-neutral with English fallback',()=>{
 expect(Object.keys(english).join('\n')).not.toContain('汉化');
 for(const source of ['插件翻译管理','当前主题翻译','翻译','未翻译','主题翻译进行中']){
  expect(translateUi('zh',source)).toBe(source);
  expect(translateUi('en',source)).toBe(english[source]);expect(english[source]).toBeTruthy();
 }
 expect(translateUi('en','当前使用默认主题，无可翻译的主题设置。')).toBe('The default theme has no settings to translate.');
 const tr=(parts:TemplateStringsArray,...values:unknown[])=>translateUi('en',parts,...values);
 expect(tr`将当前主题在 Style Settings 中的标题、说明和选项翻译为 ${'日本語'}。`).toBe("Translate the current theme's Style Settings headings, descriptions and options into 日本語.");
 expect(translateUi('en','正在翻译主题：已完成 3/12 条')).toBe('Translating theme: 3/12 entries complete');
 expect(translateUi('en','正在翻译：已完成 3/12 条')).toBe('Translating: 3/12 entries complete');
});
test('saved target overrides persist; old and invalid preferences default to following Obsidian',async()=>{
 const load=(targetLanguage:unknown)=>loadPreferences({loadData:async()=>({schemaVersion:1,targetLanguage,profiles:{}}),saveData:vi.fn()},vi.fn());
 expect((await load('ja')).targetLanguage).toBe('ja');expect((await load(undefined)).targetLanguage).toBe('auto');
 expect((await load('__proto__')).targetLanguage).toBe('auto');
});
test('DeepL uses the selected target code; unsupported DeepLX targets fail before any request',async()=>{
 vi.mocked(requestUrl).mockReset();
 vi.mocked(requestUrl).mockResolvedValue({status:200,json:{translations:[{text:'Bonjour'}]}} as any);
 const body={messages:[{role:'user',content:JSON.stringify([{id:'0',text:'Hello'}])}]};
 await serviceTransport('deepl',{...defaultProfile('deepl'),apiKey:'FIXTURE'},'fr')(body,new AbortController().signal);
 const params=vi.mocked(requestUrl).mock.calls[0][0];if(typeof params==='string'||typeof params.body!=='string')throw new Error('Expected a structured JSON request');
 expect(JSON.parse(params.body)).toEqual({text:['Hello'],target_lang:'FR'});
 vi.mocked(requestUrl).mockClear();
 await expect(serviceTransport('deeplx',defaultProfile('deeplx'),'zh-TW')(body,new AbortController().signal)).rejects.toThrow('does not support');
 expect(requestUrl).not.toHaveBeenCalled();expect(providerLanguage('en-GB','deepl')).toBe('EN-GB');
});
