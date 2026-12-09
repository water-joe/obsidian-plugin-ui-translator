import {test,expect} from 'vitest';
import {extractLabels} from '../src/scanner';
const scan=(source:string)=>extractLabels(source,new Set());

test('display sinks exclude CSS, prompts, licenses, diagnostics and internal IDs',async()=>{
 const source=`const css='tw-flex tw-text-sm';const prompt='You are a helpful assistant. Translate this document.';
 const license='Permission is hereby granted, free of charge, to any person obtaining a copy';
 console.error('Unable to load internal module');
 x.setName('Enable feature');x.createEl('button',{text:'Run action',cls:css});
 React.createElement('div',{className:css,children:['Choose an agent', enabled&&'Cloud settings']});
 x.addCommand({id:'private_command_id',name:'Run command'});`;
 expect(await scan(source)).toEqual(['Enable feature','Run action','Choose an agent','Cloud settings','Run command']);
});
test('lexical bindings resolve minified names without leaking shadowed variables or parameters',async()=>{
 const source=`const a='Global label';
 function first(){const a='First label';x.setName(a);}
 function second(){const a='Second label';x.setName(a);}
 function hidden(a){x.setName(a);}
 {let a='Block label';x.setName(a);}x.setName(a);
 function nested(){if(true){var b='Hoisted label';}x.setName(b);}
 const table={secret:'Not a UI label'};x.setName(table[unknown]);`;
 expect(await scan(source)).toEqual(['First label','Second label','Block label','Global label','Hoisted label']);
});
test('mutated bindings, destructuring and catch parameters stay opaque',async()=>{
 expect(await scan(`let a='Do not upload';a=runtime;x.setName(a);
 const b='Also hidden';({b}=runtime);x.setName(b);
 const err='Not the exception';try{}catch(err){x.setDesc(err);}
 const table={text:'Stale label'};table.text=runtime;x.setName(table.text);
 function f({a}){x.setName(a);}`)).toEqual([]);
});
test('Svelte text helpers and declarative setting definitions are display evidence',async()=>{
 expect(await scan(`function text(data){return document.createTextNode(data);}
 const t=text('Choose a date');x.appendText('More options');
 class Tab {getSettingDefinitions(){return [{name:'Feature settings',description:'Configure your feature',default:'Never upload this default',id:'private_id'}];}}
 const unrelated={name:'Not displayed',description:'Not shown'};`)).toEqual(['Choose a date','More options','Feature settings','Configure your feature']);
});
test('locale resolution reads referenced keys, retains both alternatives and never uploads entire bundles',async()=>{
 expect(await scan(`const en={settings:{one:'First setting',two:'Second setting',unused:'Unused locale entry'}};
 const resources={en:{translation:en},zh:{translation:{settings:{one:'第一项'}}}};
 i18next.init({resources});x.setName(i18next.t(enabled?'settings.one':'settings.two'));
 const english={TITLE:'Translated title',OTHER:'Unused title'};
 function translate(key){return english[key]||key;}
 x.setTitle(translate('TITLE'));
 const lookup=key=>english[key]||key;x.setDesc(lookup('TITLE'));`)).toEqual(['First setting','Second setting','Translated title']);
});
test('locale tables with the same minified name remain scoped to their wrappers',async()=>{
 expect(await scan(`function first(){const en={ONE:'First scope'};function tr(key){return en[key];}x.setName(tr('ONE'));}
 function second(){const en={ONE:'Second scope'};function tr(key){return en[key];}x.setName(tr('ONE'));}`)).toEqual(['First scope','Second scope']);
});
test('unsupported syntax does not fall back to collecting every string',async()=>{
 expect(await scan('const broken = ; "Do not upload this sentence"')).toEqual([]);
});
