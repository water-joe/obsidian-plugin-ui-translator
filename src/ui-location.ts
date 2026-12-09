import {sha256Hex} from './hash';
import {isLabelText} from './scanner';
import type {UiAttribute,UiContext,UiEntry} from './ui-context';

const excluded='script,style,pre,code,textarea,input,[contenteditable]:not([contenteditable="false"]),.cm-editor,.markdown-source-view,.markdown-preview-view,.markdown-rendered,.suggestion-content,.tree-item-inner,.view-header-title,.vertical-tab-nav-item,[data-ba-ignore],svg,iframe';
const attributeExcluded=excluded.replace('textarea,input,','');
const inline='span,strong,em,b,i,small';
const safeId=/^[A-Za-z_][A-Za-z0-9_-]{0,79}$/;
const safeValue=/^[A-Za-z0-9_. -]{1,80}$/;

function selectorPart(el:Element):string{
 const tag=el.tagName.toLowerCase();
 const id=el.getAttribute('id');if(id&&safeId.test(id))return `${tag}[id="${id}"]`;
 const data=[...el.attributes].filter(a=>/^data-(?:panel|section|setting|action|testid|type)$/.test(a.name)&&safeValue.test(a.value)).sort((a,b)=>a.name.localeCompare(b.name));
 if(data.length)return tag+data.map(a=>`[${a.name}="${a.value}"]`).join('');
 const classes=[...el.classList].filter(name=>safeId.test(name)).sort();
 return tag+classes.map(name=>`.${name}`).join('');
}
export function originalUiText(element:Element,readText:(node:Text)=>string=node=>node.nodeValue||''):string{
 const walker=element.ownerDocument.createTreeWalker(element,4);const parts:string[]=[];let node:Node|null;
 while((node=walker.nextNode()))parts.push(readText(node as Text));return parts.join('');
}
function textTarget(root:HTMLElement,element:Element,source:string,read:(element:Element)=>string):Element|undefined{
 if(element.closest(excluded)||read(element).trim()!==source.trim()||[...element.querySelectorAll('*')].some(child=>!child.matches(inline)||child.closest(excluded)))return;
 let target=element;
 for(let parent=target.parentElement;parent&&parent!==root;parent=target.parentElement){
  if(parent.closest(excluded)||read(parent).trim()!==source.trim()||[...parent.querySelectorAll('*')].some(child=>!child.matches(inline)||child.closest(excluded)))break;
  target=parent;
 }
 return target;
}
/** Build a unique, root-relative selector without positional selectors; stale text is checked separately. */
export function stableUiSelector(root:HTMLElement,element:Element,source:string,attribute:UiAttribute='text',read:(element:Element)=>string=originalUiText,readAttribute:(el:Element,key:string)=>string|null=(el,key)=>el.getAttribute(key)):string|undefined{
 let target:Element|undefined;
 if(attribute==='text')target=textTarget(root,element,source,read);
 else if(!element.closest(attributeExcluded)&&readAttribute(element,attribute)?.trim()===source.trim())target=element;
 if(!target)return;
 const parts:string[]=[];
 for(let node:Element|null=target;node&&node!==root;node=node.parentElement){
  parts.unshift(selectorPart(node));const selector=parts.join(' > ');if(selector.length>300)return;
  try{const matches=root.querySelectorAll(selector);if(matches.length===1&&matches[0]===target)return selector;}catch{return;}
 }
}
function plainText(el:Element,selectors:string[],names:Set<string>,read:(element:Element)=>string):string[]{
 return selectors.flatMap(selector=>[...el.querySelectorAll(selector)])
  .filter(node=>!node.closest(excluded)&&!node.querySelector(excluded))
  .map(node=>read(node).trim())
  .filter(text=>text.length>0&&text.length<=300&&isLabelText(text,names));
}
/** Only short, nearby UI headings and descriptions are sent as context; controls and free-form content are excluded. */
export function nearbyUiContext(root:HTMLElement,element:Element,names:Set<string>,read:(element:Element)=>string=originalUiText):UiContext{
 const nearby=element.closest('section,fieldset,[data-panel],[data-section],[data-setting],.setting-item')||element.parentElement;
 const scope=nearby&&root.contains(nearby)?nearby:root;
 return {
  headings:[...new Set(plainText(scope,['h1,h2,h3,h4,h5,h6,legend,[role="heading"],.setting-item-name'],names,read))].slice(0,6),
  descriptions:[...new Set(plainText(scope,['.setting-item-description,p'],names,read))].slice(0,6),
 };
}
/** A full-page signature prevents saved positional decisions leaking to a different settings page. */
export function uiPageKey(entries:readonly UiEntry[]):string{
 const rows=entries.map(entry=>({text:entry.text,role:entry.role,selector:entry.selector??null,attribute:entry.attribute??'text',context:{headings:entry.context?.headings??[],descriptions:entry.context?.descriptions??[]}}));
 rows.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 return sha256Hex(JSON.stringify([...new Set(rows.map(row=>JSON.stringify(row)))].sort()));
}
