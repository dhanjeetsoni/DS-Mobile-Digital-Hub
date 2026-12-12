import assert from "node:assert/strict";

export function counterBillFixture(role, body, shop) {
  assert.equal(body.p_store_id, shop);
  const bill = (reference,module,fields={}) => ({
    reference, module, key:module+":"+reference, sync:"synced", telegram:"pending",
    recordedAt:"2026-12-12T05:55:00+05:30", outboxId:module+"-fixture", ...fields,
  });
  const own = [
    bill("OFF-QA-COUNTER","pos",{sync:"pending",telegram:null,outboxId:null}),
    bill("QA-CYBER-42","xerox",{telegram:"sending",textSent:true,pdfSent:false}),
    bill("QA-PARTIAL-ACK","pos",{telegram:"sent",textSent:true,pdfSent:false}),
    bill("QA-CASH-DELIVERED","pos",{localReference:"OFF-FINAL",telegram:"sent",textSent:true,pdfSent:true}),
  ];
  const other = [
    bill("QA-REPAIR-ADV","repair-advance",{waitingForBot:true}),
    bill("QA-REPAIR-DEL","repair-delivery",{telegram:"failed"}),
    bill("QA-SIM","sim",{retryScheduled:true}),
    bill("QA-INCOME","income",{telegram:"missing",outboxId:null}),
    bill("QA-EXCHANGE","exchange"),
    bill("QA-RETURN","return"),
    bill("QA-CORRECTION","sale-correction"),
  ];
  const all = role === "staff" ? own : [...own,...other];
  const reference = body.p_reference?.toLowerCase() || "";
  return {truncated:false,bills:all.filter(row => [row.reference,row.localReference].some(s => s?.toLowerCase().includes(reference)))};
}

export async function checkCounterBillStatus(page, role) {
  await page.getByRole("button",{name:"Bills & Sync",exact:true}).click();
  const dialog = page.getByRole("dialog",{name:"Bills & Sync",exact:true});
  await dialog.waitFor();
  const row = (ref)=>dialog.getByRole("listitem").filter({has:page.getByText(ref,{exact:true})});
  await row("OFF-QA-COUNTER").getByText("Waiting for sync",{exact:true}).waitFor();
  await row("QA-CYBER-42").getByText("Text ✓ · PDF waiting",{exact:true}).waitFor();
  await row("QA-PARTIAL-ACK").getByText("Delivery needs review",{exact:true}).waitFor();
  assert.equal(await row("QA-CASH-DELIVERED").count(),0);
  if (role === "staff") {
    assert.equal(await row("QA-REPAIR-ADV").count(),0);
    assert.equal(await dialog.getByRole("button",{name:"Review & retry"}).count(),0);
  } else {
    await row("QA-REPAIR-ADV").getByText("Waiting for owner bot",{exact:true}).waitFor();
    await row("QA-REPAIR-DEL").getByText("Delivery needs review",{exact:true}).waitFor();
    await row("QA-SIM").getByText("Delivery retry scheduled",{exact:true}).waitFor();
    await row("QA-INCOME").getByText("Missing outbox entry",{exact:true}).waitFor();
    for (const ref of ["QA-EXCHANGE","QA-RETURN","QA-CORRECTION"]) await row(ref).waitFor();
  }
  await dialog.getByLabel("Bill status filter").selectOption("delivered");
  await dialog.getByLabel("Bill reference",{exact:true}).fill("OFF-FINAL");
  await row("QA-CASH-DELIVERED").getByText("Delivered",{exact:true}).waitFor();
  assert.equal(await row("QA-PARTIAL-ACK").count(),0);
  assert(await dialog.evaluate(el => el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1));
  await dialog.getByRole("button",{name:"Close",exact:true}).click();
  await dialog.waitFor({state:"detached"});
}
