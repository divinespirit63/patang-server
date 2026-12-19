// Patang Udaan server: live players + leaderboard. No packages needed (Node 18+).
const http=require('http'),crypto=require('crypto'),fs=require('fs'),path=require('path');
const PORT=process.env.PORT||8080,FILE=path.join(__dirname,'scores.json'),GUID='258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
let scores={};try{scores=JSON.parse(fs.readFileSync(FILE,'utf8'))}catch(e){}
const clients=new Set();let nextId=1,dirty=true,boardDirty=false;
const clean=s=>String(s||'').replace(/[^\w \-]/g,'').trim().slice(0,14)||'Pilot';
const top=()=>Object.values(scores).map(v=>({n:v.n,s:v.s})).sort((a,b)=>b.s-a.s).slice(0,10);
const server=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'text/plain'});r.end('Patang Udaan server OK')});
function frame(str){const p=Buffer.from(str),n=p.length;let h;if(n<126)h=Buffer.from([0x81,n]);else if(n<65536){h=Buffer.alloc(4);h[0]=0x81;h[1]=126;h.writeUInt16BE(n,2)}else{h=Buffer.alloc(10);h[0]=0x81;h[1]=127;h.writeBigUInt64BE(BigInt(n),2)}return Buffer.concat([h,p])}
function send(c,o){if(c.open)try{c.sock.write(frame(JSON.stringify(o)))}catch(e){}}
function broadcast(o){const f=frame(JSON.stringify(o));for(const c of clients)if(c.open)try{c.sock.write(f)}catch(e){}}
function drop(c){if(!c.open)return;c.open=false;clients.delete(c);try{c.sock.destroy()}catch(e){}dirty=true}
function handle(c,str){
  const now=Date.now();if(now-c.t>1000){c.t=now;c.cnt=0}if(++c.cnt>30)return;
  let m;try{m=JSON.parse(str)}catch(e){return}
  if(!m||typeof m!=='object')return;
  if(m.t==='hi'){c.n=clean(m.n);c.uid=String(m.u||'').replace(/[^\w]/g,'').slice(0,24);dirty=true}
  else if(m.t==='pos'&&m.d&&typeof m.d==='object'){const d=m.d;
    if(typeof d.x==='number'&&isFinite(d.x))c.x=Math.max(0,Math.min(1,d.x));
    if(typeof d.s==='number'&&isFinite(d.s))c.s=Math.max(0,Math.min(1e6,Math.floor(d.s)));
    if(d.p!==undefined)c.p=d.p?1:0;dirty=true}
  else if(m.t==='score'){const s=Math.floor(+m.s);if(!(s>0&&s<=1e6)||!c.uid)return;
    const cur=scores[c.uid];if(!cur||cur.s<s){scores[c.uid]={n:c.n,s};boardDirty=true}}
}
function parse(c){
  for(;;){
    const b=c.buf;if(b.length<2)return;
    const op=b[0]&15,masked=b[1]&128;let len=b[1]&127,off=2;
    if(len===126){if(b.length<4)return;len=b.readUInt16BE(2);off=4}else if(len===127){drop(c);return}
    if(!masked||len>1024){drop(c);return}
    if(b.length<off+4+len)return;
    const mask=b.slice(off,off+4),data=Buffer.alloc(len);
    for(let i=0;i<len;i++)data[i]=b[off+4+i]^mask[i&3];
    c.buf=b.slice(off+4+len);
    if(op===8){drop(c);return}
    if(op===9&&len<126){try{c.sock.write(Buffer.concat([Buffer.from([0x8A,len]),data]))}catch(e){}continue}
    if(op===1)handle(c,data.toString());
  }
}
server.on('upgrade',(req,sock)=>{
  const key=req.headers['sec-websocket-key'];
  if(!key||clients.size>=300){sock.destroy();return}
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+crypto.createHash('sha1').update(key+GUID).digest('base64')+'\r\n\r\n');
  const c={sock,buf:Buffer.alloc(0),id:nextId++,n:'Pilot',x:.5,s:0,p:0,uid:'',cnt:0,t:Date.now(),open:true};
  clients.add(c);send(c,{t:'id',id:c.id});send(c,{t:'board',list:top()});dirty=true;
  sock.on('data',d=>{c.buf=Buffer.concat([c.buf,d]);if(c.buf.length>4096){drop(c);return}parse(c)});
  sock.on('close',()=>drop(c));sock.on('error',()=>drop(c));
});
setInterval(()=>{
  if(dirty){dirty=false;broadcast({t:'peers',list:[...clients].map(c=>({id:c.id,n:c.n,x:c.x,s:c.s,p:c.p}))})}
  if(boardDirty){boardDirty=false;broadcast({t:'board',list:top()});try{fs.writeFileSync(FILE,JSON.stringify(scores))}catch(e){}}
},150);
server.listen(PORT,()=>console.log('Patang Udaan server listening on',PORT));
