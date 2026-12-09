import {Modal,Setting,getLanguage,type App} from 'obsidian';
import {createUiTranslator} from './i18n';
import {languageName} from './locale';
const tr=createUiTranslator(()=>getLanguage());
export interface DictionaryRow {source:string;role:string;translation:string;manual:boolean;conflicting?:boolean}
const roleNames:Record<string,string>={'':'通用（未指定角色）',action:'按钮／菜单',option:'选项',description:'说明',heading:'标题',tab:'标签页',label:'标签',placeholder:'占位提示',tooltip:'提示'};
/** No model calls: only the selected source/role and the user's explicit replacement leave this modal. */
export function editDictionary(app:App,name:string,language:string,entries:DictionaryRow[],save:(row:DictionaryRow,value:string)=>Promise<void>,signal:AbortSignal):Promise<void>{
 return new Promise(resolve=>{
  class DictionaryModal extends Modal {
   private closed=false;
   onOpen(){
    this.setTitle(tr('修正译文'));this.contentEl.dataset.baIgnore='';this.contentEl.addClass('ba-dictionary-editor');this.contentEl.closest('.modal')?.classList.add('ba-prompt-modal');
    this.contentEl.createEl('p',{cls:'ba-settings-note',text:tr`${name} · ${languageName(language)}`});
    this.contentEl.createEl('p',{cls:'ba-settings-note',text:tr('修改范围为同一插件、同一原文和同一角色，不限于单个按钮。通用词条适用于未单独修正的角色。手动修正离线保存，后续自动翻译不会覆盖。')});
    const search=this.contentEl.createEl('input',{cls:'ba-dictionary-search',attr:{type:'search',placeholder:tr('搜索原文或译文'),'aria-label':tr('搜索原文或译文')}});
    const list=this.contentEl.createEl('select',{cls:'ba-dictionary-list',attr:{size:'7','aria-label':tr('选择词条')}});
    const source=this.contentEl.createEl('pre',{cls:'ba-dictionary-source',attr:{'aria-label':tr('原文')}});
    const role=this.contentEl.createEl('p',{cls:'ba-settings-note'});
    const editor=this.contentEl.createEl('textarea',{cls:'ba-dictionary-value',attr:{'aria-label':tr('译文')}});editor.spellcheck=false;
    const feedback=this.contentEl.createEl('p',{cls:'ba-service-feedback',attr:{'aria-live':'polite'}});
    let selected:DictionaryRow|undefined,saving=false;
    const select=()=>{selected=entries[Number(list.value)];source.textContent=selected?.source??'';role.textContent=selected?tr(roleNames[selected.role]??selected.role)+(selected.manual?' · '+tr('已手动修正'):''):'';editor.value=selected?.translation??'';editor.disabled=!selected;saveButton?.setDisabled(!selected||saving);feedback.textContent=selected?.conflicting?tr('此词条在不同位置有多个译文，未预选。保存将统一修正同一原文和角色。'):'';};
    const render=()=>{const previous=selected,query=search.value.toLocaleLowerCase();list.replaceChildren();entries.forEach((entry,index)=>{if(![entry.source,entry.translation,tr(roleNames[entry.role]??entry.role)].some(text=>text.toLocaleLowerCase().includes(query)))return;list.createEl('option',{text:entry.source+' · '+tr(roleNames[entry.role]??entry.role),attr:{value:String(index)}});});list.value=previous&&[...list.options].some(option=>option.value===String(entries.indexOf(previous)))?String(entries.indexOf(previous)):list.options[0]?.value??'';if(!list.options.length){selected=undefined;source.textContent='';role.textContent='';editor.value='';editor.disabled=true;saveButton?.setDisabled(true);feedback.textContent=tr('没有匹配的词条');}else select();};
    search.addEventListener('input',render);list.addEventListener('change',select);
    let saveButton:import('obsidian').ButtonComponent|undefined;
    new Setting(this.contentEl).addButton(b=>b.setButtonText(tr('关闭')).onClick(()=>this.close())).addButton(b=>{saveButton=b;b.setButtonText(tr('保存修正')).setCta().onClick(async()=>{
     if(!selected||saving||signal.aborted)return;const row=selected,value=editor.value;saving=true;search.disabled=list.disabled=editor.disabled=true;b.setDisabled(true);feedback.textContent=tr('正在保存…');
     try{await save(row,value);row.translation=value;row.manual=true;row.conflicting=false;if(!this.closed){role.textContent=tr(roleNames[row.role]??row.role)+' · '+tr('已手动修正');feedback.textContent=tr('修正已保存，未调用模型');}}
     catch(error){if(!this.closed)feedback.textContent=tr((error as Error).message);}
     finally{saving=false;if(!this.closed){search.disabled=list.disabled=editor.disabled=false;b.setDisabled(!selected);}}
    });});render();
   }
   onClose(){this.closed=true;signal.removeEventListener('abort',cancel);resolve();}
  }
  const modal=new DictionaryModal(app),cancel=()=>modal.close();if(signal.aborted){resolve();return;}signal.addEventListener('abort',cancel,{once:true});modal.open();
 });
}
