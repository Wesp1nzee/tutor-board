import { parsePages, ranges, pixels, viewport } from "./model";
describe("Tutor Board",()=>{
 it.each(["","0","-1","1-0","3-2","a","51","1,","1-2-3","1.5"])("rejects %s",v=>expect(()=>parsePages(v,50)).toThrow());
 it("orders unique pages",()=>expect(ranges(parsePages(" 9, 3-5,1, 4,2 ",10))).toBe("1-5, 9"));
 it("does not truncate late ranges",()=>expect(parsePages("350-365",500)).toHaveLength(16));
 it("bounds pixel count without resizing the scene",()=>expect(pixels({width:4000,height:5000},3).count).toBeLessThanOrEqual(10000001));
 it("centers in scene units",()=>expect(viewport({x:100,y:-120,width:600,height:400},1000,800,"center",2).scrollX).toBe(-150));
});
