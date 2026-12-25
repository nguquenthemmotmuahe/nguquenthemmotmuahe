import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const config=JSON.parse(await readFile(resolve(root,'profile/config.json'),'utf8'));
const port=Number(process.env.PORT||4173);
const types={html:'text/html; charset=utf-8',svg:'image/svg+xml; charset=utf-8',gif:'image/gif',png:'image/png',jpg:'image/jpeg',webp:'image/webp'};
createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://127.0.0.1');
    const relative=decodeURIComponent(url.pathname).replace(/^\//,'')||'preview.html';
    if(!['GET','HEAD'].includes(req.method)||!(relative==='preview.html'||relative===config.banner.path||/^profile\/cards\/[a-z0-9-]+\.svg$/.test(relative))) {
      res.writeHead(404).end('Not found');return;
    }
    const target=resolve(root,relative),meta=await stat(target);
    if(!meta.isFile())throw Error('Not a file');
    res.writeHead(200,{'Content-Type':types[relative.split('.').at(-1)]||'application/octet-stream','Content-Length':meta.size,'Cache-Control':'no-cache'});
    if(req.method==='HEAD')res.end();else createReadStream(target).pipe(res);
  }catch{res.writeHead(404).end('Not found');}
}).listen(port,'127.0.0.1',()=>console.log('Preview running at http://127.0.0.1:'+port+'/'));
