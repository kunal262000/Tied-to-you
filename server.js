const http=require('http'),fs=require('fs'),path=require('path'),{WebSocketServer}=require('ws');
const server=http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});fs.createReadStream(path.join(__dirname,'game.html')).pipe(r)});
const wss=new WebSocketServer({server});
const PW=24,PH=32,ROPE=140;
// level 1: [x, y, width, lantern]
const plats=[[0,2000,400,1]];
const xs=[60,200,90,240,140,20,170,270,130,30,180,260,100,10,150,250,120,40,200,280,160,60];
xs.forEach((x,i)=>{const cp=(i+1)%6==0;plats.push([cp?60:x,2000-(i+1)*80,cp?280:120,cp?1:0])});
const top=2000-(xs.length+1)*80;plats.push([40,top,320,1]);
const socks=[null,null];
let P,rope,check,won,falls=0;
function reset(i){check=i;rope=ROPE;const[x,y,w]=plats[i];
  P=[0,1].map(n=>({x:x+w/2-40+n*60,y:y-PH,vx:0,vy:0,g:true,coy:0,grip:false,face:1,heart:0,in:(P&&P[n].in)||{},was:false}))}
function restart(){falls=0;won=false;reset(0)}
restart();
function step(dt){
  for(const p of P){const k=p.in,dir=(k.r?1:0)-(k.l?1:0);
    p.grip=!!k.g&&p.g;p.coy=p.g?.12:p.coy-dt;p.heart=Math.max(0,p.heart-dt);if(dir)p.face=dir;
    if(p.grip){p.vx=p.vy=0}else{
      if(p.g)p.vx=dir*190;else if(dir)p.vx+=(dir*190-p.vx)*Math.min(1,dt*5);
      if(k.j&&!p.was&&p.coy>0){p.vy=-620;p.coy=0}
      if(!k.j&&p.vy<-250)p.vy=-250;
      p.vy=Math.min(900,p.vy+1800*dt)}
    p.was=!!k.j;
    const before=p.y+PH;p.x=Math.max(0,Math.min(400-PW,p.x+p.vx*dt));p.y+=p.vy*dt;p.g=false;
    if(p.vy>=0)for(const[x,y,w]of plats)if(p.x+PW>x&&p.x<x+w&&before<=y+1&&p.y+PH>=y){p.y=y-PH;p.vy=0;p.g=true;break}
  }
  const[a,b]=P;
  rope=a.grip||b.grip?Math.max(12,rope-80*dt):Math.min(ROPE,rope+200*dt);
  const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);
  if(d>rope){const nx=dx/d,ny=dy/d,w=p=>p.grip?0:p.g?.35:1,wa=w(a),wb=w(b),sum=wa+wb;
    if(sum){const over=d-rope,away=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny;
      for(const[p,wt,s]of[[a,wa,1],[b,wb,-1]]){const f=wt/sum;p.x+=s*nx*over*f;p.y+=s*ny*over*f;
        if(away>0){p.vx+=s*nx*away*f;p.vy+=s*ny*away*f}p.x=Math.max(0,Math.min(400-PW,p.x))}}}
  for(let i=check+1;i<plats.length;i++){const[,y,,cp]=plats[i];if(cp&&P.every(p=>p.g&&Math.abs(p.y+PH-y)<2))check=i}
  if(P.some(p=>p.y>plats[check][1]+240)){falls++;reset(check)}
  if(check==plats.length-1)won=true;
}
wss.on('connection',ws=>{
  const id=socks.indexOf(null);
  if(id<0){ws.send(JSON.stringify({full:1}));return ws.close()}
  socks[id]=ws;ws.send(JSON.stringify({id,plats}));
  ws.on('message',m=>{let d;try{d=JSON.parse(m)}catch{return}
    if(d.heart)P[id].heart=1.5;else if(d.again){if(won)restart()}else P[id].in=d});
  ws.on('close',()=>{socks[id]=null;P[id].in={}});
});
setInterval(()=>{const both=socks.every(Boolean);if(both&&!won)for(let i=0;i<2;i++)step(1/60);
  const msg=JSON.stringify({p:P.map(p=>[p.x,p.y,p.face,p.grip,p.heart>0]),check,falls,won,both});
  socks.forEach(s=>s&&s.readyState===1&&s.send(msg))},1000/30);
server.listen(8000,()=>console.log('Game on http://localhost:8000'));
