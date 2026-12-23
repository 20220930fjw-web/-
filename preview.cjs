'use strict';
// Private editor and read-only public viewer use separate loopback ports.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {spawn,spawnSync} = require('node:child_process');
const {createInterface} = require('node:readline');
const html = fs.readFileSync(path.join(__dirname,'index.html'));
const {randomBytes}=require('node:crypto');
const home=path.join(process.env.LOCALAPPDATA||require('node:os').homedir(),'V10-Preview','shares');
const editor='http://127.0.0.1:18763';
let publicURL='',connected=false;
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
function application(privateMode){
 return http.createServer((req,res)=>{
 const send=(code,body,type='text/plain; charset=utf-8')=>{
 res.writeHead(code,{...headers,'Content-Type':type});res.end(req.method==='HEAD'?undefined:body)};
 const route=req.url.split('?')[0];
 if(privateMode&&req.headers.host!=='127.0.0.1:18763')return send(403,'Forbidden');
 if(privateMode&&route==='/share'&&req.method==='POST'){
 if(req.headers.origin!==editor||req.headers['content-type']!=='application/json')return send(403,'Forbidden');
 if(!connected||!publicURL)return send(503,'请在启动窗口输入 1，等待隧道连接完成。未连接时可用离线文件分享。');
 const limit=64*1024*1024;
 if(!req.headers['content-length']||Number(req.headers['content-length'])>limit)return send(413,'设计超过 64 MB，请缩小贴图或使用离线文件。');
 let length=0;const chunks=[];
 req.on('data',b=>{length+=b.length;if(length<=limit)chunks.push(b)});
 req.on('end',async()=>{
 if(length>limit)return send(413,'设计过大');
 const data=Buffer.concat(chunks);
 try{
 const doc=JSON.parse(data.toString('utf8'));
 if(doc.version!==12||!Array.isArray(doc.images))return send(400,'无效的设计');
 const id=randomBytes(24).toString('hex');
 await fs.promises.mkdir(home,{recursive:true});
 await fs.promises.writeFile(path.join(home,id+'.json'),data,{flag:'wx',mode:0o600});
 send(201,publicURL+'/v/'+id);
 }catch{send(500,'无法保存，请检查磁盘空间。')}
 });return;
 }
 if(!['GET','HEAD'].includes(req.method))return send(405,'Read only');
 const match=route.match(/^\/v\/([0-9a-f]{48})(\.json)?$/);
 if(match)return fs.readFile(path.join(home,match[1]+'.json'),(err,body)=>{
 if(err)return send(404,'Design not found');
 if(match[2])send(200,body,'application/json');
 else send(200,html,'text/html; charset=utf-8')
 });
 if(privateMode&&(route==='/'||route==='/index.html'))return send(200,html,'text/html; charset=utf-8');
 send(404,'Use a design link');
 });
}
const server=application(true),viewer=application(false);
server.on('error',e=>{console.error('本机端口不可用，请检查是否已经启动。',e.code);io.close();process.exitCode=1});
const io=createInterface({input:process.stdin,output:process.stdout});
let tunnel;
function stop(){
  if(tunnel && tunnel.exitCode===null) tunnel.kill();
  if(viewer.listening)viewer.close();server.close();io.close();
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
  publicURL='';connected=false;
  for(const output of [tunnel.stdout,tunnel.stderr]){
    createInterface({input:output}).on('line',line=>{
      const match=line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i);
      if(match)publicURL=match[0];
      if(/Registered tunnel connection/i.test(line)&&!connected){connected=true;console.log('隧道已连接。请在本机网页点击分享按钮生成专属链接。');}
      if(/\bERR\b/.test(line))console.log(line);
    });
  }
  tunnel.on('error',e=>console.error(e.message));
  tunnel.on('exit',()=>{connected=false;console.log('公网分享已结束。')});
}
server.listen(18763,'127.0.0.1',()=>{
  const local='http://127.0.0.1:'+server.address().port;
  console.log('V10 包装设计  |  本机预览 '+local+'\n按 Ctrl+C 停止服务。');
  const chrome=[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean)
    .map(p=>path.join(p,'Google/Chrome/Application/chrome.exe')).find(p=>fs.existsSync(p));
  if(chrome)spawn(chrome,[local],{stdio:'ignore',detached:true}).on('error',()=>console.log('请手动打开本机地址。')).unref();
  io.question('输入 1 并回车，使用 Cloudflare 临时公开此网页；直接回车仅本机查看。\n任何获得链接的人均可查看工具，只有点击分享后才会发布该设计及贴图。\n请选择：',s=>{
    if(s.trim()==='1')viewer.listen(0,'127.0.0.1',()=>share('http://127.0.0.1:'+viewer.address().port));
    else console.log('仅本机访问。');
  });
});
