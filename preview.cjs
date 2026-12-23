'use strict';
// This server only ever returns the bundled page, never directory contents.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {spawn,spawnSync} = require('node:child_process');
const {createInterface} = require('node:readline');
const html = fs.readFileSync(path.join(__dirname,'index.html'));
const server = http.createServer((req,res)=>{
  if(!['GET','HEAD'].includes(req.method) || !['/','/index.html'].includes(req.url.split('?')[0])){
    res.writeHead(404);res.end();return;
  }
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':html.length,
    'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
  res.end(req.method==='HEAD'?undefined:html);
});
const io=createInterface({input:process.stdin,output:process.stdout});
let tunnel;
function stop(){
  if(tunnel && tunnel.exitCode===null) tunnel.kill();
  server.close();io.close();
}
io.on('SIGINT',stop);
process.on('SIGINT',stop);
function findTool(){
  const locations=[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean);
  for(const p of locations){
    for(const sub of ['cloudflared','Microsoft/WinGet/Links']){
      const file=path.join(p,sub,'cloudflared.exe');
      if(fs.existsSync(file))return file;
    }
  }
  const where=spawnSync('where.exe',['cloudflared.exe'],{encoding:'utf8'});
  return (where.stdout||'').split(/\r?\n/).find(f=>f&&path.dirname(f)!==process.cwd());
}
function share(local){
  const bin=findTool();
  if(!bin){
    io.question('需要 Cloudflare 官方隧道工具。输入 Y 通过 winget 安装，其他键保留本地预览：',v=>{
      if(v.trim().toUpperCase()!=='Y')return;
      const install=spawnSync('winget.exe',['install','--id','Cloudflare.cloudflared','--exact','--source','winget'],{stdio:'inherit'});
      if(install.status===0&&findTool())share(local);
      else console.log('未检测到工具，请确认安装完成后重新启动。');
    });return;
  }
  console.log('正在申请临时链接，请保持此窗口打开。按 Ctrl+C 结束。');
  tunnel=spawn(bin,['tunnel','--url',local],{stdio:['ignore','pipe','pipe']});
  let issued=false;
  for(const output of [tunnel.stdout,tunnel.stderr]){
    createInterface({input:output}).on('line',line=>{
      const match=line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i);
      if(match&&!issued){issued=true;console.log('\n分享地址（等待隧道连接后可访问）\n'+match[0]+'\n');}
      if(/Registered tunnel connection/i.test(line))console.log('隧道已连接。');
      if(/\bERR\b/.test(line))console.log(line);
    });
  }
  tunnel.on('error',e=>console.error(e.message));
  tunnel.on('exit',()=>console.log('公网分享已结束。'));
}
server.listen(0,'127.0.0.1',()=>{
  const local='http://127.0.0.1:'+server.address().port;
  console.log('V10 包装设计  |  本机预览 '+local+'\n按 Ctrl+C 停止服务。');
  const chrome=[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean)
    .map(p=>path.join(p,'Google/Chrome/Application/chrome.exe')).find(p=>fs.existsSync(p));
  if(chrome)spawn(chrome,[local],{stdio:'ignore',detached:true}).on('error',()=>console.log('请手动打开本机地址。')).unref();
  io.question('输入 1 并回车，使用 Cloudflare 临时公开此网页；直接回车仅本机查看。\n任何获得链接的人均可查看工具，个人贴图和操作不会同步。\n请选择：',s=>{
    if(s.trim()==='1')share(local);
    else console.log('仅本机访问。');
  });
});
