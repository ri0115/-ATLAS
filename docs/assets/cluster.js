/* Authenticated, precomputed medical-area clusters. No persistence of classification data. */
const CLUSTER_COLORS=["#167f83","#6588b8","#d49b4b","#8979b6"];
let clusterRequest=null,clusterSerial=0,clusterData=null,clusterScope=null,clusterMap=null,clusterSelected=null,clusterFilter=0;
function clusterName(g,scope){
 const names=scope==="include"?["手術・検査型","基本診療料高構成型","検査・医学管理型","基本診療料・リハビリ型"]:["手術・検査型","基本診療料高構成型","基本診療料・リハビリ型","検査・医学管理型"];
 return names[g-1]||"グループ "+g;
}
function validateClusterResult(d,scope){
 const finite=x=>typeof x==="number"&&Number.isFinite(x),share=x=>finite(x)&&x>=0&&x<=1,keys=Object.keys(CATEGORY_PALETTE);
 if(!d||d.scope!==scope||d.grain!=="secondary"||d.fiscalYear!==2024||d.method!=="kmeans-hellinger-v1"||d.k!==4||d.regionCount!==330||!finite(d.silhouette)||Math.abs(d.silhouette)>1||!Array.isArray(d.categories)||d.categories.length!==16||d.categories.some((x,i)=>x!==keys[i])||!Array.isArray(d.average)||d.average.length!==16||!d.average.every(share)||Math.abs(d.average.reduce((a,b)=>a+b,0)-1)>1e-8)throw Error("分類データの形式が一致しません");
 if(!Array.isArray(d.groups)||d.groups.length!==4||!Array.isArray(d.regions)||d.regions.length!==330||new Set(d.regions.map(r=>r.code)).size!==330||d.regions.some(r=>!/^\d{4}$/.test(r.code)||typeof r.name!=="string"||!Number.isInteger(r.group)||r.group<1||r.group>4))throw Error("医療圏の分類が一致しません");
 for(let i=0;i<4;i++){const g=d.groups[i];if(g.id!==i+1||!Number.isInteger(g.size)||g.size<1||g.size!==d.regions.filter(r=>r.group===g.id).length||!Array.isArray(g.mean)||g.mean.length!==16||!g.mean.every(share)||Math.abs(g.mean.reduce((a,b)=>a+b,0)-1)>1e-8||!Array.isArray(g.features)||g.features.length!==16||new Set(g.features.map(f=>f.category)).size!==16||g.features.some(f=>{const j=keys.indexOf(f.category);return j<0||!share(f.share)||!finite(f.difference)||Math.abs(f.share-g.mean[j])>1e-8||Math.abs(f.difference-(f.share-d.average[j]))>1e-8}))throw Error("グループ集計が一致しません")}
 return d;
}
function clusterReset(){
 clusterSerial++;clusterRequest?.abort();clusterRequest=null;clusterData=clusterScope=clusterMap=clusterSelected=null;clusterFilter=0;
 if(!$("cluster-content"))return;
 $("cluster-content").replaceChildren();$("cluster-fetch").disabled=true;$("cluster-scope").disabled=true;$("cluster-status").textContent="認証接続後に分析を取得できます。";
}
function clusterEnable(preserveStatus=false){if(!$("cluster-fetch"))return;$("cluster-fetch").disabled=!connected;$("cluster-scope").disabled=!connected;if(!preserveStatus&&connected&&!clusterData&&!clusterRequest)$("cluster-status").textContent="公費条件を選び、分類結果を表示してください。"}
async function clusterLoad(){
 if(!connected||initializing)return;
 const scope=$("cluster-scope").value;
 if(clusterData&&clusterScope===scope)return;
 clusterRequest?.abort();const c=clusterRequest=new AbortController(),v=++clusterSerial,g=connectionGeneration;
 clusterData=clusterScope=clusterMap=clusterSelected=null;clusterFilter=0;$("cluster-content").replaceChildren();$("cluster-fetch").disabled=true;$("cluster-status").textContent="全国330医療圏の分類を取得中…";
 try{const [d,paths]=await Promise.all([api("/v1/region-cluster?scope="+encodeURIComponent(scope),c.signal),getRegionBoundaryCatalog()]);
  if(c.signal.aborted||v!==clusterSerial||g!==connectionGeneration||!connected)return;
  validateClusterResult(d,scope);
  if(paths.length!==330||paths.some(p=>!d.regions.some(r=>r.code===p.code)))throw Error("地図と分類の医療圏コードが一致しません");
  clusterRender(d,paths);clusterData=d;clusterScope=scope;$("cluster-status").textContent="2024年度｜330医療圏・4群｜シルエット係数 "+d.silhouette.toFixed(3);
 }catch(e){if(!c.signal.aborted&&v===clusterSerial&&connected){$("cluster-content").replaceChildren();$("cluster-status").textContent="分類データ取得エラー："+e.message;clusterData=clusterScope=null}}
 finally{if(v===clusterSerial){clusterRequest=null;clusterEnable(true)}}
}
function clusterRender(d,paths){
 const root=$("cluster-content"),ns="http://www.w3.org/2000/svg",pct=x=>(100*x).toFixed(2)+"%",pp=x=>(x>0?"+":"")+(100*x).toFixed(2)+" pt";
 const node=(t,x,c)=>el(t,x??"",c),svg=(t,attrs)=>{const x=document.createElementNS(ns,t);for(const [k,v] of Object.entries(attrs))x.setAttribute(k,String(v));return x};
 const byCode=new Map(d.regions.map(r=>[r.code,r])),groups=new Map(d.groups.map(g=>[g.id,g]));
 const heading=node("div",null,"cluster-summary");heading.append(node("h3","全国の診療構成を4つに分類"),node("p","参考換算額の16区分構成比を平方根変換し、K-meansで分類。各医療圏を同じ重みで比較しています。"));root.append(heading);
 const cards=node("div",null,"cluster-cards"),mapWrap=node("section",null,"cluster-panel"),detail=node("section",null,"cluster-panel"),chart=node("section",null,"cluster-panel");
 const filters=node("div",null,"cluster-filters"),all=node("button","全グループ","cluster-filter");all.type="button";all.dataset.group="0";filters.append(all);
 for(const g of d.groups){const b=node("button",null,"cluster-card");b.type="button";b.dataset.group=String(g.id);b.style.setProperty("--cluster-color",CLUSTER_COLORS[g.id-1]);b.append(node("small","CLUSTER 0"+g.id),node("strong",clusterName(g.id,d.scope)),node("span",g.size+" 医療圏"),node("small",pct(g.size/330)+"｜"+g.features.filter(f=>f.difference>0).slice(0,2).map(f=>f.category.replace("_"," ")+" "+pp(f.difference)).join("、")));cards.append(b)}
 root.append(cards,mapWrap,detail,chart);
 mapWrap.append(node("h3","全国クラスターマップ"),node("p","全国地図から医療圏を選ぶと都道府県を拡大します。グループの絞り込みはカードから操作できます。"),filters);
 const chooser=node("div",null,"cluster-controls"),pref=node("select"),area=node("select"),choose=node("button","選択した医療圏を表示");choose.type="button";
 pref.setAttribute("aria-label","地図の都道府県");area.setAttribute("aria-label","二次医療圏");pref.append(new Option("全国","JP"));for(const p of comparePrefs)pref.append(new Option(p.name,p.code));chooser.append(pref,area,choose);mapWrap.append(chooser);const tools=node("div",null,"cluster-map-tools"),resetMap=node("button","全国に戻す"),zoomArea=node("button","選択医療圏を拡大"),zoomPref=node("button","都道府県全体");for(const b of [resetMap,zoomArea,zoomPref])b.type="button";zoomArea.disabled=true;zoomPref.disabled=true;tools.append(resetMap,zoomPref,zoomArea);mapWrap.append(tools);const selectedInfo=node("div","医療圏を選択してください","cluster-selected-info");selectedInfo.setAttribute("role","status");selectedInfo.setAttribute("aria-live","polite");mapWrap.append(selectedInfo);
 const map=node("div",null,"cluster-map"),shape=svg("svg",{role:"group","aria-label":"全国330二次医療圏のクラスターマップ",preserveAspectRatio:"xMidYMid meet"});map.append(shape);mapWrap.append(map);
 // Derive the full extent from the audited boundary paths, then crop by prefecture when selected.
 const shapes=new Map();
 for(const p of paths){const r=byCode.get(p.code),a=svg("path",{d:p.d,"data-code":p.code,"data-pref":p.code.slice(0,2),fill:CLUSTER_COLORS[r.group-1],stroke:"#fff","stroke-width":".65","vector-effect":"non-scaling-stroke",tabindex:0,role:"button","aria-label":r.name+" "+clusterName(r.group,d.scope)});a.append(svg("title",{}));a.firstChild.textContent=r.name+"｜"+clusterName(r.group,d.scope);a.addEventListener("click",()=>select(r));a.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();select(r)}});shape.append(a);shapes.set(r.code,a)}
 clusterMap=shape;
 // Cache geometry while all paths are visible. Hidden SVG paths can return empty bounding boxes.
 const bounds=new Map([...shapes].map(([code,path])=>{const b=path.getBBox();return [code,{x:b.x,y:b.y,width:b.width,height:b.height}]}));
 function zoom(focusCode=null){
 const p=pref.value,items=[...shapes.keys()].filter(code=>p==="JP"||code.startsWith(p));const extent=focusCode?[focusCode]:items;
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 for(const code of extent){const b=bounds.get(code);if(!b||!(b.width>0||b.height>0))continue;x0=Math.min(x0,b.x);y0=Math.min(y0,b.y);x1=Math.max(x1,b.x+b.width);y1=Math.max(y1,b.y+b.height)}
 if(Number.isFinite(x0)&&x1>x0&&y1>y0){const pad=Math.max(focusCode?8:4,(x1-x0)*(focusCode?.25:.025),(y1-y0)*(focusCode?.25:.025));shape.setAttribute("viewBox",[x0-pad,y0-pad,x1-x0+2*pad,y1-y0+2*pad].join(" "))}
 for(const a of shapes.values()){const visible=p==="JP"||a.dataset.pref===p;a.style.display=visible?"":"none";a.setAttribute("tabindex",visible?"0":"-1")}
 zoomArea.disabled=!clusterSelected;zoomPref.disabled=p==="JP";
 }
 function updateAreas(){area.replaceChildren(new Option("医療圏を選択",""));for(const r of d.regions.filter(r=>pref.value==="JP"||r.code.startsWith(pref.value)))area.append(new Option(r.name,r.code));choose.disabled=!area.value}
 function repaint(){for(const [code,a] of shapes){const r=byCode.get(code);a.style.opacity=!clusterFilter||r.group===clusterFilter||clusterSelected===code?"1":".55";a.setAttribute("aria-pressed",String(clusterSelected===code));a.setAttribute("stroke",clusterSelected===code?"#173849":"#fff");a.setAttribute("stroke-width",clusterSelected===code?"2.8":".65")}for(const b of [...cards.children,...filters.children]){const on=Number(b.dataset.group)===clusterFilter;b.setAttribute("aria-pressed",String(on));b.classList.toggle("is-active",on)}}
 function select(r){clusterSelected=r.code;if(pref.value!==r.code.slice(0,2)){pref.value=r.code.slice(0,2);updateAreas();zoom()}area.value=r.code;choose.disabled=!area.value;zoomArea.disabled=false;zoomPref.disabled=false;selectedInfo.replaceChildren(node("strong",r.name),node("span",clusterName(r.group,d.scope)));selectedInfo.style.borderLeftColor=CLUSTER_COLORS[r.group-1];renderDetail(r);repaint();const selected=shapes.get(r.code);if(selected)shape.append(selected)}
 function renderDetail(r){detail.replaceChildren();const g=groups.get(r?.group||clusterFilter);detail.append(node("h3",r?r.name+"｜所属グループ":"グループの特徴"));
  if(!g){detail.append(node("p","地図またはグループカードから選択してください。"));return}
  const name=node("strong",clusterName(g.id,d.scope),"cluster-detail-name");name.style.color=CLUSTER_COLORS[g.id-1];detail.append(name,node("p",g.size+" 医療圏｜全国医療圏平均との構成比差（pt）"));
  for(const f of [...g.features].sort((a,b)=>Math.abs(b.difference)-Math.abs(a.difference)).slice(0,5)){const row=node("div",null,"cluster-feature-row");row.append(node("span",f.category.replace("_"," ")),node("strong",pp(f.difference)));detail.append(row)}
  if(r){const b=node("button","この医療圏の地域診療ダッシュボードを開く","atlas-connect-secondary");b.type="button";b.addEventListener("click",()=>{if(!connected)return;sessionStorage.setItem("atlas.region.selection.v1",JSON.stringify({pref:r.code.slice(0,2),area:r.code,scope:d.scope,at:Date.now()}));applyRegionalDeepLink()});detail.append(b)}
  else {const list=node("details");list.append(node("summary","所属医療圏 "+g.size+"件"));const members=node("div",null,"cluster-members");for(const r of d.regions.filter(r=>r.group===g.id)){const b=node("button",r.name);b.type="button";b.addEventListener("click",()=>{pref.value=r.code.slice(0,2);updateAreas();zoom();select(r)});members.append(b)}list.append(members);detail.append(list)}
 }
 for(const b of [...cards.children,...filters.children])b.addEventListener("click",()=>{clusterFilter=Number(b.dataset.group);clearSelection();renderDetail();repaint()});
 function clearSelection(){clusterSelected=null;selectedInfo.textContent="医療圏を選択してください";selectedInfo.style.borderLeftColor="";zoomArea.disabled=true;area.value="";choose.disabled=true}resetMap.addEventListener("click",()=>{pref.value="JP";clearSelection();updateAreas();zoom();renderDetail();repaint()});zoomPref.addEventListener("click",()=>zoom());zoomArea.addEventListener("click",()=>{if(clusterSelected)zoom(clusterSelected)});pref.addEventListener("change",()=>{clearSelection();updateAreas();zoom();renderDetail();repaint()});area.addEventListener("change",()=>{choose.disabled=!area.value});choose.addEventListener("click",()=>{const r=byCode.get(area.value);if(r)select(r)});
 updateAreas();zoom();renderDetail();repaint();
 chart.append(node("h3","グループ別の診療構成"),node("p","各グループに所属する医療圏の平均構成比。全国基準は330医療圏の単純平均（全国の金額合計の構成比とは異なります）。"));
 const legend=node("div",null,"cluster-composition-legend");for(const cat of d.categories){const item=node("span",cat.replace("_"," "));item.style.borderLeft="8px solid "+CATEGORY_PALETTE[cat];legend.append(item)}
 for(const g of [...d.groups,{id:0,mean:d.average}]){const row=node("div",null,"cluster-composition-row"),bar=node("div",null,"cluster-stacked");row.append(node("strong",g.id?clusterName(g.id,d.scope):"全国医療圏平均"));for(let j=0;j<16;j++){const value=g.mean[j],item=node("button");item.type="button";item.style.width=(100*value)+"%";item.style.background=CATEGORY_PALETTE[d.categories[j]];item.title=d.categories[j].replace("_"," ")+" "+pct(value);item.setAttribute("aria-label",item.title);item.addEventListener("click",()=>{$("cluster-composition-focus").textContent=(g.id?clusterName(g.id,d.scope):"全国医療圏平均")+"｜"+item.title});bar.append(item)}row.append(bar);chart.append(row)}
 const focus=node("p","構成バーをタップすると区分と割合を表示します。");focus.id="cluster-composition-focus";focus.setAttribute("aria-live","polite");chart.append(focus,legend);
 const heat=node("div",null,"cluster-heat-scroll"),table=node("table",null,"cluster-heat"),head=node("tr");head.append(node("th","診療報酬区分"));for(const g of d.groups)head.append(node("th","群"+g.id));table.append(head);
 for(let j=0;j<16;j++){const row=node("tr");row.append(node("th",d.categories[j].replace("_"," ")));for(const g of d.groups){const diff=g.mean[j]-d.average[j],cell=node("td",pp(diff));cell.style.background=diff>=0?"rgba(17,125,129,"+Math.min(.65,Math.abs(diff)*8)+")":"rgba(74,112,169,"+Math.min(.65,Math.abs(diff)*8)+")";row.append(cell)}table.append(row)}heat.append(table);chart.append(node("h4","全国医療圏平均との構成比差"),heat);
 root.append(node("p","探索的分類です。シルエット係数は約0.2で群の分離は強くありません。医療の質、供給過不足、医療圏の優劣を示すものではありません。参考換算額は公開算定回数×固定点数×10円の公表値合算であり実際の医療費ではありません。公費条件別に独立して分類し、群番号は条件間で一致しない場合があります。2020年度境界概略図を330医療圏に照合。","cluster-note"));
}
document.addEventListener("DOMContentLoaded",()=>{const b=$("cluster-fetch"),p=$("cluster-scope");b.addEventListener("click",clusterLoad);p.addEventListener("change",()=>{clusterSerial++;clusterRequest?.abort();clusterRequest=null;clusterData=clusterScope=clusterMap=clusterSelected=null;clusterFilter=0;$("cluster-content").replaceChildren();clusterEnable()});clusterEnable()});
