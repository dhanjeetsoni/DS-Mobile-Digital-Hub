const PREFIX="dsmdh_favorites_v1:";
type StorageRead=Pick<Storage,"getItem">;
type StorageWrite=Pick<Storage,"getItem"|"setItem">;
const key=(scope:string,kind:string)=>PREFIX+encodeURIComponent(scope)+":"+kind;
export function readFavorites(scope:string,kind:string,storage:StorageRead):string[]{
 if(!scope)return [];
 try{const raw:unknown=JSON.parse(storage.getItem(key(scope,kind))||"[]");return Array.isArray(raw)?[...new Set(raw.filter((v):v is string=>typeof v==="string"&&v.length>0&&v.length<=200))].slice(0,100):[];}catch{return [];}
}
export function toggleFavorite(scope:string,kind:string,id:string,storage:StorageWrite):string[]{
 if(!scope||!id||id.length>200)return [];
 const prev=readFavorites(scope,kind,storage);
 const next=prev.includes(id)?prev.filter(v=>v!==id):[id,...prev].slice(0,100);
 storage.setItem(key(scope,kind),JSON.stringify(next));return next;
}
export function favoriteRows<T extends {id:string}>(ids:readonly string[],rows:readonly T[],limit=12):T[]{
 const byId=new Map(rows.map(r=>[r.id,r]));return ids.slice(0,100).flatMap(id=>{const row=byId.get(id);return row?[row]:[];}).slice(0,limit);
}
