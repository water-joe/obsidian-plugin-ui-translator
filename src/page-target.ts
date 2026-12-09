import {Modal,Setting,getLanguage,type App} from 'obsidian';
import {createUiTranslator} from './i18n';
import type {UiEntry} from './ui-context';
const tr=createUiTranslator(()=>getLanguage());
export interface CapturedPage {capturedAt:string;entries:UiEntry[];surface?:string;root?:HTMLElement;extraLabels?:string}
export const settingsSurface='settings';
/** The surface is local provenance, not a model-controlled selector or plugin claim. */
export function pageSurface(root:HTMLElement):string{
 if(root.matches('.menu'))return 'menu';
 if(root.matches('.workspace-leaf-content[data-type]'))return 'view:'+root.dataset.type;
 return 'dialog';
}
export function pageSurfaceName(surface=settingsSurface):string{
 return surface===settingsSurface?tr('设置页'):surface==='menu'?tr('菜单'):surface==='dialog'?tr('弹窗'):tr('插件面板');
}
export function choosePagePlugin(app:App,plugins:readonly {id:string;name:string}[],page:CapturedPage,signal:AbortSignal):Promise<string|undefined>{
 return new Promise(resolve=>{
  class OwnerModal extends Modal {
   private accepted?:string;
   onOpen(){
    this.setTitle(tr('选择当前界面所属插件'));this.contentEl.dataset.baIgnore='';
    this.contentEl.createEl('p',{text:tr('无法可靠判断该界面属于哪个插件。请确认后选择；取消不会调用 CLI。')});
    this.contentEl.createEl('p',{text:pageSurfaceName(page.surface)});
    this.contentEl.createEl('pre',{text:page.entries.slice(0,8).map(e=>e.text).join('\n')});
    let selected='';
    new Setting(this.contentEl).setName(tr('目标插件')).addDropdown(d=>{d.addOption('',tr('请选择插件'));for(const plugin of plugins)d.addOption(plugin.id,plugin.name);d.onChange(value=>{selected=value;});});
    new Setting(this.contentEl).addButton(b=>b.setButtonText(tr('取消')).onClick(()=>this.close())).addButton(b=>b.setButtonText(tr('确认目标界面')).setCta().onClick(()=>{if(plugins.some(p=>p.id===selected)){this.accepted=selected;this.close();}}));
   }
   onClose(){signal.removeEventListener('abort',cancel);resolve(signal.aborted?undefined:this.accepted);}
  }
  const modal=new OwnerModal(app),cancel=()=>modal.close();if(signal.aborted){resolve(undefined);return;}signal.addEventListener('abort',cancel,{once:true});modal.open();
 });
}
