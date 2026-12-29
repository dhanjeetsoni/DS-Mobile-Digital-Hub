import {describe,it,expect} from "vitest";
import {dragCrop,ratioCrop,zoomCrop,normalizeCrop} from "./crop";
describe("mouse and touch crop geometry",()=>{
 it("keeps the crop inside the photo",()=>{expect(normalizeCrop({x:99,y:-7,w:40,h:20})).toEqual({x:60,y:0,w:40,h:20});});
 it("moves without distorting",()=>{expect(dragCrop({x:20,y:20,w:40,h:40},"move",100,-30)).toEqual({x:60,y:0,w:40,h:40});});
 it("anchors the opposite corner while preserving the print ratio",()=>{const c={x:10,y:10,w:60,h:40};const r=dragCrop(c,"nw",20,10,1.5);expect(r.w/r.h).toBeCloseTo(1.5);expect(r.x+r.w).toBeCloseTo(70);expect(r.y+r.h).toBeCloseTo(50);});
 it("zooms around center while preserving aspect",()=>{const r=zoomCrop(ratioCrop(.75),.5,.75);expect(r.w/r.h).toBeCloseTo(.75);expect(r.x+r.w/2).toBeCloseTo(50);expect(r.y+r.h/2).toBeCloseTo(50);});
});
