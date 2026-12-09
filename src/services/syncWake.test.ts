import {it,expect,vi} from "vitest";
import {createSyncWake} from "./syncWake";
it("coalesces new operations during a flush without overlapping or losing a wake",async()=>{
 let release!:()=>void;const first=new Promise<void>(r=>release=r);
 const run=vi.fn().mockImplementationOnce(()=>first).mockResolvedValue(undefined);
 const pump=createSyncWake(run,()=>true);
 const ongoing=pump.wake();await pump.wake();await pump.wake();
 expect(run).toHaveBeenCalledTimes(1);release();await ongoing;expect(run).toHaveBeenCalledTimes(2);
});
it("waits for connectivity and stops after cleanup",async()=>{
 let online=false;const run=vi.fn().mockResolvedValue(undefined);const pump=createSyncWake(run,()=>online);
 await pump.wake();expect(run).not.toHaveBeenCalled();online=true;await pump.wake();expect(run).toHaveBeenCalledTimes(1);pump.stop();await pump.wake();expect(run).toHaveBeenCalledTimes(1);
});

it("drains 1000 burst cycles without overlapping workers or losing a queued wake",async()=>{
 let concurrent=0,peak=0,runs=0;
 let release:()=>void=()=>{};
 const pump=createSyncWake(async()=>{concurrent++;peak=Math.max(peak,concurrent);runs++;if(runs%2===1)await new Promise<void>(r=>release=r);concurrent--;},()=>true);
 for(let cycle=0;cycle<1000;cycle++){const first=pump.wake();await Promise.all(Array.from({length:20},()=>pump.wake()));release();await first;}
 expect(peak).toBe(1);expect(runs).toBe(2000);pump.stop();
});
