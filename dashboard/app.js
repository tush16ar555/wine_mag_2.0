{
'use strict';
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(n,d=1)=>n==null||!isFinite(n)?'—':Number(n).toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:0});
const int=n=>n==null||!isFinite(n)?'—':Math.round(n).toLocaleString('en-US');
const usd=n=>n==null||!isFinite(n)?'—':'$'+(n>=100?Math.round(n).toLocaleString('en-US'):(+n).toFixed(n%1?2:0).replace(/\.00$/,''));
const pct=n=>n==null||!isFinite(n)?'—':(n*100).toFixed(n<.1?1:0)+'%';

/* ---------------- data ---------------- */
let READY=false,N=0,C={},DICT={},STATS={},TW={},VAL,TERMS=null,TOFF=null,WORLD=false;
const DESC={};const CH=12000;
function b64(s,T){const b=atob(s),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return new T(u.buffer)}
async function getJSON(url,onp){
  const r=await fetch(url);if(!r.ok)throw new Error(url+' '+r.status);
  if(!onp||!r.body)return r.json();
  const rd=r.body.getReader();const parts=[];let got=0;
  for(;;){const {done,value}=await rd.read();if(done)break;parts.push(value);got+=value.length;onp(got)}
  const all=new Uint8Array(got);let o=0;for(const p of parts){all.set(p,o);o+=p.length}
  return JSON.parse(new TextDecoder().decode(all));
}
const BANDS=[[0,14.999,'Under $15'],[15,30,'$15–30'],[30.001,60,'$30–60'],[60.001,100,'$60–100'],[100.001,1e9,'$100+']];
const BAND_Q=[[4,14],[15,30],[31,60],[61,100],[101,3300]];
const TIERS=[[80,84,'80–84'],[85,89,'85–89'],[90,94,'90–94'],[95,100,'95–100']];
const bandOf=p=>p<15?0:p<=30?1:p<=60?2:p<=100?3:4;
const tierOf=s=>s<85?0:s<90?1:s<95?2:3;
const GEO={US:'United States of America',England:'United Kingdom','Bosnia and Herzegovina':'Bosnia and Herz.','Czech Republic':'Czechia'};
const GEOINV=Object.fromEntries(Object.entries(GEO).map(([a,b])=>[b,a]));

/* ---------------- state ---------------- */
const DIMS={c:'country',p:'province',r:'region',v:'variety',w:'winery',t:'taster'};
const DIMLABEL={c:'Country',p:'Province',r:'Region',v:'Variety',w:'Winery',t:'Taster'};
const F={c:[],p:[],r:[],v:[],w:[],t:[],q:null,s:null,y:null,src:0,k:null,kw:null};
let PAGE='overview',OPEN=null,IDX=new Uint32Array(0),BASE=new Uint32Array(0);
const PAGES=[['overview','Overview'],['geography','Geography'],['varieties','Varieties'],['value','Price & value'],['wineries','Wineries'],['tasters','Tasters'],['reviews','Reviews'],['explorer','Explorer']];
const local={geoMetric:'avg',minN:10,wSort:'avg',selWinery:null,selTaster:null,cmpT:[],tier:2,cloudMode:'lift',bvPts:90,bvPrice:20,exSort:['points',-1],exPage:0,exQ:'',exCols:['wine','country','region','variety','vintage','points','price','value'],kwRes:null,cmpDim:'c',cmpVals:[]};

function lookup(dim){const m=new Map();DICT[DIMS[dim]].forEach((n,i)=>{if(i)m.set(n.toLowerCase(),i)});return m}
const LK={};

function encodeHash(){
  const seg=[];
  for(const k of 'cprvwt')if(F[k].length)seg.push(k+F[k].join('x'));
  if(F.q)seg.push('q'+F.q[0]+'x'+F.q[1]);
  if(F.s)seg.push('s'+F.s[0]+'x'+F.s[1]);
  if(F.y)seg.push('y'+F.y[0]+'x'+F.y[1]);
  if(F.src)seg.push('e1');
  if(F.k!=null)seg.push('k'+F.k);
  if(OPEN!=null)seg.push('o'+OPEN);
  return PAGE+(seg.length?'--'+seg.join('-'):'');
}
function decodeHash(h){
  h=(h||'').replace(/^#/,'');
  const [pg,rest]=h.split('--');
  PAGE=PAGES.some(p=>p[0]===pg)?pg:'overview';
  for(const k of 'cprvwt')F[k]=[];F.q=F.s=F.y=null;F.src=0;F.k=null;F.kw=null;OPEN=null;
  if(!rest)return;
  for(const s of rest.split('-')){
    const m=/^([a-z])([\dx]+)$/.exec(s);if(!m)continue;
    const nums=m[2].split('x').map(Number).filter(n=>isFinite(n));
    const k=m[1];
    if('cprvwt'.includes(k))F[k]=nums.filter(n=>n>0&&n<DICT[DIMS[k]].length);
    else if((k==='q'||k==='s'||k==='y')&&nums.length===2)F[k]=nums;
    else if(k==='e')F.src=nums[0]?1:0;
    else if(k==='k'&&TERMS)F.k=nums[0];
    else if(k==='k')F.k=nums[0];
    else if(k==='o'&&nums[0]<N)OPEN=nums[0];
  }
}
let lastHash='';
function writeHash(){const h=encodeHash();lastHash=h;if(location.hash.slice(1)!==h){try{history.replaceState(null,'','#'+h)}catch(e){location.hash=h}}}

/* ---------------- filtering ---------------- */
function maskOf(dim,arr){if(!arr.length)return null;const m=new Uint8Array(DICT[DIMS[dim]].length);for(const v of arr)m[v]=1;return m}
function termRows(t){ // Uint8Array mask of rows containing term t
  const m=new Uint8Array(N);if(!TERMS)return m;const ids=TERMS.ids,off=TOFF;
  for(let i=0;i<N;i++){for(let j=off[i];j<off[i+1];j++)if(ids[j]===t){m[i]=1;break}}return m}
function filterRows(skip){
  const mc=skip==='c'?null:maskOf('c',F.c),mp=skip==='p'?null:maskOf('p',F.p),mr=skip==='r'?null:maskOf('r',F.r),mv=skip==='v'?null:maskOf('v',F.v),mw=skip==='w'?null:maskOf('w',F.w),mt=skip==='t'?null:maskOf('t',F.t);
  const q=F.q,s=F.s,y=F.y?[F.y[0]-1899,F.y[1]-1899]:null,src=F.src;
  const km=F.k!=null&&TERMS?(F._km&&F._kmt===F.k?F._km:(F._kmt=F.k,F._km=termRows(F.k))):null;
  const xm=F.kw?F.kw.mask:null;
  const {country,province,region,variety,winery,taster,points,price,vintage}=C;const S=C.src;
  const out=new Uint32Array(N);let n=0;
  for(let i=0;i<N;i++){
    if(!src&&S[i])continue;
    if(mc&&!mc[country[i]])continue;if(mp&&!mp[province[i]])continue;if(mr&&!mr[region[i]])continue;
    if(mv&&!mv[variety[i]])continue;if(mw&&!mw[winery[i]])continue;if(mt&&!mt[taster[i]])continue;
    if(s){const p=points[i];if(p<s[0]||p>s[1])continue}
    if(q){const p=price[i];if(!p||p<q[0]||p>q[1])continue}
    if(y){const v=vintage[i];if(!v||v<y[0]||v>y[1])continue}
    if(km&&!km[i])continue;if(xm&&!xm[i])continue;
    out[n++]=i;
  }
  return out.slice(0,n);
}
function baseRows(){const out=new Uint32Array(N);let n=0;for(let i=0;i<N;i++)if(F.src||!C.src[i])out[n++]=i;return out.slice(0,n)}

/* ---------------- stats helpers ---------------- */
function summary(idx){
  let n=0,s=0,ss=0,pc=0,ps=0,vs=0,v90=0;const hist=new Uint32Array(3301);
  const P=C.points,PR=C.price;
  for(let k=0;k<idx.length;k++){const i=idx[k];const p=P[i];n++;s+=p;ss+=p*p;if(p>=90)v90++;const pr=PR[i];if(pr){pc++;ps+=pr;hist[pr]++;vs+=p/pr}}
  return {n,avg:n?s/n:NaN,sd:n>1?Math.sqrt(Math.max(0,ss/n-(s/n)**2)):NaN,pc,avgPrice:pc?ps/pc:NaN,med:medHist(hist,pc),value:pc?vs/pc:NaN,p90:n?v90/n:NaN};
}
function medHist(h,c){if(!c)return NaN;let t=c/2,a=0;for(let i=0;i<h.length;i++){a+=h[i];if(a>=t)return i}return NaN}
function group(idx,col,size){
  const n=new Uint32Array(size),s=new Float64Array(size),ss=new Float64Array(size),pc=new Uint32Array(size),ps=new Float64Array(size),vs=new Float64Array(size),mn=new Uint16Array(size).fill(65535),mx=new Uint16Array(size);
  const P=C.points,PR=C.price;
  for(let k=0;k<idx.length;k++){const i=idx[k],g=col[i],p=P[i];n[g]++;s[g]+=p;ss[g]+=p*p;const pr=PR[i];if(pr){pc[g]++;ps[g]+=pr;vs[g]+=p/pr;if(pr<mn[g])mn[g]=pr;if(pr>mx[g])mx[g]=pr}}
  return {n,s,ss,pc,ps,vs,mn,mx};
}
function groupRows(g,dict,minN=1,skip0=true){
  const out=[];for(let i=skip0?1:0;i<g.n.length;i++){const n=g.n[i];if(n<minN||!n)continue;const avg=g.s[i]/n;
    out.push({id:i,name:dict[i]||'(none)',n,avg,sd:n>1?Math.sqrt(Math.max(0,g.ss[i]/n-avg*avg)):0,avgPrice:g.pc[i]?g.ps[i]/g.pc[i]:NaN,value:g.pc[i]?g.vs[i]/g.pc[i]:NaN,pc:g.pc[i],min:g.pc[i]?g.mn[i]:NaN,max:g.pc[i]?g.mx[i]:NaN})}
  return out;
}
const by=(k,d=-1)=>(a,b)=>((a[k]>b[k])-(a[k]<b[k]))*d||0;
function quant(arr,q){if(!arr.length)return NaN;const p=(arr.length-1)*q,b=Math.floor(p);return arr[b]+(arr[Math.min(b+1,arr.length-1)]-arr[b])*(p-b)}
function regress(idx){let n=0,sx=0,sy=0,sxx=0,sxy=0,syy=0;for(const i of idx){const pr=C.price[i];if(!pr)continue;const x=Math.log2(pr),y=C.points[i];n++;sx+=x;sy+=y;sxx+=x*x;sxy+=x*y;syy+=y*y}
  if(n<10)return null;const b=(n*sxy-sx*sy)/(n*sxx-sx*sx);const a=(sy-b*sx)/n;const r=(n*sxy-sx*sy)/Math.sqrt((n*sxx-sx*sx)*(n*syy-sy*sy));return {a,b,r,n}}
function wineName(i){const D=DICT;const parts=[D.winery[C.winery[i]]];const v=C.vintage[i];if(v)parts.push(v+1899);const d=D.designation[C.designation[i]];if(d)parts.push(d);parts.push(D.variety[C.variety[i]]);return parts.filter(Boolean).join(' ')}
function placeOf(i){return [DICT.region[C.region[i]],DICT.province[C.province[i]],DICT.country[C.country[i]]].filter(Boolean).join(', ')}

/* ---------------- colors & charts ---------------- */
let COL={};
const alpha=(c,a)=>{const m=String(c).match(/[\d.]+/g);return m?`rgba(${m[0]},${m[1]},${m[2]},${a})`:c};
function readColors(){const pr=$('#probe');const get=v=>{pr.style.color=`var(${v})`;return getComputedStyle(pr).color};
  COL={ink:get('--ink'),muted:get('--muted'),faint:get('--faint'),line:get('--line'),line2:get('--line2'),bg:get('--card'),page:get('--bg'),blush:get('--tint'),c1:get('--c1'),c2:get('--c2'),c3:get('--c3'),c4:get('--c4'),c5:get('--c5'),c6:get('--c6'),wine:get('--primary'),pos:get('--pos'),neg:get('--neg'),acc:get('--c2'),heroline:get('--heroline'),herolabel:get('--herolabel'),herogrid:get('--herogrid'),heroA:get('--heroA')};
  COL.series=[COL.c1,COL.c3,COL.c5,COL.c4,COL.c2,COL.c6];}
const charts=new Set();
const kfmt=v=>Math.abs(v)>=1e6?(v/1e6).toFixed(1).replace(/\.0$/,'')+'M':Math.abs(v)>=1000?(v/1000).toFixed(1).replace(/\.0$/,'')+'k':v;
function axis(extra={}){const o=Object.assign({axisLine:{lineStyle:{color:COL.line2}},axisTick:{show:false},axisLabel:{color:COL.muted,fontSize:11.5,hideOverlap:true},splitLine:{lineStyle:{color:COL.line}},nameTextStyle:{color:COL.faint,fontSize:11}},extra);if(o.type==='value'&&!(extra.axisLabel&&extra.axisLabel.formatter))o.axisLabel=Object.assign({},o.axisLabel,{formatter:kfmt});return o}
const selStyle=(dim,id,col)=>{const on=F[dim].includes(id),any=F[dim].length>0;return {color:col||COL.c1,opacity:any&&!on?.28:1,borderColor:on?COL.ink:undefined,borderWidth:on?1.5:0}};
function base(){return {animationDuration:450,animationDurationUpdate:350,color:COL.series,textStyle:{fontFamily:'Inter, sans-serif',color:COL.ink},
  tooltip:{confine:true,backgroundColor:COL.bg,borderColor:COL.line2,borderWidth:1,padding:[10,12],textStyle:{color:COL.ink,fontSize:12.5},extraCssText:'border-radius:10px;box-shadow:0 8px 24px #1c141718;min-width:160px'},
  grid:{left:8,right:16,top:28,bottom:8,containLabel:true},legend:{textStyle:{color:COL.ink,fontSize:12},top:0,icon:'roundRect',itemWidth:10,itemHeight:10,itemGap:14}}}
function chart(id,opt,onClick){
  const el=document.getElementById(id);if(!el)return null;
  let c=echarts.getInstanceByDom(el);if(!c){c=echarts.init(el);charts.add(c)}
  const b=base();c.setOption(Object.assign(b,opt,{tooltip:Object.assign(b.tooltip,opt.tooltip||{})}),true);
  c.off('click');if(onClick)c.on('click',onClick);const cd=el.closest('.card');if(cd&&!cd.querySelector(':scope>.kebab'))decorateCards();return c;
}
const EMPTY_SVG='<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6h28c0 16-4 24-14 24S18 22 18 6z"/><path d="M32 30v20M22 56h20"/><path d="M24 14h16" opacity=".5"/><circle cx="48" cy="44" r="9"/><path d="m55 51 6 6"/></svg>';
function empty(id,msg='No wines match these filters. Remove a filter chip above or press Clear all.',skel){const el=document.getElementById(id);if(!el)return;const c=echarts.getInstanceByDom(el);if(c){c.dispose();charts.delete(c)}el.innerHTML=skel?'<div class="skel" style="height:100%;min-height:180px"></div>':`<div class="empty">${EMPTY_SVG}<div>${esc(msg)}</div></div>`}
function disposeAll(){for(const c of charts)c.dispose();charts.clear()}
const ro=new ResizeObserver(()=>{for(const c of charts)if(!c.isDisposed())c.resize()});ro.observe($('main'));

/* ---------------- filter mutations ---------------- */
function toggle(dim,id){const a=F[dim];const j=a.indexOf(id);if(j>=0)a.splice(j,1);else a.push(id);
  if(dim==='c'){F.p=F.p.filter(p=>validChild('p',p));F.r=F.r.filter(r=>validChild('r',r))}if(dim==='p'){F.r=F.r.filter(r=>validChild('r',r))}update()}
function setOnly(dim,id){F[dim]=[id];update()}
function validChild(dim,id){const col=C[DIMS[dim]];const mc=maskOf('c',F.c),mp=dim==='r'?maskOf('p',F.p):null;for(let i=0;i<N;i++)if(col[i]===id&&(!mc||mc[C.country[i]])&&(!mp||mp[C.province[i]]))return true;return false}
function setRange(k,v){F[k]=v;update()}
function clearAll(){for(const k of 'cprvwt')F[k]=[];F.q=F.s=F.y=null;F.k=null;F.kw=null;update()}
function go(page){PAGE=page;update(true)}

/* ---------------- rendering shell ---------------- */
let pending=0,pageChanged=false;
function update(newPage){if(newPage)pageChanged=true;cancelAnimationFrame(pending);pending=requestAnimationFrame(renderAll)}
function renderAll(){if(!READY)return;
  BASE=baseRows();IDX=filterRows();writeHash();
  $('#tabs').innerHTML=PAGES.map(([id,l])=>`<a href="#${id}" data-page="${id}" ${id===PAGE?'aria-current="page"':''}>${esc(l)}</a>`).join('');
  renderFilterBar();renderContext();
  if(pageChanged){disposeAll();pageChanged=false}
  const pg=$('#page');
  if(pg.dataset.view!==PAGE){disposeAll();pg.dataset.view=PAGE;pg.dataset.built='';pg.innerHTML='';pg.style.animation='none';void pg.offsetWidth;pg.style.animation=''}
  try{RENDER[PAGE](pg)}catch(e){console.error(e);disposeAll();pg.dataset.built='';pg.innerHTML='';try{RENDER[PAGE](pg)}catch(e2){console.error(e2);pg.dataset.built='';pg.innerHTML=`<div class="empty">This view hit an error: ${esc(e2.message)}. <button class="btn" type="button" onclick="location.reload()">Reload</button></div>`}}
  decorateCards();renderRelated();renderInsights();
  if(OPEN!=null)openDrawer(OPEN,true);else closeDrawer(true);
}
function rangeUI(k,lo,hi,toS,fromS,lab){
  const a=$(`#${k}-lo`),b=$(`#${k}-hi`),fill=$(`#${k}-rng .fill`),L=$(`#${k}-lab`);
  const paint=()=>{const x=+a.value,y=+b.value,mn=+a.min,mx=+a.max;const l=(Math.min(x,y)-mn)/(mx-mn),r=(Math.max(x,y)-mn)/(mx-mn);fill.style.left=`calc(8px + ${l}*(100% - 16px))`;fill.style.width=`calc(${r-l}*(100% - 16px))`;L.textContent=lab(fromS(Math.min(x,y)),fromS(Math.max(x,y)))};
  const commit=()=>{let x=+a.value,y=+b.value;if(x>y)[x,y]=[y,x];const full=x==+a.min&&y==+a.max;F[k]=full?null:[fromS(x),fromS(y)];update()};
  for(const el of [a,b]){el.oninput=paint;el.onchange=commit}
  return ()=>{const v=F[k];a.value=v?toS(v[0]):a.min;b.value=v?toS(v[1]):a.max;paint()};
}
const PMIN=4,PMAX=3300;
const pToS=p=>Math.round(100*Math.log(p/PMIN)/Math.log(PMAX/PMIN));
const sToP=s=>{const v=PMIN*Math.pow(PMAX/PMIN,s/100);return v<20?Math.round(v):v<100?Math.round(v/5)*5:v<1000?Math.round(v/25)*25:Math.round(v/100)*100};
let syncRanges=[];
function activeCount(){let n=0;for(const k of 'cprvwt')n+=F[k].length;for(const k of ['q','s','y'])if(F[k])n++;if(F.k!=null)n++;if(F.kw)n++;return n}
function renderFilterBar(){
  for(const f of syncRanges)f();
  $('#f-src').value=String(F.src);
  const n=activeCount();for(const id of ['#fcount','#mfcount']){const e=$(id);e.hidden=!n;e.textContent=n}
  renderMS();
}
let MS_OPEN=null;const MS_Q={};
function msInit(){
  for(const k of 'cprvwt'){const el=$('#ms-'+k);
    el.innerHTML=`<button type="button" class="msb" aria-haspopup="true" aria-expanded="false" id="msb-${k}"></button><div class="pop" hidden><input type="search" placeholder="Search ${DIMLABEL[k].toLowerCase()}…" autocomplete="off" aria-label="Search ${DIMLABEL[k].toLowerCase()}"><ul role="listbox" aria-multiselectable="true"></ul><div class="foot"><span></span><span><button class="lnk" type="button" data-msall="1">Select shown</button><button class="lnk" type="button" data-msclear="1">Clear</button></span></div></div>`;
    const btn=el.querySelector('.msb'),pop=el.querySelector('.pop'),q=pop.querySelector('input'),ul=pop.querySelector('ul');
    btn.onclick=()=>{MS_OPEN=MS_OPEN===k?null:k;renderMS();if(MS_OPEN===k)setTimeout(()=>q.focus(),0)};
    q.oninput=()=>{MS_Q[k]=q.value;fillMS(k)};
    q.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();const f=ul.querySelector('input');if(f){f.checked=!f.checked;f.dispatchEvent(new Event('change',{bubbles:true}))}}};
    ul.onchange=e=>{const id=+e.target.dataset.id;if(id)toggle(k,id)};
    pop.querySelector('[data-msclear]').onclick=()=>{F[k]=[];if(k==='c'){F.p=[];F.r=[]}if(k==='p')F.r=[];update()};
    pop.querySelector('[data-msall]').onclick=()=>{for(const inp of ul.querySelectorAll('input:not(:checked)'))F[k].push(+inp.dataset.id);update()};
  }
  document.addEventListener('click',e=>{if(MS_OPEN&&!e.composedPath().some(n=>n.classList&&n.classList.contains('ms'))){MS_OPEN=null;renderMS()}});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&MS_OPEN){const k=MS_OPEN;MS_OPEN=null;renderMS();$('#msb-'+k).focus()}});
}
function renderMS(){
  for(const k of 'cprvwt'){const el=$('#ms-'+k);if(!el)continue;const btn=el.querySelector('.msb'),pop=el.querySelector('.pop');if(!btn||!pop)continue;const sel=F[k],d=DICT[DIMS[k]];
    btn.innerHTML=(sel.length?`<span>${esc(d[sel[0]])}${sel.length>1?` +${sel.length-1}`:''}</span><span class="cnt">${sel.length}</span>`:`<span class="phd">All ${esc(DIMLABEL[k]==='Country'?'countries':DIMLABEL[k]==='Variety'?'varieties':DIMLABEL[k]==='Winery'?'wineries':DIMLABEL[k].toLowerCase()+'s')}</span>`)+'<svg class="ico chev"><use href="#i-chev"/></svg>';
    const open=MS_OPEN===k;btn.setAttribute('aria-expanded',open);pop.hidden=!open;
    if(open){const q=pop.querySelector('input');if(q.value!==(MS_Q[k]||''))q.value=MS_Q[k]||'';fillMS(k)}
  }
}
function fillMS(k){
  const el=$('#ms-'+k),ul=el.querySelector('ul'),foot=el.querySelector('.foot span');const st=ul.scrollTop;
  const col=C[DIMS[k]],d=DICT[DIMS[k]];const idx=filterRows(k);const cnt=new Uint32Array(d.length);for(let j=0;j<idx.length;j++)cnt[col[idx[j]]]++;
  const q=(MS_Q[k]||'').trim().toLowerCase();const sel=new Set(F[k]);
  const opts=[];for(let i=1;i<d.length;i++){if(!cnt[i]&&!sel.has(i))continue;if(q&&!d[i].toLowerCase().includes(q))continue;opts.push(i)}
  opts.sort((a,b)=>cnt[b]-cnt[a]||d[a].localeCompare(d[b]));
  const selO=F[k].filter(i=>!q||d[i].toLowerCase().includes(q)),rest=opts.filter(i=>!sel.has(i)).slice(0,250);
  const li=i=>`<li><label><input type="checkbox" data-id="${i}" ${sel.has(i)?'checked':''}><span>${esc(d[i])}</span><small>${int(cnt[i])}</small></label></li>`;
  ul.innerHTML=(selO.length?`<li class="gh">Selected</li>${selO.map(li).join('')}<li class="gh">${q?'Matches':'All, by number of wines'}</li>`:'')+(rest.length?rest.map(li).join(''):'<li class="gh">No matches in the current view</li>');
  foot.textContent=`${int(opts.length)} option${opts.length===1?'':'s'}${opts.length>250?' · showing top 250':''}`;ul.scrollTop=st;
}

function renderContext(){
  // breadcrumb
  const one=k=>F[k].length===1?F[k][0]:null;
  const lv=[['c','country'],['p','province'],['r','region'],['w','winery']];
  let h=`<button type="button" data-crumb="0">All wines</button>`;
  for(let j=0;j<lv.length;j++){const id=one(lv[j][0]);if(id==null)break;h+=`<span class="sep">›</span><button type="button" data-crumb="${j+1}">${esc(DICT[lv[j][1]][id])}</button>`}
  if(OPEN!=null)h+=`<span class="sep">›</span><b>${esc(wineName(OPEN))}</b>`;
  $('#crumbs').innerHTML=h;
  // chips
  const ch=[];
  for(const k of 'cprvwt')for(const id of F[k])ch.push([`${DIMLABEL[k]}: ${DICT[DIMS[k]][id]}`,k+':'+id]);
  if(F.q)ch.push([`Price ${usd(F.q[0])}–${usd(F.q[1])}`,'q']);
  if(F.s)ch.push([`Points ${F.s[0]}–${F.s[1]}`,'s']);
  if(F.y)ch.push([`Vintage ${F.y[0]}–${F.y[1]}`,'y']);
  if(F.k!=null&&TERMS)ch.push([`Mentions “${TERMS.vocab[F.k]}”`,'k']);
  if(F.kw)ch.push([`Text: “${F.kw.text}”`,'kw']);
  $('#chips').innerHTML=ch.map(([l,k])=>`<span class="chip"><span title="${esc(l)}">${esc(l)}</span><button type="button" data-rm="${esc(k)}" aria-label="Remove ${esc(l)}">×</button></span>`).join('')+(ch.length?`<button class="clear" type="button" id="clearall">Clear all</button>`:'');
  $('#count').innerHTML=`<b>${int(IDX.length)}</b> of ${int(BASE.length)} wines`;
}
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-rm],[data-crumb],#clearall,[data-page],[data-go],[data-open],[data-f]');if(!t)return;
  if(t.id==='clearall')return clearAll();
  if(t.dataset.rm){const [k,id]=t.dataset.rm.split(':');if(id)F[k]=F[k].filter(x=>x!=+id);else F[k]=null;if(k==='c'){F.p=F.p.filter(p=>validChild('p',p));F.r=F.r.filter(r=>validChild('r',r))}return update()}
  if(t.dataset.crumb!=null){const d=+t.dataset.crumb;const order=['c','p','r','w'];for(let j=d;j<order.length;j++)F[order[j]]=[];OPEN=null;return update()}
  if(t.dataset.page){e.preventDefault();OPEN=null;return go(t.dataset.page)}
  if(t.dataset.go){e.preventDefault();applyLink(t.dataset.go);return}
  if(t.dataset.open){openDrawer(+t.dataset.open);return}
  if(t.dataset.f){const [k,id]=t.dataset.f.split(':');closeDrawer();closeCmp();setOnly(k,+id);return}
});
function applyLink(s){const [pg,patch]=s.split('|');if(patch){for(const p of patch.split(';')){const [k,v]=p.split('=');if('cprvwt'.includes(k))F[k]=v?v.split(',').map(Number):[];else if(k==='q'||k==='s'||k==='y')F[k]=v?v.split(',').map(Number):null}}OPEN=null;closeCmp();go(pg)}

/* ---------------- related links ---------------- */
function renderRelated(){
  const L=[];const one=k=>F[k].length===1?F[k][0]:null;
  const v=one('v'),c=one('c'),w=one('w'),t=one('t');
  if(v){const n=DICT.variety[v];if(PAGE!=='geography')L.push(['geography',`Where ${n} scores best`]);if(PAGE!=='value')L.push(['value|q=;s=',`Best-value ${n} bottles`]);if(PAGE!=='tasters')L.push(['tasters',`Who reviews ${n}`]);if(PAGE!=='reviews')L.push(['reviews',`How ${n} is described`])}
  if(c){const n=DICT.country[c];if(PAGE!=='varieties')L.push(['varieties',`Top varieties in ${n}`]);if(PAGE!=='wineries')L.push(['wineries',`Leading wineries in ${n}`])}
  if(w&&PAGE!=='wineries')L.push(['wineries',`${DICT.winery[w]} profile`]);
  if(t&&PAGE!=='tasters')L.push(['tasters',`${DICT.taster[t]}'s scoring profile`]);
  if(!L.length){const nx={overview:[['geography','Explore the map'],['value','Find best-value wines']],geography:[['varieties','Varieties in this view'],['wineries','Wineries in this view']],varieties:[['value','Price vs points for these wines'],['reviews','What these wines taste like']],value:[['wineries','Most consistent wineries'],['explorer','See these wines in a table']],wineries:[['tasters','Who reviews these wineries'],['geography','Where these wineries are']],tasters:[['reviews','Words tasters use'],['varieties','Varieties in this view']],reviews:[['varieties','Varieties in this view'],['explorer','Read the matching reviews']],explorer:[['overview','Back to the overview'],['value','Best-value bottles']]};L.push(...nx[PAGE])}
  if(PAGE!=='explorer'&&L.length<5)L.push(['explorer','Open these wines in the table']);
  $('#related').innerHTML=L.map(([g,l])=>`<a href="#${esc(g.split('|')[0])}" data-go="${esc(g)}">${esc(l)}</a>`).join('');
}

/* ---------------- insights ---------------- */
function renderInsights(){
  const L=[];const all=summary(BASE),s=summary(IDX);const one=k=>F[k].length===1;
  const add=(ic,html,go,lab)=>L.push({ic,html,go,lab});
  if(!IDX.length){$('#inslist').innerHTML=`<div class="empty" style="min-height:140px">${EMPTY_SVG}<div>No wines match. Remove a chip or press Clear all.</div></div>`;return}
  const scoped=IDX.length<BASE.length;
  if(scoped){const d=s.avg-all.avg;add('star',`These <b>${int(s.n)}</b> wines average <b>${fmt(s.avg)}</b> points, <span class="${d>=0?'up':'down'}">${d>=0?'▲':'▼'} ${fmt(Math.abs(d),2)}</span> vs all reviews (${fmt(all.avg)}).`,'overview','Score distribution')}
  else add('star',`Across <b>${int(s.n)}</b> reviews the average score is <b>${fmt(s.avg)}</b> and the median bottle costs <b>${usd(s.med)}</b>.`,'overview','Score distribution');
  const r=regress(IDX);if(r&&r.b>0)add('trend',`Each doubling of price buys about <b>${fmt(r.b)} points</b> (correlation ${fmt(r.r,2)} on log price).`,'value','Price vs points');
  const pick=(col,dict,minN,lab,dim)=>{const g=groupRows(group(IDX,C[col],dict.length),dict,minN);if(g.length<2)return;const bv=g.filter(x=>x.pc>=minN).sort(by('value'))[0];const bs=g.sort(by('avg'))[0];if(bs)add('pin',`Highest-scoring ${lab}: <b>${esc(bs.name)}</b> at ${fmt(bs.avg)} points across ${int(bs.n)} wines.`,'geography','Geography ranking');if(bv&&bv.id!==bs?.id)add('tag',`Best-value ${lab}: <b>${esc(bv.name)}</b> at ${fmt(bv.value,2)} points per dollar.`,'geography','Value on the map')};
  if(!one('c'))pick('country',DICT.country,Math.max(30,IDX.length/2000),'country','c');
  else if(!one('p'))pick('province',DICT.province,20,'province','p');
  else pick('region',DICT.region,10,'region','r');
  if(!one('v')){const g=groupRows(group(IDX,C.variety,DICT.variety.length),DICT.variety,1).sort(by('n'));if(g[0])add('grape',`Most reviewed variety: <b>${esc(g[0].name)}</b>, ${pct(g[0].n/IDX.length)} of wines.`,'varieties','Varieties')}
  const gv=groupRows(group(IDX,C.vintage,256),Array.from({length:256},(_,i)=>i?String(i+1899):''),Math.max(20,IDX.length/500)).sort(by('avg'));if(gv[0])add('cal',`Strongest vintage: <b>${esc(gv[0].name)}</b>, averaging ${fmt(gv[0].avg)} points.`,'overview','Vintage trend');
  const gt=groupRows(group(IDX,C.taster,DICT.taster.length),DICT.taster,30).sort(by('avg'));if(gt.length>1)add('user',`Most generous taster: <b>${esc(gt[0].name)}</b> (${fmt(gt[0].avg)}). Toughest: <b>${esc(gt[gt.length-1].name)}</b> (${fmt(gt[gt.length-1].avg)}).`,'tasters','Scoring bias');
  const dp=s.p90-all.p90;add('glass',`<b>${pct(s.p90)}</b> of these wines score 90+${scoped?` (<span class="${dp>=0?'up':'down'}">${dp>=0?'+':'−'}${fmt(Math.abs(dp)*100,1)} pts</span> vs all)`:''}. ${int(s.n-s.pc)} have no listed price.`,'value','Price bands');
  $('#inslist').innerHTML=L.map(x=>`<div class="ii"><span class="ic"><svg class="ico"><use href="#i-${x.ic}"/></svg></span><div><p>${x.html}</p>${x.go!==PAGE?`<a href="#${x.go}" data-go="${x.go}">${esc(x.lab)} →</a>`:''}</div></div>`).join('');
}
function spark(vals,col,kind){vals=vals.filter(v=>v!=null&&isFinite(v));if(vals.length<2)return '';const mn=Math.min(...vals),mx=Math.max(...vals),r=mx-mn||1;const pts=vals.map((v,i)=>[i/(vals.length-1)*100,28-(v-mn)/r*26]);
  if(kind==='bar'){const w=100/vals.length;return `<svg class="spk" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">${vals.map((v,i)=>`<rect x="${(i*w+w*.15).toFixed(2)}" y="${(29-(v-mn)/r*26-1).toFixed(2)}" width="${(w*.7).toFixed(2)}" height="${((v-mn)/r*26+1).toFixed(2)}" fill="${col}" opacity=".55" rx=".6"/>`).join('')}</svg>`}
  const d=pts.map((p,i)=>(i?'L':'M')+p[0].toFixed(2)+' '+p[1].toFixed(2)).join(' ');const l=pts[pts.length-1];
  return `<svg class="spk" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d="${d} L100 30 L0 30Z" fill="${col}" opacity=".1"/><path d="${d}" fill="none" stroke="${col}" stroke-width="1.6" vector-effect="non-scaling-stroke"/><circle cx="${l[0]}" cy="${l[1]}" r="1.8" fill="${col}"/></svg>`}
function delta(v,ref,kind){if(!isFinite(v)||!isFinite(ref))return '';const d=kind==='pct'?(v-ref)/ref:v-ref;const cls=Math.abs(d)<(kind==='pct'?.005:.005)?'flat':d>0?'up':'down';const ar=cls==='flat'?'■':d>0?'▲':'▼';
  const t=kind==='pct'?`${(Math.abs(d)*100).toFixed(0)}%`:kind==='pp'?`${(Math.abs(d)*100).toFixed(1)} pts`:fmt(Math.abs(d),2);return `<span class="${cls}">${ar} ${t}</span>`}

/* ---------------- pages ---------------- */
const RENDER={};
function shell(pg,title,sub,body){if(!pg.dataset.built||pg.dataset.built!==PAGE){pg.innerHTML=`<div class="ph"><div><h2>${title}</h2><p>${sub}</p></div><div id="ph-x" class="row"></div></div>${body}`;pg.dataset.built=PAGE;return true}return false}
const tipRow=(l,v)=>`<div style="display:flex;justify-content:space-between;gap:16px"><span>${esc(l)}</span><b>${esc(v)}</b></div>`;

RENDER.overview=pg=>{
  if(!pg.dataset.built||pg.dataset.built!=='overview'){pg.innerHTML=`<div class="hero"><div><div class="eyebrow">Headline finding</div><h1 id="ov-h"></h1><p id="ov-p"></p></div><div id="ov-hero" class="ch short"></div></div><div class="kpis" id="kpis"></div>
  <div class="grid"><div class="card w12"><h3>Average points by vintage</h3><p class="sub">Bars show how many wines each vintage holds. Click a vintage to filter to it.</p><div id="ov-vin" class="ch"></div></div>
  <div class="card"><h3>Points distribution</h3><p class="sub">Click a score to filter to it.</p><div id="ov-pts" class="ch"></div></div>
  <div class="card"><h3>Price distribution</h3><p class="sub">Wines by price band with their average points. Click a band to filter.</p><div id="ov-price" class="ch"></div></div></div>`;pg.dataset.built='overview'}
  const s=summary(IDX);const r=regress(IDX);
  $('#ov-h').textContent=!IDX.length?'No wines match these filters':r&&r.b>0?`Each doubling of price adds about ${fmt(r.b)} points`:`${int(s.n)} wines average ${fmt(s.avg)} points`;
  $('#ov-p').textContent=IDX.length?`Across ${int(s.n)} reviewed wines, the median bottle costs ${usd(s.med)} and scores ${fmt(s.avg)} on average. Points rise steadily with price, but the gain per extra dollar shrinks fast, which is where value hunting pays off.`:'Remove a filter chip above to bring wines back.';
  // KPIs
  const gv=groupRows(group(IDX,C.variety,DICT.variety.length),DICT.variety).sort(by('n'))[0];
  const gc=groupRows(group(IDX,C.country,DICT.country.length),DICT.country,1).filter(x=>x.pc>=Math.min(50,Math.max(5,IDX.length/1000))).sort(by('value'))[0];
  const all=summary(BASE);const scoped=IDX.length<BASE.length;
  const gy=group(IDX,C.vintage,256);const ys=[];for(let i=1995-1899;i<=2016-1899;i++)ys.push(i);
  const sv=(f)=>ys.map(i=>gy.n[i]>=3?f(i):null);
  const v90=new Uint32Array(256);for(const i of IDX)if(C.points[i]>=90)v90[C.vintage[i]]++;
  const vs=' vs all';
  const K=[
    ['Wines','glass',int(s.n),scoped?`${pct(s.n/all.n)} of all reviews`:'all reviews in view',spark(sv(i=>gy.n[i]),COL.c1,'bar')],
    ['Average points','star',fmt(s.avg),scoped?delta(s.avg,all.avg)+vs:`sd ${fmt(s.sd,2)}`,spark(sv(i=>gy.s[i]/gy.n[i]),COL.c1)],
    ['Median price','tag',usd(s.med),scoped?delta(s.med,all.med,'pct')+vs:`${int(s.n-s.pc)} unpriced`,spark(sv(i=>gy.pc[i]?gy.ps[i]/gy.pc[i]:null),COL.c3)],
    ['Share scoring 90+','trend',pct(s.p90),scoped?delta(s.p90,all.p90,'pp')+vs:'of all wines',spark(sv(i=>v90[i]/gy.n[i]),COL.c4)],
    ['Top variety','grape',gv?`<button type="button" data-f="v:${gv.id}">${esc(gv.name)}</button>`:'—',gv?`${int(gv.n)} wines · ${fmt(gv.avg)} pts`:'',''],
    ['Best-value country','pin',gc?`<button type="button" data-f="c:${gc.id}">${esc(gc.name)}</button>`:'—',gc?`${fmt(gc.value,2)} pts per $ · ${usd(gc.avgPrice)} avg`:'','']];
  $('#kpis').innerHTML=K.map(([l,ic,v,d,sp])=>`<div class="kpi"><div class="l"><svg class="ico" style="width:14px;height:14px"><use href="#i-${ic}"/></svg>${l}</div><div class="v">${v}</div><div class="d">${d}</div>${sp}</div>`).join('');
  if(!IDX.length){['ov-hero','ov-vin','ov-pts','ov-price'].forEach(id=>empty(id));return}
  // hero: avg points by price band line
  const pb=Array.from({length:5},()=>[0,0]);for(const i of IDX){const p=C.price[i];if(p){const b=pb[bandOf(p)];b[0]++;b[1]+=C.points[i]}}
  chart('ov-hero',{grid:{left:8,right:20,top:24,bottom:4,containLabel:true},tooltip:{trigger:'axis',formatter:p=>`<b>${esc(p[0].name)}</b>`+tipRow('Avg points',fmt(p[0].value))+tipRow('Wines',int(pb[p[0].dataIndex][0]))},xAxis:{type:'category',data:BANDS.map(b=>b[2]),axisLine:{lineStyle:{color:COL.herogrid}},axisTick:{show:false},axisLabel:{interval:0,color:COL.herolabel,fontSize:11}},yAxis:{type:'value',min:v=>Math.floor(v.min-1),splitLine:{lineStyle:{color:COL.herogrid}},axisLabel:{color:COL.herolabel,fontSize:11}},
    series:[{type:'line',smooth:true,symbolSize:10,lineStyle:{width:3.5,color:COL.heroline},itemStyle:{color:COL.heroline,borderColor:COL.heroA,borderWidth:2},areaStyle:{color:{type:'linear',x:0,y:0,x2:0,y2:1,colorStops:[{offset:0,color:alpha(COL.heroline,.25)},{offset:1,color:alpha(COL.heroline,0)}]}},data:pb.map(b=>b[0]?+(b[1]/b[0]).toFixed(2):null),label:{show:true,color:COL.ink,fontWeight:600,formatter:p=>fmt(p.value)}}]},e=>setRange('q',BAND_Q[e.dataIndex]));
  // vintage
  const g=group(IDX,C.vintage,256);let yrs=[];for(let i=1;i<256;i++)if(g.n[i]>=5&&i+1899>=1985)yrs.push(i);if(yrs.length<2){yrs=[];for(let i=1;i<256;i++)if(g.n[i]>=1)yrs.push(i)}
  if(!yrs.length)empty('ov-vin','No vintage years in this selection.');else
  chart('ov-vin',{legend:{data:['Average points','Wines']},tooltip:{trigger:'axis'},xAxis:axis({type:'category',data:yrs.map(i=>String(i+1899))}),yAxis:[axis({type:'value',name:'points',min:v=>Math.floor(v.min-.5),max:v=>Math.ceil(v.max+.5)}),axis({type:'value',name:'wines',splitLine:{show:false}})],
    series:[{name:'Wines',type:'bar',yAxisIndex:1,data:yrs.map(i=>g.n[i]),itemStyle:{color:COL.blush,borderRadius:[3,3,0,0]},emphasis:{itemStyle:{color:COL.c2}}},{name:'Average points',type:'line',smooth:true,data:yrs.map(i=>+(g.s[i]/g.n[i]).toFixed(2)),lineStyle:{width:3},symbolSize:6,markLine:{silent:true,symbol:'none',lineStyle:{color:COL.faint,type:'dashed'},label:{formatter:'All wines '+fmt(all.avg),color:COL.muted,fontSize:11,position:'insideEndTop'},data:[{yAxis:+all.avg.toFixed(2)}]}}]},e=>{const y=+e.name;setRange('y',[y,y])});
  // points histogram
  const ph=new Uint32Array(101);for(const i of IDX)ph[C.points[i]]++;const xs=[];for(let p=80;p<=100;p++)xs.push(p);
  chart('ov-pts',{tooltip:{trigger:'axis',formatter:p=>tipRow(p[0].name+' points',int(p[0].value)+' wines')},xAxis:axis({type:'category',data:xs.map(String)}),yAxis:axis({type:'value'}),series:[{type:'bar',data:xs.map(p=>({value:ph[p],itemStyle:{color:COL.series[[1,0,2,3][tierOf(p)]],opacity:F.s&&(p<F.s[0]||p>F.s[1])?.28:1}})),itemStyle:{borderRadius:[3,3,0,0]},markLine:{silent:true,symbol:'none',lineStyle:{color:COL.ink,type:'dashed'},label:{formatter:'Avg '+fmt(s.avg),color:COL.ink,fontSize:11},data:[{xAxis:String(Math.min(100,Math.max(80,Math.round(s.avg))))}]}}]},e=>{const p=+e.name;setRange('s',[p,p])});
  chart('ov-price',{legend:{data:['Wines','Average points']},tooltip:{trigger:'axis'},xAxis:axis({type:'category',data:BANDS.map(b=>b[2]),axisLabel:{interval:0,color:COL.muted,fontSize:11}}),yAxis:[axis({type:'value',name:'wines'}),axis({type:'value',name:'points',min:80,max:100,splitLine:{show:false}})],series:[{name:'Wines',type:'bar',data:pb.map(b=>b[0]),itemStyle:{color:COL.c1,borderRadius:[4,4,0,0]}},{name:'Average points',type:'line',yAxisIndex:1,data:pb.map(b=>b[0]?+(b[1]/b[0]).toFixed(2):null),itemStyle:{color:COL.c3},lineStyle:{width:3}}]},e=>setRange('q',BAND_Q[e.dataIndex]));
};

const mapView={zoom:1,center:null};
RENDER.geography=pg=>{
  if(pg.dataset.built!=='geography'){pg.innerHTML=`<div class="ph"><div><h2>Where the best wines come from</h2><p>Click a country to filter and drill in; the panel on the right then ranks its provinces, then regions. Use the breadcrumb to drill back up.</p></div><div class="seg" id="geo-m">${[['avg','Average points'],['price','Average price'],['n','Wine count'],['value','Value']].map(([k,l])=>`<button type="button" data-m="${k}">${l}</button>`).join('')}</div></div>
  <div class="grid"><div class="card w7"><h3 id="geo-mt">World map</h3><p class="sub">Countries with fewer than 5 wines are left grey.</p><div id="geo-map" class="ch map"></div></div><div class="card w5"><h3 id="geo-st"></h3><p class="sub" id="geo-ss"></p><div id="geo-sub" class="ch map"></div></div>
  <div class="card w12"><h3 id="geo-tt"></h3><p class="sub">Click a row to drill into it. Value is points per dollar.</p><div class="tw" id="geo-tab"></div></div></div>`;pg.dataset.built='geography';
  $('#geo-m').onclick=e=>{const b=e.target.closest('button');if(b){local.geoMetric=b.dataset.m;update()}}}
  for(const b of $('#geo-m').children)b.setAttribute('aria-pressed',b.dataset.m===local.geoMetric);
  const M=local.geoMetric,ML={avg:'Average points',price:'Average price ($)',n:'Wines',value:'Points per dollar'}[M];
  const val=x=>M==='avg'?x.avg:M==='price'?x.avgPrice:M==='n'?x.n:x.value;
  const idxNoC=filterRows('c');
  const gc=groupRows(group(idxNoC,C.country,DICT.country.length),DICT.country,1);
  $('#geo-mt').textContent=`${ML} by country`;
  if(!WORLD){empty('geo-map','Map outline is still loading…')}else{
    const data=gc.filter(x=>x.n>=5).map(x=>({name:GEO[x.name]||x.name,value:+(val(x)||0).toFixed(2),id:x.id,n:x.n,selected:F.c.includes(x.id)}));
    const vs=data.map(d=>d.value);
    chart('geo-map',{tooltip:{trigger:'item',formatter:p=>{const d=p.data;if(!d)return esc(GEOINV[p.name]||p.name)+'<br>No reviews';return `<b>${esc(GEOINV[p.name]||p.name)}</b>`+tipRow(ML,M==='price'?usd(d.value):M==='n'?int(d.value):fmt(d.value,2))+tipRow('Wines',int(d.n))}},
      visualMap:{min:Math.min(...vs,0),max:Math.max(...vs,1),calculable:true,orient:'horizontal',left:'center',bottom:0,itemWidth:12,itemHeight:140,inRange:{color:[COL.blush,COL.c2,COL.c1]},text:['High','Low'],textGap:8,textStyle:{color:COL.muted,fontSize:11},formatter:v=>M==='n'?kfmt(Math.round(v)):fmt(v,1)},
      series:[{type:'map',map:'world',roam:true,zoom:mapView.zoom,center:mapView.center,aspectScale:.82,top:10,bottom:46,scaleLimit:{min:1,max:12},selectedMode:false,itemStyle:{areaColor:COL.line,borderColor:COL.bg,borderWidth:.6},emphasis:{label:{show:false},itemStyle:{areaColor:COL.acc}},data:data.map(d=>F.c.length?Object.assign(d,{itemStyle:d.selected?{borderColor:COL.ink,borderWidth:1.5}:{opacity:.35}}):d)}]},
      e=>{const id=e.data?.id;if(id)toggle('c',id)});
    const mc=echarts.getInstanceByDom($('#geo-map'));mc.off('georoam');mc.on('georoam',()=>{const o=mc.getOption().series[0];mapView.zoom=o.zoom;mapView.center=o.center});
    const card=$('#geo-map').closest('.card');if(!card.querySelector('.mapz')){const z=document.createElement('div');z.className='mapz';z.innerHTML='<button type="button" aria-label="Zoom in" data-z="1.5">+</button><button type="button" aria-label="Zoom out" data-z="0.667">−</button><button type="button" aria-label="Reset map" data-z="0" style="font-size:12px">⟲</button>';card.appendChild(z);z.onclick=e=>{const b=e.target.closest('button');if(!b)return;const f=+b.dataset.z;if(f){mapView.zoom=Math.max(1,Math.min(12,(mapView.zoom||1)*f))}else{mapView.zoom=1;mapView.center=null}const c=echarts.getInstanceByDom($('#geo-map'));c&&c.setOption({series:[{zoom:mapView.zoom,center:mapView.center}]})}}
  }
  // sub-level
  let level,dim,col;if(F.c.length!==1){level='country';dim='c';col='country'}else if(F.p.length!==1){level='province';dim='p';col='province'}else{level='region';dim='r';col='region'}
  const idxNo=filterRows(dim);let minN=level==='region'?3:5;
  const gg=group(idxNo,C[col],DICT[col].length);let rows=groupRows(gg,DICT[col],minN);if(rows.length<3){minN=1;rows=groupRows(gg,DICT[col],1)}
  rows=rows.sort((a,b)=>(val(b)||0)-(val(a)||0));
  const where=level==='country'?'all countries':level==='province'?DICT.country[F.c[0]]:DICT.province[F.p[0]];
  $('#geo-st').textContent=`Top ${level==='country'?'countries':level==='province'?'provinces':'regions'} in ${where}`;
  $('#geo-ss').textContent=`Ranked by ${ML.toLowerCase()}${minN>1?`, at least ${minN} wines`:', every wine counted (few wines here)'}. Click to drill.`;
  const top=rows.slice(0,15).reverse();
  if(!top.length)empty('geo-sub','Not enough wines at this level.');else
  chart('geo-sub',{grid:{left:8,right:40,top:8,bottom:8,containLabel:true},tooltip:{formatter:p=>{const x=top[p.dataIndex];return `<b>${esc(x.name)}</b>`+tipRow('Avg points',fmt(x.avg))+tipRow('Avg price',usd(x.avgPrice))+tipRow('Wines',int(x.n))}},yAxis:axis({type:'category',data:top.map(x=>x.name),axisLabel:{color:COL.ink,width:130,overflow:'truncate'}}),xAxis:axis({type:'value',min:M==='avg'?v=>Math.floor(v.min-1):0}),
    series:[{type:'bar',data:top.map(x=>({value:+(val(x)||0).toFixed(2),itemStyle:selStyle(dim,x.id)})),label:{show:true,position:'right',color:COL.muted,formatter:p=>M==='n'?int(p.value):fmt(p.value,M==='value'?2:1)},itemStyle:{borderRadius:[0,4,4,0]}}]},e=>toggle(dim,top[e.dataIndex].id));
  // table
  const tl=level==='country'?'country':level==='province'?'province':'region';
  $('#geo-tt').textContent=`${tl[0].toUpperCase()+tl.slice(1)} ranking`;
  const mx=Math.max(...rows.map(x=>x.n),1);
  $('#geo-tab').innerHTML=rows.length?`<table class="stack"><thead><tr><th>${tl[0].toUpperCase()+tl.slice(1)}</th><th class="n">Wines</th><th></th><th class="n">Avg points</th><th class="n">Score sd</th><th class="n">Avg price</th><th class="n">Price range</th><th class="n">Value</th></tr></thead><tbody>${rows.slice(0,40).map(x=>`<tr data-dim="${dim}" data-id="${x.id}" tabindex="0" class="${F[dim].includes(x.id)?'sel':''}"><td>${esc(x.name)}</td><td class="n">${int(x.n)}</td><td><div class="bar"><i style="width:${(x.n/mx*100).toFixed(1)}%"></i></div></td><td class="n">${fmt(x.avg)}</td><td class="n">${fmt(x.sd,2)}</td><td class="n">${usd(x.avgPrice)}</td><td class="n">${usd(x.min)}–${usd(x.max)}</td><td class="n">${fmt(x.value,2)}</td></tr>`).join('')}</tbody></table>`:'<div class="empty">No wines at this level.</div>';
  bindRows('#geo-tab',tr=>{const d=tr.dataset.dim;F[d]=[+tr.dataset.id];update()});
};
function bindRows(sel,fn){const el=$(sel);if(!el)return;el.onclick=e=>{const tr=e.target.closest('tr[data-id],tr[data-i]');if(tr)fn(tr)};el.onkeydown=e=>{if(e.key==='Enter'){const tr=e.target.closest('tr[data-id],tr[data-i]');if(tr)fn(tr)}}}

RENDER.varieties=pg=>{
  if(pg.dataset.built!=='varieties'){pg.innerHTML=`<div class="ph"><div><h2>Grapes that lead on volume and on score</h2><p>Click any variety to filter every page to it; click a heatmap cell to filter both variety and country.</p></div></div>
  <div class="grid"><div class="card"><h3>Most reviewed varieties</h3><p class="sub">Top 15 by number of wines.</p><div id="va-n" class="ch tall"></div></div>
  <div class="card"><h3>Highest-scoring varieties</h3><p class="sub">Top 15 by average points, at least 30 wines.</p><div id="va-s" class="ch tall"></div></div>
  <div class="card w12"><h3>Variety × country average points</h3><p class="sub">Top 12 varieties and top 10 countries in this view; blank cells have fewer than 5 wines.</p><div id="va-h" class="ch tall"></div></div>
  <div class="card w12"><h3>Price spread by variety</h3><p class="sub">Box plot on a log price scale: box is the middle half of bottles, whiskers reach 1.5× that range.</p><div id="va-b" class="ch tall"></div></div></div>`;pg.dataset.built='varieties'}
  if(!IDX.length){['va-n','va-s','va-h','va-b'].forEach(id=>empty(id));return}
  const all=groupRows(group(IDX,C.variety,DICT.variety.length),DICT.variety);
  const topN=[...all].sort(by('n')).slice(0,15).reverse();
  const topS=all.filter(x=>x.n>=Math.min(30,Math.max(3,IDX.length/400))).sort(by('avg')).slice(0,15).reverse();
  const hb=(id,rows,key,f)=>chart(id,{grid:{left:8,right:44,top:8,bottom:8,containLabel:true},tooltip:{formatter:p=>{const x=rows[p.dataIndex];return `<b>${esc(x.name)}</b>`+tipRow('Wines',int(x.n))+tipRow('Avg points',fmt(x.avg))+tipRow('Median-ish price',usd(x.avgPrice))}},yAxis:axis({type:'category',data:rows.map(x=>x.name),axisLabel:{color:COL.ink,width:140,overflow:'truncate'}}),xAxis:axis({type:'value',min:key==='avg'?v=>Math.floor(v.min-1):0}),series:[{type:'bar',data:rows.map(x=>({value:+x[key].toFixed(2),itemStyle:selStyle('v',x.id)})),label:{show:true,position:'right',color:COL.muted,formatter:p=>f(p.value)},itemStyle:{borderRadius:[0,4,4,0]}}]},e=>toggle('v',rows[e.dataIndex].id));
  hb('va-n',topN,'n',int);hb('va-s',topS,'avg',v=>fmt(v));
  // heatmap
  const tv=[...all].sort(by('n')).slice(0,12);const tc=groupRows(group(IDX,C.country,DICT.country.length),DICT.country).sort(by('n')).slice(0,10);
  const vi=new Map(tv.map((x,j)=>[x.id,j])),ci=new Map(tc.map((x,j)=>[x.id,j]));
  const cn=new Float64Array(120),cs=new Float64Array(120);
  for(const i of IDX){const a=vi.get(C.variety[i]),b=ci.get(C.country[i]);if(a==null||b==null)continue;cn[a*10+b]++;cs[a*10+b]+=C.points[i]}
  const hd=[];for(let a=0;a<tv.length;a++)for(let b=0;b<tc.length;b++){const n=cn[a*10+b];if(n>=5)hd.push([b,a,+(cs[a*10+b]/n).toFixed(2),n])}
  const hv=hd.map(d=>d[2]);
  chart('va-h',{grid:{left:8,right:8,top:8,bottom:50,containLabel:true},tooltip:{formatter:p=>`<b>${esc(tv[p.data[1]].name)} · ${esc(tc[p.data[0]].name)}</b>`+tipRow('Avg points',fmt(p.data[2]))+tipRow('Wines',int(p.data[3]))},xAxis:axis({type:'category',data:tc.map(x=>x.name),axisLabel:{color:COL.ink,interval:0,rotate:30},splitArea:{show:false}}),yAxis:axis({type:'category',data:tv.map(x=>x.name),axisLabel:{color:COL.ink}}),
    visualMap:{min:Math.min(...hv,85),max:Math.max(...hv,90),orient:'horizontal',left:'center',bottom:0,itemHeight:140,itemWidth:12,calculable:true,inRange:{color:[COL.blush,COL.c2,COL.c1]},textStyle:{color:COL.muted}},
    series:[{type:'heatmap',data:hd,label:{show:true,fontSize:11,formatter:p=>fmt(p.data[2])},itemStyle:{borderColor:COL.bg,borderWidth:2},emphasis:{itemStyle:{borderColor:COL.ink}}}]},e=>{F.v=[tv[e.data[1]].id];F.c=[tc[e.data[0]].id];update()});
  // boxplot
  const tb=[...all].filter(x=>x.pc>=5).sort(by('n')).slice(0,15);const bi=new Map(tb.map((x,j)=>[x.id,j]));const arrs=tb.map(()=>[]);
  for(const i of IDX){const j=bi.get(C.variety[i]);if(j!=null&&C.price[i])arrs[j].push(C.price[i])}
  const box=arrs.map(a=>{a.sort((x,y)=>x-y);const q1=quant(a,.25),q3=quant(a,.75),iq=q3-q1;return [Math.max(a[0],q1-1.5*iq),q1,quant(a,.5),q3,Math.min(a[a.length-1],q3+1.5*iq)]});
  if(!tb.length)empty('va-b','Not enough priced wines.');else
  chart('va-b',{grid:{left:8,right:16,top:16,bottom:8,containLabel:true},tooltip:{formatter:p=>`<b>${esc(tb[p.dataIndex].name)}</b>`+['Low whisker','25th percentile','Median','75th percentile','High whisker'].map((l,k)=>tipRow(l,usd(box[p.dataIndex][k]))).join('')},xAxis:axis({type:'category',data:tb.map(x=>x.name),axisLabel:{color:COL.ink,interval:0,rotate:35,width:110,overflow:'truncate'}}),yAxis:axis({type:'log',logBase:2,name:'price $',min:4}),
    series:[{type:'boxplot',data:box,itemStyle:{color:COL.blush,borderColor:COL.c1,borderWidth:1.5}}]},e=>toggle('v',tb[e.dataIndex].id));
};

RENDER.value=pg=>{
  if(pg.dataset.built!=='value'){pg.innerHTML=`<div class="ph"><div><h2>What extra dollars buy</h2><p>Each dot is a wine (a sample of up to 3,000). Click a dot to open the wine. The line is the log-price trend.</p></div></div>
  <div class="grid"><div class="card w12"><h3 id="pv-st">Price vs points</h3><p class="sub" id="pv-ss"></p><div id="pv-sc" class="ch tall"></div></div>
  <div class="card w7"><h3>Best-value finder</h3><p class="sub">Wines at or above a score and at or under a price, ranked by points per dollar. Click a row to open it.</p>
  <div class="row" style="margin-bottom:8px"><label class="small" for="bv-pts">Min points</label><input class="inp" id="bv-pts" type="number" min="80" max="100" style="width:90px"><label class="small" for="bv-price">Max price $</label><input class="inp" id="bv-price" type="number" min="4" max="3300" style="width:100px"></div><div class="scroll" id="bv-tab"></div></div>
  <div class="card w5"><h3>Price bands</h3><p class="sub">Share of each band that scores 90+, and average points. Click a band to filter.</p><div id="pv-band" class="ch"></div></div></div>`;pg.dataset.built='value';
  $('#bv-pts').value=local.bvPts;$('#bv-price').value=local.bvPrice;
  $('#bv-pts').onchange=e=>{local.bvPts=+e.target.value||90;update()};$('#bv-price').onchange=e=>{local.bvPrice=+e.target.value||20;update()}}
  if(!IDX.length){['pv-sc','pv-band'].forEach(id=>empty(id));$('#bv-tab').innerHTML='<div class="empty">No wines match.</div>';return}
  const priced=[];for(const i of IDX)if(C.price[i])priced.push(i);
  const step=Math.max(1,priced.length/3000);const samp=[];for(let k=0;k<priced.length;k+=step)samp.push(priced[Math.floor(k)]);
  const r=regress(IDX);
  $('#pv-ss').textContent=r?`${int(r.n)} priced wines · trend: points ≈ ${fmt(r.a,1)} + ${fmt(r.b,2)} × log₂(price) · correlation ${fmt(r.r,2)}`:'Not enough priced wines for a trend.';
  const pmin=Math.max(4,Math.min(...samp.map(i=>C.price[i]))),pmax=Math.max(...samp.map(i=>C.price[i]));
  const tiers=[[],[],[],[]];for(const i of samp)tiers[tierOf(C.points[i])].push([C.price[i],C.points[i]+((i*7919)%100)/250-.2,i]);
  chart('pv-sc',{legend:{data:TIERS.map(t=>t[2]+' pts')},tooltip:{trigger:'item',formatter:p=>{if(p.seriesType==='line')return 'Trend';const i=p.data[2];return `<b>${esc(wineName(i))}</b><br>${esc(placeOf(i))}`+tipRow('Points',C.points[i])+tipRow('Price',usd(C.price[i]))}},
    grid:{left:8,right:16,top:34,bottom:8,containLabel:true},graphic:r?[{type:'group',left:70,top:44,children:[{type:'rect',shape:{width:230,height:44,r:8},style:{fill:COL.bg,stroke:COL.line2,opacity:.92}},{type:'text',left:10,top:7,style:{text:'Trend  points ≈ '+fmt(r.a,1)+' + '+fmt(r.b,2)+' × log₂(price)\nr = '+fmt(r.r,2)+' · each doubling ≈ +'+fmt(r.b,1)+' pts',fill:COL.ink,font:'12px Inter, sans-serif',lineHeight:16}}]}]:[],xAxis:axis({type:'log',logBase:2,name:'price $ (log)',nameLocation:'middle',nameGap:24,min:pmin,max:pmax,axisLabel:{color:COL.muted,fontSize:11.5,formatter:v=>'$'+v}}),yAxis:axis({type:'value',min:79.5,max:100.5,name:'points'}),
    series:[...tiers.map((d,j)=>({name:TIERS[j][2]+' pts',type:'scatter',data:d,symbolSize:6,itemStyle:{color:COL.series[[1,4,0,2][j]],opacity:.6},large:d.length>2000})),
      ...(r?[{type:'line',showSymbol:false,data:[[pmin,r.a+r.b*Math.log2(pmin)],[pmax,r.a+r.b*Math.log2(pmax)]],lineStyle:{color:COL.ink,width:2,type:'dashed'},silent:true,z:5}]:[])]},e=>{if(e.seriesType==='scatter')openDrawer(e.data[2])});
  // best value
  let bv=[];const mp=local.bvPts,mx=local.bvPrice;for(const i of priced)if(C.points[i]>=mp&&C.price[i]<=mx)bv.push(i);let bvNote='';if(!bv.length&&priced.length){bv=priced.filter(i=>C.points[i]>=mp);bvNote=bv.length?`None scores ${mp}+ for ${usd(mx)} or less. Showing the best value at any price.`:`None scores ${mp}+. Showing the best value of every priced wine.`;if(!bv.length)bv=priced.slice()}
  bv.sort((a,b)=>C.points[b]/C.price[b]-C.points[a]/C.price[a]||C.points[b]-C.points[a]);
  $('#bv-tab').innerHTML=bv.length?`<p class="small muted">${bvNote||`${int(bv.length)} wines qualify.`} Top 25:</p><table class="stack"><thead><tr><th>Wine</th><th>Where</th><th class="n">Points</th><th class="n">Price</th><th class="n">Pts per $</th></tr></thead><tbody>${bv.slice(0,25).map(i=>`<tr data-i="${i}" tabindex="0"><td>${esc(wineName(i))}</td><td class="small">${esc(placeOf(i))}</td><td class="n">${C.points[i]}</td><td class="n">${usd(C.price[i])}</td><td class="n">${fmt(C.points[i]/C.price[i],2)}</td></tr>`).join('')}</tbody></table>`:`<div class="empty">No wine in this view scores ${mp}+ for ${usd(mx)} or less. Lower the score or raise the price.</div>`;
  bindRows('#bv-tab',tr=>openDrawer(+tr.dataset.i));
  const pb=Array.from({length:5},()=>[0,0,0]);for(const i of priced){const b=pb[bandOf(C.price[i])];b[0]++;b[1]+=C.points[i];if(C.points[i]>=90)b[2]++}
  chart('pv-band',{legend:{data:['Share 90+','Average points']},tooltip:{trigger:'axis',formatter:p=>{const b=pb[p[0].dataIndex];return `<b>${BANDS[p[0].dataIndex][2]}</b>`+tipRow('Wines',int(b[0]))+tipRow('Share 90+',pct(b[0]?b[2]/b[0]:NaN))+tipRow('Avg points',fmt(b[0]?b[1]/b[0]:NaN))}},xAxis:axis({type:'category',data:BANDS.map(b=>b[2]),axisLabel:{interval:0,color:COL.muted,fontSize:11}}),yAxis:[axis({type:'value',axisLabel:{formatter:v=>v+'%',color:COL.muted},max:100}),axis({type:'value',min:80,max:100,splitLine:{show:false}})],
    series:[{name:'Share 90+',type:'bar',data:pb.map(b=>b[0]?+(b[2]/b[0]*100).toFixed(1):0),itemStyle:{color:COL.c1,borderRadius:[4,4,0,0]}},{name:'Average points',type:'line',yAxisIndex:1,data:pb.map(b=>b[0]?+(b[1]/b[0]).toFixed(2):null),itemStyle:{color:COL.c3},lineStyle:{width:3}}]},e=>setRange('q',BAND_Q[e.dataIndex]));
};

RENDER.wineries=pg=>{
  if(pg.dataset.built!=='wineries'){pg.innerHTML=`<div class="ph"><div><h2>Wineries that score high and stay consistent</h2><p>Click a winery to see its profile. Score sd is the standard deviation of its scores: lower means more consistent.</p></div>
  <div class="row"><label class="small" for="wi-min">Min reviews</label><input class="inp" id="wi-min" type="number" min="1" max="200" style="width:80px"><div class="seg" id="wi-sort">${[['avg','Avg points'],['n','Reviews'],['sd','Consistency'],['value','Value']].map(([k,l])=>`<button type="button" data-k="${k}">${l}</button>`).join('')}</div></div></div>
  <div class="grid"><div class="card w7"><h3>Leaderboard</h3><p class="sub" id="wi-sub"></p><div class="tw" id="wi-tab"></div></div><div class="card w5" id="wi-prof"></div></div>`;pg.dataset.built='wineries';
  $('#wi-min').value=local.minN;$('#wi-min').onchange=e=>{local.minN=Math.max(1,+e.target.value||1);update()};
  $('#wi-sort').onclick=e=>{const b=e.target.closest('button');if(b){local.wSort=b.dataset.k;update()}}}
  for(const b of $('#wi-sort').children)b.setAttribute('aria-pressed',b.dataset.k===local.wSort);
  const gw=group(IDX,C.winery,DICT.winery.length);let effMin=local.minN,rows=groupRows(gw,DICT.winery,effMin);while(rows.length<5&&effMin>1){effMin=effMin>5?5:effMin-1;rows=groupRows(gw,DICT.winery,effMin)}
  const k=local.wSort;rows.sort(k==='sd'?(a,b)=>a.sd-b.sd||b.avg-a.avg:(a,b)=>((b[k]||0)-(a[k]||0)));
  $('#wi-sub').textContent=`${int(rows.length)} wineries with at least ${effMin} review${effMin>1?'s':''} in this view${effMin<local.minN?` (lowered from ${local.minN} so the list isn't empty)`:''}. Showing the top 50.`;
  if(F.w.length===1)local.selWinery=F.w[0];
  if(local.selWinery==null||!rows.some(x=>x.id===local.selWinery))local.selWinery=F.w.length===1?F.w[0]:rows[0]?.id??null;
  $('#wi-tab').innerHTML=rows.length?`<table class="stack"><thead><tr><th>#</th><th>Winery</th><th class="n">Reviews</th><th class="n">Avg pts</th><th class="n">Score sd</th><th class="n">Price range</th><th class="n">Value</th></tr></thead><tbody>${rows.slice(0,50).map((x,j)=>`<tr data-id="${x.id}" tabindex="0" class="${x.id===local.selWinery?'sel':''}"><td><span class="rank ${j<3?'r'+(j+1):''}">${j+1}</span></td><td>${esc(x.name)}</td><td class="n">${int(x.n)}</td><td class="n">${fmt(x.avg)}</td><td class="n">${fmt(x.sd,2)}</td><td class="n">${usd(x.min)}–${usd(x.max)}</td><td class="n">${fmt(x.value,2)}</td></tr>`).join('')}</tbody></table>`:`<div class="empty">No winery has ${local.minN}+ reviews here. Lower the minimum.</div>`;
  bindRows('#wi-tab',tr=>{local.selWinery=+tr.dataset.id;update()});
  const w=local.selWinery;const P=$('#wi-prof');
  if(w==null){P.innerHTML='<div class="empty">Pick a winery.</div>';return}
  const wi=[];const idxW=filterRows('w');for(const i of idxW)if(C.winery[i]===w)wi.push(i);
  const s=summary(wi);const cty=wi.length?placeOf(wi[0]).split(', ').pop():'';
  P.innerHTML=`<h3 style="font-family:Fraunces,serif;font-size:22px">${esc(DICT.winery[w])}</h3><p class="sub">${esc(cty)} · ${int(s.n)} wines</p>
   <div class="score"><div>${fmt(s.avg)}<small>avg points</small></div><div>${fmt(s.sd,2)}<small>score sd</small></div><div>${usd(s.med)}<small>median price</small></div></div>
   <div class="row"><button class="btn pri" type="button" data-f="w:${w}">Filter all pages to this winery</button></div>
   <h3 style="margin-top:14px">Portfolio by variety</h3><div id="wi-port" class="ch short"></div>
   <h3>Price vs points</h3><div id="wi-pp" class="ch short"></div>
   <h3>Wines</h3><div class="scroll"><table class="stack" id="wi-list"><thead><tr><th>Wine</th><th class="n">Pts</th><th class="n">Price</th></tr></thead><tbody>${wi.sort((a,b)=>C.points[b]-C.points[a]).slice(0,30).map(i=>`<tr data-i="${i}" tabindex="0"><td>${esc(wineName(i))}</td><td class="n">${C.points[i]}</td><td class="n">${usd(C.price[i]||NaN)}</td></tr>`).join('')}</tbody></table></div>`;
  bindRows('#wi-list',tr=>openDrawer(+tr.dataset.i));
  const gv=groupRows(group(wi,C.variety,DICT.variety.length),DICT.variety).sort(by('n')).slice(0,8).reverse();
  chart('wi-port',{grid:{left:8,right:40,top:4,bottom:4,containLabel:true},tooltip:{formatter:p=>{const x=gv[p.dataIndex];return `<b>${esc(x.name)}</b>`+tipRow('Wines',x.n)+tipRow('Avg points',fmt(x.avg))}},yAxis:axis({type:'category',data:gv.map(x=>x.name),axisLabel:{color:COL.ink,width:110,overflow:'truncate'}}),xAxis:axis({type:'value'}),series:[{type:'bar',data:gv.map(x=>x.n),itemStyle:{color:COL.c1,borderRadius:[0,4,4,0]},label:{show:true,position:'right',color:COL.muted}}]},e=>toggle('v',gv[e.dataIndex].id));
  const pts=wi.filter(i=>C.price[i]).map(i=>[C.price[i],C.points[i],i]);
  if(!pts.length)empty('wi-pp','No priced wines.');else
  chart('wi-pp',{grid:{left:8,right:16,top:10,bottom:8,containLabel:true},tooltip:{formatter:p=>`<b>${esc(wineName(p.data[2]))}</b>`+tipRow('Points',p.data[1])+tipRow('Price',usd(p.data[0]))},xAxis:axis({type:'log',logBase:2,name:'$'}),yAxis:axis({type:'value',min:v=>v.min-1,max:v=>v.max+1}),series:[{type:'scatter',data:pts,symbolSize:9,itemStyle:{color:COL.c1,opacity:.7}}]},e=>openDrawer(e.data[2]));
};

RENDER.tasters=pg=>{
  if(pg.dataset.built!=='tasters'){pg.innerHTML=`<div class="ph"><div><h2>Who reviews, and how generously</h2><p>Bias is a taster's average minus the average of every review in this view. Click a bar to filter to that taster.</p></div></div>
  <div class="grid"><div class="card"><h3>Reviews per taster</h3><p class="sub">Wines without a named taster are left out.</p><div id="ta-n" class="ch tall"></div></div>
  <div class="card"><h3>Scoring bias</h3><p class="sub" id="ta-bs"></p><div id="ta-b" class="ch tall"></div></div>
  <div class="card w12"><div class="row" style="justify-content:space-between"><div><h3>Taster favourites</h3><p class="sub">Most reviewed regions and varieties, with that taster's average score.</p></div><select class="inp" id="ta-sel" aria-label="Taster"></select></div><div class="grid"><div class="card" style="border:0;padding:0"><div id="ta-reg" class="ch"></div></div><div class="card" style="border:0;padding:0"><div id="ta-var" class="ch"></div></div></div></div>
  <div class="card w12"><h3>Compare tasters</h3><p class="sub">Tick two or three tasters to compare their score distributions.</p><div class="colpick" id="ta-pick"></div><div id="ta-cmp" class="ch"></div><div class="scroll" id="ta-ct"></div></div></div>`;pg.dataset.built='tasters';
  $('#ta-sel').onchange=e=>{local.selTaster=+e.target.value;update()};
  $('#ta-pick').onchange=e=>{const id=+e.target.value;if(e.target.checked){local.cmpT.push(id);if(local.cmpT.length>3)local.cmpT.shift()}else local.cmpT=local.cmpT.filter(x=>x!==id);update()}}
  const idxT=filterRows('t');const allS=summary(idxT);
  const rows=groupRows(group(idxT,C.taster,DICT.taster.length),DICT.taster);
  if(!rows.length){['ta-n','ta-b','ta-reg','ta-var','ta-cmp'].forEach(id=>empty(id,'No named tasters in this view. Reviews from the 150k file have no taster.'));return}
  const rn=[...rows].sort(by('n')).reverse();
  chart('ta-n',{grid:{left:8,right:50,top:8,bottom:8,containLabel:true},tooltip:{formatter:p=>{const x=rn[p.dataIndex];return `<b>${esc(x.name)}</b>`+tipRow('Reviews',int(x.n))+tipRow('Twitter',TW[x.name]||'—')}},yAxis:axis({type:'category',data:rn.map(x=>x.name),axisLabel:{color:COL.ink}}),xAxis:axis({type:'value'}),series:[{type:'bar',data:rn.map(x=>({value:x.n,itemStyle:selStyle('t',x.id)})),label:{show:true,position:'right',color:COL.muted,formatter:p=>int(p.value)},itemStyle:{borderRadius:[0,4,4,0]}}]},e=>toggle('t',rn[e.dataIndex].id));
  const rb=rows.filter(x=>x.n>=10).map(x=>Object.assign({},x,{bias:x.avg-allS.avg})).sort((a,b)=>a.bias-b.bias);
  $('#ta-bs').textContent=`Against an overall average of ${fmt(allS.avg,2)} points; tasters with 10+ reviews.`;
  chart('ta-b',{grid:{left:8,right:40,top:8,bottom:8,containLabel:true},tooltip:{formatter:p=>{const x=rb[p.dataIndex];return `<b>${esc(x.name)}</b>`+tipRow('Average',fmt(x.avg,2))+tipRow('Bias',(x.bias>0?'+':'')+fmt(x.bias,2))+tipRow('Reviews',int(x.n))}},yAxis:axis({type:'category',data:rb.map(x=>x.name),axisLabel:{color:COL.ink}}),xAxis:axis({type:'value'}),series:[{type:'bar',data:rb.map(x=>({value:+x.bias.toFixed(2),itemStyle:{color:x.bias>=0?COL.c4:COL.c1}})),label:{show:true,position:'right',color:COL.muted,formatter:p=>(p.value>0?'+':'')+p.value}}]},e=>toggle('t',rb[e.dataIndex].id));
  // favourites
  if(F.t.length===1)local.selTaster=F.t[0];
  if(local.selTaster==null||!rows.some(x=>x.id===local.selTaster))local.selTaster=rn[rn.length-1].id;
  $('#ta-sel').innerHTML=[...rn].reverse().map(x=>`<option value="${x.id}" ${x.id===local.selTaster?'selected':''}>${esc(x.name)}</option>`).join('');
  const ti=[];for(const i of idxT)if(C.taster[i]===local.selTaster)ti.push(i);
  const fav=(id,col,lab,dim)=>{const g=groupRows(group(ti,C[col],DICT[col].length),DICT[col]).sort(by('n')).slice(0,10).reverse();if(!g.length)return empty(id,'No data.');
    chart(id,{title:{text:lab,textStyle:{fontSize:14,color:COL.ink,fontWeight:600}},grid:{left:8,right:60,top:30,bottom:8,containLabel:true},tooltip:{formatter:p=>{const x=g[p.dataIndex];return `<b>${esc(x.name)}</b>`+tipRow('Reviews',int(x.n))+tipRow('Avg points',fmt(x.avg))}},yAxis:axis({type:'category',data:g.map(x=>x.name),axisLabel:{color:COL.ink,width:120,overflow:'truncate'}}),xAxis:axis({type:'value'}),series:[{type:'bar',data:g.map(x=>x.n),itemStyle:{color:COL.c5,borderRadius:[0,4,4,0]},label:{show:true,position:'right',color:COL.muted,formatter:p=>`${int(p.value)} · ${fmt(g[p.dataIndex].avg)}`}}]},e=>toggle(dim,g[e.dataIndex].id))};
  fav('ta-reg','province','Top provinces','p');fav('ta-var','variety','Top varieties','v');
  // compare
  local.cmpT=local.cmpT.filter(id=>rows.some(x=>x.id===id));if(!local.cmpT.length)local.cmpT=rn.slice(-2).map(x=>x.id);
  $('#ta-pick').innerHTML=[...rn].reverse().map(x=>`<label><input type="checkbox" value="${x.id}" ${local.cmpT.includes(x.id)?'checked':''}>${esc(x.name)}</label>`).join('');
  const xs=[];for(let p=80;p<=100;p++)xs.push(p);
  const ser=local.cmpT.map((id,j)=>{const h=new Float64Array(101);let n=0;for(const i of idxT)if(C.taster[i]===id){h[C.points[i]]++;n++}return {name:DICT.taster[id],type:'line',smooth:true,symbolSize:5,data:xs.map(p=>+(h[p]/n*100).toFixed(2)),lineStyle:{width:3}}});
  chart('ta-cmp',{legend:{data:ser.map(s=>s.name)},tooltip:{trigger:'axis',valueFormatter:v=>v+'%'},grid:{left:8,right:16,top:34,bottom:8,containLabel:true},xAxis:axis({type:'category',data:xs.map(String),name:'points'}),yAxis:axis({type:'value',axisLabel:{formatter:v=>v+'%',color:COL.muted}}),series:ser});
  $('#ta-ct').innerHTML=`<table class="stack"><thead><tr><th>Taster</th><th class="n">Reviews</th><th class="n">Avg pts</th><th class="n">Share 90+</th><th class="n">Median price</th><th>Top variety</th><th>Top country</th></tr></thead><tbody>${local.cmpT.map(id=>{const a=[];for(const i of idxT)if(C.taster[i]===id)a.push(i);const s=summary(a);const tv=groupRows(group(a,C.variety,DICT.variety.length),DICT.variety).sort(by('n'))[0];const tc=groupRows(group(a,C.country,DICT.country.length),DICT.country).sort(by('n'))[0];return `<tr data-id="${id}"><td>${esc(DICT.taster[id])}</td><td class="n">${int(s.n)}</td><td class="n">${fmt(s.avg,2)}</td><td class="n">${pct(s.p90)}</td><td class="n">${usd(s.med)}</td><td>${esc(tv?.name)}</td><td>${esc(tc?.name)}</td></tr>`}).join('')}</tbody></table>`;
  bindRows('#ta-ct',tr=>toggle('t',+tr.dataset.id));
};

RENDER.reviews=pg=>{
  if(pg.dataset.built!=='reviews'){pg.innerHTML=`<div class="ph"><div><h2>How tasters describe great and ordinary wine</h2><p>Words come from the 255 most common descriptive terms. Click a word to filter every page to wines whose review uses it.</p></div></div>
  <div class="grid"><div class="card w12"><div class="row" style="justify-content:space-between"><div><h3>Word cloud by points tier</h3><p class="sub" id="rv-cs"></p></div><div class="row"><div class="seg" id="rv-tier">${TIERS.map((t,j)=>`<button type="button" data-t="${j}">${t[2]}</button>`).join('')}</div><div class="seg" id="rv-mode"><button type="button" data-m="lift">Distinctive</button><button type="button" data-m="freq">Most used</button></div></div></div><div id="rv-cloud" class="ch tall"></div></div>
  <div class="card w12"><h3>Top descriptors by points tier</h3><p class="sub">Words most over-used in each tier compared with all wines in view (lift), with the share of reviews using them.</p><div class="scroll" id="rv-tt"></div></div>
  <div class="card w12"><h3>Keyword search</h3><p class="sub">Searches the full review text of wines in view. The first search downloads all review text (about 47 MB) once.</p>
   <form id="kw-f" class="row"><label class="small" for="kw-q" hidden>Keyword</label><input class="inp" id="kw-q" type="search" placeholder="e.g. graphite, petrol, barnyard" style="flex:1 1 220px"><button class="btn pri" type="submit">Search</button><button class="btn" type="button" id="kw-apply">Use as filter</button></form><div class="prog" id="kw-prog" hidden><i></i></div><div id="kw-res" style="margin-top:10px"></div></div>
  <div class="card w12"><h3>Flavour terms by variety</h3><p class="sub">Share of each variety's reviews that mention a flavour word. Top 10 varieties in view.</p><div id="rv-fl" class="ch tall"></div></div></div>`;pg.dataset.built='reviews';
  $('#rv-tier').onclick=e=>{const b=e.target.closest('button');if(b){local.tier=+b.dataset.t;update()}};
  $('#rv-mode').onclick=e=>{const b=e.target.closest('button');if(b){local.cloudMode=b.dataset.m;update()}};
  $('#kw-f').onsubmit=e=>{e.preventDefault();runSearch($('#kw-q').value.trim())};
  $('#kw-apply').onclick=()=>{const r=local.kwRes;if(r&&r.mask){F.kw={text:r.q,mask:r.mask};update()}else{const q=$('#kw-q').value.trim();if(q)runSearch(q,true)}};
  if(local.kwRes)$('#kw-q').value=local.kwRes.q}
  for(const b of $('#rv-tier').children)b.setAttribute('aria-pressed',+b.dataset.t===local.tier);
  for(const b of $('#rv-mode').children)b.setAttribute('aria-pressed',b.dataset.m===local.cloudMode);
  if(!TERMS){['rv-cloud','rv-fl'].forEach(id=>empty(id,'Loading review terms…'));return}
  if(!IDX.length){['rv-cloud','rv-fl'].forEach(id=>empty(id));$('#rv-tt').innerHTML='';renderKw();return}
  const V=TERMS.vocab.length,ids=TERMS.ids,off=TOFF;
  const tc=TIERS.map(()=>new Float64Array(V)),tn=[0,0,0,0],all=new Float64Array(V);
  for(const i of IDX){const t=tierOf(C.points[i]);tn[t]++;for(let j=off[i];j<off[i+1];j++){tc[t][ids[j]]++;all[ids[j]]++}}
  const n=IDX.length;
  const top=t=>{const out=[];if(!tn[t])return out;for(let w=0;w<V;w++){const c=tc[t][w];if(c<3)continue;const share=c/tn[t],lift=share/(all[w]/n);out.push({w,c,share,lift})}return out};
  let tier=local.tier;if(!tn[tier])tier=tn.indexOf(Math.max(...tn));const tierNote=tier!==local.tier?`No wines score ${TIERS[local.tier][2]} here, so this shows the ${TIERS[tier][2]} tier. `:'';
  let T=top(tier);if(!T.length&&tn[tier]){const o=[];for(let w=0;w<V;w++){const c=tc[tier][w];if(c)o.push({w,c,share:c/tn[tier],lift:(c/tn[tier])/(all[w]/n)})}T=o}const key=local.cloudMode==='lift'?'lift':'c';
  const words=T.filter(x=>local.cloudMode!=='lift'||x.c>=Math.min(3,Math.max(1,tn[tier]*.004))).sort((a,b)=>b[key]-a[key]).slice(0,60);
  $('#rv-cs').textContent=`${tierNote}${int(tn[tier])} wines scoring ${TIERS[tier][2]}. ${local.cloudMode==='lift'?'Bigger words are used unusually often in this tier.':'Bigger words are used most often.'}`;
  if(!words.length)empty('rv-cloud','No wines in this tier under the current filters.');else{
    const mx=Math.max(...words.map(x=>x[key])),mn=Math.min(...words.map(x=>x[key]));
    const cols=[COL.c1,COL.c3,COL.c5,COL.c4,COL.c6];
    chart('rv-cloud',{tooltip:{formatter:p=>`<b>${esc(p.name)}</b>`+tipRow('Share of reviews',pct(p.data.share))+tipRow('Lift vs all',fmt(p.data.lift,2)+'×')},series:[{type:'wordCloud',shape:'circle',left:'center',top:'center',width:'96%',height:'96%',sizeRange:[13,56],rotationRange:[0,0],gridSize:6,drawOutOfBound:false,layoutAnimation:true,textStyle:{fontFamily:'Fraunces, Georgia, serif',fontWeight:600,color:()=>cols[Math.floor(Math.random()*cols.length)]},emphasis:{textStyle:{color:COL.acc}},
      data:words.map(x=>({name:TERMS.vocab[x.w],value:mx===mn?1:(x[key]-mn)/(mx-mn)*100+5,share:x.share,lift:x.lift,w:x.w}))}]},e=>{F.k=e.data.w;update()});
  }
  const cols4=TIERS.map((t,j)=>top(j).filter(x=>x.c>=Math.max(3,tn[j]*.005)).sort((a,b)=>b.lift-a.lift).slice(0,10));
  $('#rv-tt').innerHTML=`<table><thead><tr>${TIERS.map((t,j)=>`<th>${t[2]} pts <span class="muted">(${int(tn[j])})</span></th>`).join('')}</tr></thead><tbody>${Array.from({length:10},(_,r)=>`<tr>${cols4.map(c=>c[r]?`<td data-w="${c[r].w}">${esc(TERMS.vocab[c[r].w])} <span class="muted small">${fmt(c[r].lift,1)}× · ${pct(c[r].share)}</span></td>`:'<td></td>').join('')}</tr>`).join('')}</tbody></table>`;
  $('#rv-tt').onclick=e=>{const td=e.target.closest('td[data-w]');if(td){F.k=+td.dataset.w;update()}};
  // flavour heatmap
  const tv=groupRows(group(IDX,C.variety,DICT.variety.length),DICT.variety).sort(by('n')).slice(0,10);const vi=new Map(tv.map((x,j)=>[x.id,j]));
  const fl=[];for(let w=0;w<V;w++)if(TERMS.flavor[w])fl.push(w);
  const cnt=tv.map(()=>new Float64Array(V));for(const i of IDX){const j=vi.get(C.variety[i]);if(j==null)continue;for(let k=off[i];k<off[i+1];k++)cnt[j][ids[k]]++}
  const tot=new Float64Array(V);for(const c of cnt)for(const w of fl)tot[w]+=c[w];
  const fw=fl.sort((a,b)=>tot[b]-tot[a]).slice(0,16);
  const hd=[];tv.forEach((x,a)=>fw.forEach((w,b)=>hd.push([b,a,+(cnt[a][w]/x.n*100).toFixed(1)])));
  if(!tv.length)empty('rv-fl');else
  chart('rv-fl',{grid:{left:8,right:8,top:8,bottom:50,containLabel:true},tooltip:{formatter:p=>`<b>${esc(tv[p.data[1]].name)}</b> · ${esc(TERMS.vocab[fw[p.data[0]]])}`+tipRow('Share of reviews',p.data[2]+'%')},xAxis:axis({type:'category',data:fw.map(w=>TERMS.vocab[w]),axisLabel:{color:COL.ink,interval:0,rotate:35}}),yAxis:axis({type:'category',data:tv.map(x=>x.name),axisLabel:{color:COL.ink,width:130,overflow:'truncate'}}),
    visualMap:{min:0,max:Math.max(10,...hd.map(d=>d[2])),orient:'horizontal',left:'center',bottom:0,itemHeight:140,itemWidth:12,calculable:true,inRange:{color:[COL.bg,COL.c2,COL.c1]},textStyle:{color:COL.muted},formatter:v=>Math.round(v)+'%'},
    series:[{type:'heatmap',data:hd,label:{show:true,fontSize:10,formatter:p=>Math.round(p.data[2])},itemStyle:{borderColor:COL.bg,borderWidth:2}}]},e=>{F.v=[tv[e.data[1]].id];F.k=fw[e.data[0]];update()});
  renderKw();
};
let descLoading=null;
function loadAllDesc(onp){if(descLoading)return descLoading;const n=Math.ceil(N/CH);let done=0;
  descLoading=Promise.all(Array.from({length:n},(_,j)=>loadDesc(j).then(()=>onp&&onp(++done/n))));return descLoading}
function loadDesc(j){if(DESC[j])return Promise.resolve(DESC[j]);const p=getJSON(`data/desc${String(j).padStart(2,'0')}.json`).then(d=>(DESC[j]=d));DESC[j]=null;return p.then(d=>{DESC[j]=d;return d})}
async function runSearch(q,apply){
  if(!q)return;const prog=$('#kw-prog');prog.hidden=false;prog.firstChild.style.width='0';
  local.kwRes={q,loading:true};renderKw();
  await loadAllDesc(f=>{prog.firstChild.style.width=(f*100).toFixed(0)+'%'});prog.hidden=true;
  const terms=q.toLowerCase().split(/\s+/).filter(Boolean);
  const mask=new Uint8Array(N);
  for(let i=0;i<N;i++){const d=DESC[Math.floor(i/CH)].desc[i%CH].toLowerCase();if(terms.every(t=>d.includes(t)))mask[i]=1}
  local.kwRes={q,mask};if(apply){F.kw={text:q,mask};}update();
}
function renderKw(){
  const el=$('#kw-res');if(!el)return;const r=local.kwRes;
  if(!r){el.innerHTML='<p class="muted small">Try a word like “petrol”, “graphite” or “barnyard”.</p>';return}
  if(r.loading){el.innerHTML=`<p class="muted small">Downloading review text…</p>`;return}
  const idx=F.kw?filterRows():(()=>{const sv=F.kw;F.kw=null;const x=filterRows();F.kw=sv;return x})();
  const hit=[],miss=[];for(const i of idx)(r.mask[i]?hit:miss).push(i);
  const sh=summary(hit),sm=summary(miss);
  const terms=r.q.toLowerCase().split(/\s+/).filter(Boolean);
  const hl=s=>{let h=esc(s);for(const t of terms){const re=new RegExp('('+esc(t).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')','gi');h=h.replace(re,'<mark>$1</mark>')}return h};
  el.innerHTML=`<div class="kpis" style="margin-bottom:10px"><div class="kpi"><div class="l">Matching wines</div><div class="v">${int(sh.n)}</div><div class="d">${pct(idx.length?sh.n/idx.length:NaN)} of view</div></div><div class="kpi"><div class="l">Their average points</div><div class="v">${fmt(sh.avg)}</div><div class="d">vs ${fmt(sm.avg)} for the rest</div></div><div class="kpi"><div class="l">Their median price</div><div class="v">${usd(sh.med)}</div><div class="d">vs ${usd(sm.med)} for the rest</div></div></div>
  ${hit.length?`<table class="stack" id="kw-tab"><thead><tr><th>Wine</th><th class="n">Pts</th><th>Review</th></tr></thead><tbody>${hit.sort((a,b)=>C.points[b]-C.points[a]).slice(0,30).map(i=>`<tr data-i="${i}" tabindex="0"><td>${esc(wineName(i))}</td><td class="n">${C.points[i]}</td><td class="small">${hl(DESC[Math.floor(i/CH)].desc[i%CH])}</td></tr>`).join('')}</tbody></table>`:'<div class="empty">No review in view uses that wording.</div>'}`;
  bindRows('#kw-tab',tr=>openDrawer(+tr.dataset.i));
}

const XCOLS={wine:['Wine',i=>wineName(i)],country:['Country',i=>DICT.country[C.country[i]]],province:['Province',i=>DICT.province[C.province[i]]],region:['Region',i=>DICT.region[C.region[i]]],region2:['Sub-region',i=>DICT.region2[C.region2[i]]],winery:['Winery',i=>DICT.winery[C.winery[i]]],designation:['Designation',i=>DICT.designation[C.designation[i]]],variety:['Variety',i=>DICT.variety[C.variety[i]]],vintage:['Vintage',i=>C.vintage[i]?C.vintage[i]+1899:''],points:['Points',i=>C.points[i]],price:['Price',i=>C.price[i]||''],value:['Pts per $',i=>C.price[i]?+(C.points[i]/C.price[i]).toFixed(2):''],band:['Price band',i=>C.price[i]?BANDS[bandOf(C.price[i])][2]:''],tier:['Points tier',i=>TIERS[tierOf(C.points[i])][2]],taster:['Taster',i=>DICT.taster[C.taster[i]]],flag:['Price note',i=>['','Missing price','Price from 150k file'][C.pflag[i]]],source:['Source',i=>C.src[i]?'150k file':'130k file']};
const NUMC=new Set(['vintage','points','price','value']);
RENDER.explorer=pg=>{
  if(pg.dataset.built!=='explorer'){pg.innerHTML=`<div class="ph"><div><h2>Every wine in view</h2><p>Search, sort by any column, pick columns, and export the current filtered view. Click a row to open the wine.</p></div><div class="row"><button class="btn pri" type="button" id="ex-dl"><svg class="ico"><use href="#i-dl"/></svg>Download CSV</button><button class="btn" type="button" id="ex-copy"><svg class="ico"><use href="#i-copy"/></svg>Copy CSV</button></div></div>
  <div class="card w12"><div class="row"><input class="inp" id="ex-q" type="search" placeholder="Search winery, wine name, variety or place" style="flex:1 1 260px" aria-label="Search the table"><div class="seg" id="ex-den"><button type="button" data-d="0">Comfortable</button><button type="button" data-d="1">Compact</button></div><span class="small muted" id="ex-msg"></span></div><details style="margin:10px 0"><summary class="small" style="cursor:pointer;font-weight:600">Choose columns</summary><div class="colpick" id="ex-cols"></div></details><div class="tw" id="ex-tab"></div><div class="pager" id="ex-pg"></div></div>`;
  $('#ex-den').onclick=e=>{const b=e.target.closest('button');if(b){local.exDense=b.dataset.d==='1';update()}};pg.dataset.built='explorer';
  $('#ex-q').value=local.exQ;let t;$('#ex-q').oninput=e=>{clearTimeout(t);t=setTimeout(()=>{local.exQ=e.target.value;local.exPage=0;update()},250)};
  $('#ex-cols').innerHTML=Object.entries(XCOLS).map(([k,[l]])=>`<label><input type="checkbox" value="${k}" ${local.exCols.includes(k)?'checked':''}>${l}</label>`).join('');
  $('#ex-cols').onchange=e=>{const k=e.target.value;if(e.target.checked)local.exCols=Object.keys(XCOLS).filter(c=>c===k||local.exCols.includes(c));else local.exCols=local.exCols.filter(c=>c!==k);update()};
  $('#ex-dl').onclick=()=>exportCSV(true);$('#ex-copy').onclick=()=>exportCSV(false);
  downloadsReady.then(d=>{if(!d&&$('#ex-dl'))$('#ex-dl').hidden=true})}
  const rows=exRows();
  const [sk,sd]=local.exSort;const g=XCOLS[sk][1];
  const keyed=Array.from(rows,i=>[g(i),i]);
  keyed.sort(NUMC.has(sk)?(a,b)=>((a[0]===''?-1e9:a[0])-(b[0]===''?-1e9:b[0]))*sd:(a,b)=>String(a[0]).localeCompare(String(b[0]))*sd);
  for(const b of $('#ex-den').children)b.setAttribute('aria-pressed',(b.dataset.d==='1')===!!local.exDense);
  const per=local.exPer||50,pages=Math.max(1,Math.ceil(keyed.length/per));local.exPage=Math.min(local.exPage,pages-1);
  const slice=keyed.slice(local.exPage*per,local.exPage*per+per);
  $('#ex-msg').textContent=`${int(keyed.length)} rows`;
  const cols=local.exCols;
  $('#ex-tab').innerHTML=slice.length?`<table class="stack ${local.exDense?'dense':''}"><thead><tr>${cols.map(c=>`<th class="${NUMC.has(c)?'n':''}" aria-sort="${c===sk?(sd>0?'ascending':'descending'):'none'}"><button type="button" data-sort="${c}">${XCOLS[c][0]}<span class="arr ${c===sk?'on':''}">${c===sk?(sd>0?'▲':'▼'):'↕'}</span></button></th>`).join('')}</tr></thead><tbody>${slice.map(([,i])=>`<tr data-i="${i}" tabindex="0">${cols.map(c=>{const v=XCOLS[c][1](i);return `<td class="${NUMC.has(c)?'n':''}">${c==='price'&&v?usd(v):esc(v)}</td>`}).join('')}</tr>`).join('')}</tbody></table>`:'<div class="empty">No rows match. Clear the search or a filter.</div>';
  $('#ex-tab').querySelectorAll('[data-sort]').forEach(b=>b.onclick=e=>{e.stopPropagation();const c=b.dataset.sort;local.exSort=[c,local.exSort[0]===c?-local.exSort[1]:(NUMC.has(c)?-1:1)];update()});
  bindRows('#ex-tab',tr=>openDrawer(+tr.dataset.i));
  $('#ex-pg').innerHTML=`<div class="row small muted"><label for="ex-per">Rows per page</label><select class="sel" id="ex-per" style="width:auto">${[25,50,100].map(n=>`<option ${n===per?'selected':''}>${n}</option>`).join('')}</select><span>${int(local.exPage*per+1)}–${int(Math.min(keyed.length,local.exPage*per+per))} of ${int(keyed.length)}</span></div><div class="row"><button class="btn" type="button" id="pg-prev" ${local.exPage?'':'disabled'}>‹ Previous</button><span class="small">Page ${local.exPage+1} of ${int(pages)}</span><button class="btn" type="button" id="pg-next" ${local.exPage<pages-1?'':'disabled'}>Next ›</button></div>`;
  $('#ex-per').onchange=e=>{local.exPer=+e.target.value;local.exPage=0;update()};
  $('#pg-prev').onclick=()=>{local.exPage--;update()};$('#pg-next').onclick=()=>{local.exPage++;update()};
};
function exRows(){
  const q=local.exQ.trim().toLowerCase();if(!q)return IDX;
  const m={};for(const d of ['winery','designation','variety','region','province','country']){const a=DICT[d];const mk=new Uint8Array(a.length);let any=0;for(let i=1;i<a.length;i++)if(a[i].toLowerCase().includes(q)){mk[i]=1;any=1}m[d]=any?mk:null}
  const yr=/^\d{4}$/.test(q)?+q-1899:-1;
  const out=[];for(const i of IDX){if(C.vintage[i]===yr||(m.winery&&m.winery[C.winery[i]])||(m.designation&&m.designation[C.designation[i]])||(m.variety&&m.variety[C.variety[i]])||(m.region&&m.region[C.region[i]])||(m.province&&m.province[C.province[i]])||(m.country&&m.country[C.country[i]]))out.push(i)}
  return out;
}
let downloadsCap=null;
const downloadsReady=(async()=>{try{downloadsCap=window.claude?.use?await window.claude.use('downloads'):null}catch(e){downloadsCap=null}return downloadsCap})();
async function exportCSV(dl){
  const rows=exRows();const cols=local.exCols;const q=v=>{const s=String(v??'');return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
  const lines=[cols.map(c=>q(XCOLS[c][0])).join(',')];for(const i of rows)lines.push(cols.map(c=>q(XCOLS[c][1](i))).join(','));
  const text=lines.join('\n');const msg=$('#ex-msg');
  try{if(dl&&downloadsCap){await downloadsCap.save({filename:'wine-reviews-filtered.csv',data:text});msg.textContent=`Saved ${int(rows.length)} rows.`}
    else{await navigator.clipboard.writeText(text);msg.textContent=`Copied ${int(rows.length)} rows to the clipboard.`}}
  catch(e){msg.textContent='Export was cancelled or blocked.'}
}

/* ---------------- drawer ---------------- */
async function openDrawer(i,fromRender){
  if(OPEN!==i){OPEN=i;writeHash();renderContext()}
  const d=$('#drawer');const j=Math.floor(i/CH);
  const v=C.vintage[i]?C.vintage[i]+1899:null,pr=C.price[i];
  const peers=[];for(const k of BASE)if(k!==i&&C.variety[k]===C.variety[i]&&C.country[k]===C.country[i]&&C.points[k]>=C.points[i]&&C.price[k]&&(!pr||C.price[k]<pr))peers.push(k);
  peers.sort((a,b)=>C.points[b]/C.price[b]-C.points[a]/C.price[a]);
  const pts=C.points[i],val=pr?pts/pr:NaN;
  // value percentile within same variety
  let better=0,tot=0;if(pr){for(const k of BASE)if(C.variety[k]===C.variety[i]&&C.price[k]){tot++;if(C.points[k]/C.price[k]<val)better++}}
  const vp=tot>20?better/tot:NaN;const tcol=['var(--c3)','var(--c2)','var(--c1)','var(--c4)'][tierOf(pts)];
  const tn=DICT.taster[C.taster[i]];
  const body=desc=>`<header><button type="button" class="x" id="dr-x" aria-label="Close"><svg class="ico"><use href="#i-x"/></svg></button><div class="loc"><svg class="ico" style="width:14px;height:14px"><use href="#i-pin"/></svg>${esc(placeOf(i))}</div><h2>${esc(desc?.title||wineName(i))}</h2></header>
  <div class="body">
   <div class="dhero"><div class="badge-score" style="background:conic-gradient(${tcol} ${((pts-80)/20*100).toFixed(0)}%,var(--line) 0)"><div>${pts}<small>POINTS</small></div></div>
    <div class="chipset"><span class="dchip"><b>${pr?usd(pr):'No price'}</b>${pr?' · '+BANDS[bandOf(pr)][2]:''}</span><span class="dchip ${isFinite(vp)&&vp>=.75?'good':''}"><b>${pr?fmt(val,2):'—'}</b> pts per $${isFinite(vp)?` · better value than ${pct(vp)} of ${esc(DICT.variety[C.variety[i]])}`:''}</span><span class="dchip">Tier ${TIERS[tierOf(pts)][2]}</span>${v?`<span class="dchip">Vintage ${v}</span>`:''}${C.pflag[i]===2?'<span class="dchip">Price from 150k file</span>':''}</div></div>
   <blockquote>${desc?esc(desc.desc):'<span class="skel" style="display:block;height:60px"></span>'}${tn?`<cite>${esc(tn)}${TW[tn]?' · '+esc(TW[tn]):''}</cite>`:''}</blockquote>
   <div class="panel"><dl class="dl"><dt>Winery</dt><dd>${esc(DICT.winery[C.winery[i]])}</dd><dt>Designation</dt><dd>${esc(DICT.designation[C.designation[i]]||'—')}</dd><dt>Variety</dt><dd>${esc(DICT.variety[C.variety[i]]||'—')}</dd><dt>Region</dt><dd>${esc([DICT.region[C.region[i]],DICT.region2[C.region2[i]]].filter(Boolean).join(' · ')||'—')}</dd><dt>Province</dt><dd>${esc(DICT.province[C.province[i]]||'—')}</dd><dt>Country</dt><dd>${esc(DICT.country[C.country[i]]||'—')}</dd><dt>Source</dt><dd>${C.src[i]?'150k file only':'130k file'}</dd></dl></div>
   <div class="row">${C.winery[i]?`<button class="btn" type="button" data-f="w:${C.winery[i]}">More from this winery</button>`:''}${C.region[i]?`<button class="btn" type="button" data-f="r:${C.region[i]}">This region</button>`:''}${C.variety[i]?`<button class="btn" type="button" data-f="v:${C.variety[i]}">This variety</button>`:''}</div>
   <div><h3>As good or better, for less</h3><p class="small muted" style="margin:2px 0 10px">Same variety and country, at least ${pts} points${pr?`, under ${usd(pr)}`:''}.</p>
   ${peers.length?`<div class="minis">${peers.slice(0,6).map(k=>`<button type="button" class="mini" data-open="${k}"><span class="t">${esc(wineName(k))}</span><span class="m"><span><b>${C.points[k]}</b> pts</span><span><b>${usd(C.price[k])}</b></span></span><span class="m"><span>${esc(DICT.province[C.province[k]])}</span><span class="up">${fmt(C.points[k]/C.price[k],1)}/$</span></span></button>`).join('')}</div>`:'<p class="muted small">None found: this is already one of the best buys of its kind.</p>'}</div></div>`;
  const chunk=DESC[j];const rec=chunk?{desc:chunk.desc[i%CH],title:chunk.title[i%CH]}:null;
  d.innerHTML=body(rec);d.classList.add('on');d.setAttribute('aria-hidden','false');$('#scrim').classList.add('on');
  $('#dr-x').onclick=()=>closeDrawer();
  if(!fromRender)$('#dr-x').focus();
  if(!chunk){try{const c=await loadDesc(j);if(OPEN===i){const sc=d.scrollTop;d.innerHTML=body({desc:c.desc[i%CH],title:c.title[i%CH]});d.scrollTop=sc;$('#dr-x').onclick=()=>closeDrawer()}}catch(e){}}
}
function closeDrawer(silent){const d=$('#drawer');if(!d.classList.contains('on')&&OPEN==null)return;d.classList.remove('on');d.setAttribute('aria-hidden','true');if(!$('#cmp').classList.contains('on'))$('#scrim').classList.remove('on');if(OPEN!=null){OPEN=null;if(!silent){writeHash();renderContext()}}}
$('#scrim').onclick=()=>{closeDrawer();closeCmp();closeAux()};
function closeAux(){$('#fpanel').classList.remove('mopen');const f=document.querySelector('.card.full');if(f){f.classList.remove('full');setTimeout(()=>{for(const c of charts)if(!c.isDisposed())c.resize()},30)}const dv=$('#dataview');dv.classList.remove('on');if(!$('#drawer').classList.contains('on')&&!$('#cmp').classList.contains('on'))$('#scrim').classList.remove('on')}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!MS_OPEN){closeDrawer();closeCmp();closeAux()}});

/* ---------------- compare ---------------- */
function openCmp(){$('#cmp').classList.add('on');$('#scrim').classList.add('on');renderCmp()}
function closeCmp(){const m=$('#cmp');if(!m.classList.contains('on'))return;m.classList.remove('on');if(!$('#drawer').classList.contains('on'))$('#scrim').classList.remove('on');for(const id of ['cmp-ch','cmp-ch2']){const c=echarts.getInstanceByDom($('#'+id)||document.createElement('div'));if(c){c.dispose();charts.delete(c)}}}
function renderCmp(){
  const dim=local.cmpDim,col=DIMS[dim];
  if(!local.cmpVals.length){const g=groupRows(group(filterRows(dim),C[col],DICT[col].length),DICT[col]).sort(by('n'));local.cmpVals=g.slice(0,2).map(x=>x.id)}
  const m=$('#cmp');
  m.innerHTML=`<div class="row" style="justify-content:space-between"><div><div class="eyebrow">Compare</div><h2 id="cmp-h">Side-by-side scorecard</h2></div><button class="btn" type="button" id="cmp-x"><svg class="ico"><use href="#i-x"/></svg>Close</button></div>
  <p class="muted">Pick two or three ${({c:'countries',v:'varieties',w:'wineries'})[dim]}. Other active filters still apply.</p>
  <div class="row"><div class="seg" id="cmp-d">${[['c','Countries'],['v','Varieties'],['w','Wineries']].map(([k,l])=>`<button type="button" data-d="${k}" aria-pressed="${k===dim}">${l}</button>`).join('')}</div>
  ${[0,1,2].map(j=>`<input class="inp" id="cmp-${j}" list="cmpdl" placeholder="${j<2?'Pick one':'Optional third'}" value="${esc(DICT[col][local.cmpVals[j]]||'')}" aria-label="Item ${j+1}" style="flex:1 1 180px">`).join('')}<datalist id="cmpdl"></datalist></div>
  <div id="cmp-cards" style="margin-top:16px"></div><div class="grid" style="margin-top:16px"><div class="card"><h3>Points distribution</h3><p class="sub">Share of each item's wines at every score.</p><div id="cmp-ch" class="ch"></div></div><div class="card"><h3>Share of wines by price band</h3><p class="sub">Where each item's priced wines sit.</p><div id="cmp-ch2" class="ch"></div></div></div>`;
  $('#cmp-x').onclick=closeCmp;
  $('#cmp-d').onclick=e=>{const b=e.target.closest('button');if(b){local.cmpDim=b.dataset.d;local.cmpVals=[];renderCmp()}};
  const base=filterRows(dim);
  const present=new Uint8Array(DICT[col].length);for(const i of base)present[C[col][i]]=1;
  const dl=$('#cmpdl');const fill=q=>{let h='',n=0;q=(q||'').toLowerCase();for(let i=1;i<DICT[col].length&&n<300;i++)if(present[i]&&DICT[col][i].toLowerCase().includes(q)){h+=`<option value="${esc(DICT[col][i])}">`;n++}dl.innerHTML=h};fill('');
  const lk=LK[dim];
  [0,1,2].forEach(j=>{const el=$('#cmp-'+j);el.oninput=()=>fill(el.value);el.onchange=()=>{const id=lk.get(el.value.toLowerCase());if(id){local.cmpVals[j]=id}else if(!el.value){local.cmpVals.splice(j,1)}local.cmpVals=local.cmpVals.filter(Boolean);renderCmp()}});
  const sets=local.cmpVals.slice(0,3).map(id=>{const a=[];for(const i of base)if(C[col][i]===id)a.push(i);return {id,name:DICT[col][id],a,s:summary(a)}});
  const M=[['Wines',x=>x.s.n,int,1],['Average points',x=>x.s.avg,v=>fmt(v,2),1],['Share scoring 90+',x=>x.s.p90,pct,1],['Median price',x=>x.s.med,usd,-1],['Points per dollar',x=>x.s.value,v=>fmt(v,2),1],['Score consistency (sd)',x=>x.s.sd,v=>fmt(v,2),-1]];
  const top=(x,c,d)=>groupRows(group(x.a,C[c],DICT[d].length),DICT[d]).sort(by('n'))[0]?.name||'—';
  $('#cmp-cards').innerHTML=sets.length?`<div class="tw" style="max-height:none"><table class="sc"><thead><tr><th>Metric</th>${sets.map((x,j)=>`<th style="color:${COL.series[j]};font-size:13px">● ${esc(x.name)}</th>`).join('')}</tr></thead><tbody>${M.map(([l,f,fm,dir])=>{const vals=sets.map(f);const ok=vals.filter(v=>isFinite(v));const best=ok.length>1?(dir>0?Math.max(...ok):Math.min(...ok)):null;return `<tr><td>${l}</td>${vals.map(v=>`<td class="${best!=null&&v===best?'best':''}">${fm(v)}</td>`).join('')}</tr>`}).join('')}${dim!=='v'?`<tr><td>Top variety</td>${sets.map(x=>`<td>${esc(top(x,'variety','variety'))}</td>`).join('')}</tr>`:''}${dim!=='c'?`<tr><td>Top province</td>${sets.map(x=>`<td>${esc(top(x,'province','province'))}</td>`).join('')}</tr>`:''}<tr><td></td>${sets.map(x=>`<td><button class="btn" type="button" data-f="${dim}:${x.id}">Filter to this</button></td>`).join('')}</tr></tbody></table></div><p class="small muted">Green marks the best value in each row.</p>`:`<div class="empty">${EMPTY_SVG}<div>Pick something to compare.</div></div>`;
  const xs=[];for(let p=80;p<=100;p++)xs.push(p);
  chart('cmp-ch',{legend:{data:sets.map(x=>x.name)},tooltip:{trigger:'axis',valueFormatter:v=>v+'%'},grid:{left:8,right:16,top:34,bottom:8,containLabel:true},xAxis:axis({type:'category',data:xs.map(String)}),yAxis:axis({type:'value',axisLabel:{formatter:v=>v+'%',color:COL.muted}}),series:sets.map(x=>{const h=new Float64Array(101);for(const i of x.a)h[C.points[i]]++;return {name:x.name,type:'line',smooth:true,lineStyle:{width:3},data:xs.map(p=>x.a.length?+(h[p]/x.a.length*100).toFixed(2):0)}})});
  chart('cmp-ch2',{legend:{data:sets.map(x=>x.name)},tooltip:{trigger:'axis',valueFormatter:v=>v+'%'},grid:{left:8,right:16,top:34,bottom:8,containLabel:true},xAxis:axis({type:'category',data:BANDS.map(b=>b[2]),axisLabel:{interval:0,color:COL.muted,fontSize:11}}),yAxis:axis({type:'value',axisLabel:{formatter:v=>v+'%',color:COL.muted}}),series:sets.map(x=>{const h=[0,0,0,0,0];let n=0;for(const i of x.a)if(C.price[i]){h[bandOf(C.price[i])]++;n++}return {name:x.name,type:'bar',data:h.map(v=>n?+(v/n*100).toFixed(1):0),itemStyle:{borderRadius:[3,3,0,0]}}})});
}
$('#cmpbtn').onclick=openCmp;

/* ---------------- card menus ---------------- */
function decorateCards(){for(const card of document.querySelectorAll('#page .card, #cmp .card')){if(card.querySelector(':scope>.kebab')||!card.querySelector('.ch'))continue;const b=document.createElement('button');b.type='button';b.className='kebab';b.setAttribute('aria-label','Chart options');b.setAttribute('aria-haspopup','menu');b.setAttribute('aria-expanded','false');b.innerHTML='<svg class="ico"><use href="#i-dots"/></svg>';card.appendChild(b)}}
function closeMenus(){for(const m of document.querySelectorAll('.menu'))m.remove();for(const b of document.querySelectorAll('.kebab[aria-expanded=true]'))b.setAttribute('aria-expanded','false')}
document.addEventListener('click',async e=>{
  const k=e.target.closest('.kebab');const mi=e.target.closest('.menu button');
  if(mi){const card=mi.closest('.card');const act=mi.dataset.act;closeMenus();return cardAction(card,act)}
  if(k){const open=k.getAttribute('aria-expanded')==='true';closeMenus();if(open)return;k.setAttribute('aria-expanded','true');const card=k.closest('.card');const m=document.createElement('div');m.className='menu';m.setAttribute('role','menu');const full=card.classList.contains('full');
    m.innerHTML=`<button type="button" role="menuitem" data-act="full"><svg class="ico"><use href="#i-expand"/></svg>${full?'Exit full screen':'Expand to full screen'}</button><button type="button" role="menuitem" data-act="png"><svg class="ico"><use href="#i-image"/></svg>Download PNG</button><button type="button" role="menuitem" data-act="data"><svg class="ico"><use href="#i-table"/></svg>View data as table</button>`;card.appendChild(m);m.querySelector('button').focus();return}
  if(!e.target.closest('.menu'))closeMenus();
});
function cardChart(card){for(const el of card.querySelectorAll('.ch')){const c=echarts.getInstanceByDom(el);if(c)return c}return null}
async function cardAction(card,act){
  const c=cardChart(card);const title=(card.querySelector('h3')?.textContent||'chart').trim();
  if(act==='full'){const on=!card.classList.contains('full');closeAux();if(on){card.classList.add('full');$('#scrim').classList.add('on')}setTimeout(()=>{for(const x of charts)if(!x.isDisposed())x.resize()},40);return}
  if(!c){toast('This chart has no data to export');return}
  if(act==='png'){const url=c.getDataURL({type:'png',pixelRatio:2,backgroundColor:COL.bg});const b=atob(url.split(',')[1]);const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);
    if(!downloadsCap){toast('Downloads are not available in this view');return}
    try{await downloadsCap.save({filename:title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')+'.png',data:u});toast('Chart saved')}catch(err){toast(err&&err.code==='declined'?'Download cancelled':'Could not save the image')}return}
  if(act==='data'){const t=chartTable(c);const dv=$('#dataview');
    dv.innerHTML=`<div class="row" style="justify-content:space-between;margin-bottom:12px"><div><div class="eyebrow">Chart data</div><h2>${esc(title)}</h2></div><div class="row"><button class="btn" type="button" id="dv-copy"><svg class="ico"><use href="#i-copy"/></svg>Copy CSV</button><button class="btn" type="button" id="dv-x"><svg class="ico"><use href="#i-x"/></svg>Close</button></div></div><div class="tw" style="max-height:70vh"><table><thead><tr>${t.head.map((h,j)=>`<th class="${j?'n':''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(r=>`<tr>${r.map((v,j)=>`<td class="${j?'n':''}">${esc(typeof v==='number'?fmt(v,2):v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    dv.classList.add('on');$('#scrim').classList.add('on');$('#dv-x').onclick=closeAux;$('#dv-x').focus();
    $('#dv-copy').onclick=async()=>{const q=v=>{const s=String(v??'');return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};try{await navigator.clipboard.writeText([t.head,...t.rows].map(r=>r.map(q).join(',')).join('\n'));toast('Copied '+t.rows.length+' rows')}catch(e){toast('Copy was blocked')}}}
}
function chartTable(c){
  const o=c.getOption();const ser=(o.series||[]).filter(s=>s.type!=='line'||!s.silent);const v=d=>d==null?'':typeof d==='object'&&!Array.isArray(d)?d.value:d;
  const cat=(o.xAxis||[]).find(a=>a.type==='category'&&a.data)||(o.yAxis||[]).find(a=>a.type==='category'&&a.data);
  const s0=ser[0]||{};
  if(s0.type==='heatmap'&&o.xAxis&&o.yAxis){const xs=o.xAxis[0].data,ys=o.yAxis[0].data;const m={};for(const d of s0.data){const a=v(d);m[a[1]+'|'+a[0]]=a[2]}return {head:['',...xs],rows:ys.map((y,j)=>[y,...xs.map((x,i)=>m[j+'|'+i]??'')])}}
  if(s0.type==='boxplot'){return {head:['Item','Low','Q1','Median','Q3','High'],rows:cat.data.map((n,i)=>[n,...s0.data[i].map(x=>+(+x).toFixed(2))])}}
  if(cat&&!['scatter','map','wordCloud'].includes(s0.type)){return {head:['',...ser.map((s,j)=>s.name||('Series '+(j+1)))],rows:cat.data.map((n,i)=>[n,...ser.map(s=>v(s.data[i]))])}}
  if(s0.type==='scatter'){const rows=[];for(const s of ser)if(s.type==='scatter')for(const d of s.data){const i=d[2];rows.push([wineName(i),C.points[i],C.price[i]])}return {head:['Wine','Points','Price'],rows}}
  return {head:['Name','Value'],rows:(s0.data||[]).map(d=>[d.name,v(d)])};
}

/* ---------------- theme ---------------- */
function setThemeLabel(){const dark=document.documentElement.dataset.theme?document.documentElement.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;const b=$('#themebtn');b.innerHTML=`<svg class="ico"><use href="#i-${dark?'sun':'moon'}"/></svg>`;b.setAttribute('aria-label',dark?'Switch to light mode':'Switch to dark mode');b.title=dark?'Light mode':'Dark mode';return dark}
const SHARE_BASE=/claude/.test(location.hostname)?'https://claude.ai/artifact/AJbsFGsSjjCmYDba8jy1cE':location.href.split('#')[0];
let toastT;function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('on'),2600)}
$('#themebtn').onclick=()=>{const dark=setThemeLabel();document.documentElement.dataset.theme=dark?'light':'dark';try{localStorage.setItem('wine-theme',document.documentElement.dataset.theme)}catch(e){}retheme()};
function retheme(){setThemeLabel();readColors();disposeAll();const pg=$('#page');pg.dataset.built='';update(true);if($('#cmp').classList.contains('on'))renderCmp()}
new MutationObserver(()=>retheme()).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',retheme);

/* ---------------- boot ---------------- */
async function boot(){
  let t=null;try{t=localStorage.getItem('wine-theme')}catch(e){}document.documentElement.dataset.theme=t||'light';
  setThemeLabel();readColors();
  const total=6.1e6;
  const core=await getJSON('data/core.json',b=>{$('#ldbar').style.width=Math.min(100,b/total*100).toFixed(0)+'%';$('#ldmsg').textContent=`Loading reviews… ${(b/1e6).toFixed(1)} MB`});
  N=core.n;DICT=core.dicts;STATS=core.stats;TW=core.twitter;
  const T={country:Uint8Array,province:Uint16Array,region:Uint16Array,region2:Uint8Array,winery:Uint16Array,designation:Uint32Array,variety:Uint16Array,taster:Uint8Array,points:Uint8Array,price:Uint16Array,vintage:Uint8Array,pflag:Uint8Array,src:Uint8Array};
  for(const k in T)C[k]=b64(core.cols[k],T[k]);
  for(const k of 'cprvwt')LK[k]=lookup(k);
  if(typeof echarts==='undefined'){$('#ldmsg').textContent='The charting library could not load. Check your connection and reload.';return}
  msInit();
  $('#f-src').onchange=e=>{F.src=+e.target.value;update()};
  syncRanges=[rangeUI('q',PMIN,PMAX,pToS,sToP,(a,b)=>`${usd(a)} – ${usd(b)}`),rangeUI('s',80,100,x=>x,x=>x,(a,b)=>`${a} – ${b}`),rangeUI('y',1990,2017,x=>x,x=>x,(a,b)=>`${a} – ${b}`)];
  const fp=$('#fpanel');try{if(localStorage.getItem('wine-filters')==='closed'){fp.classList.add('closed');$('#fcoll').textContent='Expand';$('#fcoll').setAttribute('aria-expanded','false')}}catch(e){}
  $('#fcoll').onclick=()=>{const c=fp.classList.toggle('closed');$('#fcoll').textContent=c?'Expand':'Collapse';$('#fcoll').setAttribute('aria-expanded',String(!c));try{localStorage.setItem('wine-filters',c?'closed':'open')}catch(e){}};
  $('#freset').onclick=()=>{MS_OPEN=null;clearAll()};
  $('#mfilt').onclick=()=>{fp.classList.add('mopen');$('#scrim').classList.add('on')};
  $('#fdone').onclick=()=>{fp.classList.remove('mopen');if(!$('#drawer').classList.contains('on'))$('#scrim').classList.remove('on')};
  $('#gsf').onsubmit=e=>{e.preventDefault();local.exQ=$('#gsearch').value.trim();local.exPage=0;OPEN=null;const pg=$('#page');if(PAGE==='explorer'){const q=$('#ex-q');if(q)q.value=local.exQ}go('explorer')};
  $('#sharebtn').onclick=async()=>{const url=SHARE_BASE+'#'+encodeHash();try{await navigator.clipboard.writeText(url);toast('Link to this view copied')}catch(e){toast('Copy blocked: '+url)}};
  decodeHash(location.hash);
  window.addEventListener('hashchange',()=>{if(location.hash.slice(1)===lastHash)return;decodeHash(location.hash);update(true)});
  $('#boot').remove();
  READY=true;update(true);
  // background loads
  getJSON('data/world.json').then(g=>{echarts.registerMap('world',g);WORLD=true;if(PAGE==='geography')update()}).catch(()=>{});
  getJSON('data/terms.json').then(t=>{t.cnt=b64(t.cnt,Uint8Array);t.ids=b64(t.ids,Uint8Array);TOFF=new Uint32Array(N+1);for(let i=0;i<N;i++)TOFF[i+1]=TOFF[i]+t.cnt[i];TERMS=t;if(F.k!=null||PAGE==='reviews')update()}).catch(()=>{});
}
boot().catch(e=>{console.error(e);const m=$('#ldmsg');if(m)m.textContent='Could not load the data: '+e.message});
}
