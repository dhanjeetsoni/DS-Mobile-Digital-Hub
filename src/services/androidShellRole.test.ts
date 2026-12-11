import {describe,it,expect} from "vitest";
import {roleAllowedInAndroidShell as allowed} from "./androidShellRole";
describe("dedicated Android role shells",()=>{
 it("preserves the existing unified app",()=>{for(const shell of [undefined,"","mobile"])for(const role of ["staff","manager","owner"])expect(allowed(shell,role)).toBe(true);});
 it("restricts Staff to staff accounts",()=>{expect(allowed("staff","staff")).toBe(true);for(const role of ["owner","manager",undefined])expect(allowed("staff",role)).toBe(false);});
 it("restricts Owner to owner/full access",()=>{for(const role of ["owner","manager"])expect(allowed("owner",role)).toBe(true);expect(allowed("owner","staff")).toBe(false);expect(allowed("owner",null)).toBe(false);});
 it("rejects an unknown shell",()=>expect(allowed("unknown","owner")).toBe(false));
});
