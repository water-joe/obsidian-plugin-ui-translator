import {Modal,Setting,getLanguage,type App} from 'obsidian';
import {createUiTranslator} from './i18n';
import type {ScopedUiRule} from './catalog';
import {pageDecisionInstructions,pageDecisionRequest,pageDecisionSystem,pageDecisionLabel,type PageDecisionInput} from './page-decisions';
import {pageSurfaceName} from './page-target';
const tr=createUiTranslator(()=>getLanguage());
const roles:Record<string,string>={action:'按钮／菜单',option:'选项',description:'说明',heading:'标题',tab:'标签页',label:'标签',placeholder:'占位提示',tooltip:'提示'};
function capturedInformation(root:HTMLElement,input:PageDecisionInput){
 const section=root.createEl('details',{cls:'ba-captured-info'});section.open=true;
 section.createEl('summary',{text:tr`已采集的信息（${input.candidates.length} 条）`});
 section.createEl('p',{cls:'ba-settings-note',text:tr('以下是将交给 CLI 审校的界面信息。展开词条可查看位置和上下文；请检查是否包含不应发送的内容。')});
 const search=section.createEl('input',{cls:'ba-captured-search',attr:{type:'search',placeholder:tr('搜索采集信息'),'aria-label':tr('搜索采集信息')}});
 const list=section.createDiv({cls:'ba-captured-list'}),results=new Map(input.results.map(result=>[result.id,result]));
 const rows=input.candidates.map(candidate=>{
  const result=results.get(candidate.id),row=list.createEl('details',{cls:'ba-captured-entry'});
  row.createEl('summary',{text:tr(roles[candidate.role]??candidate.role)+' · '+candidate.text});
  const fields=row.createEl('dl');
  const field=(name:string,value:string)=>{fields.createEl('dt',{text:tr(name)});fields.createEl('dd',{text:value});};
  field('原文',candidate.text);field('已有译文',result?.translation??tr('尚无译文'));
  if(result?.manual)field('状态',tr('已手动修正'));
  field('位置',candidate.selector);field('文字属性',candidate.attribute??'text');
  field('附近标题',candidate.context?.headings.join(' / ')||tr('无'));
  field('附近说明',candidate.context?.descriptions.join('\n')||tr('无'));
  return {row,text:[candidate.text,candidate.selector,candidate.attribute??'text',tr(roles[candidate.role]??candidate.role),result?.translation,result?.manual?tr('已手动修正'):'',...candidate.context?.headings??[],...candidate.context?.descriptions??[]].join('\n').toLocaleLowerCase()};
 });
 const empty=section.createEl('p',{text:tr('没有匹配的词条'),attr:{'aria-live':'polite'}});empty.hidden=rows.length>0;
 search.addEventListener('input',()=>{const query=search.value.trim().toLocaleLowerCase();for(const {row,text} of rows)row.hidden=!text.includes(query);empty.hidden=rows.some(({row})=>!row.hidden);});
}

export function confirmPageRequest(app:App,input:PageDecisionInput,signal:AbortSignal):Promise<string|undefined>{
 return new Promise(resolve=>{
  class RequestModal extends Modal {
   private accepted?:string;
   onOpen(){
    this.setTitle(tr('补翻当前界面'));this.contentEl.dataset.baIgnore='';this.contentEl.addClass('ba-source-prompt');this.contentEl.closest('.modal')?.classList.add('ba-prompt-modal');
    this.contentEl.createEl('p',{text:`${input.plugin.name} · ${pageSurfaceName(input.surface)} · ${input.candidates.length} · ${input.capturedAt}`});
    this.contentEl.createEl('p',{text:tr('CLI 将审查已有译文，判断保留、补录、修正或跳过；手动修正优先保护。')});
    this.contentEl.createEl('p',{text:tr('仅发送已采集的界面候选、位置、邻近标题说明和已有译文，不发送源码、笔记正文或输入值。确认后可能计费；CLI 会话可能保留请求。')});
    this.contentEl.createEl('p',{text:tr('模型返回后还需预览确认，才会保存和应用。无法唯一定位的候选不发送。')});
    capturedInformation(this.contentEl,input);
    const editorArea=this.contentEl.createDiv({cls:'ba-prompt-editor-area'});
    const toolbar=editorArea.createDiv({cls:'ba-prompt-toolbar'});
    toolbar.createEl('label',{text:tr('Prompt（可编辑）'),attr:{for:'ba-page-instructions'}});
    new Setting(toolbar).addButton(b=>b.setButtonText(tr('恢复默认 Prompt')).onClick(()=>{editor.value=pageDecisionInstructions(input.language);update();}));
    editorArea.createEl('p',{cls:'ba-settings-note',text:tr('这段提示词用于指导 CLI 审校上方已采集的信息。可补充术语、语气或保留原文等要求；不确定时可直接使用默认 Prompt。仅编辑不会调用模型。'),attr:{id:'ba-page-instructions-help'}});
    const editor=editorArea.createEl('textarea',{cls:'ba-prompt-editor',attr:{id:'ba-page-instructions','aria-label':tr('Prompt（可编辑）'),'aria-describedby':'ba-page-instructions-help'}});editor.value=pageDecisionInstructions(input.language);editor.spellcheck=false;
    const system=this.contentEl.createEl('details');system.createEl('summary',{text:tr('系统提示词（只读）')});system.createEl('pre',{text:pageDecisionSystem});
    const feedback=this.contentEl.createEl('p',{attr:{'aria-live':'polite'}});
    const update=()=>{try{pageDecisionRequest(input,editor.value);feedback.textContent='';}catch(error){feedback.textContent=tr((error as Error).message);}};
    editor.addEventListener('input',update);update();
    new Setting(this.contentEl).addButton(b=>b.setButtonText(tr('取消')).onClick(()=>this.close())).addButton(b=>b.setButtonText(tr('确认并生成决策')).setCta().onClick(()=>{try{pageDecisionRequest(input,editor.value);this.accepted=editor.value;this.close();}catch(error){feedback.textContent=tr((error as Error).message);}}));
   }
   onClose(){signal.removeEventListener('abort',cancel);resolve(signal.aborted?undefined:this.accepted);}
  }
  const modal=new RequestModal(app),cancel=()=>modal.close();if(signal.aborted){resolve(undefined);return;}signal.addEventListener('abort',cancel,{once:true});modal.open();
 });
}
export function confirmPageDecisions(app:App,input:PageDecisionInput,rules:ScopedUiRule[],signal:AbortSignal):Promise<boolean>{
 return new Promise(resolve=>{
  class PreviewModal extends Modal {
   private accepted=false;
   onOpen(){
    this.setTitle(tr('预览页面翻译决策'));this.contentEl.dataset.baIgnore='';this.contentEl.addClass('ba-source-prompt');this.contentEl.closest('.modal')?.classList.add('ba-prompt-modal');
    this.contentEl.createEl('p',{text:tr('请逐项检查。确认后仅保存到本地页面规则；手动修正优先，跳过项保留原文。页面结构或原文变化时不套用旧规则。')});
    this.contentEl.createEl('p',{text:(['保留','补录','修正','跳过'] as const).map(label=>`${tr(label)} ${rules.filter(rule=>pageDecisionLabel(input,rule)===label).length}`).join(' · ')});
    const list=this.contentEl.createDiv({cls:'ba-page-decisions'});
    for(const rule of rules){
     const candidate=input.candidates.find(c=>c.selector===rule.selector&&c.text===rule.source&&c.role===rule.role&&(c.attribute??'text')===rule.attribute),result=input.results.find(r=>r.id===candidate?.id);
     const row=list.createEl('details');row.createEl('summary',{text:`${tr(pageDecisionLabel(input,rule))} · ${rule.source} → ${rule.translation}`});
     row.createEl('pre',{text:JSON.stringify({previous:result?.translation??null,manual:result?.manual??false,selector:rule.selector,attribute:rule.attribute,role:rule.role,context:candidate?.context},null,2)});
    }
    new Setting(this.contentEl).addButton(b=>b.setButtonText(tr('取消')).onClick(()=>this.close())).addButton(b=>b.setButtonText(tr('确认保存并应用')).setCta().onClick(()=>{this.accepted=true;this.close();}));
   }
   onClose(){signal.removeEventListener('abort',cancel);resolve(!signal.aborted&&this.accepted);}
  }
  const modal=new PreviewModal(app),cancel=()=>modal.close();if(signal.aborted){resolve(false);return;}signal.addEventListener('abort',cancel,{once:true});modal.open();
 });
}
