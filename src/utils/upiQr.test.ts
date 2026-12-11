import {describe,it,expect} from "vitest";
import {buildUpiUri,getUpiQrImageUrl,validUpiId} from "./upiQr";
describe("UPI payment link validation",()=>{
 it("rejects placeholder and malformed or injected payment addresses",()=>{for(const upiId of ["","shop@upi","a@b&am=1","a b@upi","a@b@c"])expect(validUpiId(upiId)).toBe(false);});
 it("rejects malformed amounts and does not silently round invalid paise",()=>{for(const amount of [-1,NaN,Infinity,0.001])expect(buildUpiUri({upiId:"store@bank",payeeName:"Shop",amount})).toBe("");});
 it("encodes verified-format recipient and reference as separate query values",()=>{const u=new URL(buildUpiUri({upiId:"store@bank",payeeName:"A & B",amount:10.25,invoiceNo:"Q/1",note:"Khata payment"}));expect(u.searchParams.get("pa")).toBe("store@bank");expect(u.searchParams.get("am")).toBe("10.25");expect(u.searchParams.get("pn")).toBe("A & B");expect(u.searchParams.get("tr")).toBe("Q/1");});
 it("never requests a QR for a placeholder destination",()=>expect(getUpiQrImageUrl({upiId:"shop@upi",payeeName:"Shop",amount:50})).toBe(""));
});
