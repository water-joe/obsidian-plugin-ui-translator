import {test,expect} from 'vitest';
import {LocalUi,collectUiLabels} from '../src/local-ui';
import {settingsLabels,chatLabels,chatText} from '../src/settings-adapters';

test('settings capture uses one generic policy for every plugin',()=>{
 const root=document.createElement('div');root.innerHTML='<h2>Plugin brand</h2><p>General settings introduction.</p><p class="text-muted">Additional settings information.</p><p>More settings information.</p><textarea>PRIVATE SCRIPT</textarea><div class="markdown-rendered"><p>PRIVATE NOTE</p></div><input value="PRIVATE INPUT"><div contenteditable="true"><p>PRIVATE EDITOR</p></div><pre><code>PRIVATE CODE</code></pre>';
 const original=root.innerHTML;
 const lookup=(text:string)=>text==='General settings introduction.'?'通用设置介绍':text==='Additional settings information.'?'其他设置说明':text==='More settings information.'?'更多设置说明':undefined;
 const session=new LocalUi(root,lookup,undefined,settingsLabels('fixture'));
 const candidates=session.collect(new Set(['Plugin brand']));
 expect(candidates).toContain('General settings introduction.');expect(candidates).toContain('Additional settings information.');expect(candidates).toContain('More settings information.');expect(candidates.join(' ')).not.toContain('PRIVATE');expect(candidates).not.toContain('Plugin brand');
 expect(root.children[1].textContent).toBe('通用设置介绍');expect(root.children[2].textContent).toBe('其他设置说明');expect(root.children[3].textContent).toBe('更多设置说明');
 expect(root.querySelector('textarea')!.value).toBe('PRIVATE SCRIPT');expect(root.querySelector('.markdown-rendered')!.textContent).toBe('PRIVATE NOTE');
 session.stop();expect(root.innerHTML).toBe(original);
 const note=document.createElement('div');note.className='markdown-rendered';note.innerHTML='<p>PRIVATE NOTE</p>';expect(collectUiLabels(note,new Set(),undefined,undefined,undefined,settingsLabels('fixture'))).toEqual([]);
});

test('chat adapters translate empty-input chrome but protect editor and message contents',()=>{
 const root=document.createElement('div');root.innerHTML='<div class="tw-relative"><div class="tw-sr-only">Chat input</div><div class="tw-absolute tw-pointer-events-none tw-select-none">Empty hint</div><div contenteditable="true">Empty hint</div></div><div class="markdown-rendered"><div class="tw-relative"><div class="tw-absolute tw-pointer-events-none tw-select-none">Empty hint</div></div></div><div>Empty hint</div>';
 const original=root.innerHTML;
 const session=new LocalUi(root,t=>t==='Empty hint'?'输入提示':t==='Chat input'?'聊天输入':undefined,undefined,chatLabels('copilot','copilot-chat-view'));
 expect(root.firstElementChild!.textContent).toBe('聊天输入输入提示Empty hint');expect(root.querySelector('[contenteditable]')!.textContent).toBe('Empty hint');expect(root.querySelector('.markdown-rendered')!.textContent).toBe('Empty hint');expect(root.lastElementChild!.textContent).toBe('Empty hint');session.stop();expect(root.innerHTML).toBe(original);
 expect(chatLabels('other','copilot-chat-view')).toBe('');expect(chatLabels('copilot','unknown')).toBe('');expect(chatText('copilot','copilot-agent-chat-view',"OpenCode isn't set up on this machine yet.")).toBe('此电脑尚未配置 OpenCode。');expect(chatText('other','copilot-agent-chat-view',"OpenCode isn't set up on this machine yet.")).toBeUndefined();
});
