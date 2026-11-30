// The hub carries only invalidation events, never customer data.
export class CalendarLive {
 constructor(state){this.state=state;}
 async fetch(request){
  const path=new URL(request.url).pathname;
  if(path==='/invalidate'&&request.method==='POST'){
   for(const socket of this.state.getWebSockets()){
    try{socket.send('calendar-changed');}catch{try{socket.close(1011,'Reconnect');}catch{}}
   }
   return new Response(null,{status:204});
  }
  if(path==='/connect'&&request.headers.get('Upgrade')?.toLowerCase()==='websocket'){
   const [client,server]=Object.values(new WebSocketPair());
   this.state.acceptWebSocket(server);
   return new Response(null,{status:101,webSocket:client});
  }
  return new Response('Not found',{status:404});
 }
 webSocketMessage(socket,message){/* read-only subscriber */}
 webSocketClose(socket,code){try{socket.close(code===1000?1000:1011,'Closed');}catch{}}
 webSocketError(socket){try{socket.close(1011,'Reconnect');}catch{}}
}
export const calendarMutation=path=>path==='/api/bookings'||path==='/api/stripe/webhook'||path==='/api/advance/report'||path.startsWith('/api/admin/slots')||path.startsWith('/api/admin/bookings/')||path.startsWith('/api/admin/prepayments/')||path==='/api/admin/booking-state';
const hub=env=>env.CALENDAR_LIVE?.get(env.CALENDAR_LIVE.idFromName('public-calendar'));
export async function connectCalendar(req,env){
 const stub=hub(env);if(!stub)return new Response('Live calendar unavailable',{status:503});
 const origin=req.headers.get('Origin');
 if(origin&&origin!==new URL(req.url).origin)return new Response('Forbidden',{status:403});
 if(req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('WebSocket required',{status:426});
 return stub.fetch('https://calendar.internal/connect',{headers:{Upgrade:'websocket'}});
}
export async function notifyCalendar(env){
 try{const stub=hub(env);if(stub)await stub.fetch('https://calendar.internal/invalidate',{method:'POST'});}
 catch(err){console.warn('Calendar live signal unavailable',err?.message);}
}
