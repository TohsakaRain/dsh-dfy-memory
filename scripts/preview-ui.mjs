import http from 'node:http';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {bundle} from './build-ui.mjs';

export async function preview(port=0){
  const host=await build({
    entryPoints:[fileURLToPath(new URL('../test/ui/preview.js',import.meta.url))],
    bundle:true,write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'},
  });
  const html='<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    +'<title>大肥鱼记忆 · 独立预览</title><style>body{font:14px system-ui;max-width:960px;margin:16px auto;padding:0 12px;color:#222}button,input,select{font:inherit}aside{color:#685320}</style>'
    +'<aside>本地预览 · 全部为虚构数据，刷新后重置</aside><main id="panel"></main><script src="/host.js"></script><script src="/client.js"></script></html>';
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'");
    res.setHeader('Content-Type','text/javascript; charset=utf-8');
    if(req.url==='/'){
      res.setHeader('Content-Type','text/html; charset=utf-8');
      return res.end(html);
    }
    if(req.url==='/host.js')return res.end(host.outputFiles[0].contents);
    if(req.url==='/client.js'){
      try{return res.end(await bundle())}
      catch(e){console.error(e);return res.writeHead(500).end()}
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
  return {origin:'http://127.0.0.1:'+server.address().port,close:()=>server.close()};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const {origin}=await preview(Number(process.env.PORT||0));
  console.log('大肥鱼记忆独立预览',origin);
}
