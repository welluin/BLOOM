import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const mime = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.wav':'audio/wav','.ogg':'audio/ogg','.mp3':'audio/mpeg','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8' };
try { await fs.access(path.join(root,'index.html')); } catch { console.error('Нет готовой сборки dist/index.html. Сначала выполните npm install и npm run build.'); process.exit(1); }
const server=http.createServer(async(req,res)=>{
  try {
    if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{'Allow':'GET, HEAD'});return res.end();}
    const raw=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    if(raw.includes('\\')||raw.includes('\0')){res.writeHead(400);return res.end('Bad path');}
    let file=path.resolve(root,'.'+raw);
    if(file!==root&&!file.startsWith(root+path.sep)){res.writeHead(403);return res.end('Forbidden');}
    let s=await fs.stat(file);
    if(s.isDirectory()){file=path.join(file,'index.html');s=await fs.stat(file)}
    const real=await fs.realpath(file); const realRoot=await fs.realpath(root);
    if(!real.startsWith(realRoot+path.sep)||!s.isFile()){res.writeHead(403);return res.end('Forbidden');}
    res.writeHead(200,{'Content-Type':mime[path.extname(real).toLowerCase()]??'application/octet-stream','Content-Length':s.size,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
    if(req.method==='HEAD')return res.end();
    createReadStream(real).on('error',()=>res.destroy()).pipe(res);
  }catch{if(!res.headersSent)res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('Not found');}
});
const portArg=process.argv.find(a=>a.startsWith('--port='));
const preferred=portArg?Number(portArg.split('=')[1]):4173;
if(!Number.isInteger(preferred)||preferred<0||preferred>65535){console.error('Некорректный порт');process.exit(1);}
server.once('error',e=>{if(e.code==='EADDRINUSE')console.error('Порт занят. Закрой предыдущий запуск или укажи --port=0.');else console.error(e.message);process.exit(1)});
server.listen(preferred,'127.0.0.1',()=>{
  const url='http://127.0.0.1:'+server.address().port+'/';
  console.log('BLOOM готов: '+url);
  console.log('Окно должно оставаться открытым. Чтобы закончить игру, нажми Ctrl+C здесь.');
  if(process.platform==='win32'&&!process.argv.includes('--no-browser')){
    spawn('explorer.exe',[url],{detached:true,stdio:'ignore',windowsHide:true}).unref();
  }
});
