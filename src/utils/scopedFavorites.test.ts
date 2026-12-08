import {describe,it,expect} from "vitest";
import {readFavorites,toggleFavorite,favoriteRows} from "./scopedFavorites";
function memory(){const m=new Map<string,string>();return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);}};}
describe("account-scoped favorites",()=>{
 it("keeps roles, stores and feature groups isolated",()=>{const s=memory();toggleFavorite("a/store1","pos","p1",s);expect(readFavorites("a/store2","pos",s)).toEqual([]);expect(readFavorites("a/store1","services",s)).toEqual([]);expect(readFavorites("b/store1","pos",s)).toEqual([]);expect(readFavorites("a/store1","pos",s)).toEqual(["p1"]);expect(toggleFavorite("a/store1","pos","p1",s)).toEqual([]);});
 it("blocks unscoped writes and resolves only authorized current rows",()=>{const s=memory();expect(toggleFavorite("","pos","p",s)).toEqual([]);expect(favoriteRows(["missing","p"],[{id:"p",name:"current"}])).toEqual([{id:"p",name:"current"}]);});
});
