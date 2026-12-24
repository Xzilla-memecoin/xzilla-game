/* ============================================================================
   XZILLA — UI LAYER: game-over screen, combo meter, start-screen goal.
   Presentation only: economy, quests and score posting stay in game.js and are read
   through window.__XUI. Loaded last, so its gameOver wrapper runs after every other one.
   ========================================================================== */
(function gameUI(){
  "use strict";
  const X=window.__XUI; if(!X) return;
  const $=id=>document.getElementById(id), fmt=X.fmt;
  const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const html=(tag,id,cls)=>{ const e=document.createElement(tag); if(id) e.id=id; if(cls) e.className=cls; return e; };
  document.body.classList.add("ui2");

  /* ================================ COMBO METER ================================ */
  const TIERS=[{at:25,c:"#ffd23f",s:46,l:"UNSTOPPABLE"},{at:10,c:"#ff2bd6",s:36,l:"ON FIRE"},{at:5,c:"#21e6ff",s:28,l:"HEATING UP"},{at:2,c:"#39ff7a",s:21,l:"COMBO"}];
  const _renderCombo=window.renderCombo; let last=0;
  window.renderCombo=function(){
    _renderCombo(); const n=state.combo, c=el.combo;
    if(n>1){ const t=TIERS.find(q=>n>=q.at), up=t.at>5-1 && !(last>=t.at) && t.at>2;
      c.innerHTML="<b>x"+n+"</b><i>"+t.l+"</i>"; c.style.setProperty("--cc",t.c); c.style.setProperty("--cs",t.s+"px");
      if(n>last){ c.classList.remove("hit","tier","lost"); void c.offsetWidth; c.classList.add(up?"tier":"hit"); } }
    else if(last>=5 && state.running){ c.innerHTML="<b>x"+last+"</b><i>COMBO LOST</i>"; c.classList.remove("hit","tier","lost"); void c.offsetWidth; c.classList.add("lost"); }
    last=n>1?n:0; };

  // The meter already says it; the old centre-screen "15 COMBO!" just covered the road.
  const _showBanner=window.showBanner; window.showBanner=t=>{ if(!/ COMBO!$/.test(t)) _showBanner(t); };

  /* ================================= GOAL BARS ================================= */
  function rankInfo(score){ let next=null; for(const t of X.SCORE_TITLES) if(t.score>score && (!next||t.score<next.score)) next=t;
    const now=X.titleForScore(score), floor=now?now.score:0;
    return {now,next,pct:next?(score-floor)/(next.score-floor)*100:100,color:X.rankColor(now),to:X.rankColor(next||now)}; }
  function nextSkin(){ return X.SKINS.filter(s=>!s.rankReq&&s.cost>0&&!X.econ.skins.includes(s.id)).sort((a,b)=>a.cost-b.cost)[0]||null; }
  const bar=(left,right,pct,from,c1,c2,cls)=>'<div class="gbar '+(cls||"")+'"><div class="gtop"><span>'+left+'</span><b>'+right+'</b></div>'+
    '<div class="gtrack"><i style="width:'+Math.max(0,Math.min(100,from)).toFixed(1)+'%;background:linear-gradient(90deg,'+c1+','+c2+');box-shadow:0 0 10px '+c2+'" data-to="'+Math.max(0,Math.min(100,pct)).toFixed(1)+'"></i></div></div>';
  const fill=root=>requestAnimationFrame(()=>requestAnimationFrame(()=>root.querySelectorAll("i[data-to]").forEach(i=>i.style.width=i.dataset.to+"%")));

  /* ================================= GAME OVER ================================= */
  const go=$("gameOverScreen"), body=html("div","goBody"); let shownAt=0, pending=false;
  body.innerHTML='<div id="goTitle"></div><div id="goScore">0</div><div id="goNear"></div><div id="goGoals"></div>'+
    '<div class="go-main"><button id="goAgain" class="btn">▶ PLAY AGAIN</button><div class="go-tip">tap anywhere or press SPACE</div></div>'+
    '<div class="go-small"><button class="gs" id="goShare">📸 SHARE</button><button class="gs" id="goSign">🔐 SAVE SCORE</button><button class="gs" id="goMenu">◀ MENU</button></div>';
  go.insertBefore(body,go.firstChild);
  const again=()=>{ if(performance.now()-shownAt<800) return; if(document.activeElement) document.activeElement.blur(); $("retryBtn").click(); };
  $("goAgain").onclick=e=>{ e.stopPropagation(); if(document.activeElement) document.activeElement.blur(); $("retryBtn").click(); };
  $("goShare").onclick=()=>X.previewCard(); $("goSign").onclick=()=>X.openLoginPanel();
  $("goMenu").onclick=()=>{ for(let i=active.length-1;i>=0;i--) freeEntity(active[i]);   // clear the road behind the garage
    go.classList.add("hidden"); $("tabbar").classList.remove("hidden"); X.showTab("PLAY"); };
  go.addEventListener("click",e=>{ if(!e.target.closest("button,a,.gbar.tap")) again(); });
  window.addEventListener("keydown",e=>{ if((e.key!==" "&&e.key!=="Enter")||e.repeat||go.classList.contains("hidden")) return;
    const over=document.querySelector("#cardPreview:not(.hidden),#loginPanel:not(.hidden)"); if(over) return; e.preventDefault(); again(); });

  function countUp(node,to,ms){ const t0=performance.now(); (function step(){ if(go.classList.contains("hidden")){ node.textContent=fmt(to); return; }
    const k=Math.min(1,(performance.now()-t0)/ms); node.textContent=fmt(Math.round(to*(1-Math.pow(1-k,3)))); if(k<1) requestAnimationFrame(step); })(); }

  const _gameOver=window.gameOver;
  window.gameOver=function(){
    const prevBest=Math.round(state.best||0), xp0=X.econ.tokens-X.run.earned, before={}; X.quests().forEach(q=>before[q.k]=q);
    const old=Object.keys(before).reduce((o,k)=>(o[k]={prog:before[k].prog,done:before[k].done},o),{});
    _gameOver();
    const score=Math.round(state.score), record=score>prevBest&&score>0, best=Math.max(prevBest,score), r=rankInfo(best), rankedUp=r.now&&(!rankInfo(prevBest).now||rankInfo(prevBest).now.name!==r.now.name);
    shownAt=performance.now(); last=0;
    $("goTitle").textContent=record?(prevBest?"NEW RECORD!":"FIRST SCORE!"):"GAME OVER"; $("goTitle").className=record?"rec":"";
    countUp($("goScore"),score,Math.min(1100,350+score/20));
    const off=prevBest-score, near=$("goNear");
    near.innerHTML=record ? (prevBest?'<b>+'+fmt(score-prevBest)+'</b> over your old best':'Now go beat it')
      : off<=Math.max(60,prevBest*0.25) ? 'Only <b>'+fmt(off+1)+'</b> short of your best!' : 'Best <b>'+fmt(prevBest)+'</b>';
    near.innerHTML+=' · '+(X.run.kills|0)+' scams · best combo x'+(X.run.combo|0);

    let h=r.next ? bar((rankedUp?"★ RANK UP — ":"")+(r.now?r.now.name:"UNRANKED")+" → "+r.next.name, fmt(r.next.score-best)+" to go", r.pct, rankedUp?0:(rankInfo(prevBest).pct), r.color, r.to, rankedUp?"up":"")
                  : bar("★ XZILLA LEGEND","MAX RANK",100,100,"#ffd23f","#ff2bd6");
    const s=nextSkin(), xp=X.econ.tokens;
    if(s){ const ready=xp>=s.cost; h+=bar((ready?"🎨 "+s.name+" — READY TO UNLOCK":"🎨 "+s.name+" skin"), ready?"OPEN ▸":fmt(s.cost-xp)+" XP to go", xp/s.cost*100, Math.max(0,xp0)/s.cost*100, s.tint||"#39ff7a", s.tint||"#39ff7a", "tap skin"+(ready?" up":"")); }
    // The quest this run moved the most; a finished one always wins.
    const q=X.quests().filter(q=>!(old[q.k]&&old[q.k].done)).map(q=>({...q,was:old[q.k]?old[q.k].prog:0})).sort((a,b)=>(b.done-a.done)||(b.prog/b.goal-a.prog/a.goal))[0];
    if(q) h+=bar((q.done?"✔ DONE — ":q.tag+" · ")+esc(q.text), q.done?"+"+fmt(q.reward)+" XP":fmt(Math.min(q.prog,q.goal))+" / "+fmt(q.goal), q.prog/q.goal*100, q.was/q.goal*100, "#ff8a3a","#ffd23f", q.done?"up":"");
    $("goGoals").innerHTML='<div class="gxp">+'+fmt(X.run.earned)+' XP earned</div>'+h; fill($("goGoals"));
    const sk=$("goGoals").querySelector(".skin"); if(sk) sk.onclick=()=>{ go.classList.add("hidden"); $("tabbar").classList.remove("hidden"); X.showTab("SKINS"); };
    // Ask for a sign-in only once there is a score worth keeping.
    pending=!X.signedIn()&&!X.inTelegram()&&X.hasApi()&&score>=X.SCORE_TITLES[0].score; $("goSign").style.display=pending?"":"none";
  };
  // Signed in from this screen: post the run that prompted it (its state is untouched until the next run).
  setInterval(()=>{ if(pending&&!go.classList.contains("hidden")&&X.signedIn()){ pending=false; $("goSign").style.display="none"; X.submit(); if(window.__toast) window.__toast("Score saved to the board","#39ff7a"); } },1000);

  /* ================================ START SCREEN ================================ */
  const goal=html("div","menuGoal"); $("startBtn").after(goal);
  const signB=html("button","menuSign","mbtn"); signB.innerHTML='<span class="mbtn-ic">🔐</span><span class="mbtn-lb">SIGN<br>IN</span>'; signB.onclick=X.openLoginPanel;
  const row=document.querySelector("#startScreen .menuRow"); if(row) row.appendChild(signB);
  function paintMenu(){ const b=Math.round(state.best||0), r=rankInfo(b), guest=!X.signedIn()&&!X.inTelegram()&&X.hasApi();
    goal.innerHTML=b&&r.next ? bar((r.now?r.now.name:"UNRANKED")+" · best "+fmt(b), fmt(r.next.score-b)+" to "+r.next.name, r.pct, r.pct, r.color, r.to) : (b?'<div class="gxp">★ XZILLA LEGEND · best '+fmt(b)+'</div>':'<div class="gxp">Smash the scammers. Dodge the HODLERS.</div>');
    signB.style.display=guest?"":"none"; document.body.classList.toggle("guest",guest); }
  paintMenu(); setTimeout(paintMenu,1500);
  let wasShown=true; setInterval(()=>{ const v=!$("startScreen").classList.contains("hidden"); if(v) paintMenuIfChanged(!wasShown); wasShown=v; },500);
  let sig=""; function paintMenuIfChanged(force){ const s=[state.best,X.signedIn()].join(); if(force||s!==sig){ sig=s; paintMenu(); } }
})();
