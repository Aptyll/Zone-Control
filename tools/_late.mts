import { createServer } from 'node:http'; import { WebSocketServer } from 'ws'; import { TURN_MS } from '../server/room'; import { LocalRooms } from '../server/rooms';
const rooms:any=new LocalRooms(); let off=0; const now=()=>Date.now()+off; let last:any;
const http=createServer((q,r)=>{const m=Number(new URL(q.url!,'http://x').searchParams.get('min')); if(m){const n=m*60000/3000;for(let i=0;i<n;i++){off+=3000;last.pulse(now())}} r.end(String(last?.tick))});
new WebSocketServer({server:http}).on('connection',(s,req)=>{const at:any=rooms.find(new URL(req.url!,'http://x').searchParams.get('code'));last=at;const l={send:(t:string)=>s.readyState===1&&s.send(t),close:()=>s.close()};s.on('message',d=>at.receive(l,String(d),now()));s.on('close',()=>at.closed(l,now()))});
setInterval(()=>last?.pulse(now()),TURN_MS/2); http.listen(8790,()=>console.log('late up'));
