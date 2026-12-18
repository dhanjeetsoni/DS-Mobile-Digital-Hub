import type {CartItem} from "../types";
import {validMoney,validStockQuantity} from "../utils/counterValidation";
import {cartIdentifiersValid} from "../utils/cartIntegrity";

export interface AndroidCounterDraft {
  page: string;
  cart: CartItem[];
  customer: {name:string; phone:string; address:string};
  discount: number;
  payment: string;
  cashReceived: string;
  split: {active:boolean; cash:string; upi:string; card:string; credit:string};
  checkoutOpen: boolean;
  billPhotoDraftId?: string;
  receiptId: string | null;
  pendingOperation: string | null;
}
type DraftStorage = Pick<Storage,"getItem"|"setItem">;
const key=(scope:string)=>"jai_ambey_counter_draft_v1:"+encodeURIComponent(scope);

export function readAndroidCounterDraft(scope:string,storage:DraftStorage=localStorage):AndroidCounterDraft|null {
  if(!scope)return null;
  try {
    const draft=JSON.parse(storage.getItem(key(scope))||"null") as AndroidCounterDraft|null;
    if(!draft||!Array.isArray(draft.cart)||draft.cart.length>500||
       !draft.cart.every(item=>item&&typeof item.productId==="string"&&typeof item.name==="string"&&
          validMoney(item.price)&&validStockQuantity(item.qty,1))||!cartIdentifiersValid(draft.cart)||
       !validMoney(draft.discount)||typeof draft.page!=="string"||typeof draft.payment!=="string"||
       typeof draft.cashReceived!=="string"||typeof draft.checkoutOpen!=="boolean"||
       typeof draft.customer?.name!=="string"||typeof draft.customer.phone!=="string"||typeof draft.customer.address!=="string"||
       typeof draft.split?.active!=="boolean"||
       ![draft.split.cash,draft.split.upi,draft.split.card,draft.split.credit].every(value=>typeof value==="string")||
       (draft.pendingOperation!==null&&typeof draft.pendingOperation!=="string")||
       (draft.receiptId!==null&&typeof draft.receiptId!=="string"))return null;
    return draft;
  }catch{return null;}
}

export function saveAndroidCounterDraft(scope:string,draft:AndroidCounterDraft,storage:DraftStorage=localStorage) {
  if(!scope)return false;
  try { storage.setItem(key(scope),JSON.stringify(draft));return true; }
  catch { return false; }
}
