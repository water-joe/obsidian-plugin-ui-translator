import type {ScopedUiRule} from './catalog';
import type {UiAttribute,UiEntry} from './ui-context';
import type {LocalUi} from './local-ui';
import {pageCandidates} from './page-decisions';
import {uiPageKey} from './ui-location';

/** Page identity and location are checked against original UI on every scan, before any saved patch is applied. */
export class PageOverlay {
 private bound:{element:Element;rule:ScopedUiRule}[]=[];
 private fingerprint='';
 constructor(private root:HTMLElement,private rules:readonly ScopedUiRule[],private names:Set<string>){}
 prepare(session:LocalUi):boolean{
  const entries:UiEntry[]=[];session.collect(this.names,entry=>entries.push(entry));
  const pageKey=uiPageKey(entries),candidates=pageCandidates(entries);this.bound=[];
  for(const rule of this.rules){
   if(rule.pageKey!==pageKey||!candidates.some(c=>c.selector===rule.selector&&c.text===rule.source&&c.role===rule.role&&(c.attribute??'text')===rule.attribute))continue;
   try{const matches=this.root.querySelectorAll(rule.selector);if(matches.length===1)this.bound.push({element:matches[0],rule});}catch{/* A stale or invalid selector is never applied. */}
  }
  const fingerprint=JSON.stringify([pageKey,this.bound.map(({rule})=>rule)]),changed=this.fingerprint!==fingerprint;this.fingerprint=fingerprint;return changed;
 }
 lookup(text:string,role:string,element:Element,attribute:UiAttribute):string|undefined{
  const matches=this.bound.filter(b=>b.rule.source===text&&b.rule.role===role&&b.rule.attribute===attribute&&(b.element===element||attribute==='text'&&b.element.contains(element)));
  if(matches.length!==1)return;
  // Returning the source is intentional: a skip blocks general dictionary and adapter fallbacks for this location.
  return matches[0].rule.translation;
 }
}
