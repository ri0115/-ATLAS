"use strict";
const assert=require("node:assert/strict");
const gateway="https://reimbursement-atlas-gateway.vercel.app",origin="https://ri0115.github.io";
const path="/v1/region-profile?region=13&grain=pref&scope=include&mode=highlights";
(async()=>{
 const call=async(p,opts={})=>fetch(gateway+p,{redirect:"manual",signal:AbortSignal.timeout(25000),...opts});
 for(const p of ["/health","/health/region-profile"]){const r=await call(p);assert.equal(r.status,200,p);const d=await r.json();assert.equal(d.status,"ok");console.log("ATLAS_HEALTH_PASS",p)}
 const pre=await call(path,{method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":"GET","Access-Control-Request-Headers":"authorization,x-atlas-proof"}});
 console.log("ATLAS_PREFLIGHT",pre.status);assert.equal(pre.status,204);assert.equal(pre.headers.get("access-control-allow-origin"),origin);
 for(const p of [path,"/v1/prefectures","/v1/areas?pref=13","/v1/categories/13?scope=include&grain=pref","/v1/modality?region=13&scope=include&grain=pref&detail=1","/v1/specialization?region=13&scope=include&grain=pref&basis=amount&category=ALL&min=10000000"]){
  const r=await call(p,{headers:{Origin:origin}});console.log("ATLAS_UNAUTH",p.split("?")[0],r.status);assert.equal(r.status,401);assert.equal(r.headers.get("access-control-allow-origin"),origin);assert.ok((r.headers.get("content-type")||"").includes("application/json"));
 }
 const extra=[
 "/v1/procedures?q=&category=ALL&page=0",
 "/v1/procedures/160000001?region=JP&grain=pref&scope=include&setting=all&addon=all",
 "/v1/compare/catalog?category=ALL&class=ALL",
 "/v1/compare/ranking?level=prefecture&pref=JP&scope=include&category=ALL&class=ALL&code=ALL&basis=amount",
 "/v1/region-profile?region=13&grain=pref&scope=include&mode=list&basis=raw&side=all&q=&page=0&pageSize=25"
 ];
 for(const p of extra){
  const r=await call(p,{headers:{Origin:origin}});
  console.log("ATLAS_EXTRA_UNAUTH",p.split("?")[0],r.status);
  assert.equal(r.status,401,p);assert.equal(r.headers.get("access-control-allow-origin"),origin);
  assert.ok((r.headers.get("content-type")||"").includes("application/json"));
 }
 const denied=await call(path,{headers:{Origin:"https://example.invalid"}});assert.equal(denied.status,403);
 console.log("ATLAS_GATEWAY_PASS unauthenticated checks only");
})().catch(e=>{console.error(e.message);process.exitCode=1});
