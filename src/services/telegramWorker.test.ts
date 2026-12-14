import {build} from "esbuild";
import {beforeAll,expect,it,vi} from "vitest";

type Payload = {
  reference:string;kind:string;date:string;soldBy:string;payment:string;total:number;
  items:{name:string;quantity:number;unitPrice:number}[];
};
type Row = {
  id:string;store_id:string;chat_id:string;status:string;attempts:number;
  next_attempt_at:string;bill_source_key:string;bill_payload:Payload;
  telegram_message_id:string|null;telegram_document_id:string|null;
  last_error?:string;
};

let startWorker: (runtime:unknown,request:unknown,db:unknown)=>void;

beforeAll(async()=>{
  const result=await build({
    entryPoints:["supabase/functions/telegram-outbox-worker/index.ts"],bundle:true,format:"iife",
    platform:"node",write:false,
    plugins:[{
      name:"synthetic-edge-runtime",
      setup(plugin){
        plugin.onResolve({filter:/^(jsr:|npm:)/},({path})=>({path,namespace:"synthetic"}));
        plugin.onLoad({filter:/./,namespace:"synthetic"},({path})=>({
          contents:path.startsWith("npm:") ? "export const createClient = () => database;" : "",
        }));
      },
    }],
  });
  startWorker=new Function("Deno","fetch","database",result.outputFiles[0].text) as typeof startWorker;
});

function row(kind:string,total=49.75,index=0): Row {
  return {
    id:String(index),store_id:"synthetic-shop",chat_id:"retired-destination",status:"pending",attempts:0,
    next_attempt_at:"2000-01-01",bill_source_key:"source:"+index,
    bill_payload:{reference:"QA-"+index,kind,date:"2026-12-10",soldBy:"QA Counter",payment:"UPI",total,
      items:[{name:"QA service",quantity:1,unitPrice:total}]},
    telegram_message_id:null,telegram_document_id:null,
  };
}

function fixture(rows:Row[],fetchMock:typeof fetch,ownerChat="fixture-owner-chat"){
  let worker!: (request:Request)=>Promise<Response>;
  const mockDb={
    rpc:vi.fn(async()=>({data:ownerChat,error:null})),
    from(name:string){
      const filters:((row:Row)=>boolean)[]=[];
      let update:Partial<Row>|null=null;
      const run=()=>{
        if(name==="store_state")return {data:[{name:"Jai Ambey QA"}],error:null};
        if(name!=="telegram_outbox")throw Error("Unexpected table "+name);
        const matches=rows.filter(r=>filters.every(f=>f(r)));
        if(update)matches.forEach(r=>Object.assign(r,update));
        return {data:matches.map(r=>({...r})),error:null};
      };
      const query={
        update(data:Partial<Row>){update=data;return this;},
        select(){return this;},
        eq(key:keyof Row,value:unknown){filters.push(r=>r[key]===value);return this;},
        lte(key:"next_attempt_at",value:string){filters.push(r=>r[key]<=value);return this;},
        or(){return this;},
        order(){return this;},
        limit(){return this;},
        maybeSingle:async()=>{const result=run();return {...result,data:result.data[0]??null};},
        then: (resolve:(value:ReturnType<typeof run>)=>unknown)=>Promise.resolve(run()).then(resolve),
      };
      return query;
    },
  };
  const env:Record<string,string>={CRON_SECRET:"synthetic-secret",SUPABASE_URL:"https://fixture.invalid",TELEGRAM_BOT_TOKEN:"synthetic-bot"};
  startWorker({env:{get:(key:string)=>env[key]},serve:(handler:typeof worker)=>{worker=handler;}},fetchMock,mockDb);
  return ()=>worker(new Request("https://fixture.invalid/worker",{method:"POST",headers:{"x-cron-secret":"synthetic-secret"}}));
}

it("dispatches one text and one complete PDF for every queued counter source",async()=>{
  const kinds=["POS service","Second-hand handset sale","Cybercafe","SIM activation payment receipt","Repair advance","Repair delivery","Other income","Return","Exchange"];
  const rows=kinds.map((kind,n)=>row(kind,49.75,n));
  const calls:{endpoint:string;body:RequestInit["body"]}[]=[];
  const run=fixture(rows,async(input,init)=>{
    calls.push({endpoint:String(input).split("/").pop()!,body:init?.body});
    return Response.json({ok:true,result:{message_id:calls.length}});
  });
  expect(await (await run()).json()).toMatchObject({sent:kinds.length,failed:0});
  expect(await (await run()).json()).toMatchObject({processed:0});
  expect(calls).toHaveLength(kinds.length*2);
  for (const [index,entry] of rows.entries()){
    const [message,document]=calls.slice(index*2,index*2+2);
    expect(message.endpoint).toBe("sendMessage");
    expect(JSON.parse(String(message.body))).toMatchObject({
      chat_id:"fixture-owner-chat",text:expect.stringContaining("Total: INR 49.75"),
    });
    expect(document.endpoint).toBe("sendDocument");
    const form=document.body as FormData;
    expect(form.get("chat_id")).toBe("fixture-owner-chat");
    const file=form.get("document") as File;
    expect(file.name).toBe("QA-"+index+".pdf");
    expect(file.type).toBe("application/pdf");
    const pdf=await file.text();
    expect(pdf).toContain("%PDF-1.4");
    expect(JSON.parse(String(message.body)).text).toContain(entry.bill_payload.reference);
    expect(pdf).toContain(entry.bill_payload.reference);
    expect(pdf).toContain(kinds[index]);
    expect(pdf).toContain("Total: INR 49.75");
    expect(entry).toMatchObject({status:"sent",telegram_message_id:String(index*2+1),telegram_document_id:String(index*2+2)});
  }
});

it("retries the PDF after a confirmed rate limit without duplicating acknowledged text",async()=>{
  const entry=row("SIM receipt");
  const provider=vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ok:true,result:{message_id:11}}))
    .mockResolvedValueOnce(Response.json({ok:false,error_code:429,parameters:{retry_after:3}},{status:429}))
    .mockResolvedValueOnce(Response.json({ok:true,result:{message_id:12}}));
  const run=fixture([entry],provider);
  await run();
  expect(entry).toMatchObject({status:"pending",telegram_message_id:"11",telegram_document_id:null});
  await run();
  expect(provider).toHaveBeenCalledTimes(2);
  entry.next_attempt_at="2000-01-01";
  await run();
  expect(provider).toHaveBeenCalledTimes(3);
  expect(String(provider.mock.calls[2][0])).toMatch(/\/sendDocument$/);
  expect(entry).toMatchObject({status:"sent",telegram_message_id:"11",telegram_document_id:"12"});
});

it("retains a queued bill without an owner route and stops automatic retry after an uncertain send",async()=>{
  const disconnected=row("Cybercafe");
  const provider=vi.fn<typeof fetch>().mockRejectedValue(Error("simulated connection drop"));
  expect(await (await fixture([disconnected],provider,"")()).json()).toMatchObject({waiting:1,sent:0});
  expect(disconnected).toMatchObject({status:"pending",last_error:"OWNER_TELEGRAM_NOT_CONNECTED"});
  expect(provider).not.toHaveBeenCalled();
  const interrupted=row("Repair advance");
  const run=fixture([interrupted],provider);
  await run();
  expect(interrupted).toMatchObject({status:"failed",last_error:expect.stringContaining("DELIVERY_REVIEW_REQUIRED")});
  await run();
  expect(provider).toHaveBeenCalledTimes(1);
});
