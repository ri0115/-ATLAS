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

const fs=require("node:fs");
const boundary=fs.readFileSync("docs/assets/medical-areas-330.svg","utf8");
const codes=[...boundary.matchAll(/<path\b[^>]*\bdata-code="(\d{4})"/g)].map(m=>m[1]);
assert.equal(codes.length,330);assert.equal(new Set(codes).size,330);
const cats=["A_基本診療料","B_医学管理等","C_在宅医療","D_検査","E_画像診断","F_投薬","G_注射","H_リハビリテーション","I_精神科専門療法料","J_処置","K_手術","K_輸血料","L_麻酔","M_放射線治療","N_病理診断","O_その他"];
function fixture(scope){
 const regions=codes.map((code,i)=>({code,name:"模擬医療圏"+code,group:1+(i+(scope==="exclude"?1:0))%4}));
 const average=Array(16).fill(1/16),groups=Array.from({length:4},(_,i)=>{const mean=average.slice();mean[i]+=.02;mean[15]-=.02;return {id:i+1,size:regions.filter(r=>r.group===i+1).length,mean,features:cats.map((category,j)=>({category,share:mean[j],difference:mean[j]-average[j],ratio:mean[j]/average[j]})).sort((a,b)=>b.difference-a.difference)}});
 return {fiscalYear:2024,scope,grain:"secondary",method:"kmeans-hellinger-v1",k:4,regionCount:330,categories:cats,average,groups,regions,silhouette:.22};
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const viewport of [{width:1920,height:1080},{width:1440,height:900},{width:390,height:844}]){
 const page=await browser.newPage({viewport}),errors=[],requests=[];let fail=false,expired=false;
 page.on("pageerror",e=>errors.push(e.message));
 // Serve the checkout locally under the expected origin; do not use live Pages or send any mock token to a live API.
 await page.route(origin+"/-ATLAS/**",async route=>{
 const u=new URL(route.request().url()),rel=decodeURIComponent(u.pathname.slice("/-ATLAS/".length))||"index.html";
 if(rel.includes(".."))return route.abort();
 const path="docs/"+rel;
 if(!fs.existsSync(path)||!fs.statSync(path).isFile())return route.fulfill({status:404,body:"missing fixture"});
 return route.fulfill({path,contentType:rel.endsWith(".js")?"application/javascript":rel.endsWith(".css")?"text/css":rel.endsWith(".svg")?"image/svg+xml":rel.endsWith(".html")?"text/html":"application/octet-stream"});
 });
 await page.route("https://**.vercel.app/**",async route=>{
 const req=route.request(),u=new URL(req.url()),q=u.searchParams,p=u.pathname;
 assert.equal(u.origin,gateway);const headers={"access-control-allow-origin":origin,"access-control-allow-methods":"GET,OPTIONS","access-control-allow-headers":"authorization,x-atlas-proof","cache-control":"no-store"};
 if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
 assert.ok(req.headers().authorization?.startsWith("Bearer "));assert.equal(req.headers()["x-atlas-proof"],proof);requests.push(p);
 const send=(data,status=200)=>route.fulfill({status,headers,contentType:"application/json",body:JSON.stringify(data)});
 const region=q.get("region")||"1701",scope=q.get("scope")||"include",grain=q.get("grain")||"secondary";
 if(expired)return send({error:"session_expired_or_invalid"},401);
 if(p==="/v1/prefectures")return send({prefectures:prefs});
 if(p==="/v1/areas")return send({areas:codes.filter(x=>x.startsWith(q.get("pref"))).map(code=>({code,name:"模擬医療圏"+code}))});
 if(p.startsWith("/v1/categories/"))return send(category(p.split("/").at(-1),scope,grain));
 if(p==="/v1/region-cluster")return fail?send({error:"fixture_failure"},503):send(fixture(scope));
 if(p==="/v1/region-profile")return send(highlights(region,scope,grain));
 if(p==="/v1/specialization")return send({region,regionName:"テスト地域"+region,scope,grain,basis:q.get("basis"),population:100000,regionalTotal:100000000,eligible:1,rows:[{...metric(1,150),amount:20000000,excess:10000000,lq:1.2,nationalIndex:120,share:.2}]});
 throw Error("unexpected endpoint "+p);
 });
 await page.addInitScript(({state,proof})=>{if(location.hash.startsWith("#atlas-auth="))sessionStorage.setItem("atlas.session.v1.pending",JSON.stringify({state,proof,view:"profile",at:Date.now()}))},{state,proof});
 const now=Math.floor(Date.now()/1000),token=Buffer.from(JSON.stringify({iss:"reimbursement-atlas-private",aud:"atlas-gateway-v1",state,iat:now,exp:now+3600})).toString("base64url")+".TEST_SIGNATURE_NOT_VALID";
 await page.goto(home+"#atlas-auth="+token+"&state="+state);
 await page.waitForFunction(()=>document.body.classList.contains("atlas-entered"));
 assert.equal(await page.locator("#region-open-shared").count(),0);
 await page.locator("#appTabCluster").click();await page.locator("#cluster-fetch").click();
 await page.locator(".cluster-map svg").waitFor();assert.equal(await page.locator(".cluster-map path").count(),330);
 assert.equal(await page.locator(".cluster-card").count(),4);assert.equal(await page.locator(".cluster-heat tr").count(),17);
 assert.equal(await page.locator(".cluster-stacked").count(),5);
 const code=codes[0];const fullView=await page.locator(".cluster-map svg").getAttribute("viewBox");await page.locator(".cluster-map path").first().evaluate(p=>p.dispatchEvent(new MouseEvent("click",{bubbles:true})));assert.equal(await page.locator('[aria-label="地図の都道府県"]').inputValue(),code.slice(0,2));assert.ok((await page.locator(".cluster-selected-info").innerText()).includes(code));assert.equal(await page.locator('.cluster-card[aria-pressed="true"]').count(),0);assert.equal(await page.locator(".cluster-map path").evaluateAll(ps=>ps.filter(p=>p.style.opacity!=="1").length),0);assert.notEqual(await page.locator(".cluster-map svg").getAttribute("viewBox"),fullView);await page.getByRole("button",{name:"選択医療圏を拡大",exact:true}).click();await page.getByRole("button",{name:"全国に戻す",exact:true}).click();assert.equal(await page.locator(".cluster-map svg").getAttribute("viewBox"),fullView);await page.locator(".cluster-card").first().click();
 assert.equal(await page.locator('.cluster-card[aria-pressed="true"]').count(),1);
 await page.locator('[aria-label="地図の都道府県"]').selectOption(code.slice(0,2));await page.locator('[aria-label="二次医療圏"]').selectOption(code);await page.getByRole("button",{name:"選択した医療圏を表示"}).click();
 assert.ok((await page.locator(".cluster-detail-name").innerText()).length>0);
 const layout=await page.evaluate(()=>({viewport:innerWidth,width:document.documentElement.scrollWidth,map:document.querySelector(".cluster-map").getBoundingClientRect().width}));
 assert.ok(layout.width<=layout.viewport+2,"cluster page overflow "+JSON.stringify(layout));
 const desktop=await page.evaluate(()=>({main:document.querySelector("main").getBoundingClientRect().width,cardFont:parseFloat(getComputedStyle(document.querySelector(".cluster-card strong")).fontSize),navFont:parseFloat(getComputedStyle(document.querySelector(".app-tab-copy strong")).fontSize),descFont:parseFloat(getComputedStyle(document.querySelector(".cluster-card small")).fontSize),columns:getComputedStyle(document.querySelector(".app-tabs")).gridTemplateColumns.split(" ").length}));
 if(viewport.width>=1440){assert.ok(desktop.main>=viewport.width-55&&desktop.cardFont>=18&&desktop.navFont>=15&&desktop.descFont>=13&&desktop.columns===6,JSON.stringify(desktop))}else{assert.equal(desktop.columns,2);assert.ok(desktop.cardFont<=15)}
 console.log("ATLAS_DESKTOP_LAYOUT "+JSON.stringify({viewport,desktop}));
 await page.locator("#cluster-scope").selectOption("exclude");fail=true;await page.locator("#cluster-fetch").click();await page.waitForFunction(()=>document.querySelector("#cluster-status").textContent.includes("取得エラー"));
 fail=false;await page.locator("#cluster-fetch").click();await page.locator(".cluster-map svg").waitFor();
 await page.locator("#cluster-scope").selectOption("include");expired=true;await page.locator("#cluster-fetch").click();await page.locator("#cover-enter").waitFor({state:"visible"});
 assert.equal(await page.locator(".cluster-map svg").count(),0);
 const cover=await page.evaluate(async()=>{const image=document.querySelector("#atlas-cover .cover-map-frame img");await image.decode();return {width:document.documentElement.scrollWidth,viewport:innerWidth,map:image.naturalWidth,title:document.querySelector("#cover-title").textContent,button:document.querySelector("#cover-enter").getBoundingClientRect().height,columns:getComputedStyle(document.querySelector(".cover-editorial-grid")).gridTemplateColumns.split(" ").length}});
 assert.ok(cover.width<=cover.viewport+2&&cover.map>0&&cover.title.includes("ATLAS")&&cover.button>=44,JSON.stringify(cover));assert.equal(cover.columns,viewport.width>780?2:1);
 console.log("ATLAS_COVER_PASS "+JSON.stringify({viewport,cover}));assert.deepEqual(errors,[]);assert.equal(requests.filter(p=>p==="/v1/region-cluster").length,4);
 console.log("ATLAS_CLUSTER_BROWSER_PASS "+JSON.stringify({viewport,layout,synthetic:true,liveAuth:false}));await page.close();
 }}finally{await browser.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
