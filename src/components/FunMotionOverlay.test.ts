import {describe,it,expect} from "vitest";
import {counterNoticeDuration} from "./FunMotionOverlay";
describe("counter notification deadline",()=>{
 it("automatically closes quickly without an animation event",()=>{
  expect(counterNoticeDuration(1800,false)).toBe(1800);
  expect(counterNoticeDuration(9000,false)).toBe(3000);
  expect(counterNoticeDuration(0,false)).toBe(400);
  expect(counterNoticeDuration(NaN,false)).toBe(1800);
 });
 it("uses a shorter deadline for reduced motion",()=>{
  expect(counterNoticeDuration(1800,true)).toBe(1000);
  expect(counterNoticeDuration(700,true)).toBe(700);
 });
});
