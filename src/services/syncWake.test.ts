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
