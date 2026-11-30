import { parseSvgPathData, formatSvgPathData } from "@fourjs/geometry";
import { arcCatalogue, TOLERANCES, runSvgPathScenario } from "./tests/determinism/helpers/svg-path-scenario.ts";
import { gzipSync, gunzipSync } from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
const observed = arcCatalogue().map(({name,data}) => {
  const path = parseSvgPathData(data);
  return {name, commands:path.commands.map(c=>c.kind), written:formatSvgPathData(path), rings:TOLERANCES.map(t=>path.flatten(t))};
});
if(process.argv[2]==="save")writeFileSync(process.argv[3],gzipSync(JSON.stringify(observed)));
else {
  const baseline=JSON.parse(gunzipSync(readFileSync(process.argv[2])));
  let commandDifferences=0,ringDifferences=0,coordinateDifferences=0,maxAbs=0,differentText=0,maxRelative=0;
  for(let i=0;i<observed.length;i++) {
    const a=observed[i],b=baseline[i];
    commandDifferences+=Number(JSON.stringify(a.commands)!==JSON.stringify(b.commands));
    differentText+=Number(a.written!==b.written);
    for(let t=0;t<a.rings.length;t++) {
      const l=a.rings[t],r=b.rings[t];
      if(JSON.stringify(l.map(p=>p.length))!==JSON.stringify(r.map(p=>p.length))){ringDifferences++;
        function distance(p,a,b) { const u=b.x-a.x,v=b.y-a.y; const t=Math.max(0,Math.min(1,((p.x-a.x)*u+(p.y-a.y)*v)/(u*u+v*v)||0));return Math.hypot(p.x-a.x-t*u,p.y-a.y-t*v); }
        function deviation(from,to) {return Math.max(...from.map(p=>Math.min(...to.slice(1).map((q,i)=>distance(p,to[i],q)))));}
        console.log("Differing tessellation",a.name,TOLERANCES[t],l.map(p=>p.length),r.map(p=>p.length),l.map((line,j)=>Math.max(deviation(line,r[j]),deviation(r[j],line))));
        continue;}
      for(let j=0;j<l.length;j++)for(let k=0;k<l[j].length;k++)for(const axis of ["x","y"]){
        const x=l[j][k][axis],y=r[j][k][axis],d=Math.abs(x-y);
        if(d>0)coordinateDifferences++;
        maxAbs=Math.max(d,maxAbs);maxRelative=Math.max(maxRelative,d/Math.max(1,Math.abs(x),Math.abs(y)));
      }
    }
  }
  const {text,arc}=runSvgPathScenario();
  console.log(JSON.stringify({arch:process.arch,cases:observed.length,text:text.summaryDigest,arc:arc.summaryDigest,commandDifferences,ringDifferences,differentText,coordinateDifferences,maxAbs,maxRelative}));
}
