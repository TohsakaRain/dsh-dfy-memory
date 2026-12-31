import fs from 'node:fs';
import http from 'node:http';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {bundle} from './build-ui.mjs';

export async function preview(port=0,offline=false){
  const host=await build({
    entryPoints:[fileURLToPath(new URL('../test/ui/preview.js',import.meta.url))],
    bundle:true,minify:true,write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'},
  });
  const html='<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    +'<title>大肥鱼记忆 · 独立预览</title><style>body{font:13px system-ui;background:#f4f4f5;margin:24px auto;padding:0 12px;color:#18181b}button,input,select{font:inherit}aside{color:#71717a;font-size:11px;text-align:center;margin:14px auto}'
    +'@media(prefers-color-scheme:dark){body{background:#111113;color:#f4f4f5}aside{color:#a1a1aa}}</style>'
    +'<main id="panel"></main><aside>本地预览 · 全部为虚构数据，刷新后重置</aside><script src="/host.js"></script><script src="/client.js"></script></html>';
  if(offline){
    const inline=js=>'<script>'+js.replaceAll(/<\/script/gi,'<\\/script')+'</script>';
    const client=await bundle();
    return html.replace('<script src="/host.js"></script>',()=>inline(host.outputFiles[0].text))
      .replace('<script src="/client.js"></script>',()=>inline(client));
  }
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
  if(process.argv.includes('--html')){
    fs.mkdirSync('artifacts/ui',{recursive:true});
    fs.writeFileSync('artifacts/ui/preview.html',await preview(0,true));
  }else{
    const {origin}=await preview(Number(process.env.PORT||0));
    console.log('大肥鱼记忆独立预览',origin);
  }
}
