/* ============================================================================
   XZILLA — ARCADE LAYER: hit/avoid markers, coin trails, district hazards, tricks,
   the attacks of bosses 2 and 3, and the playable first-run lesson.
   Loaded after world3d.js / gameui.js. Timings use world3d's hash (never the seeded RNG),
   so a Daily Run or a challenge deals everyone the same coins, ramps and hazards.
   ========================================================================== */
(function arcade(){
  "use strict";
  const W=window.__world3d, H=window.__X3D, M=window.__models3d, X=window.__XUI; if(!W||!H||!M||!X) return;
  window.__arcade=true;
  const {J,hash,bend}=W, {lin,GROUND}=M, TAU=Math.PI*2, clamp=THREE.MathUtils.clamp, RED="#ff3b5c", GOLD="#ffd23f", CYAN="#7df3ff";
  const div=(id,html)=>{ const e=document.createElement("div"); e.id=id; if(html) e.innerHTML=html; document.body.appendChild(e); return e; };
  const at=(x,z)=>GROUND+H.lift(x,z), airborne=()=>J.air&&J.y-H.lift(player.position.x,PLAYER_Z)>0.45;
  const isBoss=()=>!!window.__rugWarn||active.some(a=>!a.dead&&(a.type===TYPE.RUGBOSS||a.type===TYPE.BOSS));
  const feat=(k,n)=>{ if(window.__feat) window.__feat(k,n); };
  const quiet=f=>{ try{ f(); }catch(_){} };
  function tex(w,h,draw){ const c=document.createElement("canvas"); c.width=w; c.height=h; draw(c.getContext("2d"),w,h); const t=new THREE.CanvasTexture(c); t.encoding=THREE.sRGBEncoding; t.anisotropy=4; return t; }
  const flat=(w,d)=>{ const g=new THREE.PlaneGeometry(w,d); g.rotateX(-Math.PI/2); return g; };
  // A lethal hit that respects the shield and the airborne rule (loseLife ignores hits in mid-air).
  function hurt(p,label){ if(airborne()) return; if(shieldActive){ shieldActive=false; burst(p.x,p.y,p.z,"#39ff7a",14); popup(p,"SHIELD!","#39ff7a"); quiet(()=>sfx.power()); return; } window.__hitBy=label.toLowerCase().replace(/[^a-z]/g,""); popup(p,label,RED); loseLife(p); }

  /* ============================== HIT / AVOID MARKERS ==============================
   * Green crosshair = smash it. Red X = stay away. Cyan ring = pick it up. Colour AND shape. */
  const mk=(col,draw)=>new THREE.MeshBasicMaterial({transparent:true,depthWrite:false,map:tex(128,128,x=>{ x.strokeStyle=x.fillStyle=x.shadowColor=col; x.shadowBlur=7; x.lineCap="round"; draw(x); })});
  const ring=(x,r,w)=>{ x.lineWidth=w; x.beginPath(); x.arc(64,64,r,0,TAU); x.stroke(); };
  const MK={ hit:mk("#39ff7a",x=>{ ring(x,42,9); for(let i=0;i<4;i++){ const a=i*Math.PI/2; x.lineWidth=11; x.beginPath(); x.moveTo(64+Math.cos(a)*32,64+Math.sin(a)*32); x.lineTo(64+Math.cos(a)*55,64+Math.sin(a)*55); x.stroke(); } }),
    avoid:mk("#ff2f4e",x=>{ ring(x,52,10); x.lineWidth=13; x.beginPath(); x.moveTo(34,34); x.lineTo(94,94); x.moveTo(94,34); x.lineTo(34,94); x.stroke(); }),
    take:mk("#7df3ff",x=>{ ring(x,46,7); ring(x,30,3); }) };
  const mkG=flat(1,1), marks=[]; const AVOID=new Set([TYPE.HOLDER,TYPE.HONEYPOT,TYPE.DECOY]);
  function updateMarkers(T){
    let n=0; const put=(x,z,kind,s)=>{ let m=marks[n++]; if(!m){ m=new THREE.Mesh(mkG,MK.hit); m.renderOrder=1; scene.add(m); marks.push(m); } m.visible=true; m.material=MK[kind]; const k=s*(1+Math.sin(T*6)*0.05); m.scale.set(k,1,k);
      m.position.set(x+bend(z),at(x,z)+0.06,z); m.rotation.x=Math.atan((H.lift(x,z-1)-H.lift(x,z+1))/2); };
    for(const a of active){ if(a.dead||!a.sprite.visible||a.type===TYPE.RUGBOSS||a.type===TYPE.BOSS) continue; const p=a.sprite.position; if(p.z>PLAYER_Z+2) continue;
      put(p.x,p.z,a.type===TYPE.SCAMMER?"hit":AVOID.has(a.type)?"avoid":"take",a.type===TYPE.SCAMMER||AVOID.has(a.type)?3.0:2.5); }
    for(const t of H.THROWS.live) put(t.position.x,t.position.z,"avoid",2.3);
    for(;n<marks.length;n++) marks[n].visible=false; }

  /* ================================== COIN TRAILS ================================== */
  const MAX=72, coinG=new THREE.CylinderGeometry(0.34,0.34,0.09,20); coinG.rotateX(Math.PI/2);
  const coinM=new THREE.InstancedMesh(coinG,new THREE.MeshPhongMaterial({color:lin("#ffb81f"),emissive:lin("#a86400"),shininess:90,specular:0xffe9a0}),MAX); coinM.frustumCulled=false; coinM.count=0; scene.add(coinM);
  let coins=[], trails=[], coinSlot=0, coinsRun=0; const coinAt=i=>5+i*9+hash(i+900)*3, o3=new THREE.Object3D();
  const addCoin=(x,z,h,tr)=>{ if(coins.length<MAX){ coins.push({x,z,h,tr}); tr.n++; } };
  function trail(i){ const tr={n:0,got:0,done:0}, w=playHalfWidth*0.72, a=hash(i+910)*TAU, amp=0.45+hash(i+920)*0.55, turns=0.6+hash(i+930)*0.8, len=W.district()===4?18:11;   // Golden Moon pays more
    for(let k=0;k<len;k++) addCoin(Math.sin(a+k/len*TAU*turns)*w*amp,-62-k*2.3,0,tr); trails.push(tr); }
  // An arc of coins along the flight path. The lip meets the front wheel FRONT units before the player line.
  window.__onRamp=q=>{ const tr={n:0,got:0,done:0,air:1}, vy=q.big?9:6.6, g=W.district()===4?W.GRAV*0.62:W.GRAV, T=(vy+Math.sqrt(vy*vy+2*g*q.Hh))/g, lip=q.z-W.RL/2, v=Math.max(8,state.speed);
    for(let k=1;k<=(q.big?7:5);k++){ const t=T*k/(q.big?8.4:6.4); addCoin(q.x,lip+W.FRONT-v*t,q.Hh+vy*t-g*t*t/2,tr); } trails.push(tr); };
  function updateCoins(sp,T){
    if(state.running&&!window.__lesson&&state.elapsed>=coinAt(coinSlot)){ const i=coinSlot++; if(!isBoss()&&state.elapsed-coinAt(i)<1) trail(i); }
    const px=player.position.x; let n=0;
    for(let i=coins.length-1;i>=0;i--){ const c=coins[i], z0=c.z; c.z+=sp;
      if(state.running&&c.z>=PLAYER_Z-1&&z0<PLAYER_Z+0.4&&Math.abs(c.x-px)<1.25&&Math.abs(c.h-Math.max(0,J.y-H.lift(px,PLAYER_Z)*(J.air?0:1)))<1.35){ coins.splice(i,1); grab(c); continue; }
      if(c.z>CAM.z+1){ coins.splice(i,1); continue; } }
    for(const c of coins){ o3.position.set(c.x+bend(c.z),GROUND+(c.h?c.h+0.9:H.lift(c.x,c.z)+0.75),c.z); o3.rotation.set(0,T*3.4+c.z*0.25,0); o3.updateMatrix(); coinM.setMatrixAt(n++,o3.matrix); }
    coinM.count=n; coinM.visible=n>0; if(n) coinM.instanceMatrix.needsUpdate=true; trails=trails.filter(t=>!t.done&&coins.some(c=>c.tr===t)); }
  function grab(c){ const xp=W.district()===4?2:1; c.tr.got++; coinsRun++; X.econ.tokens+=xp; X.run.earned+=xp; feat("coins",1);
    emitParticle(c.x,GROUND+0.9,PLAYER_Z,GOLD,0.6,(Math.random()-.5)*4,4,0,0.4); quiet(()=>blip(880+c.tr.got*55,0.07,"triangle",0.06));
    if(c.tr.got===c.tr.n){ c.tr.done=1; feat("trails",1); window.addScore(c.tr.air?30:20,new THREE.Vector3(c.x,GROUND+1.6,PLAYER_Z-1)); popup(new THREE.Vector3(c.x,GROUND+2.6,PLAYER_Z-1),"FULL TRAIL!",GOLD); X.hudXP(); } }

  /* ================================ DISTRICT HAZARDS ================================
   * Toxic: acid (breaks the combo). Frozen: ice (steering slides). Red Market: crashing candles
   * (a life). Golden Moon: low gravity and longer trails instead. Jump over any of them. */
  const blob=(a,b,c)=>new THREE.MeshBasicMaterial({transparent:true,depthWrite:false,map:tex(256,256,x=>{ x.translate(128,128); x.beginPath(); for(let i=0;i<=60;i++){ const t=i/60*TAU, r=94+Math.sin(t*3+1)*12+Math.sin(t*5)*8+Math.sin(t*2+2)*8; x.lineTo(Math.cos(t)*r,Math.sin(t)*r); } x.closePath(); const g=x.createRadialGradient(0,0,10,0,0,112); g.addColorStop(0,a); g.addColorStop(1,b); x.fillStyle=g; x.shadowColor=c; x.shadowBlur=16; x.fill(); x.lineWidth=7; x.strokeStyle=c; x.stroke(); x.shadowBlur=0; x.fillStyle="rgba(255,255,255,.55)"; for(const [u,v,r] of [[-34,-30,13],[26,16,9],[-8,40,6],[44,-34,7]]){ x.beginPath(); x.arc(u,v,r,0,TAU); x.fill(); } })});
  const HZ={ 1:{m:blob("#1d5a10","#0c2c08","#a8ff2a"),r:1.35,s:[3.6,4.4]}, 2:{m:blob("rgba(200,244,255,.85)","rgba(110,190,240,.8)","#eafcff"),r:1.45,s:[4.0,5.4]}, 3:{m:MK.avoid,r:1.15,s:[3.2,3.2]} };
  const hzG=flat(1,1), hz=[]; let hzSlot=0, slide=0; const hzAt=i=>36+i*5.5+hash(i+700)*2.5, LERP=CFG.playerSpeedLerp;
  for(let i=0;i<5;i++){ const m=new THREE.Mesh(hzG,MK.avoid); m.visible=false; m.renderOrder=1; scene.add(m);
    const c=new THREE.Group(); c.add(new THREE.Mesh(new THREE.BoxGeometry(0.95,2.4,0.95),new THREE.MeshBasicMaterial({color:lin("#e8142c")})),new THREE.Mesh(new THREE.BoxGeometry(0.14,4,0.14),new THREE.MeshBasicMaterial({color:lin("#ff8a9a")}))); c.visible=false; scene.add(c); hz.push({m,c,on:false}); }
  function updateHazards(sp,T,dt){
    if(state.running&&!window.__lesson&&state.elapsed>=hzAt(hzSlot)){ const i=hzSlot++, k=W.district(), h=hz.find(q=>!q.on); if(HZ[k]&&h&&!isBoss()&&state.elapsed-hzAt(i)<1) Object.assign(h,{on:true,hit:false,land:false,k,x:(hash(i+720)*2-1)*playHalfWidth*0.85,z:-62}); }
    for(const h of hz){ if(!h.on) continue; const D=HZ[h.k]; h.z+=sp; if(h.z>CAM.z+3||!W.shown){ h.on=false; h.m.visible=h.c.visible=false; continue; }
      h.m.visible=true; h.m.material=D.m; h.m.scale.set(D.s[0],1,D.s[1]); h.m.position.set(h.x+bend(h.z),at(h.x,h.z)+0.05,h.z); h.m.rotation.x=Math.atan((H.lift(h.x,h.z-1)-H.lift(h.x,h.z+1))/2);
      if(h.k===3){ const y=Math.max(0,(-14-h.z)*0.75); h.c.visible=true; h.c.position.set(h.x+bend(h.z),at(h.x,h.z)+1.5+y,h.z); h.c.rotation.y=T*(y?5:0); if(!y&&!h.land){ h.land=true; if(state.running){ burst(h.x,GROUND+0.5,h.z,RED,8); shake(0.25); } } }
      if(state.running&&!h.hit&&h.z>PLAYER_Z-D.s[1]*0.36&&h.z<PLAYER_Z+D.s[1]*0.3&&Math.abs(h.x-player.position.x)<D.r&&!airborne()){ h.hit=true; const p=new THREE.Vector3(player.position.x,GROUND+1.3,PLAYER_Z-1);
        if(h.k===1){ state.combo=0; renderCombo(); popup(p,"ACID!","#a8ff2a"); burst(p.x,GROUND+0.4,PLAYER_Z,"#a8ff2a",12); shake(0.4); quiet(()=>noiseBurst(0.25,0.2,"highpass",2400,900,0.7)); }
        else if(h.k===2){ slide=1.3; popup(p,"ICE!","#eafcff"); burst(p.x,GROUND+0.4,PLAYER_Z,"#c8f4ff",10); }
        else { h.on=false; h.m.visible=h.c.visible=false; hurt(p,"CRASH!"); } } }
    slide=Math.max(0,slide-dt); CFG.playerSpeedLerp=slide>0&&state.running?LERP*0.13:LERP; }

  /* ==================================== TRICKS ==================================== */
  const tip=div("trickTip"); let tipN=0; quiet(()=>tipN=+localStorage.getItem("xz_tricktips")||0); let tipOn=false;
  const TOUCH=("ontouchstart" in window)||navigator.maxTouchPoints>0;
  tip.innerHTML=TOUCH?"<b>SWIPE UP</b> FLIP &nbsp; <b>SWIPE DOWN</b> SPIN":"<b>↑</b> or CLICK = FLIP &nbsp; <b>↓</b> or RIGHT-CLICK = SPIN";
  const trick=k=>{ if(J.trick(k)){ tip.classList.remove("on"); quiet(()=>window.__buzz(18,"light")); } };
  window.addEventListener("keydown",e=>{ if(!state.running||e.repeat) return; const k=e.key.toLowerCase(); if(k==="arrowup"||k==="w"){ e.preventDefault(); trick("flip"); } else if(k==="arrowdown"||k==="s"){ e.preventDefault(); trick("spin"); } });
  const cv=renderer.domElement; let sx=0, sy=0, used=true;
  cv.addEventListener("touchstart",e=>{ sx=e.touches[0].clientX; sy=e.touches[0].clientY; used=false; },{passive:true});
  cv.addEventListener("touchmove",e=>{ const x=e.touches[0].clientX, y=e.touches[0].clientY, dy=y-sy; if(!J.air){ sx=x; sy=y; used=false; return; }   // only a swipe made in the air counts
    if(used){ if(!J.tr){ sx=x; sy=y; used=false; } return; } if(Math.abs(dy)>34&&Math.abs(dy)>Math.abs(x-sx)*1.2){ used=true; trick(dy<0?"flip":"spin"); } },{passive:true});
  cv.addEventListener("mousedown",e=>{ if(state.running&&J.air) trick(e.button===2?"spin":"flip"); }); window.addEventListener("contextmenu",e=>{ if(state.running) e.preventDefault(); });
  window.__onLand=(tk,bail)=>{ if(!bail&&tk.length){ feat("tricks",tk.length); if(tk.length>1) feat("doubles",1); } };
  function updateTip(){ const want=state.running&&J.air&&!J.tr&&!J.done.length&&tipN<4; if(want!==tipOn){ tipOn=want; tip.classList.toggle("on",want); if(want){ tipN++; quiet(()=>localStorage.setItem("xz_tricktips",tipN)); } } }

  /* =============================== BOSSES 2 AND 3 ===============================
   * LIQUIDATOR: paints a strip of road red, then fires down it. WHALE DUMPER: rows of candles with
   * one gap. Both speed up over the fight, like the first boss's barrage. */
  const SEG=26, beams=[];
  for(let i=0;i<2;i++){ const g=new THREE.PlaneGeometry(1,1,1,SEG); g.rotateX(-Math.PI/2); const warn=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:lin(RED),transparent:true,opacity:.4,depthWrite:false,side:THREE.DoubleSide})); warn.frustumCulled=false; warn.renderOrder=1;
    const cg=new THREE.CylinderGeometry(1,1,1,16,1,true); cg.rotateX(Math.PI/2); const core=new THREE.Mesh(cg,new THREE.MeshBasicMaterial({color:lin("#ffd8dc")})), halo=new THREE.Mesh(cg,new THREE.MeshBasicMaterial({color:lin(RED),transparent:true,opacity:.6,blending:THREE.AdditiveBlending,depthWrite:false}));
    for(const o of [warn,core,halo]){ o.visible=false; scene.add(o); } beams.push({warn,core,halo,t:-1,x:0,hit:false}); }
  const ARM=1.15, FIRE=0.38, HALF=1.35; let bossT=0, cd=1.6;
  const offBeam=b=>{ b.t=-1; b.warn.visible=b.core.visible=b.halo.visible=false; };
  function strip(b,z0,z1){ const P=b.warn.geometry.attributes.position; for(let i=0;i<=SEG;i++){ const z=z0+(z1-z0)*i/SEG; for(const s of [0,1]){ const x=b.x+(s?HALF:-HALF); P.setXYZ(i*2+s,x+bend(z),at(b.x,z)+0.08,z); } } P.needsUpdate=true; }
  function updateBoss(dt,T){
    const boss=active.find(a=>!a.dead&&a.type===TYPE.RUGBOSS), k=window.__bossKind|0; window.__dump=Math.max(0,(window.__dump||0)-dt*2.2);
    if(!boss||!state.running||!k||boss.sprite.position.z<-12){ if(!state.running&&(isPaused||W.shown("pauseScreen"))) return; bossT=0; cd=1.4; window.__laser=0; beams.forEach(offBeam); return; }
    bossT+=dt; cd-=dt; const ramp=Math.min(1,bossT/30), hw=playHalfWidth;
    if(cd<=0&&k===1){ const n=ramp>0.45?2:1, x0=clamp(player.position.x,-hw,hw); beams.slice(0,n).forEach((b,i)=>{ b.t=0; b.hit=false; b.x=i?(x0>0?x0-HALF*2.5:x0+HALF*2.5):x0; }); cd=ARM+FIRE+0.95-ramp*0.6; quiet(()=>sweep(300,1200,ARM,"sine",0.06)); }
    if(cd<=0&&k===2){ const gap=clamp(player.position.x+(Math.random()<.5?-1:1)*(1.8+Math.random()*1.6),-hw,hw), bz=boss.sprite.position.z; window.__dump=1;
      for(let x=-hw-0.4;x<=hw+0.41;x+=1.7) if(Math.abs(x-gap)>2.35){ const t=H.getThrow(H.candleMat()); t.scale.set(0.72,2.4,1); t.position.set(x,1.5,bz+2.2); t._vx=0; t._vz=12.5+ramp*4.5; t._lethal=true; } cd=2.3-ramp*0.9; shake(0.35); quiet(()=>noiseBurst(0.3,0.25,"lowpass",400,90,0.7)); }
    let charge=0; for(const b of beams){ if(b.t<0) continue; b.t+=dt; const z0=boss.sprite.position.z+2.5, z1=CAM.z; if(b.t<ARM){ const f=b.t/ARM; charge=Math.max(charge,f); b.warn.visible=true; strip(b,z0,z1); b.warn.material.opacity=0.18+0.34*f*(0.6+0.4*Math.sin(b.t*(14+f*30))); }
      else if(b.t<ARM+FIRE){ charge=1; const f=(b.t-ARM)/FIRE, r=1.05*(1-f*f); if(!b.core.visible){ shake(0.7); quiet(()=>noiseBurst(0.3,0.3,"bandpass",1800,300,0.8)); } b.warn.visible=true; strip(b,z0,z1); b.warn.material.opacity=0.5*(1-f);
        for(const [o,q] of [[b.core,0.42],[b.halo,1]]){ o.visible=true; o.position.set(b.x,GROUND+1.25,(z0+z1)/2); o.scale.set(Math.max(.01,r*q),Math.max(.01,r*q),z1-z0); }
        if(!b.hit&&Math.abs(player.position.x-b.x)<HALF+0.25){ b.hit=true; hurt(new THREE.Vector3(player.position.x,GROUND+1.6,PLAYER_Z-1),"LIQUIDATED!"); } }
      else offBeam(b); } window.__laser=charge; }

  /* ================================ FIRST-RUN LESSON ================================
   * Three real moments instead of a help card: smash one, dodge one, jump one. Nothing here can cost a life. */
  const les=div("lesson"), KEY="xz_lesson"; let step=-1, ent=null, wait=0, tries=0, t0=0, jumped=false;
  const say=(a,b,c)=>{ les.innerHTML="<b style='color:"+c+"'>"+a+"</b><i>"+b+"</i>"; les.className="on"; };
  const seen=()=>{ try{ return localStorage.getItem(KEY)==="1"||+(localStorage.getItem("xzilla_best")||0)>0; }catch(_){ return true; } };
  const place=(type,x)=>{ const e=getEntity(); e.type=type; e.hp=1; e.bhits=0; e._over=false; e._rugger=false; e.sprite.material=type===TYPE.SCAMMER?H.scammers[0]:H.holderMat; const s=type===TYPE.SCAMMER?2.8:2.7; e.sprite.scale.set(s,s,1); e.sprite.position.set(x,0.9,SPAWN_Z); e.prevZ=SPAWN_Z; e._lesson=true; active.push(e); return e; };
  function next(){ step++; tries=0; wait=0.9; ent=null; }
  function endLesson(done){ step=-1; window.__lesson=false; ent=null; les.className=""; quiet(()=>localStorage.setItem(KEY,"1")); if(done){ showBanner("YOU'RE READY!"); state.elapsed=0.3; coinSlot=hzSlot=J.slot=0; state.speed=CFG.baseSpeed; } }
  const _spawn=window.spawn; window.spawn=function(){ if(window.__lesson) return; _spawn(); };
  const _res=window.resolve; let safe=false; window.resolve=function(e){ if(e._lesson){ e._hit=true; e._lesson=false; if(e.type===TYPE.HOLDER){ e.dead=true; freeEntity(e); popup(new THREE.Vector3(player.position.x,GROUND+1.6,PLAYER_Z-1),"THAT COSTS A LIFE!",RED); shake(0.6); return; } } window.__hitBy=(Object.keys(TYPE).find(k=>TYPE[k]===e.type)||"").toLowerCase(); _res(e); };
  function updateLesson(dt){
    if(!window.__lesson) return; if(!state.running){ if(W.shown("gameOverScreen")||W.shown("startScreen")) endLesson(false); return; }
    state.elapsed=Math.min(state.elapsed,1); if(wait>0){ wait-=dt; if(wait>0) return;
      const x=clamp(player.position.x>0?-playHalfWidth*0.55:playHalfWidth*0.55,-2.6,2.6);
      if(step===0){ say("SMASH THE SCAMMER",(TOUCH?"Drag left or right":"Move the mouse or ← →")+" · green target = hit it","#39ff7a"); ent=place(TYPE.SCAMMER,x); }
      else if(step===1){ say("DODGE THE HODLER","Red X = never touch it",RED); ent=place(TYPE.HOLDER,player.position.x); }
      else if(step===2){ say("RIDE THE RAMP","In the air: "+(TOUCH?"swipe up to flip":"press ↑ to flip"),CYAN); jumped=false; const q=W.ramps.find(r=>!r.on&&r.big); W.launch(q,clamp(player.position.x,-2,2),-34); ent=q; }
      else endLesson(true); return; }
    if(step===2){ if(J.air) jumped=true; if(jumped&&!J.air) next(); else if(!ent.on&&!J.air){ if(++tries<2) wait=0.5; else next(); } return; }
    if(ent&&(ent._hit||ent.dead||!active.includes(ent))){ const good=step===0?ent._hit:!ent._hit; ent._hit=false; ent._lesson=false; if(good){ popup(new THREE.Vector3(player.position.x,GROUND+2.4,PLAYER_Z-1),step?"CLEAN DODGE!":"NICE!","#39ff7a"); next(); } else if(++tries<3){ wait=0.6; } else next(); } }

  /* =================================== WIRING =================================== */
  function reset(){ coins=[]; trails=[]; coinSlot=hzSlot=coinsRun=0; slide=0; for(const h of hz){ h.on=false; h.m.visible=h.c.visible=false; } beams.forEach(offBeam); window.__laser=window.__dump=0; window.__hitBy=""; }
  for(const id of ["startBtn","retryBtn"]) document.getElementById(id).addEventListener("click",()=>{ reset(); window.__lesson=false; step=-1; les.className="";
    if(!seen()){ window.__lesson=true; tipN=0; next(); } });
  document.getElementById("startBtn").addEventListener("click",()=>{ if(!seen()) quiet(()=>localStorage.setItem("xzilla_tut","1")); },true);   // the lesson replaces the old controls card
  const prev=window.__frame; let err=0;
  window.__frame=function(dt){ prev(dt); try{ const T=performance.now()/1000, stop=isPaused||W.shown("pauseScreen"), sp=stop?0:(state.running?state.speed:3.5)*dt;
      if(state.running) preLesson(); updateLesson(dt); updateMarkers(T); updateCoins(sp,T); updateHazards(sp,T,stop?0:dt); updateBoss(dt,T); updateTip(); if(!state.running&&!stop&&W.shown("startScreen")&&(coins.length||hz.some(h=>h.on))) reset(); }
    catch(e){ if(!err){ err=1; console.error("[arcade]",e); } } };
  function preLesson(){ if(window.__lesson&&X.daily()) endLesson(false); }        // a daily attempt is never spent on a lesson
  window.__arcadeDev={coins:()=>coins,hz,beams,HZ,run:()=>({coins:coinsRun}),lesson:()=>step,trail,setSlot:v=>hzSlot=v};
})();
