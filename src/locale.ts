/** Stable language ids, display names and provider codes are intentionally separate. */
export const targetLanguages = {
 'zh':{name:'简体中文',prompt:'Simplified Chinese',deepl:'ZH-HANS',deeplx:'ZH'},
 'zh-TW':{name:'繁體中文',prompt:'Traditional Chinese',deepl:'ZH-HANT',deeplx:''},
 'en':{name:'English',prompt:'English',deepl:'EN-US',deeplx:'EN'},
 'en-GB':{name:'English (UK)',prompt:'British English',deepl:'EN-GB',deeplx:'EN'},
 'ja':{name:'日本語',prompt:'Japanese',deepl:'JA',deeplx:'JA'},
 'ko':{name:'한국어',prompt:'Korean',deepl:'KO',deeplx:'KO'},
 'fr':{name:'Français',prompt:'French',deepl:'FR',deeplx:'FR'},
 'de':{name:'Deutsch',prompt:'German',deepl:'DE',deeplx:'DE'},
 'es':{name:'Español',prompt:'Spanish',deepl:'ES',deeplx:'ES'},
 'it':{name:'Italiano',prompt:'Italian',deepl:'IT',deeplx:'IT'},
 'pt':{name:'Português',prompt:'Portuguese',deepl:'PT-PT',deeplx:'PT'},
 'pt-BR':{name:'Português (Brasil)',prompt:'Brazilian Portuguese',deepl:'PT-BR',deeplx:'PT'},
 'ru':{name:'Русский',prompt:'Russian',deepl:'RU',deeplx:'RU'},
 'uk':{name:'Українська',prompt:'Ukrainian',deepl:'UK',deeplx:'UK'},
 'nl':{name:'Nederlands',prompt:'Dutch',deepl:'NL',deeplx:'NL'},
 'pl':{name:'Polski',prompt:'Polish',deepl:'PL',deeplx:'PL'},
 'cs':{name:'Čeština',prompt:'Czech',deepl:'CS',deeplx:'CS'},
 'da':{name:'Dansk',prompt:'Danish',deepl:'DA',deeplx:'DA'},
 'sv':{name:'Svenska',prompt:'Swedish',deepl:'SV',deeplx:'SV'},
 'no':{name:'Norsk',prompt:'Norwegian Bokmål',deepl:'NB',deeplx:'NB'},
 'fi':{name:'Suomi',prompt:'Finnish',deepl:'FI',deeplx:'FI'},
 'tr':{name:'Türkçe',prompt:'Turkish',deepl:'TR',deeplx:'TR'},
 'id':{name:'Bahasa Indonesia',prompt:'Indonesian',deepl:'ID',deeplx:'ID'},
 'ar':{name:'العربية',prompt:'Arabic',deepl:'AR',deeplx:'AR'},
 'he':{name:'עברית',prompt:'Hebrew',deepl:'',deeplx:''},
 'hi':{name:'हिन्दी',prompt:'Hindi',deepl:'',deeplx:''},
 'th':{name:'ไทย',prompt:'Thai',deepl:'',deeplx:''},
 'vi':{name:'Tiếng Việt',prompt:'Vietnamese',deepl:'',deeplx:''},
 'hu':{name:'Magyar',prompt:'Hungarian',deepl:'HU',deeplx:'HU'},
 'ro':{name:'Română',prompt:'Romanian',deepl:'RO',deeplx:'RO'},
 'bg':{name:'Български',prompt:'Bulgarian',deepl:'BG',deeplx:'BG'},
 'sk':{name:'Slovenčina',prompt:'Slovak',deepl:'SK',deeplx:'SK'},
 'sl':{name:'Slovenščina',prompt:'Slovenian',deepl:'SL',deeplx:'SL'},
 'el':{name:'Ελληνικά',prompt:'Greek',deepl:'EL',deeplx:'EL'},
 'et':{name:'Eesti',prompt:'Estonian',deepl:'ET',deeplx:'ET'},
 'lv':{name:'Latviešu',prompt:'Latvian',deepl:'LV',deeplx:'LV'},
 'lt':{name:'Lietuvių',prompt:'Lithuanian',deepl:'LT',deeplx:'LT'},
 'fa':{name:'فارسی',prompt:'Persian',deepl:'',deeplx:''},
 'ms':{name:'Bahasa Melayu',prompt:'Malay',deepl:'',deeplx:''},
 'ca':{name:'Català',prompt:'Catalan',deepl:'',deeplx:''},
 'eu':{name:'Euskara',prompt:'Basque',deepl:'',deeplx:''},
 'sq':{name:'Shqip',prompt:'Albanian',deepl:'',deeplx:''},
 'sr':{name:'Српски',prompt:'Serbian',deepl:'',deeplx:''},
 'be':{name:'Беларуская',prompt:'Belarusian',deepl:'',deeplx:''},
} as const;
export type LanguageId=keyof typeof targetLanguages;
export type LanguagePreference='auto'|LanguageId;
export function languageId(value:unknown):LanguageId|undefined{
 if(typeof value!=='string')return;
 const aliases:Record<string,LanguageId>={'简体中文':'zh','繁體中文':'zh-TW','繁体中文':'zh-TW','zh-cn':'zh','zh-hans':'zh','zh-hant':'zh-TW','zh-tw':'zh-TW','en-us':'en','en-gb':'en-GB','pt-br':'pt-BR','nb':'no'};
 const normalized=value.trim().replace(/_/g,'-').toLowerCase();
 return aliases[normalized]??Object.keys(targetLanguages).find(id=>id.toLowerCase()===normalized) as LanguageId|undefined;
}
export function resolveLanguage(preference:LanguagePreference,appLanguage:string):LanguageId{
 return preference==='auto'?(languageId(appLanguage)??languageId(appLanguage.split(/[-_]/)[0])??'en'):preference;
}
/** Preserve the original Simplified Chinese storage key and checkpoint filenames. */
export function languageKey(id:LanguageId):string{return id==='zh'?'简体中文':id;}
export function languageName(value:string):string{const id=languageId(value);return id?targetLanguages[id].name:value;}
export function languagePrompt(value:string):string{const id=languageId(value);return id?targetLanguages[id].prompt:value;}
export function providerLanguage(value:string,provider:'deepl'|'deeplx'):string{
 const id=languageId(value),code=id?targetLanguages[id][provider]:'';
 if(!code)throw new Error(`${provider==='deepl'?'DeepL':'DeepLX'} does not support the selected target language in this plugin. Choose an AI translation service or another language.`);
 return code;
}
