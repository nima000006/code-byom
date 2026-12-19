'use strict';
// Deterministic local fixture. No access to files, production models, or keys.
const http=require('node:http');
const server=http.createServer(async(req,res)=>{
  if(req.method!=='POST'||!['/v1/chat/completions','/v1/completions'].includes(req.url)){res.writeHead(404).end();return;}
  if(req.headers.authorization){res.writeHead(400).end();return;}
  let raw='';
  for await (const chunk of req){raw+=chunk;if(raw.length>64000){res.writeHead(413).end();return;}}
  try {
    const data=JSON.parse(raw);
    if(data.model!=='byom-demo'){res.writeHead(404).end();return;}
    const fim=req.url==='/v1/completions';
    const prefix=fim?data.prompt:JSON.parse(data.messages.at(-1).content).prefix;
    const completion=/const add = \(a, b\) =>\s*$/.test(prefix)?' a + b':'';
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify({choices:[fim?{text:completion}:{message:{content:completion}}]}));
  }catch{res.writeHead(400).end();}
});
server.listen(17654,'127.0.0.1',()=>console.log('Demo available at http://127.0.0.1:17654/v1; model: byom-demo'));
