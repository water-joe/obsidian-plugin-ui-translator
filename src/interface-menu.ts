import {Menu,type MenuItem} from 'obsidian';

/** Join a plugin's own menu, whether it uses Menu.forEvent or constructs a Menu.
 * The fallback is deferred until synchronous context-menu handlers have run.
 * Only the current context-menu event can contribute an item; other menus are untouched.
 */
export class InterfaceMenu {
 private stopped=false;
 private actions=new WeakMap<MouseEvent,(menu:Menu)=>void>();
 private current?:{append:(menu:Menu)=>void};
 private restore?:()=>void;
 add(event:MouseEvent,configure:(item:MenuItem)=>void,active:()=>boolean){
  if(this.stopped)return;
  this.hook();let added=false;
  const pending={append:(menu:Menu)=>{if(added||this.stopped||!active())return;added=true;menu.addItem(configure);}};
  this.actions.set(event,pending.append);this.current=pending;
  queueMicrotask(()=>{
   if(this.current===pending)this.current=undefined;
   if(!added&&!this.stopped&&active())pending.append(Menu.forEvent(event));
  });
 }
 private hook(){
  if(this.restore)return;
  // eslint-disable-next-line @typescript-eslint/unbound-method -- Preserve originals for wrappers that explicitly forward the Menu receiver.
  const show=Menu.prototype.showAtMouseEvent,position=Menu.prototype.showAtPosition;
  // eslint-disable-next-line @typescript-eslint/no-this-alias -- Menu methods need the host's dynamic receiver.
  const owner=this;
  const wrapped=function(this:Menu,event:MouseEvent){owner.actions.get(event)?.(this);return show.call(this,event);};
  const wrappedPosition=function(this:Menu,...args:Parameters<Menu['showAtPosition']>){owner.current?.append(this);return position.apply(this,args);};
  Menu.prototype.showAtMouseEvent=wrapped;Menu.prototype.showAtPosition=wrappedPosition;
  this.restore=()=>{if(Menu.prototype.showAtMouseEvent===wrapped)Menu.prototype.showAtMouseEvent=show;if(Menu.prototype.showAtPosition===wrappedPosition)Menu.prototype.showAtPosition=position;};
 }
 stop(){this.stopped=true;this.current=undefined;this.actions=new WeakMap();this.restore?.();this.restore=undefined;}
}
