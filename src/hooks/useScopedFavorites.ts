import {useState} from "react";
import {readFavorites,toggleFavorite} from "../utils/scopedFavorites";
export function useScopedFavorites(scope:string,kind:string){
 const [state,setState]=useState<{scope:string;ids:string[]}>(()=>({scope,ids:readFavorites(scope,kind,localStorage)}));
 const ids=state.scope===scope?state.ids:readFavorites(scope,kind,localStorage);
 const toggle=(id:string)=>{if(!scope)return false;try{setState({scope,ids:toggleFavorite(scope,kind,id,localStorage)});return true;}catch{return false;}};
 return {ids,toggle,enabled:!!scope};
}
