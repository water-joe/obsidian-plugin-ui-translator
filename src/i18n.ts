import {english} from './ui-english';
import {languageId} from './locale';
type Text=string|TemplateStringsArray;
const render=(format:string,values:unknown[])=>format.replace(/\{(\d+)\}/g,(_match,index:string)=>{const value=values[Number(index)];return typeof value==='string'||typeof value==='number'||typeof value==='boolean'?String(value):'';});
const escape=(text:string)=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const dynamic=Object.entries(english).filter(([source])=>/\{\d+\}/.test(source)).map(([source,target])=>({
 pattern:new RegExp('^'+source.split(/\{\d+\}/).map(escape).join('([\\s\\S]*?)')+'$'),target
}));
/** Obsidian controls our UI language; the independent target preference controls translated plugins. */
export function translateUi(locale:string,text:Text,...values:unknown[]):string{
 const source=typeof text==='string'?text:text.map((part,i)=>part+(i<text.length-1?`{${i}}`:'')).join('');
 if(languageId(locale)==='zh')return render(source,values);
 const target=english[source];if(target)return render(target,values);
 if(typeof text==='string')for(const format of dynamic){const match=format.pattern.exec(source);if(match)return render(format.target,match.slice(1));}
 return render(source,values);
}
export function createUiTranslator(readLanguage:()=>string){
 return (text:Text,...values:unknown[])=>{let language='en';try{language=readLanguage();}catch{/* Unsupported hosts use the English UI. */}return translateUi(language,text,...values);};
}
