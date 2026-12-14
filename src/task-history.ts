import {bytesToHex,randomBytes} from '@noble/hashes/utils.js';
import type {TranslationFiles} from './storage';
import {isRecord} from './validation';
import {english} from './ui-english';

export type TaskKind='labels'|'theme'|'source'|'page';
export type TaskState='running'|'success'|'failed'|'cancelled'|'interrupted';
export interface TaskCounts {total:number;completed:number;reused:number;translated:number}
export interface TranslationTask {
 id:string;kind:TaskKind;target:string;targetId?:string;language:string;startedAt:string;finishedAt?:string;
 state:TaskState;counts?:TaskCounts;processed?:number;reason?:string;
}
export const TASK_HISTORY_LIMIT=30;
const file='translation-tasks.json';
const safeMessages=new Set(Object.keys(english).filter(text=>!text.includes('{')&&text.length<=240));
/** Never persist arbitrary exception text (JSON errors, CLI stderr, paths or server bodies). */
export function taskReason(error:unknown):string{
 const text=error instanceof Error?error.message:'';
 if(safeMessages.has(text))return text;
 if(/^服务返回 HTTP [1-5]\d{2}$/.test(text))return text;
 return '任务失败；详细信息未记录，以免保存敏感内容';
}
function readTask(value:unknown):TranslationTask{
 if(!isRecord(value)||typeof value.id!=='string'||typeof value.target!=='string'||value.target.length>300||typeof value.language!=='string'||value.language.length>100||typeof value.startedAt!=='string'||!Number.isFinite(Date.parse(value.startedAt))||!['labels','theme','source','page'].includes(String(value.kind))||!['running','success','failed','cancelled','interrupted'].includes(String(value.state)))throw new Error('任务记录格式损坏，原文件已保留');
 const task:TranslationTask={id:value.id,kind:value.kind as TaskKind,target:value.target,language:value.language,startedAt:value.startedAt,state:value.state as TaskState};
 if(value.targetId!==undefined){if(typeof value.targetId!=='string'||!value.targetId||value.targetId.length>300)throw new Error('任务记录格式损坏，原文件已保留');task.targetId=value.targetId;}
 if(value.finishedAt!==undefined){if(typeof value.finishedAt!=='string'||!Number.isFinite(Date.parse(value.finishedAt)))throw new Error('任务记录格式损坏，原文件已保留');task.finishedAt=value.finishedAt;}
 if(value.counts!==undefined){
  const c=value.counts;if(!isRecord(c)||!['total','completed','reused','translated'].every(key=>Number.isSafeInteger(c[key])&&Number(c[key])>=0)||Number(c.completed)>Number(c.total)||Number(c.reused)+Number(c.translated)!==c.completed)throw new Error('任务记录格式损坏，原文件已保留');
  task.counts={total:Number(c.total),completed:Number(c.completed),reused:Number(c.reused),translated:Number(c.translated)};
 }
 if(value.processed!==undefined){if(!Number.isSafeInteger(value.processed)||Number(value.processed)<0)throw new Error('任务记录格式损坏，原文件已保留');task.processed=Number(value.processed);}
 if(value.reason!==undefined)task.reason=taskReason(new Error(typeof value.reason==='string'?value.reason:''));
 return task;
}
/** Bounded local metadata only. A failed history write never undoes a saved dictionary. */
export class TaskHistory {
 private records:TranslationTask[]=[];
 private writable=true;
 private pending=Promise.resolve();
 warning=false;
 constructor(private files:TranslationFiles){}
 all():readonly TranslationTask[]{return this.records;}
 async load(){
  try{
   const raw=await this.files.read(file);if(raw===undefined)return;
   const values:unknown=JSON.parse(raw);if(!Array.isArray(values))throw new Error('Invalid history');
   this.records=values.map(readTask).slice(0,TASK_HISTORY_LIMIT);
   let changed=false;
   for(const task of this.records)if(task.state==='running'){task.state='interrupted';task.finishedAt=new Date().toISOString();task.reason='任务因关闭或重载而中断，已保存的分批进度可继续';changed=true;}
   if(changed)await this.save();
  }catch{this.writable=false;this.warning=true;}
 }
 private async save(){
  if(!this.writable)return;
  const snapshot=JSON.stringify(this.records);
  const operation=this.pending.catch(()=>{}).then(()=>this.files.write(file,snapshot));this.pending=operation;
  try{await operation;this.warning=false;}catch{this.warning=true;}
 }
 async clear(){
  const operation=this.pending.catch(()=>{}).then(()=>this.files.write(file,'[]'));this.pending=operation;
  await operation;this.records=[];this.writable=true;this.warning=false;
 }
 async start(kind:TaskKind,target:string,language:string,targetId?:string){
  const startedAt=new Date().toISOString();
  const task:TranslationTask={id:bytesToHex(randomBytes(16)),kind,target:target.slice(0,300),...(targetId?{targetId:targetId.slice(0,300)}:{}),language:language.slice(0,100),startedAt,state:'running'};
  this.records=[task,...this.records].slice(0,TASK_HISTORY_LIMIT);await this.save();return task;
 }
 async checkpoint(task:TranslationTask,counts:TaskCounts){task.counts={...counts};await this.save();}
 async finish(task:TranslationTask,state:Exclude<TaskState,'running'|'interrupted'>,error?:unknown){
  task.state=state;task.finishedAt=new Date().toISOString();if(error!==undefined)task.reason=taskReason(error);await this.save();
 }
}
