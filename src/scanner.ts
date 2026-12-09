import {parse} from 'acorn';
import {yieldToUi} from './clock';
import {numericValues} from './numeric-template';

/** Text quality is not evidence of a UI position. Callers must establish that separately. */
export function isLabelText(text:string,names:Set<string>){
 const s=text.trim();
 return s.length>=2&&s.length<=1500&&!names.has(s)&&/\p{L}{2}/u.test(s)&&
  !/^(?:https?:|data:|[./#]|[A-Z]:\\)|=>|\b(?:function|const|var)\b/.test(s)&&
  !/<\/?[a-z][^>]*>/i.test(s)&&!/<%|%>|\{\{|\}\}/.test(s)&&
  !/^[\w.-]+\.(?:js|css|json|md|png|svg|ts)$/i.test(s)&&
  !/(?:^|\s)(?:[^\s]*:)?!?tw-|^(?:clickable-icon|mod-\w+)(?:\s|$)/.test(s);
}
type Syntax=Record<string,unknown>;
interface Binding {value?:Syntax;unstable:boolean}
interface Scope {parent?:Scope;functionScope:boolean;bindings:Map<string,Binding>}
function syntax(value:unknown):Syntax|undefined{return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Syntax:undefined;}
function children(value:unknown):Syntax[]{return Array.isArray(value)?value.flatMap(item=>{const n=syntax(item);return n?[n]:[];}):[];}
function key(node:Syntax|undefined):string|undefined{const value=node?.name??node?.value;return typeof value==='string'?value:undefined;}
function memberKey(node:Syntax):string|undefined{const property=syntax(node.property);return node.computed&&property?.type!=='Literal'?undefined:key(property);}
function calleeName(value:unknown):string|undefined{
 const node=syntax(value);if(!node)return;
 if(node.type==='Identifier')return key(node);
 if(node.type==='MemberExpression')return memberKey(node);
 if(node.type==='SequenceExpression')return calleeName(children(node.expressions).at(-1));
}
function simpleReference(value:unknown,depth=0):boolean{
 const node=syntax(value);if(!node||depth>5)return false;
 return node.type==='Identifier'||node.type==='MemberExpression'&&node.computed===false&&syntax(node.property)?.type==='Identifier'&&simpleReference(node.object,depth+1);
}
const displayMethods=new Set(['setName','setDesc','setTitle','setButtonText','setPlaceholder','setTooltip','setText','setLabel','setHeading','setHint','setWarning','setMessage','setCtaText']);
const props=new Set(['text','title','label','placeholder','aria-label','aria-description','alt','tooltip']);
const reactProps=new Set([...props,'children','description','buttonText','emptyMessage','emptyStateText']);
const isFunction=(node:Syntax)=>['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(String(node.type));

/** Parse code as data. Only explicit display sinks (including React/DOM) are uploaded. */
export async function extractLabels(source:string,names:Set<string>,signal?:AbortSignal){
 if(source.length>20_000_000)throw new Error('插件代码超过 20 MB，暂不自动扫描');
 const check=()=>{if(signal?.aborted)throw new Error('已取消翻译');};check();
 let root:ReturnType<typeof parse>;
 try{root=parse(source,{ecmaVersion:'latest',sourceType:'module',allowHashBang:true});}
 catch(error){if(error instanceof SyntaxError)return [];throw error;}
 const matches=new Map<number,Set<string>>();
 const scopes=new WeakMap<Syntax,Scope>();
 const program:Scope={functionScope:true,bindings:new Map()};
 const declare=(scope:Scope,name:string|undefined,value?:Syntax)=>{if(!name)return;const previous=scope.bindings.get(name);if(previous)previous.unstable=true;else scope.bindings.set(name,{value,unstable:!value});};
 const opaquePattern=(scope:Scope,value:unknown):void=>{const node=syntax(value);if(!node)return;if(node.type==='Identifier'){declare(scope,key(node));return;}if(node.type==='Property'){opaquePattern(scope,node.value);return;}for(const name of ['left','argument'])opaquePattern(scope,node[name]);for(const name of ['elements','properties'])for(const item of children(node[name]))opaquePattern(scope,item);};
 const binding=(node:Syntax):Binding|undefined=>{const name=key(node);if(!name)return;for(let scope=scopes.get(node);scope;scope=scope.parent){const found=scope.bindings.get(name);if(found)return found;}};
 const nodes:Syntax[]=[];const stack:{node:Syntax;scope:Scope;parent?:Syntax}[]=[{node:root as unknown as Syntax,scope:program}];let count=0;
 // Index lexical bindings rather than merging unrelated minified variable names.
 while(stack.length){
  check();const item=stack.pop()!,node=item.node;let scope=item.scope;nodes.push(node);
  if(node.type==='FunctionDeclaration')declare(scope,key(syntax(node.id)),node);
  if(isFunction(node)){
   scope={parent:scope,functionScope:true,bindings:new Map()};
   if(node.type==='FunctionExpression')declare(scope,key(syntax(node.id)),node);
   for(const parameter of children(node.params))opaquePattern(scope,parameter);
  }else if(['BlockStatement','CatchClause','ForStatement','ForInStatement','ForOfStatement','SwitchStatement','StaticBlock','ClassBody'].includes(String(node.type))){scope={parent:scope,functionScope:false,bindings:new Map()};if(node.type==='CatchClause')opaquePattern(scope,node.param);}
  scopes.set(node,scope);
  if(node.type==='VariableDeclarator'){
   let owner=scope;if(item.parent?.kind==='var')while(!owner.functionScope&&owner.parent)owner=owner.parent;
   const id=syntax(node.id);if(id?.type==='Identifier')declare(owner,key(id),syntax(node.init));else opaquePattern(owner,id);
  }
  if(node.type==='ClassDeclaration')declare(item.scope,key(syntax(node.id)));
  if(node.type==='ImportDeclaration')for(const specifier of children(node.specifiers))opaquePattern(scope,specifier.local);
  for(const value of Object.values(node)){if(Array.isArray(value))for(const child of children(value))stack.push({node:child,scope,parent:node});else{const child=syntax(value);if(child&&typeof child.type==='string')stack.push({node:child,scope,parent:node});}}
  if(++count%3000===0)await yieldToUi();
 }
 const invalidate=(value:unknown):void=>{const node=syntax(value);if(!node)return;if(node.type==='Identifier'){const found=binding(node);if(found)found.unstable=true;}else if(node.type==='MemberExpression')invalidate(node.object);else{for(const name of ['left','argument','value'])invalidate(node[name]);for(const name of ['elements','properties'])for(const child of children(node[name]))invalidate(child);}};
 for(const node of nodes)if(node.type==='AssignmentExpression'||node.type==='UpdateExpression')invalidate(node.left??node.argument);
 const resolve=(value:unknown,seen=new Set<Binding>(),depth=0):Syntax|undefined=>{
  const node=syntax(value);if(!node||depth>20)return;
  if(node.type==='Identifier'){
   const found=binding(node);if(!found||found.unstable||seen.has(found))return;
   const next=new Set(seen);next.add(found);return resolve(found.value,next,depth+1);
  }
  if(node.type==='MemberExpression'){
   const object=resolve(node.object,seen,depth+1),name=memberKey(node);
   if(object?.type!=='ObjectExpression'||!name||['__proto__','prototype','constructor'].includes(name))return;
   const property=children(object.properties).find(p=>p.type==='Property'&&p.kind==='init'&&!p.method&&key(syntax(p.key))===name);
   return property?resolve(property.value,seen,depth+1):undefined;
  }
  if(node.type==='SequenceExpression')return resolve(children(node.expressions).at(-1),seen,depth+1);
  return node;
 };
 const englishRoots:Syntax[]=[];
 const translationFunctions=new Map<Syntax,Syntax[]>(),textHelpers=new Set<Syntax>();
 const propertyValue=(object:Syntax|undefined,name:string)=>object?.type==='ObjectExpression'?children(object.properties).find(p=>p.type==='Property'&&p.kind==='init'&&!p.method&&key(syntax(p.key))===name)?.value:undefined;
 for(const node of nodes){
  if(node.type==='Property'&&key(syntax(node.key))==='resources'){
   const en=resolve(propertyValue(resolve(node.value),'en'));const root=resolve(propertyValue(en,'translation'));if(root?.type==='ObjectExpression')englishRoots.push(root);
  }
  if(isFunction(node)){
   const parameter=children(node.params)[0];if(parameter?.type!=='Identifier')continue;
   const statements=children(syntax(node.body)?.body);
   const returned=statements.length===1&&statements[0].type==='ReturnStatement'?syntax(statements[0].argument):undefined;
   if(returned?.type==='CallExpression'&&calleeName(returned.callee)==='createTextNode'&&key(syntax(syntax(returned.callee)?.object))==='document'&&key(children(returned.arguments)[0])===key(parameter))textHelpers.add(node);
   const returns=syntax(node.body)?.type==='BlockStatement'?statements.filter(n=>n.type==='ReturnStatement').map(n=>syntax(n.argument)).filter((n):n is Syntax=>!!n):[syntax(node.body)!];
   const work=[...returns],roots:Syntax[]=[];
   while(work.length){const expr=work.pop()!;if(expr.type==='MemberExpression'&&expr.computed===true&&key(syntax(expr.property))===key(parameter)){const root=resolve(expr.object);if(root?.type==='ObjectExpression')roots.push(root);}
    if(expr.type==='LogicalExpression'||expr.type==='SequenceExpression'||expr.type==='ConditionalExpression')for(const v of Object.values(expr)){if(Array.isArray(v))work.push(...children(v));else{const n=syntax(v);if(n)work.push(n);}}
   }
   if(roots.length)translationFunctions.set(node,roots);
  }
 }
 const localeValues=(roots:Syntax[],path:string):Syntax[]=>roots.flatMap(root=>{let result:Syntax|undefined=root;for(const name of path.split('.')){if(['__proto__','constructor','prototype'].includes(name))return [];result=resolve(propertyValue(result,name));}return result?[result]:[];});
 const record=(position:number,text:string)=>{const texts=matches.get(position)||new Set<string>();texts.add(text.trim());matches.set(position,texts);};
 const add=(value:unknown,depth=0,origin?:number):void=>{
  if(depth>10)return;const original=syntax(value),node=resolve(value);if(!node)return;
  const position=origin??(typeof original?.start==='number'?original.start:0);
  if(node.type==='Literal'&&typeof node.value==='string'){
   if(isLabelText(node.value,names))record(position,node.value);return;
  }
  if(node.type==='TemplateLiteral'){
   const expressions=children(node.expressions),quasis=children(node.quasis);
   const parts=quasis.map(q=>syntax(q.value)?.cooked);
   if(parts.some(p=>typeof p!=='string'))return;
   if(!expressions.length){const text=parts.join('');if(isLabelText(text,names))record(position,text);return;}
   if(expressions.length>3||expressions.some(e=>!simpleReference(e))||parts.some(p=>/[{}<>]|⟦|⟧/.test(String(p))))return;
   const text=parts.map((p,i)=>String(p)+(i<expressions.length?`⟦BA${i}⟧`:'')).join('').trim();
   if(isLabelText(text,names)&&numericValues(text,text.replace(/⟦BA\d+⟧/g,'1')))record(position,text);return;
  }
  if(node.type==='ConditionalExpression'){add(node.consequent,depth+1);add(node.alternate,depth+1);}
  // A condition is never displayed; for a fallback either side can be visible.
  if(node.type==='LogicalExpression'){if(node.operator!=='&&')add(node.left,depth+1);add(node.right,depth+1);}
  if(node.type==='ArrayExpression')for(const child of children(node.elements))add(child,depth+1);
  // Resolve only keys actually referenced from a display sink, never entire locale bundles.
  if(node.type==='CallExpression'){
   const method=calleeName(node.callee)||'',fn=resolve(node.callee),roots=fn&&translationFunctions.get(fn)||(/^(?:t|translate|i18next)$/.test(method)?englishRoots:[]);
   const argument=children(node.arguments)[0];
   const keys=argument?.type==='ConditionalExpression'?[syntax(argument.consequent),syntax(argument.alternate)]:[argument];
   for(const arg of keys)if(arg?.type==='Literal'&&typeof arg.value==='string'){
    const found=localeValues(roots,arg.value);if(found.length)for(const value of found)add(value,depth+1,position);
    else if(/^(?:t|translate|i18next)$/.test(method)&&isUiCandidate(arg.value,names))add(arg,depth+1);
   }
  }
 };
 const options=(value:unknown,allowed:Set<string>,all=false,depth=0):void=>{
  if(depth>8)return;const object=resolve(value);if(object?.type!=='ObjectExpression')return;
  for(const property of children(object.properties)){
   if(property.type!=='Property'||property.kind!=='init'||property.method||property.computed&&syntax(property.key)?.type!=='Literal')continue;
   const name=key(syntax(property.key));if(all||name&&allowed.has(name))add(property.value);
   if(name==='attr')options(property.value,props,false,depth+1);
  }
 };
 for(const node of nodes){
  check();
  if(node.type==='MethodDefinition'&&key(syntax(node.key))==='getSettingDefinitions'){
   const work:Syntax[]=[syntax(node.value)!];let visited=0;
   while(work.length&&visited++<100000){const item=work.pop()!;if(item.type==='ObjectExpression')options(item,new Set(['name','desc','description']));
    for(const v of Object.values(item)){if(Array.isArray(v))for(const c of children(v))work.push(c);else{const c=syntax(v);if(c&&typeof c.type==='string')work.push(c);}}
   }
  }
  if(node.type==='CallExpression'){
   const callee=syntax(node.callee),method=calleeName(callee),args=children(node.arguments);
   const member=callee?.type==='MemberExpression'||callee?.type==='SequenceExpression';
   if(method&&displayMethods.has(method)&&member)add(args[0]);
   if(method==='setTooltip')add(args[1]);
   if(method==='addOption')add(args[1]);
   if(method==='addOptions')options(args[0],props,true);
   if(method==='createEl')options(args[1],props);
   if(method==='createDiv'||method==='createSpan')options(args[0],props);
   if(method==='addCommand')options(args[0],new Set(['name']));
   if(method==='setAttribute'&&['title','aria-label','aria-description','placeholder','alt'].includes(String(args[0]?.value)))add(args[1]);
   const fn=resolve(callee);if(method==='createTextNode'||fn&&textHelpers.has(fn))add(args[0]);
   if(method==='appendText')for(const arg of args)add(arg);
   if(method==='jsx'||method==='jsxs'||method==='jsxDEV'||method==='createElement'){
    options(args[1],reactProps);if(method==='createElement')for(const arg of args.slice(2))add(arg);
   }
   if(method==='Notice')add(args[0]);
  }
  if(node.type==='NewExpression'&&calleeName(node.callee)==='Notice')add(children(node.arguments)[0]);
  if(node.type==='AssignmentExpression'&&node.operator==='='){
   const left=syntax(node.left);if(left?.type==='MemberExpression'&&['textContent','innerText','title','placeholder','ariaLabel'].includes(memberKey(left)||''))add(node.right);
  }
  if(++count%3000===0)await yieldToUi();
 }
 // Deduplicate in source order rather than AST traversal order for stable checkpoints.
 return [...new Set([...matches].sort(([a],[b])=>a-b).flatMap(([,texts])=>[...texts]))];
}
/** Loose text heuristic is used for language evidence, never as a whole-bundle extraction fallback. */
export function isUiCandidate(text:string,names:Set<string>){
 const s=text.trim();if(!isLabelText(s,names))return false;
 if(/^[a-z\d]+(?:[-_.:/][a-z\d]+)+$/.test(s))return false;
 return /\s/.test(s)||/^\p{Lu}\p{Ll}{2,}[!?…:]?$/u.test(s)||/[^\u0000-\u007f]/.test(s);
}
