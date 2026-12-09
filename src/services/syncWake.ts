/** Coalesce wakeups but never lose a new operation queued during an active flush. */
export const QUEUE_WAKE="dsmdh:queue-ready";
export const QUEUE_CHANGED="dsmdh:queue-changed";
export const STATE_DIRTY="dsmdh:state-dirty";
export function emitSyncEvent(name:string){if(typeof window!=="undefined")window.dispatchEvent(new Event(name));}
export function createSyncWake(run:()=>Promise<void>,canRun:()=>boolean){
 let active=true,busy=false,again=false;
 async function wake(){
  if(!active||!canRun())return;
  if(busy){again=true;return;}
  busy=true;
  try{do{again=false;await run();}while(active&&again&&canRun());}
  finally{busy=false;}
 }
 return {wake,stop(){active=false;again=false;}};
}
