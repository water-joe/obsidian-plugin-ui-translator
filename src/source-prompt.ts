import {Modal,Setting,getLanguage,type App} from 'obsidian';
import {createUiTranslator} from './i18n';
import {languageName} from './locale';
import {defaultSourceInstructions,dictionarySystemPrompt,sourceDictionaryRequest,type SourceDictionaryInput} from './source-dictionary';
const tr=createUiTranslator(()=>getLanguage());

/** Viewing/editing the prompt never starts a process or sends source to a model. */
export function confirmSourcePrompt(app:App,input:SourceDictionaryInput,cli:string,model:string,signal:AbortSignal):Promise<string|undefined>{
 return new Promise(resolve=>{
  class PromptModal extends Modal {
   private accepted?:string;
   onOpen(){
    this.setTitle(tr('源码生成词典'));
    this.contentEl.dataset.baIgnore='';this.contentEl.addClass('ba-source-prompt');
    this.contentEl.closest('.modal')?.classList.add('ba-prompt-modal');
    const header=this.contentEl.createDiv({cls:'ba-prompt-header'});
    header.createDiv({cls:'ba-prompt-plugin',text:input.plugin.name});
    header.createDiv({cls:'ba-prompt-subtitle',text:tr`${cli} · ${model||tr('CLI 默认模型')} → ${languageName(input.language)}`});
    header.createEl('p',{text:tr('先检查提示词，确认后才会调用模型。译文写入离线词典，原 JS 不变。')});
    const editorArea=this.contentEl.createDiv({cls:'ba-prompt-editor-area'});
    const toolbar=editorArea.createDiv({cls:'ba-prompt-toolbar'});
    toolbar.createEl('label',{text:tr('Prompt（可编辑）'),attr:{for:'ba-source-instructions'}});
    new Setting(toolbar).addButton(b=>b.setButtonText(tr('恢复默认 Prompt')).onClick(()=>{editor.value=defaultSourceInstructions(input.language);update();}));
    const editor=editorArea.createEl('textarea',{cls:'ba-prompt-editor',attr:{id:'ba-source-instructions','aria-label':tr('Prompt（可编辑）')}});editor.value=defaultSourceInstructions(input.language);editor.spellcheck=false;
    const disclosure=this.contentEl.createDiv({cls:'ba-prompt-disclosure'});
    disclosure.createEl('strong',{text:tr`完整 JS 源码 · ${input.source.length} 字符`});
    disclosure.createEl('p',{text:tr('确认后将发送完整源码和已有词典，可能计费。源码可能包含敏感常量，CLI 会话也可能保留请求；超出模型容量时请改用词条翻译。')});
    disclosure.createEl('p',{text:tr('本地规则先提取候选并匹配已有译文，CLI 再审查 results、结合源码查漏，只返回需要新增或修正的译文。手动修正不覆盖；省略项保留原词典。')});
    const inspections=this.contentEl.createDiv({cls:'ba-prompt-inspections'});
    const local=inspections.createEl('details',{cls:'ba-source-results'});local.createEl('summary',{text:tr`本地规则结果（${input.results?.length??0} 条，只读）`});
    const results=local.createEl('pre');local.addEventListener('toggle',()=>{if(local.open)results.textContent=JSON.stringify(input.results??[],null,2);});
    const system=inspections.createEl('details');system.createEl('summary',{text:tr('系统提示词（只读）')});system.createEl('pre',{text:dictionarySystemPrompt});
    const feedback=this.contentEl.createEl('p',{cls:'ba-service-feedback',attr:{'aria-live':'polite'}});
    const serialize=()=>sourceDictionaryRequest(input,editor.value);
    const update=()=>{feedback.textContent='';};
    editor.addEventListener('input',update);
    const footer=this.contentEl.createDiv({cls:'ba-prompt-footer'});
    new Setting(footer).addButton(b=>b.setButtonText(tr('取消')).onClick(()=>this.close())).addButton(b=>b.setButtonText(tr('确认并生成词典')).setCta().onClick(()=>{
     try{serialize();this.accepted=editor.value;this.close();}catch(error){feedback.textContent=tr((error as Error).message);}
    }));
   }
   onClose(){signal.removeEventListener('abort',cancel);resolve(signal.aborted?undefined:this.accepted);}
  }
  const modal=new PromptModal(app);const cancel=()=>modal.close();
  if(signal.aborted){resolve(undefined);return;}
  signal.addEventListener('abort',cancel,{once:true});modal.open();
 });
}
