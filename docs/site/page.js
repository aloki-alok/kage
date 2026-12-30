const P=window.KAGE_PAGES, $=s=>document.querySelector(s);
const here=Number(document.body.dataset.page), base=document.body.dataset.base;
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
const num=i=>String(i).padStart(2,'0');
const href=i=>i?base+P[i].id+'/':base||'./';
function dark(){const t=document.documentElement.dataset.theme;return t?t==='dark':matchMedia('(prefers-color-scheme: dark)').matches}
function initMermaid(){const d=dark();mermaid.initialize({startOnLoad:false,theme:'base',securityLevel:'strict',fontFamily:'JetBrains Mono, monospace',
 flowchart:{useMaxWidth:false,nodeSpacing:36,rankSpacing:44,curve:'basis'},
 themeVariables:{fontSize:'13px',background:'transparent',primaryColor:d?'#1f1d1a':'#f7f5f0',primaryTextColor:d?'#efe9df':'#16140f',primaryBorderColor:d?'#4a453e':'#b9b2a6',lineColor:d?'#8a847a':'#8a847a',
 clusterBkg:'transparent',edgeLabelBackground:d?'#1b1916':'#e9e5dd',actorBkg:d?'#1f1d1a':'#f7f5f0',actorBorder:d?'#4a453e':'#b9b2a6',actorTextColor:d?'#efe9df':'#16140f',signalColor:'#8a847a',signalTextColor:d?'#efe9df':'#16140f',labelBoxBkgColor:d?'#1f1d1a':'#f7f5f0',noteBkgColor:d?'#1f1d1a':'#f7f5f0'},
 themeCSS:'.door>rect,.door>polygon{stroke:'+(d?'#efe9df':'#16140f')+'!important;stroke-width:1.5px!important} .you>rect{stroke:#ff4f00!important;stroke-width:1.5px!important} .key>rect{stroke-dasharray:4 3!important;opacity:.8} .node rect{rx:0;ry:0}'})}
let n=0;
async function draw(){if(!window.mermaid)return;initMermaid();for(const t of document.querySelectorAll('template.m')){const {svg}=await mermaid.render('m'+(n++),t.content.textContent);const f=document.createElement('figure');f.innerHTML='<div class="d">'+svg+'</div><figcaption><span>FIG. '+num(here)+'</span><span>CLICK TO ENLARGE</span></figcaption>';f.querySelector('.d').onclick=()=>{$('#zoom').innerHTML=svg;$('#zoom').classList.add('open')};t.drawn?.remove();t.drawn=f;t.before(f)}}
function toHeading(){const el=location.hash&&document.getElementById(location.hash.slice(1));el&&el.scrollIntoView()}
function onScroll(){const m=$('#main'),r=m.getBoundingClientRect(),t=Math.min(1,Math.max(0,(-r.top+64)/Math.max(1,r.height-innerHeight+64)));$('#pbar').style.setProperty('--p',(t*100)+'%');$('#ptxt').textContent=String(Math.round(t*100)).padStart(2,'0')+'%'
 let on=null;document.querySelectorAll('.prose h2').forEach(h=>{if(h.getBoundingClientRect().top<140)on=h.id});document.querySelectorAll('#tree a[data-h]').forEach(a=>a.classList.toggle('on',a.dataset.h===on))}
addEventListener('scroll',onScroll,{passive:true});
$('#theme').onclick=()=>{const r=document.documentElement;r.dataset.theme=dark()?'light':'dark';try{localStorage.setItem('kage-docs-theme',r.dataset.theme)}catch(e){}draw()};
let sel=0;
function search(q){q=q.trim().toLowerCase();const all=P.map((p,i)=>({...p,i}));const r=q?all.filter(x=>(x.title+' '+x.text).toLowerCase().includes(q)).slice(0,8):all.slice(0,8);sel=0;
 $('#res').innerHTML=r.length?r.map((x,k)=>{const at=x.text.toLowerCase().indexOf(q);const sn=q&&at>=0?esc(x.text.slice(Math.max(0,at-50),at))+'<mark>'+esc(x.text.slice(at,at+q.length))+'</mark>'+esc(x.text.slice(at+q.length,at+q.length+70)):esc(x.text.slice(0,110));return '<a href="'+href(x.i)+'" class="'+(k?'':'sel')+'"><div class="rt"><span class="mono" style="color:var(--mid);font-size:12px;margin-right:10px">'+num(x.i)+'</span>'+esc(x.title)+'</div><div class="rs">'+sn+'</div></a>'}).join(''):'<div class="empty">No page mentions that.</div>'}
function openS(){$('#scrim').classList.add('open');$('#q').value='';search('');$('#q').focus()}
function closeS(){$('#scrim').classList.remove('open')}
$('#sbtn').onclick=openS;$('#scrim').onclick=e=>{if(e.target.id==='scrim')closeS()};$('#res').onclick=closeS;
$('#q').oninput=e=>search(e.target.value);
$('#q').onkeydown=e=>{const a=[...document.querySelectorAll('#res a')];if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();a[sel]?.classList.remove('sel');sel=(sel+(e.key==='ArrowDown'?1:a.length-1))%a.length;a[sel]?.classList.add('sel');a[sel]?.scrollIntoView({block:'nearest'})}if(e.key==='Enter'&&a[sel]){location.href=a[sel].getAttribute('href');closeS()}if(e.key==='Escape')closeS()};
$('#zoom').onclick=()=>$('#zoom').classList.remove('open');
addEventListener('keydown',e=>{if(e.target.tagName==='INPUT')return;if(e.metaKey||e.ctrlKey)return;const k=e.key.toLowerCase();
 if(k==='/'){e.preventDefault();openS()}else if(k==='j')location.href=href(Math.max(0,here-1));else if(k==='k')location.href=href(Math.min(P.length-1,here+1));
 else if(k==='h')location.href=base+'../';else if(k==='d')location.href=href(0);else if(k==='g')location.href='https://github.com/aloki-alok/kage';else if(k==='t')$('#theme').click();else if(k==='escape'){$('#zoom').classList.remove('open');closeS()}});
onScroll();draw().then(()=>{toHeading();onScroll()});
