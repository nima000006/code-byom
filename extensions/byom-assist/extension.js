'use strict';
const vscode=require('vscode');
const {setTimeout: delay}=require('node:timers/promises');
const {endpoint,complete}=require('./client');

const keyName='byom.apiKey';
const languages=['javascript','javascriptreact','typescript','typescriptreact','python','go','rust','java','c','cpp','csharp','ruby','php','html','css','scss','vue','svelte','json','jsonc','sql'];
const config=()=>vscode.workspace.getConfiguration('byom');
function activate(context) {
  const status=vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 30);
  status.command='byom.probe';
  const refresh=()=>{
    status.text=config().get('enabled')?'$(sparkle) BYOM':'$(circle-slash) BYOM';
    status.tooltip='BYOM: Test API connection';
  };
  refresh();status.show();
  let active;
  let cache;
  const add=(name,fn)=>context.subscriptions.push(vscode.commands.registerCommand('byom.'+name,fn));
  const read=async()=>{
    const c=config();
    const base=c.get('baseUrl'), mode=c.get('protocol');
    const record=JSON.parse(await context.secrets.get(keyName)||'null');
    let destination;
    if(base) destination=endpoint(base,mode);
    if(record && (destination!==record.destination || mode!==record.mode)) throw new Error('Endpoint or protocol changed. Run BYOM: Configure provider again.');
    return {base,model:c.get('model'),mode,maxTokens:c.get('maxTokens'),timeout:c.get('timeoutMs'),key:record?.key};
  };
  const set=(name,value)=>config().update(name,value,vscode.ConfigurationTarget.Global);
  context.subscriptions.push(status,vscode.workspace.onDidChangeConfiguration(e=>{
    if(e.affectsConfiguration('byom')) { active?.abort(); cache=undefined; refresh(); }
  }),context.secrets.onDidChange(e=>{if(e.key===keyName) {active?.abort();cache=undefined;}}));

  add('setup',async()=>{
    if(!vscode.workspace.isTrusted) return;
    const c=config();
    const base=await vscode.window.showInputBox({title:'Provider API base URL',value:c.get('baseUrl'),prompt:'Example: https://openrouter.ai/api/v1 or http://127.0.0.1:11434/v1',validateInput(v){try{endpoint(v,'chat');}catch(e){return e.message;}}});
    if(base===undefined)return;
    const model=await vscode.window.showInputBox({title:'Exact model ID',value:c.get('model'),validateInput:v=>v.trim()?null:'Enter a model ID.'});
    if(model===undefined)return;
    const pick=await vscode.window.showQuickPick([{label:'Chat completions',mode:'chat'},{label:'Chat completions (modern token parameter)',mode:'chat-modern'},{label:'FIM: completions with suffix',mode:'fim'}],{title:'Which API protocol does the model support?'});
    if(!pick)return;
    const key=await vscode.window.showInputBox({title:'Provider API key',password:true,prompt:'Leave blank for a local endpoint with no key. This replaces any previous key.'});
    if(key===undefined)return;
    if(key && /[\r\n]/.test(key)) return vscode.window.showErrorMessage('BYOM: invalid API key format.');
    const allow=await vscode.window.showWarningMessage('BYOM sends a limited excerpt around your cursor to '+new URL(base).origin+'. Configure only a provider you trust.',{modal:true},'Save and enable');
    if(allow!=='Save and enable')return;
    await set('enabled',false);
    if(key.trim())await context.secrets.store(keyName,JSON.stringify({key:key.trim(),destination:endpoint(base,pick.mode),mode:pick.mode}));else await context.secrets.delete(keyName);
    await set('baseUrl',base.trim());await set('model',model.trim());await set('protocol',pick.mode);await set('enabled',true);
    vscode.window.showInformationMessage('BYOM configured. Run “BYOM: Test API connection” before editing.');
  });
  add('clearKey',async()=>{await set('enabled',false);await context.secrets.delete(keyName);vscode.window.showInformationMessage('BYOM key removed; suggestions disabled.');});
  add('toggle',async()=>{
    if(!config().get('enabled')&&!config().get('baseUrl'))return vscode.commands.executeCommand('byom.setup');
    await set('enabled',!config().get('enabled'));
  });
  add('probe',async()=>{
    if(!config().get('baseUrl'))return vscode.commands.executeCommand('byom.setup');
    try{
      const c=await read();
      const answer=await complete(c,{language:'javascript',prefix:'const add = (a, b) =>',suffix:';\n'},AbortSignal.timeout(c.timeout));
      vscode.window.showInformationMessage(answer?'BYOM: model returned a completion for the synthetic probe.':'BYOM: provider responded, but returned no usable completion.');
    }catch(e){vscode.window.showErrorMessage('BYOM: '+diagnostic(e));}
  });
  context.subscriptions.push(vscode.languages.registerInlineCompletionItemProvider(languages.map(language=>({language,scheme:'file'})),{
    async provideInlineCompletionItems(doc,pos,_ctx,token){
      const c=config();
      if(!vscode.workspace.isTrusted||!c.get('enabled')||!c.get('baseUrl')||!c.get('model')||token.isCancellationRequested)return [];
      const file=doc.uri.path.split('/').pop()||'';
      if(/(^\.|lock\.|\.lock$|\.pem$|\.key$|\.min\.|secrets?|credentials?|token|password)/i.test(file))return [];
      active?.abort();const ctrl=new AbortController();active=ctrl;
      const dispose=token.onCancellationRequested(()=>ctrl.abort());
      const version=doc.version;
      try{
        await delay(c.get('delayMs'),undefined,{signal:ctrl.signal});
        if(doc.version!==version)return [];
        const at=doc.offsetAt(pos);
        const prefix=doc.getText(new vscode.Range(doc.positionAt(Math.max(0,at-5500)),pos));
        const suffix=doc.getText(new vscode.Range(pos,doc.positionAt(at+1700)));
        if(!prefix.trim()||/(-----BEGIN [^-]+ PRIVATE KEY-----|\b(?:api[_-]?key|password|secret|access[_-]?token)\s*[:=]\s*['"][^'"]{8,})/i.test(prefix+suffix))return [];
        const identity=[doc.uri.toString(),version,at];
        const hash=JSON.stringify(identity);
        const settings=await read();
        const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(settings.timeout)]);
        const text=cache?.hash===hash&&Date.now()<cache.expires?cache.text:await complete(settings,{language:doc.languageId,prefix,suffix},signal);
        if(signal.aborted||doc.version!==version||active!==ctrl)return [];
        cache={hash,text,expires:Date.now()+12000};
        refresh();
        return text?[new vscode.InlineCompletionItem(text,new vscode.Range(pos,pos))]:[];
      }catch(e){
        if(!ctrl.signal.aborted){status.text='$(warning) BYOM';status.tooltip=diagnostic(e)+'; click to test again.';}
        return [];
      }finally{dispose.dispose();if(active===ctrl)active=undefined;}
    }
  }));
  context.subscriptions.push({dispose(){active?.abort();cache=undefined;}});
}
function diagnostic(e){
  if(e?.name==='TimeoutError')return 'Request timed out';
  if(e?.message==='fetch failed')return 'Network/TLS error or redirected endpoint';
  return e?.message||'Request failed';
}
module.exports={activate};
