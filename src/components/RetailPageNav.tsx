import {ChevronLeft,ChevronRight} from "lucide-react";
import React from "react";

export function RetailPageNav({page,onChange,label,compact=false}:{
  page:{page:number;pageCount:number;start:number;end:number;total:number};
  onChange:(n:number)=>void;
  label:string;
  compact?:boolean;
}){
  if(page.pageCount===1)return null;
  const first=page.page===1,last=page.page===page.pageCount;
  return <nav className={`retail-page-nav${compact?" ds-compact-pagination":""}`} aria-label={label+" pages"}>
    <button type="button" className="btn sm ds-page-edge" disabled={first} onClick={()=>onChange(1)}>First</button>
    <button type="button" className="btn sm" aria-label="Previous" disabled={first} onClick={()=>onChange(page.page-1)}>
      {compact&&<ChevronLeft size={15}/>}<span className="ds-page-word">Previous</span>
    </button>
    <span role="status">{page.start}–{page.end} of {page.total}<span className="ds-page-word"> · {page.page}/{page.pageCount}</span></span>
    <button type="button" className="btn sm" aria-label="Next" disabled={last} onClick={()=>onChange(page.page+1)}>
      <span className="ds-page-word">Next</span>{compact&&<ChevronRight size={15}/>}
    </button>
    <button type="button" className="btn sm ds-page-edge" disabled={last} onClick={()=>onChange(page.pageCount)}>Last</button>
  </nav>;
}
