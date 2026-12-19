'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const http=require('node:http');
test('editor adapter: context → HTTP → inline insertion, cancellation and credential binding',async t=>{
  let seen=[], value='const add = (a,b) => ;\n', version=1, onConfig, provider;
  const server=http.createServer(async(req,res)=>{
    let buf='';for await(const chunk of req)buf+=chunk;
    seen.push({path:req.url,key:req.headers.authorization,payload:JSON.parse(buf)});
    res.end('{"choices":[{"message":{"content":" a+b;\\n"}}]}');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();server.close();});
  const base='http://127.0.0.1:'+server.address().port+'/v1';
  const config={baseUrl:base,model:'fake',protocol:'chat',enabled:true,delayMs:5,timeoutMs:1000,maxTokens:32};
  const dispose=()=>({dispose(){}});
  const mock={
    commands:{registerCommand:dispose},
    workspace:{isTrusted:true,getConfiguration:()=>({get:k=>config[k]}),onDidChangeConfiguration(fn){onConfig=fn;return dispose();}},
    StatusBarAlignment:{Right:1},window:{createStatusBarItem:()=>({show(){},dispose(){}})},
    languages:{registerInlineCompletionItemProvider(_selector,p){provider=p;return dispose();}},
    Range:class {constructor(start,end){Object.assign(this,{start,end});}},
    InlineCompletionItem:class {constructor(insertText,range){Object.assign(this,{insertText,range});}}
  };
  const old=Module._load;
  try {
    Module._load=function(name,...args){return name==='vscode'?mock:old.call(this,name,...args);};
    require('../extension').activate({subscriptions:[],secrets:{onDidChange:dispose,get:async()=>JSON.stringify({key:'fixture-credential',mode:'chat',destination:base+'/chat/completions'})}});
  } finally {Module._load=old;}
  const token={isCancellationRequested:false,onCancellationRequested:dispose};
  const doc={get version(){return version;},languageId:'javascript',uri:{path:'/demo.js',toString:()=>'/demo.js'},positionAt:x=>Math.min(x,value.length),offsetAt:x=>x,getText:r=>value.slice(r.start,r.end)};
  const pos=value.indexOf(';');
  const items=await provider.provideInlineCompletionItems(doc,pos,{},token);
  assert.equal(items[0].insertText,' a+b');
  assert.equal(items[0].range.start,pos);
  assert.equal(items[0].range.end,pos);
  assert.equal(seen[0].key,'Bearer fixture-credential');
  assert.equal(JSON.parse(seen[0].payload.messages[1].content).suffix,';\n');
  await provider.provideInlineCompletionItems(doc,pos,{},token);
  assert.equal(seen.length,1,'cached identical request');
  version++;
  const stale=provider.provideInlineCompletionItems(doc,pos,{},token);
  const recent=provider.provideInlineCompletionItems(doc,pos,{},token);
  assert.deepEqual(await stale,[]);
  assert.equal((await recent).length,1);
  assert.equal(seen.length,2,'only latest call reaches provider');
  config.baseUrl=base+'/changed';onConfig({affectsConfiguration:()=>true});
  assert.deepEqual(await provider.provideInlineCompletionItems(doc,pos,{},token),[]);
  assert.equal(seen.length,2,'key not sent after endpoint change');
  config.enabled=false;
  assert.deepEqual(await provider.provideInlineCompletionItems(doc,pos,{},token),[]);
});
