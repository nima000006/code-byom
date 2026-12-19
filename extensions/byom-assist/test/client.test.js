'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const http=require('node:http');
const {complete,endpoint,normalize}=require('../client');
const input={language:'typescript',prefix:'const add = (a: number, b: number) => ',suffix:';\n'};
async function server(t,fn){
  const srv=http.createServer(async(req,res)=>{
    let body=''; for await(const b of req)body+=b;
    fn(req,res,body?JSON.parse(body):null);
  });
  await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve));
  t.after(()=>{srv.closeAllConnections();return new Promise(resolve=>srv.close(resolve));});
  return 'http://127.0.0.1:'+srv.address().port+'/v1';
}
function settings(base,mode='chat'){return {base,mode,key:'integration-example',model:'test-model',maxTokens:32};}
test('real HTTP: route, bearer, model and bounded prefix/suffix shape',async t=>{
  let seen;
  const base=await server(t,(req,res,body)=>{
    seen={path:req.url,auth:req.headers.authorization,body};
    res.end(JSON.stringify({choices:[{message:{content:'a + b;\n'}}]}));
  });
  assert.equal(await complete(settings(base),input,AbortSignal.timeout(1000)),'a + b');
  assert.equal(seen.path,'/v1/chat/completions');
  assert.equal(seen.auth,'Bearer integration-example');
  assert.equal(seen.body.model,'test-model');
  assert.equal(seen.body.stream,false);
  assert.deepEqual(JSON.parse(seen.body.messages[1].content),input);
});
test('real HTTP FIM sends suffix and parses choices.text',async t=>{
  let seen;
  const base=await server(t,(req,res,body)=>{seen=[req.url,req.headers.authorization,body];res.end('{"choices":[{"text":"a + b"}]}');});
  assert.equal(await complete({...settings(base,'fim'),key:undefined},input),'a + b');
  assert.deepEqual(seen,['/v1/completions',undefined,{model:'test-model',max_tokens:32,stream:false,temperature:0,prompt:input.prefix,suffix:input.suffix}]);
});
test('rejects unsafe URLs and keeps custom path',()=>{
  for(const s of ['http://example.org','https://user:pw@example.org','https://example.org?token=x','file:///etc/hosts'])assert.throws(()=>endpoint(s,'chat'));
  assert.equal(endpoint('https://example.org/api/v1/','chat'),'https://example.org/api/v1/chat/completions');
});
test('does not follow redirects or forward bearer',async t=>{
  let followed=false;
  const sink=await server(t,(_req,res)=>{followed=true;res.end();});
  const base=await server(t,(_req,res)=>{res.writeHead(307,{Location:sink});res.end();});
  await assert.rejects(complete(settings(base),input));
  assert.equal(followed,false);
});
test('HTTP error does not echo provider response, and 429 is actionable',async t=>{
  const base=await server(t,(_req,res)=>{res.writeHead(429);res.end('PRIVATE_DATA');});
  await assert.rejects(complete(settings(base),input),{message:'Provider HTTP 429: rate limit or quota reached'});
});
test('aborts slow responses and limits response size',async t=>{
  let huge=false;
  const base=await server(t,(_req,res)=>{if(huge)res.end('x'.repeat(270000));});
  await assert.rejects(complete(settings(base),input,AbortSignal.timeout(30)),{name:'TimeoutError'});
  huge=true;
  await assert.rejects(complete(settings(base),input,AbortSignal.timeout(1000)),/exceeds/);
});
test('normalizes fenced code without trimming indentation',()=>{
  assert.equal(normalize('\x60\x60\x60ts\n  a + b\n\x60\x60\x60','pre',''), '  a + b');
  assert.equal(normalize('  \n','pre',''), '');
});
test('modern chat uses max_completion_tokens and omits temperature',()=>{
  const {requestBody}=require('../client');
  const body=requestBody({...input,...settings('https://example.org','chat-modern')});
  assert.equal(body.max_completion_tokens,32);
  assert.ok(!('max_tokens' in body));
  assert.ok(!('temperature' in body));
});
