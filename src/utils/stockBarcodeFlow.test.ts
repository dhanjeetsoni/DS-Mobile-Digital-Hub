import {describe,expect,it} from "vitest";
import {stockGtin,exactBarcodeRecord,sameStockBarcode} from "../../supabase/functions/_shared/stockBarcode";
import {readAndroidCounterDraft,saveAndroidCounterDraft,type AndroidCounterDraft} from "../services/androidCounterDraft";

describe("stock barcode lookup",()=>{
 it("matches UPC and zero-padded EAN without accepting invalid checksums",()=>{
  expect(stockGtin("8901165800073")).toBe("08901165800073");
  expect(stockGtin("8901165800074")).toBe(null);
  expect(sameStockBarcode("036000291452","0036000291452")).toBe(true);
  expect(sameStockBarcode(undefined,undefined)).toBe(false);
 });
 it("keeps only exact product facts and prices with an explicit INR offer",()=>{
  const gtin=stockGtin("8901165800073")!;
  const items=[
   {ean:"036000291452",title:"Unrelated Product",offers:[{currency:"INR",price:1}]},
   {ean:"8901165800073",title:"Current Product",brand:"Brand",lowest_recorded_price:4.99,
    images:["http://untrusted.example/foo","https://catalog.example/front","https://catalog.example/front","https://catalog.example/back"],
    offers:[{currency:"USD",price:6},{price:7},{currency:10,price:9},{currency:"INR",price:899},{currency:"INR",price:799}]},
  ];
  expect(exactBarcodeRecord({items},gtin)).toEqual({
   name:"Current Product",brand:"Brand",priceInr:799,photos:["https://catalog.example/front","https://catalog.example/back"],
  });
  expect(exactBarcodeRecord({items:items.slice(0,1)},gtin)).toBe(null);
  expect(exactBarcodeRecord({items:[{...items[1],offers:[{currency:"USD",price:6}]}]},gtin)?.priceInr).toBe(null);
 });
});

it("recovers an Android bill only within the same identity and retains its posting marker",()=>{
 const data=new Map<string,string>();
 const storage={getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);}};
 const draft:AndroidCounterDraft={
  page:"sell",cart:[{productId:"cable",name:"Cable",category:"Accessories",qty:2,price:35,purchasePrice:10,
    warrantyEnabled:false,warrantyMonths:0,requireCustomerDetails:false}],
  customer:{name:"Demo Customer",phone:"",address:""},discount:0,payment:"Cash",cashReceived:"100",
  split:{active:false,cash:"",upi:"",card:"",credit:""},checkoutOpen:true,receiptId:null,pendingOperation:"sale-op",
 };
 expect(saveAndroidCounterDraft("shop-owner",draft,storage)).toBe(true);
 expect(readAndroidCounterDraft("shop-staff",storage)).toBe(null);
 expect(readAndroidCounterDraft("shop-owner",storage)).toEqual(draft);
 saveAndroidCounterDraft("shop-owner",{...draft,cart:[{...draft.cart[0],qty:-1}]},storage);
 expect(readAndroidCounterDraft("shop-owner",storage)).toBe(null);
});
