import {test,expect,vi} from 'vitest';
import {TaskHistory,TASK_HISTORY_LIMIT,taskReason} from '../src/task-history';
import type {TranslationFiles} from '../src/storage';

function fixture(){
 const data=new Map<string,string>();const write=vi.fn(async(name:string,text:string)=>{data.set(name,text);});
 const files:TranslationFiles={read:async name=>data.get(name),write};return {data,files,write};
}
test('task history survives reload with projected metadata only, bounded records and safe failure reasons',async()=>{
 const f=fixture(),history=new TaskHistory(f.files);await history.load();
 for(let i=0;i<TASK_HISTORY_LIMIT+2;i++){
  const task=await history.start('labels','Fixture','ja');await history.checkpoint(task,{total:100,completed:36,reused:24,translated:12});
  await history.finish(task,'failed',new Error(i%2?'请求超时，请稍后重试':'PRIVATE SOURCE /secret/file Authorization: FAKE-TOKEN'));
 }
 expect(history.all()).toHaveLength(TASK_HISTORY_LIMIT);
 const stored=f.data.get('translation-tasks.json')!;expect(stored).not.toMatch(/PRIVATE|FAKE-TOKEN|secret\/file|Authorization/);
 const loaded=new TaskHistory(f.files);await loaded.load();expect(loaded.all()).toEqual(history.all());expect(loaded.warning).toBe(false);
 expect(taskReason(new SyntaxError('PRIVATE MODEL RESPONSE'))).toContain('详细信息未记录');expect(taskReason(new Error('服务返回 HTTP 503'))).toBe('服务返回 HTTP 503');
});
test('running tasks become interrupted after reload and retain durable batch counts',async()=>{
 const f=fixture(),history=new TaskHistory(f.files);await history.load();const task=await history.start('theme','Fixture','简体中文');
 await history.checkpoint(task,{total:25,completed:12,reused:0,translated:12});
 const loaded=new TaskHistory(f.files);await loaded.load();expect(loaded.all()[0]).toMatchObject({state:'interrupted',finishedAt:expect.any(String),counts:{total:25,completed:12},reason:expect.stringContaining('中断')});
 const again=new TaskHistory(f.files);await again.load();expect(again.all()).toEqual(loaded.all());
});
test('damaged history is preserved, and write failures retain in-memory results without rejecting translations',async()=>{
 const f=fixture();f.data.set('translation-tasks.json','broken ORIGINAL');const history=new TaskHistory(f.files);await history.load();
 expect(history.warning).toBe(true);const task=await history.start('source','Fixture','en');await history.finish(task,'success');expect(history.all()[0].state).toBe('success');expect(f.write).not.toHaveBeenCalled();expect(f.data.get('translation-tasks.json')).toBe('broken ORIGINAL');
 const clean=fixture(),other=new TaskHistory(clean.files);await other.load();clean.write.mockRejectedValueOnce(new Error('Disk full'));const running=await other.start('page','Fixture','en');expect(other.warning).toBe(true);
 running.processed=2;await other.finish(running,'success');expect(other.warning).toBe(false);expect(JSON.parse(clean.data.get('translation-tasks.json')!)[0]).toMatchObject({state:'success',processed:2});
});
test('target ids survive reload while legacy records remain readable and invalid ids preserve the file',async()=>{
 const f=fixture(),history=new TaskHistory(f.files);await history.load();await history.start('source','Old display name','en','fixture-id');await history.start('labels','Legacy name','ja');
 const loaded=new TaskHistory(f.files);await loaded.load();expect(loaded.warning).toBe(false);expect(loaded.all()[1].targetId).toBe('fixture-id');expect(loaded.all()[0].targetId).toBeUndefined();
 const saved=JSON.parse(f.data.get('translation-tasks.json')!);saved[0].targetId=42;const bad=JSON.stringify(saved);f.data.set('translation-tasks.json',bad);const rejected=new TaskHistory(f.files);await rejected.load();expect(rejected.warning).toBe(true);expect(f.data.get('translation-tasks.json')).toBe(bad);
});
test('history reload validates counters and strips unrecognized content fields',async()=>{
 const f=fixture(),h=new TaskHistory(f.files);await h.load();const task=await h.start('labels','Fixture','en');await h.finish(task,'cancelled');
 const saved=JSON.parse(f.data.get('translation-tasks.json')!);saved[0].prompt='PRIVATE';saved[0].reason='PRIVATE';f.data.set('translation-tasks.json',JSON.stringify(saved));
 const loaded=new TaskHistory(f.files);await loaded.load();expect(JSON.stringify(loaded.all())).not.toContain('PRIVATE');
 saved[0].counts={total:1,completed:2,reused:0,translated:2};const bad=JSON.stringify(saved);f.data.set('translation-tasks.json',bad);const rejected=new TaskHistory(f.files);await rejected.load();expect(rejected.warning).toBe(true);expect(f.data.get('translation-tasks.json')).toBe(bad);
});
