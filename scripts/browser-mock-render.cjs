"use strict";
const {chromium}=require("playwright"),assert=require("node:assert/strict");
const origin="https://ri0115.github.io",home=origin+"/-ATLAS/",gateway="https://reimbursement-atlas-gateway.vercel.app";
const state="A".repeat(43),proof="B".repeat(43),cat="D_検査",cat2="E_画像診断";
const prefs=Array.from({length:47},(_,i)=>({code:String(i+1).padStart(2,"0"),name:"テスト県"+(i+1)}));
function category(region,scope,grain){
 const rows=[{category:cat,amount:60000000,share:.6,nationalShare:.5,lq:1.2,perCapita:600,nationalIndex:120,suppressed:0,noPoints:0,missing:0},{category:cat2,amount:40000000,share:.4,nationalShare:.5,lq:.8,perCapita:400,nationalIndex:80,suppressed:0,noPoints:0,missing:0}];
 return {region,name:"テスト地域"+region,scope,grain,population:100000,total:{amount:100000000,perCapita:1000,nationalIndex:100,suppressed:0,noPoints:0,missing:0},rows};
}
const metric=(i,index)=>({code:String(160000000+i),name:"模擬診療行為"+i,category:cat,count:index,value:index,average:100,index,difference:index-100,rank:index>100?1:330,worstRank:index>100?330:1,comparable:330,eligible:330,coverage:1});
function highlights(region,scope,grain){return {region,regionName:"テスト地域"+region,scope,regionPopulation:100000,areaCount:grain==="pref"?47:330,top:{rawHigh:[metric(1,150)],rawLow:[metric(2,50)],populationHigh:[metric(1,150)],populationLow:[metric(2,50)]},visuals:{distributions:{raw:[1,0,0,0,0,0,0,0,0,1],population:[1,0,0,0,0,0,0,0,0,1]},categories:[{category:cat,codes:2,aboveRaw:1,abovePopulation:1,populationComparable:2}],scatter:[{code:"160000001",name:"模擬診療行為1",raw:150,population:150},{code:"160000002",name:"模擬診療行為2",raw:50,population:50}],scatterTotal:2,comparableCodes:2}}}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
 for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
 const page=await browser.newPage({viewport}),errors=[],requests=[],unexpected=[];let force401=false,failComposition=false;
 page.on("pageerror",e=>errors.push(e.message));
 // No request can reach any real Vercel endpoint, including with the fake callback token.
 await page.route("https://**.vercel.app/**",async route=>{
  const req=route.request(),u=new URL(req.url()),q=u.searchParams,p=u.pathname;
  if(u.origin!==gateway){unexpected.push(p);return route.abort()}
  const headers={"access-control-allow-origin":origin,"access-control-allow-methods":"GET,OPTIONS","access-control-allow-headers":"authorization,x-atlas-proof","cache-control":"no-store"};
  if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
  requests.push(p);assert.ok(req.headers().authorization?.startsWith("Bearer "));assert.equal(req.headers()["x-atlas-proof"],proof);
  const send=(data,status=200)=>route.fulfill({status,headers,contentType:"application/json",body:JSON.stringify(data)});
  if(force401)return send({error:"session_expired_or_invalid"},401);
  const region=q.get("region")||"1701",scope=q.get("scope")||"include",grain=q.get("grain")||"secondary";
  if(p==="/v1/prefectures")return send({prefectures:prefs});
  if(p==="/v1/areas")return send({areas:[{code:q.get("pref")+"01",name:"テスト医療圏"}]});
  if(p.startsWith("/v1/categories/")){if(failComposition&&p.endsWith("1701"))return send({error:"fixture_failure"},503);return send(category(p.split("/").at(-1),scope,grain))}
  if(p==="/v1/region-profile"){if(q.get("mode")==="highlights")return send(highlights(region,scope,grain));return send({region,scope,basis:q.get("basis"),side:q.get("side"),page:Number(q.get("page")),total:2,rows:[metric(1,150),metric(2,50)]})}
  if(p==="/v1/specialization")return send({region,regionName:"テスト地域"+region,scope,grain,basis:q.get("basis"),population:100000,regionalTotal:100000000,eligible:1,rows:[{...metric(1,150),amount:20000000,excess:10000000,lq:1.2,nationalIndex:120,share:.2}]});
  unexpected.push(p);return send({error:"unhandled_fixture"},404);
 });
 await page.addInitScript(({state,proof})=>{if(location.hash.startsWith("#atlas-auth="))sessionStorage.setItem("atlas.session.v1.pending",JSON.stringify({state,proof,view:"profile",at:Date.now()}))},{state,proof});
 const now=Math.floor(Date.now()/1000),token=Buffer.from(JSON.stringify({iss:"reimbursement-atlas-private",aud:"atlas-gateway-v1",state,iat:now,exp:now+3600})).toString("base64url")+".TEST_SIGNATURE_NOT_VALID";
 await page.goto(home+"#atlas-auth="+token+"&state="+state);
 await page.waitForFunction(()=>document.body.classList.contains("atlas-entered"));
 await page.locator('[data-sub="special"]').click();
 await page.locator("#special-pref").selectOption("17");
 await page.locator("#special-area").selectOption("1701");
 await page.locator("#special-scope").selectOption("exclude");
 await page.locator("#region-profile-fetch").click();
 await page.locator("#region-summary").waitFor({state:"visible"});
 await page.locator('#region-composition [aria-label="参考換算額の区分別構成ツリーマップ"]').waitFor({state:"visible"});
 await page.locator("#region-profile-fetch").waitFor({state:"visible"});
 await page.waitForFunction(()=>!document.querySelector("#region-profile-fetch").disabled);
 assert.ok((await page.locator("#special-rows").innerText()).includes("模擬診療行為1"));
 for(const id of ["region-count-rank","region-rank-distribution","region-scatter","region-peer-compare"])assert.equal(await page.locator("#"+id).isVisible(),true);
 // Check deployed chart layout, not merely existence of SVG elements.
 assert.equal(await page.locator('script[src*="app.js?v=20261130.1"]').count(),1);
 assert.equal(await page.locator('link[href*="style.css?v=20261130.1"]').count(),1);
 const layout=await page.evaluate(()=>{
  const charts=[...document.querySelectorAll("#region-dashboard .region-chart-scroll")];
  return {pageWidth:document.documentElement.scrollWidth,viewport:innerWidth,charts:charts.map(e=>{
   const svg=e.querySelector("svg"),w=svg.getBoundingClientRect().width,box=e.getBoundingClientRect();
   e.scrollLeft=e.scrollWidth;
   const scrolled=e.scrollLeft;e.scrollLeft=0;
   return {width:w,client:e.clientWidth,scroll:e.scrollWidth,scrolled,within:box.left>=-2&&box.right<=innerWidth+2};
  })};
 });
 assert.equal(layout.charts.length,3,"three scrollable analytical charts expected");
 assert.ok(layout.pageWidth<=layout.viewport+2,"dashboard page horizontal overflow: "+JSON.stringify(layout));
 for(const x of layout.charts){
  assert.ok(x.width>=679&&x.within,"chart width or viewport containment: "+JSON.stringify(x));
  if(viewport.width===390)assert.ok(x.scroll>x.client&&x.scrolled>0,"mobile chart must scroll internally");
 }
 console.log("ATLAS_LAYOUT_PASS "+JSON.stringify({viewport,layout}));
 const search=page.locator("#region-code-search");await search.locator("input").fill("模擬");await search.getByRole("button",{name:"検索",exact:true}).click();
 await search.getByRole("button",{name:"模擬診療行為1",exact:true}).waitFor();
 assert.equal(await search.locator("table tr").count(),3);
 // A failed composition must not discard successfully loaded count charts.
 failComposition=true;await page.locator("#region-profile-fetch").click();
 await page.waitForFunction(()=>document.querySelector("#region-composition")?.textContent.includes("取得エラー"));
 assert.equal(await page.locator("#region-summary").isVisible(),true);
 await page.waitForFunction(()=>!document.querySelector("#region-profile-fetch").disabled);
 failComposition=false;await page.locator("#region-profile-fetch").click();
 await page.locator('#region-composition [aria-label="参考換算額の区分別構成ツリーマップ"]').waitFor();
 await page.waitForFunction(()=>!document.querySelector("#region-profile-fetch").disabled);
 force401=true;await page.locator("#region-profile-fetch").click();
 await page.locator("#cover-enter").waitFor({state:"visible"});
 assert.equal(await page.locator("#region-summary").count(),0);
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 assert.ok(requests.includes("/v1/region-profile")&&requests.includes("/v1/specialization"));
 console.log("ATLAS_MOCK_RENDER_PASS "+JSON.stringify({viewport,charts:true,search:true,partialFailure:true,retry:true,expiredSession:true,liveAuth:false,requests:requests.length}));
 await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
