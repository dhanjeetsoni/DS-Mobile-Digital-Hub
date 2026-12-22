import {afterEach,expect,it,vi} from "vitest";

const initialize=vi.hoisted(()=>vi.fn(async()=>({
  Database:class {
    run(){}
    exec(){return [];}
    close(){}
  },
})));
vi.mock("sql.js",()=>({default:initialize}));
vi.mock("sql.js/dist/sql-wasm.wasm?url",()=>({default:"/sql-wasm.wasm"}));
afterEach(()=>vi.unstubAllGlobals());

it("retries a failed WebView queue asset read before initializing sql.js",async()=>{
  const minimumValidWasm=new Uint8Array([0,97,115,109,1,0,0,0]);
  const fetchAsset=vi.fn()
    .mockResolvedValueOnce(new Response("temporarily unavailable",{status:503}))
    .mockResolvedValueOnce(new Response(minimumValidWasm));
  vi.stubGlobal("fetch",fetchAsset);
  vi.stubGlobal("localStorage",{getItem:()=>null});
  const {sqliteList}=await import("./localSqlite");

  await expect(sqliteList()).rejects.toThrow("Offline queue engine could not load");
  expect(initialize).not.toHaveBeenCalled();
  await expect(sqliteList()).resolves.toEqual([]);
  await expect(sqliteList()).resolves.toEqual([]);
  expect(fetchAsset).toHaveBeenCalledTimes(2);
  expect(initialize).toHaveBeenCalledTimes(1);
});
