"use strict";
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
const menu=$(".menu-toggle"),nav=$("#main-nav");
const closeMenu=()=>{nav.classList.remove("open");menu.setAttribute("aria-expanded","false")};
menu.addEventListener("click",()=>{const open=nav.classList.toggle("open");menu.setAttribute("aria-expanded",String(open))});
nav.querySelectorAll("a,button").forEach(x=>x.addEventListener("click",closeMenu));
const dialog=$("#inquiry-dialog"),form=$("#inquiry-form");let opener;
$$("[data-inquiry]").forEach(button=>button.addEventListener("click",()=>{opener=button;form.elements.type.value=button.dataset.inquiry;dialog.showModal();form.elements.name.focus()}));
$(".close-dialog").addEventListener("click",()=>dialog.close());
dialog.addEventListener("click",e=>{if(e.target===dialog)dialog.close()});dialog.addEventListener("close",()=>opener?.focus());
form.addEventListener("submit",e=>{e.preventDefault();const d=new FormData(form);const contact=window.LERONE_CONTACT||{phone:"17215220546",email:"kareem@leronegroup.com"};const msg=["Hello Lerone Enterprises, I would like to discuss a potential project.","Inquiry type: "+d.get("type"),"Name: "+d.get("name"),"Contact: "+d.get("contact"),"Location: "+(d.get("location")||"Not specified"),"Project: "+d.get("description")].join("\n");if(e.submitter?.dataset.channel==="email"){location.href="mailto:"+contact.email+"?subject="+encodeURIComponent("Lerone inquiry: "+d.get("type"))+"&body="+encodeURIComponent(msg)}else{window.open("https://wa.me/"+contact.phone+"?text="+encodeURIComponent(msg),"_blank","noopener,noreferrer")}});
const projectsTrack=$("#projects-track"),projectsPrev=$("#projects-prev"),projectsNext=$("#projects-next"),projectsBar=$("#projects-carousel-bar"),projectsDots=$("#projects-dots"),projectsCount=$("#projects-count");
let projRaf=0;
function visibleProjects(){return projectsTrack?Array.from(projectsTrack.querySelectorAll(".project")).filter(el=>!el.hidden):[]}
function updateProjectsCarousel(){
 if(!projectsTrack)return;
 const cards=visibleProjects();
 const maxScroll=Math.max(0,projectsTrack.scrollWidth-projectsTrack.clientWidth);
 const canScroll=maxScroll>6;
 if(projectsPrev){projectsPrev.hidden=!canScroll;projectsPrev.disabled=projectsTrack.scrollLeft<=4}
 if(projectsNext){projectsNext.hidden=!canScroll;projectsNext.disabled=projectsTrack.scrollLeft>=maxScroll-4}
 if(projectsCount)projectsCount.textContent=cards.length===1?"1 project":cards.length+" projects";
 if(projectsBar)projectsBar.hidden=!canScroll;
 if(projectsDots&&canScroll){
  const stepWidth=cards[0]?cards[0].getBoundingClientRect().width+22:Math.max(260,projectsTrack.clientWidth);
  const stops=Math.max(2,Math.round(maxScroll/stepWidth)+1);
  if(projectsDots.childElementCount!==stops){
   projectsDots.innerHTML="";
   for(let i=0;i<stops;i++){
    const btn=document.createElement("button");
    btn.type="button";
    btn.setAttribute("aria-label","Show projects starting at position "+(i+1));
    btn.addEventListener("click",()=>{const target=i===stops-1?maxScroll:i*stepWidth;projectsTrack.scrollTo({left:target,behavior:"smooth"})});
    projectsDots.appendChild(btn);
   }
  }
  const activeIdx=Math.min(stops-1,Math.max(0,Math.round((projectsTrack.scrollLeft/maxScroll)*(stops-1))));
  Array.from(projectsDots.children).forEach((d,i)=>d.setAttribute("aria-current",String(i===activeIdx)));
 }
}
function queueProjectsUpdate(){if(!projRaf){projRaf=requestAnimationFrame(()=>{projRaf=0;updateProjectsCarousel()})}}
function scrollProjectsBy(dir){
 if(!projectsTrack)return;
 const cards=visibleProjects();
 const step=cards[0]?cards[0].getBoundingClientRect().width+22:Math.max(260,projectsTrack.clientWidth*0.85);
 projectsTrack.scrollBy({left:dir*step,behavior:"smooth"});
}
projectsPrev?.addEventListener("click",()=>scrollProjectsBy(-1));
projectsNext?.addEventListener("click",()=>scrollProjectsBy(1));
projectsTrack?.addEventListener("scroll",queueProjectsUpdate,{passive:true});
window.addEventListener("resize",queueProjectsUpdate);
window.addEventListener("lerone:projects-updated",()=>{if(projectsTrack)projectsTrack.scrollLeft=0;updateProjectsCarousel()});
$$("[data-filter]").forEach(b=>b.addEventListener("click",()=>{$$("[data-filter]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));$$(".project").forEach(x=>x.hidden=b.dataset.filter!=="all"&&x.dataset.category!==b.dataset.filter);if(projectsTrack)projectsTrack.scrollLeft=0;updateProjectsCarousel()}));
updateProjectsCarousel();
$("#year").textContent=new Date().getFullYear();
const stages=[
["Existing terrain","Understand the land.","Assess terrain, access, constraints and development potential before making decisions."],
["Survey & subdivision","Shape the opportunity.","Map boundaries, study slope and create a conceptual lot layout that respects the land."],
["Roads & utilities","Connect the property.","Plan access roads, utility routes, drainage and shared infrastructure alongside the lot layout."],
["Architecture","Design for the island.","Explore building placement and architectural concepts adapted to the site's topography and priorities."],
["Development concept","Bring the plan to life.","Coordinate phased delivery, construction and investment arrangements to unlock long-term value."]
];
let stage=0;const canvas=$("#plan"),ctx=canvas.getContext("2d");
function fit(c){const r=c.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);c.width=Math.max(1,Math.round(r.width*d));c.height=Math.max(1,Math.round(r.height*d));const x=c.getContext("2d");x.setTransform(d,0,0,d,0,0);return {x,w:r.width,h:r.height}}
function rand(i){return ((Math.sin(i*127.1+311.7)*43758.5453)%1+1)%1}
function poly(c,ps,fill,stroke,width=1){c.beginPath();ps.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();if(fill){c.fillStyle=fill;c.fill()}if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke()}}
function drawTopo(c){const {x,w,h}=fit(c);x.lineWidth=.7;x.strokeStyle=c.classList.contains("hero-topo")?"rgba(123,165,169,.20)":"rgba(116,170,169,.14)";for(let i=0;i<27;i++){x.beginPath();for(let j=0;j<=100;j++){let px=w*j/100,py=h*.08+i*17+Math.sin(j*.062+i*.045)*95+Math.cos(j*.13)*25;j?x.lineTo(px,py):x.moveTo(px,py)}x.stroke()}}
const lotRows=[{from:92,to:512,y:148,n:5},{from:125,to:549,y:286,n:5}];
function drawPlan(){
 const {x,w,h}=fit(canvas);x.fillStyle="#183e3d";x.fillRect(0,0,w,h);const sx=w/700,sy=h/460;x.save();x.scale(sx,sy);
 const grad=x.createLinearGradient(0,0,700,460);grad.addColorStop(0,"#264e4c");grad.addColorStop(.5,"#4d6c52");grad.addColorStop(1,"#203e3d");x.fillStyle=grad;x.fillRect(0,0,700,460);
 // Contour lines follow a terrain slope.
 for(let i=-6;i<30;i++){x.beginPath();for(let j=0;j<=100;j++){const px=j*7,py=i*19+Math.sin(j*.044+i*.075)*52+Math.cos(j*.077)*30+px*.055;j?x.lineTo(px,py):x.moveTo(px,py)}x.strokeStyle=i%5===0?"#b6c8a37a":"#a3bc9270";x.lineWidth=i%5===0?1.1:.6;x.stroke()}
 // Tree canopy symbols on existing terrain
 for(let i=0;i<210;i++){let xx=rand(i+12)*700,yy=rand(i+220)*420;const within=xx>75&&xx<620&&yy>90&&yy<350;if(stage>0&&within)continue;const r=2+rand(i+770)*6;x.beginPath();x.arc(xx,yy,r,0,Math.PI*2);x.fillStyle=["#264f3b","#486f4d","#728a5c","#355a47"][i%4];x.fill();x.strokeStyle="#b7cb9c30";x.lineWidth=.6;x.stroke()}
 if(stage>=1){
  poly(x,[[75,97],[560,83],[630,352],[125,385]],"#91b18b22","#cbe6bd",2);
  lotRows.forEach((row,ri)=>{const len=(row.to-row.from)/row.n;for(let i=0;i<row.n;i++){const ax=row.from+i*len,ay=row.y-i*2;const points=[[ax,ay],[ax+len-8,ay-2],[ax+len+7,ay+83],[ax+12,ay+88]];poly(x,points,stage===4?"#94a96877":"#96b78339","#d5ebc3",1.5);x.fillStyle="#f0f3cd";x.font="11px Arial";x.fillText("LOT "+(ri*5+i+1),ax+10,ay+17)}});
 }
 if(stage>=2){x.lineCap="round";x.lineJoin="round";x.beginPath();x.moveTo(-12,276);x.bezierCurveTo(48,283,72,258,115,248);x.bezierCurveTo(220,223,385,253,533,226);x.bezierCurveTo(593,213,630,167,710,178);x.strokeStyle="#b5b8aa";x.lineWidth=35;x.stroke();x.strokeStyle="#435359";x.lineWidth=27;x.stroke();x.strokeStyle="#ebd993";x.lineWidth=1.5;x.setLineDash([12,9]);x.stroke();x.setLineDash([]);x.beginPath();x.moveTo(30,292);x.lineTo(124,268);x.lineTo(350,269);x.lineTo(546,247);x.lineTo(680,205);x.strokeStyle="#5ce6d9";x.lineWidth=2.2;x.setLineDash([5,6]);x.stroke();x.setLineDash([])}
 if(stage>=3){lotRows.forEach((row,ri)=>{const len=(row.to-row.from)/row.n;for(let i=0;i<row.n;i++){const ax=row.from+i*len+20,ay=row.y-i*2+31;const house=[[ax,ay],[ax+36,ay-2],[ax+43,ay+29],[ax+6,ay+34]];if(stage===4){poly(x,house.map(([a,b])=>[a+5,b+8]),"#102b32a0");poly(x,house,"#dfdcd0","#5a6b61",1);poly(x,[[ax+3,ay+2],[ax+18,ay-9],[ax+36,ay-2],[ax+20,ay+12]],"#435d69");poly(x,[[ax+8,ay+38],[ax+29,ay+36],[ax+31,ay+48],[ax+10,ay+49]],"#6fc4c7","#b6dbd6",.6)}else{poly(x,house,"#d2e2d62b","#d7ece7",1.5);x.strokeStyle="#e7eee1";x.strokeRect(ax+8,ay+5,18,12)}}})}
 x.fillStyle="#132f34d9";x.fillRect(20,18,156,26);x.fillStyle="#e0f0e8";x.font="bold 11px Arial";x.fillText("LERONE • SITE STUDY",30,35);x.fillStyle="#e0f0e8";x.font="11px Arial";x.fillText("N",655,30);poly(x,[[660,36],[652,61],[660,56],[668,61]],"#e5efdf");
 x.restore()
}
function showStage(n){stage=Math.min(stages.length-1,Math.max(0,n));$("#plan-label").textContent=stages[stage][0];$("#stage-title").textContent=stages[stage][1];const sd=$("#stage-desc");if(sd){sd.classList.add("rich-content");if(window.leroneRenderRich)window.leroneRenderRich(sd,stages[stage][2]);else sd.textContent=stages[stage][2]}$("#step-count").textContent=String(stage+1).padStart(2,"0")+" / "+String(stages.length).padStart(2,"0");$("#progress-fill").style.width=(stage+1)*(100/stages.length)+"%";$$("[data-stage]").forEach(b=>b.setAttribute("aria-pressed",String(+b.dataset.stage===stage)));$("#prev").disabled=stage===0;$("#next").disabled=stage===stages.length-1;$("#next").textContent=stage===stages.length-1?"Final stage":"Next stage";drawPlan()}
window.showStage=showStage;
window.leroneSetStages=list=>{if(!Array.isArray(list)||!list.length)return;list.slice(0,5).forEach((s,i)=>{if(stages[i])stages[i]=[s.label||stages[i][0],s.title||stages[i][1],s.description||stages[i][2]]});$$("[data-stage]").forEach((b,i)=>{if(stages[i])b.textContent=stages[i][0]});showStage(stage)};
$$("[data-stage]").forEach(b=>b.addEventListener("click",()=>showStage(+b.dataset.stage)));$("#prev").addEventListener("click",()=>showStage(stage-1));$("#next").addEventListener("click",()=>showStage(stage+1));const resize=()=>{$$(".topo").forEach(drawTopo);drawPlan()};new ResizeObserver(resize).observe(canvas);window.addEventListener("resize",resize);showStage(0);resize();
