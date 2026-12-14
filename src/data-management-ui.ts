import {Modal,Setting,Notice,getLanguage,type App} from 'obsidian';
import {createUiTranslator} from './i18n';
import {MAX_IMPORT_BYTES} from './data-management';

const tr=createUiTranslator(()=>getLanguage());
export type DataDeletion='dictionary'|'dictionaries'|'history'|'progress'|'all';
export function confirmDataAction(app:App,title:string,description:string,signal:AbortSignal):Promise<boolean>{
 return new Promise(resolve=>{
  class Confirmation extends Modal{
   accepted=false;
   onOpen(){this.setTitle(title);this.contentEl.dataset.baIgnore='';this.contentEl.createEl('p',{text:description});new Setting(this.contentEl).addButton(b=>b.setButtonText(tr('取消')).onClick(()=>this.close())).addButton(b=>b.setButtonText(tr('确认')).setCta().onClick(()=>{this.accepted=true;this.close();}));}
   onClose(){signal.removeEventListener('abort',cancel);resolve(this.accepted&&!signal.aborted);}
  }
  const modal=new Confirmation(app),cancel=()=>modal.close();if(signal.aborted){resolve(false);return;}signal.addEventListener('abort',cancel,{once:true});modal.open();
 });
}
export function chooseDictionaryFile(app:App,signal:AbortSignal):Promise<string|undefined>{
 return new Promise(resolve=>{
  class FilePicker extends Modal{
   raw?:string;
   onOpen(){
    this.setTitle(tr('导入词典'));this.contentEl.dataset.baIgnore='';this.contentEl.createEl('p',{text:tr('选择本插件导出的 JSON 文件（最多 20 MB）。下一步会预览数量，尚不写入数据。')});
    const input=this.contentEl.createEl('input',{attr:{type:'file',accept:'.json,application/json','aria-label':tr('选择词典文件')}});
    input.addEventListener('change',()=>{void (async()=>{
     const file=input.files?.[0];if(!file)return;
     if(file.size>MAX_IMPORT_BYTES){new Notice(tr('导入文件超过 20 MB'));return;}
     try{const raw=await file.text();if(!signal.aborted){this.raw=raw;this.close();}}catch{new Notice(tr('无法读取所选文件'));}
    })();});new Setting(this.contentEl).addButton(b=>b.setButtonText(tr('取消')).onClick(()=>this.close()));
   }
   onClose(){signal.removeEventListener('abort',cancel);resolve(signal.aborted?undefined:this.raw);}
  }
  const modal=new FilePicker(app),cancel=()=>modal.close();if(signal.aborted){resolve(undefined);return;}signal.addEventListener('abort',cancel,{once:true});modal.open();
 });
}
/** Portable desktop/mobile export. A visible vault file can be copied or shared by the user. */
export async function downloadDictionary(app:App,raw:string){
 const adapter=app.vault.adapter,directory='UI Translator exports';
 if(!await adapter.exists(directory))await adapter.mkdir(directory);
 const stamp=new Date().toISOString().replace(/[:.]/g,'-');let path=directory+'/dictionaries-'+stamp+'.json',suffix=1;
 while(await adapter.exists(path))path=`${directory}/dictionaries-${stamp}-${suffix++}.json`;
 await adapter.write(path,raw);return path;
}
