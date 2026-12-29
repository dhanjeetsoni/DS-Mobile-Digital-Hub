export type Crop={x:number;y:number;w:number;h:number};
export type Handle="move"|"nw"|"ne"|"sw"|"se";
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
export function normalizeCrop(c:Crop):Crop{
 const w=clamp(Number.isFinite(c.w)?c.w:100,2,100),h=clamp(Number.isFinite(c.h)?c.h:100,2,100);
 return {x:clamp(Number.isFinite(c.x)?c.x:0,0,100-w),y:clamp(Number.isFinite(c.y)?c.y:0,0,100-h),w,h};
}
export function ratioCrop(ratio:number,centerX=50,centerY=50,max=100):Crop{
 const w=ratio>=1?max:max*ratio,h=ratio>=1?max/ratio:max;
 return normalizeCrop({x:centerX-w/2,y:centerY-h/2,w,h});
}
export function dragCrop(start:Crop,handle:Handle,dx:number,dy:number,ratio?:number):Crop{
 const c=normalizeCrop(start);if(handle==="move")return normalizeCrop({...c,x:c.x+dx,y:c.y+dy});
 const left=handle.endsWith("w"),top=handle.startsWith("n"),anchorX=left?c.x+c.w:c.x,anchorY=top?c.y+c.h:c.y;
 const maxW=left?anchorX:100-anchorX,maxH=top?anchorY:100-anchorY;
 let w=clamp(c.w+(left?-dx:dx),2,maxW),h=clamp(c.h+(top?-dy:dy),2,maxH);
 if(ratio&&Number.isFinite(ratio)&&ratio>0){const desired=Math.abs(dx/c.w)>=Math.abs(dy/c.h)?w:h*ratio;const max=Math.min(maxW,maxH*ratio);w=clamp(desired,Math.min(max,Math.max(2,2*ratio)),max);h=w/ratio;}
 return normalizeCrop({x:left?anchorX-w:anchorX,y:top?anchorY-h:anchorY,w,h});
}
export function zoomCrop(c:Crop,scale:number,ratio?:number):Crop{
 const n=normalizeCrop(c),cx=n.x+n.w/2,cy=n.y+n.h/2;
 if(ratio)return ratioCrop(ratio,cx,cy,clamp(Math.max(n.w,n.h)*scale,5,100));
 const w=clamp(n.w*scale,2,100),h=clamp(n.h*scale,2,100);return normalizeCrop({x:cx-w/2,y:cy-h/2,w,h});
}
