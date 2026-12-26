/* ============================================================================
   XZILLA — WORLD LAYER: wet neon road, districts, sense of speed, boss wreck, garage.
   Purely visual. Loaded after models3d.js; reads game state and never writes to an
   entity, the score or the seeded RNG. (The one thing it touches is the ~1s slow-motion
   after a boss dies, applied through the existing window.__speedMult scaler.)
   ========================================================================== */
(function world3D(){
  "use strict";
  const M=window.__models3d, H=window.__X3D;
  if(!M || !H) return;                              // ?2d=1, or the model layer did not load
  document.body.classList.add("g3d");
  const {lin,GROUND,HIDDEN}=M, TAU=Math.PI*2;
  const clamp=THREE.MathUtils.clamp, mix=THREE.MathUtils.lerp;
  const shown=id=>{ const e=document.getElementById(id); return !!e && !e.classList.contains("hidden"); };
  const add=(m)=>{ scene.add(m); return m; };

  /* ================================= DISTRICTS =================================
   * A new part of town every DISTRICT_SECS. sky = 5 stops, top to horizon. */
  const DISTRICT_SECS=35;
  const D=[
    {name:"NEON CITY",      sky:["#070318","#1b0a3a","#4a1163","#a01e7a","#ff2bd6"], sun:"#ffffff", fog:0x2a0b40, a:"#ff2bd6", b:"#21e6ff"},
    {name:"TOXIC DISTRICT", sky:["#02100c","#06281f","#0b4a34","#1f8f4a","#9dff3a"], sun:"#b8ff9a", fog:0x083a20, a:"#39ff7a", b:"#d4ff3a"},
    {name:"FROZEN CHAIN",   sky:["#030a1e","#0a1f48","#144a86","#3a8fd0","#a8f0ff"], sun:"#a8dcff", fog:0x0e3560, a:"#7df9ff", b:"#8b9cff"},
    {name:"RED MARKET",     sky:["#0c0206","#2c0610","#5e0c1c","#b01a2c","#ff5a3a"], sun:"#ff9a80", fog:0x4a0812, a:"#ff3b5c", b:"#ff9a3a"},
    {name:"GOLDEN MOON",    sky:["#0a0618","#281448","#6a3050","#c87038","#ffd23f"], sun:"#ffe9a0", fog:0x4a2a18, a:"#ffd23f", b:"#ff7ad0"}
  ].map(d=>({name:d.name, sky:d.sky.map(c=>new THREE.Color(c)), sun:lin(d.sun), fog:new THREE.Color(d.fog), a:lin(d.a), b:lin(d.b)}));
  const cur={sky:D[0].sky.map(c=>c.clone()), sun:D[0].sun.clone(), fog:D[0].fog.clone(), a:D[0].a.clone(), b:D[0].b.clone(), w:0};
  const STOPS=[0,.45,.72,.88,1], skyCtx=scene.background.image.getContext("2d");
  let district=0, blend=1, skyAcc=0;
  function paintSky(){ const g=skyCtx.createLinearGradient(0,0,0,256); cur.sky.forEach((c,i)=>g.addColorStop(STOPS[i],"#"+c.getHexString()));
    skyCtx.fillStyle=g; skyCtx.fillRect(0,0,16,256); scene.background.needsUpdate=true; }
  function updateDistrict(dt){
    const want=state.running||shown("pauseScreen")||shown("gameOverScreen") ? Math.floor(state.elapsed/DISTRICT_SECS)%D.length : 0;
    if(want!==district){ district=want; blend=0; if(state.running && state.elapsed>1) showBanner(D[want].name); }
    if(blend<1){ blend=Math.min(1,blend+dt/2.2); const k=blend>=1?1:Math.min(1,dt*2.4), d=D[district];
      cur.sun.lerp(d.sun,k); cur.fog.lerp(d.fog,k); cur.a.lerp(d.a,k); cur.b.lerp(d.b,k); cur.sky.forEach((c,i)=>c.lerp(d.sky[i],k)); cur.w=mix(cur.w,district?1:0,k);
      skyAcc+=dt; if(skyAcc>0.06||blend>=1){ skyAcc=0; paintSky(); }
      sun.material.color.copy(cur.sun); sunGlow.material.color.copy(cur.sun);
      H.skyline.forEach((t,i)=>{ if(t._neon) t._neon.color.copy(i%2?cur.a:cur.b); });
      (H.far||[]).forEach(f=>f.material.color.setRGB(1,1,1).lerp(cur.a,cur.w*0.75)); }
    if(cur.w>0.001) scene.fog.color.lerp(cur.fog,cur.w);          // after the combo-heat hook has set it
  }

  /* ================================== TERRAIN ==================================
   * Rolling hills and bump strips. Purely visual: hits are still decided by lane and distance,
   * so the height never changes what you can or cannot touch. The same formula runs here (to
   * seat models on the road) and in the road's vertex shader; u repeats every 240 units. */
  const calm=window.matchMedia("(prefers-reduced-motion:reduce)").matches?0.35:1;
  const G={scroll:0,amp:0,bump:1}, sst=THREE.MathUtils.smoothstep;
  function hills(z){ const a=(z-G.scroll)*TAU/240, e=Math.pow(Math.max(0,Math.sin(a*3)),8);
    return G.amp*(0.42*(1+Math.sin(a*4))+0.20*(1+Math.sin(a*9+1.3))+0.15*G.bump*e*(1-Math.cos(a*60))); }
  /* Curves bend the whole world sideways with distance ahead of the bike. At the bike the bend is
   * zero, so what is in front of you is exactly where the hit test thinks it is. They straighten
   * out for boss fights. */
  const C={d:0,k:0,head:0}, bend=z=>{ const D=Math.max(0,PLAYER_Z-z), q=D/70; return C.k*D*D/(1+q*q); };
  function steerRoad(dt,sp,live,boss){ C.d+=sp; const s=(Math.sin(C.d*TAU/520)+0.6*Math.sin(C.d*TAU/830))/1.4;
    const want=live&&!boss?Math.sign(s)*sst(Math.abs(s),0.16,0.85)*0.0085*calm:0; C.k+=(want-C.k)*Math.min(1,dt*(live?1.6:6));
    const turn=C.k*sp*9; C.head+=turn-C.head*Math.min(1,dt*0.22); sun.position.x=sunGlow.position.x=clamp(-C.head*1.1,-15,15);
    for(const f of H.far||[]) if(f.material.map) f.material.map.offset.x=(f.material.map.offset.x+turn*0.006)%1; }
  const roadLift=(x,z)=>hills(z)*(1-sst(Math.abs(x),playHalfWidth+1.2,playHalfWidth+6.2));

  /* =================================== ROAD ===================================
   * Wet asphalt with neon lane markings and a real mirrored reflection of the scene.
   * The reflection is a second, low-res render, so touch devices use the painted
   * fallback, and any machine that cannot hold ~45fps drops to it for good. */
  let mirror=!window.matchMedia("(pointer:coarse)").matches, slowT=0;
  const rt=new THREE.WebGLRenderTarget(512,288,{minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,format:THREE.RGBAFormat});
  const mcam=new THREE.PerspectiveCamera(), mvp=new THREE.Matrix4(), dir=new THREE.Vector3(), PERIOD=240;
  const U={curve:{value:0},amp:{value:0},bump:{value:1},scroll:{value:0},hw:{value:8},cA:{value:cur.a},cB:{value:cur.b},sunC:{value:cur.sun},fogC:{value:scene.fog.color},fogN:{value:scene.fog.near},fogF:{value:scene.fog.far},
    refl:{value:rt.texture},useR:{value:mirror?1:0},mvp:{value:mvp},t:{value:0}};
  const roadMat=new THREE.ShaderMaterial({uniforms:U,transparent:true,depthWrite:false,extensions:{derivatives:true},
    defines:{PZ:PLAYER_Z.toFixed(1)}, vertexShader:`uniform mat4 mvp; uniform float scroll,hw,amp,bump,curve; varying vec3 w; varying vec4 r; varying float d,sl,zn;
      float zone(float a){ return pow(max(0.,sin(a*3.)),8.); }
      float hill(float z){ float a=(z-scroll)*6.2831853/240.; return amp*(.42*(1.+sin(a*4.))+.20*(1.+sin(a*9.+1.3))+.15*bump*zone(a)*(1.-cos(a*60.))); }
      void main(){ vec4 q=modelMatrix*vec4(position,1.); float f=1.-smoothstep(hw,hw+5.,abs(q.x));
        sl=(hill(q.z-.4)-hill(q.z+.4))/.8*f; zn=zone((q.z-scroll)*6.2831853/240.)*amp; q.y+=hill(q.z)*f;
        w=q.xyz; float D=max(0.,PZ-q.z),k=D/70.; q.x+=curve*D*D/(1.+k*k); r=mvp*q; vec4 e=viewMatrix*q; d=-e.z; gl_Position=projectionMatrix*e; }`,
    fragmentShader:`
      varying vec3 w; varying vec4 r; varying float d,sl,zn;
      uniform float scroll,hw,fogN,fogF,useR,t; uniform vec3 cA,cB,sunC,fogC; uniform sampler2D refl;
      float h(vec2 p,float per){ p.y=mod(p.y,per); vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      float n(vec2 p,float per){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h(i,per),h(i+vec2(1,0),per),f.x),mix(h(i+vec2(0,1),per),h(i+vec2(1,1),per),f.x),f.y); }
      float line(float x,float c,float wd){ float a=fwidth(x)+.001; return 1.-smoothstep(wd-a,wd+a,abs(x-c)); }
      void main(){
        vec2 p=vec2(w.x,w.z-scroll); float ax=abs(w.x), road=1.-smoothstep(hw,hw+.05,ax);
        float far=1.-smoothstep(14.,48.,d);
        float grain=n(p*vec2(9.,8.),${PERIOD}.*8.)*far+.5*(1.-far);
        float pud=smoothstep(.42,.68,n(p*.25,${PERIOD}.*.25)*.65+n(p,${PERIOD}.)*.35);
        vec3 c=mix(vec3(.010,.009,.018),vec3(.030,.026,.046),grain)*(1.-.55*pud);
        // off-road: dark plaza with a faint neon grid
        vec2 g=abs(fract(p/4.)-.5)*4., gw=fwidth(p)+.012; float gl=max(1.-smoothstep(.0,gw.x*1.4,2.-g.x),1.-smoothstep(.0,gw.y*1.4,2.-g.y));
        c=mix(vec3(.006,.005,.014)+cB*gl*.16*far,c,road);
        // reflection
        vec3 v=normalize(cameraPosition-w); float fr=pow(1.-clamp(v.y,0.,1.),2.5);
        float wob=(n(p*vec2(1.2,3.)+t*.15,${PERIOD}.*3.)-.5);
        vec3 rf;
        if(useR>.5){ vec2 uv=r.xy/r.w*.5+.5; uv.x+=wob*.011; rf=vec3(0.);
          for(int i=0;i<5;i++) rf+=texture2D(refl,uv+vec2(0.,(float(i)-2.)*.011)).rgb; rf*=.2; }
        else { rf=sunC*vec3(1.,.42,.55)*exp(-pow((w.x+wob*3.)/3.2,2.))*.55+cA*exp(-abs(w.x+hw+5.+wob*4.)*.28)*.30+cB*exp(-abs(w.x-hw-5.+wob*4.)*.28)*.30; }
        c+=rf*mix(.14,.62,pud)*mix(.35,1.,fr)*mix(.35,1.,road);
        c*=clamp(1.+sl*4.5,.35,2.2); c+=cB*max(sl,0.)*.10*road;                       // light catches the climbs
        c+=vec3(.55,.30,.02)*step(.5,fract((p.y+ax*.6)/2.))*smoothstep(.10,.5,zn)*road*.55;   // amber hazard stripes on bump strips
        // neon markings
        float e=ax-hw; c+=cA*(line(ax,hw,.07)*1.5+exp(-abs(e)*1.6)*.16);
        float dash=step(fract(p.y/6.),.5), lane=line(ax,hw/3.,.045)*dash;
        c+=mix(vec3(1.),cB,.65)*(lane*.75+exp(-abs(ax-hw/3.)*5.)*dash*.05);
        c=mix(c,fogC,smoothstep(fogN,fogF,d));
        gl_FragColor=vec4(c,1.);
        #include <encodings_fragment>
      }`});
  const road=add(new THREE.Mesh((function(){ const g=new THREE.PlaneGeometry(2,230,30,230), P=g.attributes.position;      // finer across the road than the plaza
    for(let i=0;i<P.count;i++){ const t=P.getX(i), k=Math.abs(t); P.setX(i,Math.sign(t)*(k<0.7?k/0.7*17:17+(k-0.7)/0.3*130)); } return g; })(),roadMat));
  road.rotation.x=-Math.PI/2; road.position.set(0,GROUND-0.02,-85); road.renderOrder=-10; road.frustumCulled=false; H.floor.visible=false;
  function sizeMirror(){ const v=getViewportSize(), k=Math.min(1,640/Math.max(v.w,1)); rt.setSize(Math.max(2,v.w*k|0),Math.max(2,v.h*k|0)); }
  window.addEventListener("resize",sizeMirror); sizeMirror();
  function updateRoad(dt,sp){
    U.scroll.value=G.scroll; U.curve.value=C.k; U.amp.value=G.amp; U.bump.value=G.bump; U.t.value+=dt; U.hw.value=playHalfWidth+1.2; U.fogN.value=scene.fog.near; U.fogF.value=scene.fog.far;
    if(!mirror) return;
    if(state.running){ slowT=dt>1/45?slowT+dt:Math.max(0,slowT-dt*0.5); if(slowT>2.5){ mirror=false; U.useR.value=0; rt.dispose(); return; } }
    // Mirror the camera in the road plane; projecting a road point with it lands on what it reflects.
    camera.updateMatrixWorld(); camera.getWorldDirection(dir); const c=camera.position, gy=road.position.y;
    mcam.position.set(c.x,2*gy-c.y,c.z); mcam.up.set(0,1,0); mcam.lookAt(c.x+dir.x,2*gy-c.y-dir.y,c.z+dir.z);
    mcam.projectionMatrix.copy(camera.projectionMatrix); mcam.updateMatrixWorld(); mcam.matrixWorldInverse.copy(mcam.matrixWorld).invert();
    mvp.multiplyMatrices(mcam.projectionMatrix,mcam.matrixWorldInverse);
    road.visible=false; const old=renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene,mcam); renderer.setRenderTarget(old); road.visible=true;
  }

  /* ================================== SPEED ==================================
   * Wider lens per gear, exhaust flames, and light streaks along the kerb. */
  const N=64, streak=new Float32Array(N*6), seeds=[];
  for(let i=0;i<N;i++) seeds.push({x:(i%2?1:-1)*(1.5+Math.random()*11),y:Math.random()*8,z:-60+Math.random()*75});
  const streakGeo=new THREE.BufferGeometry(); streakGeo.setAttribute("position",new THREE.BufferAttribute(streak,3).setUsage(THREE.DynamicDrawUsage));
  const streaks=add(new THREE.LineSegments(streakGeo,new THREE.LineBasicMaterial({color:0xffffff,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false})));
  streaks.frustumCulled=false;
  const flameMat=[0xffe9a0,0xff6a1a].map(c=>new THREE.MeshBasicMaterial({color:lin(c),transparent:true,opacity:.85,blending:THREE.AdditiveBlending,depthWrite:false}));
  const flames=[], coneG=new THREE.ConeGeometry(1,1,10,1,true); coneG.rotateX(Math.PI/2); coneG.translate(0,0,0.5);   // base at the pipe, tip towards +z
  if(M.rider()) for(const s of [-1,1]) for(const tip of [[0.47,0.36,0.21],[0.46,0.545,0.17]]) for(const k of [0,1]){ const f=new THREE.Mesh(coneG,flameMat[k]); f.position.set(s*tip[0],tip[1],tip[2]); f._k=k; M.rider().fig.add(f); flames.push(f); }
  let baseFov=camera.fov, setFov=camera.fov, kick=0, gear=1, boost=0, shownFov=0;
  function updateSpeed(dt,sp){
    const run=state.running, k=run?clamp((state.speed-9)/34,0,1):0;
    if(state.gear>gear && run){ boost=1; kick=Math.min(6,kick+3.5); } gear=state.gear; boost=Math.max(0,boost-dt*1.1); kick*=Math.exp(-dt*3);
    for(const f of flames){ const w=run?1:0.45, fl=0.75+Math.random()*0.5, L=(0.22+k*0.75+boost*1.1)*fl*w*(f._k?1:0.55), R=(f._k?0.085:0.05)*(1+boost*0.5); f.scale.set(R,R,L); }
    const op=clamp(k*0.6+boost*0.35,0,0.7); streaks.material.opacity+=(op-streaks.material.opacity)*Math.min(1,dt*4); streaks.visible=streaks.material.opacity>0.02;
    if(streaks.visible){ streaks.material.color.copy(cur.b).lerp(cur.a,0.3); const L=0.6+k*5+boost*3, hw=playHalfWidth+1.5;
      seeds.forEach((s,i)=>{ s.z+=sp*1.35; if(s.z>18) s.z-=78; const x=s.x+(s.x>0?hw:-hw); streak.set([x+bend(s.z),s.y,s.z,x+bend(s.z-L),s.y,s.z-L],i*6); }); streakGeo.attributes.position.needsUpdate=true; }
    return run ? (state.gear-1)*1.0+kick : 0;                     // extra degrees of lens
  }

  /* ================================ BOSS WRECK ================================ */
  // Fireball: hot in the middle, dissolving to nothing at the silhouette.
  const fireMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{k:{value:0}},
    vertexShader:"varying vec3 n,v,p;void main(){vec4 m=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;v=-m.xyz;p=position;gl_Position=projectionMatrix*m;}",
    fragmentShader:"varying vec3 n,v,p;uniform float k;void main(){float f=clamp(dot(normalize(n),normalize(v)),0.,1.);float b=.5+.5*sin(p.x*9.+k*6.)*sin(p.y*8.-k*5.)*sin(p.z*7.);float a=pow(f,1.6+k*2.)*(1.-k)*(.55+.6*b);gl_FragColor=vec4(mix(vec3(1.6,.95,.35),vec3(1.1,.12,.02),clamp(k*1.3+(1.-f)*.5,0.,1.))*a,1.);}"});
  const ball=new THREE.IcosahedronGeometry(1,2), fire=[], chunks=[]; let wreck=null, slow=1;
  for(let i=0;i<7;i++){ const m=add(new THREE.Mesh(ball,fireMat.clone())); m.visible=false; fire.push(m); }
  const ringG=new THREE.RingGeometry(0.86,1,56); ringG.rotateX(-Math.PI/2);
  const shock=add(new THREE.Mesh(ringG,new THREE.MeshBasicMaterial({color:lin("#ff9ad8"),transparent:true,blending:THREE.AdditiveBlending,depthWrite:false}))); shock.visible=false;
  const chunkG=new THREE.BoxGeometry(1,1,1), chunkM=["#2c3140","#ff2436","#c81e48","#8a90a0"].map(c=>new THREE.MeshPhongMaterial({color:lin(c),shininess:50}));
  for(let i=0;i<18;i++){ const m=add(new THREE.Mesh(chunkG,chunkM[i%4])); m.visible=false; m.scale.set(.2+Math.random()*.5,.1+Math.random()*.25,.2+Math.random()*.5); chunks.push(m); }
  function boom(x,y,z,size){ const f=fire.find(q=>!q.visible); if(!f) return; f.visible=true; f._t=0; f._s=size; f.position.set(x,y,z); burst(x,y,z,"#ff8a3a",10); burst(x,y,z,"#ffd23f",6); shake(0.9); }
  H.wreck=m=>{
    const down=window.__bossDown; window.__bossDown=false; if(!down || !state.running) return false;
    if(wreck) endWreck();
    const p=m.root.position; wreck={m,t:0,real:0,next:0,v:[(Math.random()-0.5)*5,12,-7],w:[-4.2,1.2,2.6*(Math.random()<.5?-1:1)],wheels:["w0","w1","w2","w3"].map(n=>({o:m.part[n],v:[(m.part[n].position.x>0?1:-1)*(4+Math.random()*4),3+Math.random()*5,Math.random()*8-1]}))};
    chunks.forEach(c=>{ c.visible=true; c.position.set(p.x,p.y+2.5,p.z); c._v=[(Math.random()-.5)*20,6+Math.random()*12,(Math.random()-.3)*18]; c._r=[Math.random()*12,Math.random()*12]; });
    shock.visible=true; shock._t=0; shock.position.set(p.x,GROUND+0.04,p.z); boom(p.x,p.y+2.2,p.z,3.4); try{ sfx.boom(true); }catch(_){} return true; };
  function endWreck(){ chunks.forEach(c=>c.visible=false); M.give(wreck.m); wreck=null; }
  function updateWreck(dt){
    let target=1; if(wreck && state.running) target=wreck.real<0.95?0.22:1;
    slow+=(target-slow)*Math.min(1,dt*(target<slow?30:3.5)); if(slow>0.995) slow=1;
    if(slow<1) window.__speedMult=(window.__speedMult||1)*slow;    // game.js re-derives this every frame
    const d=dt*slow;
    if(wreck){ const w=wreck, r=w.m.root; w.real+=dt; w.t+=d; w.v[1]-=16*d;
      r.position.x+=w.v[0]*d; r.position.y+=w.v[1]*d; r.position.z+=w.v[2]*d; if(r.position.y<GROUND&&w.v[1]<0){ r.position.y=GROUND; w.v[1]*=-0.35; boom(r.position.x,GROUND+1,r.position.z,2.6); }
      r.rotation.x+=w.w[0]*d; r.rotation.y+=w.w[1]*d; r.rotation.z+=w.w[2]*d;
      for(const q of w.wheels){ q.v[1]-=12*d; q.o.position.x+=q.v[0]*d; q.o.position.y+=q.v[1]*d; q.o.position.z+=q.v[2]*d; q.o.rotation.x+=9*d; }
      if(w.t>w.next && w.t<1.3){ w.next=w.t+0.13; boom(r.position.x+(Math.random()-.5)*4,r.position.y+1+Math.random()*4,r.position.z+(Math.random()-.5)*2,1.4+Math.random()*1.6); }
      for(const c of chunks){ c._v[1]-=20*d; c.position.x+=c._v[0]*d; c.position.y+=c._v[1]*d; c.position.z+=c._v[2]*d; c.rotation.x+=c._r[0]*d; c.rotation.y+=c._r[1]*d; if(c.position.y<GROUND+.1&&c._v[1]<0){ c.position.y=GROUND+.1; c._v[1]*=-.4; c._v[0]*=.6; } }
      if(w.t>1.2){ const s=Math.max(0.01,1-(w.t-1.2)/0.6); r.scale.setScalar(s); } if(w.t>1.8||!state.running) endWreck(); }
    for(const f of fire) if(f.visible){ f._t+=d*2.1; const k=f._t; if(k>=1){ f.visible=false; continue; } f.scale.setScalar(f._s*(0.25+0.75*(1-Math.pow(1-k,3)))); f.material.uniforms.k.value=k; }
    if(shock.visible){ shock._t+=d*1.3; const k=shock._t; shock.scale.setScalar(1+k*22); shock.material.opacity=Math.max(0,1-k)*.9; if(k>=1) shock.visible=false; }
    return wreck&&wreck.real<0.95?-7:0;                            // lens punches in on the kill
  }

  /* ================================== GARAGE ==================================
   * Start screen and SKINS: the real bike on a turntable. Tap a skin card to preview it. */
  const table=new THREE.Group(); scene.add(table);
  const disc=new THREE.Mesh(new THREE.CylinderGeometry(2.25,2.4,0.14,56),new THREE.MeshPhongMaterial({color:0x0b0716,shininess:60,specular:0x1c1630})); disc.position.y=-0.09; table.add(disc);
  const rimM=new THREE.MeshBasicMaterial({color:0xffffff}); for(const r of [2.28,1.75]){ const t=new THREE.Mesh(new THREE.TorusGeometry(r,r>2?0.035:0.014,8,80),rimM); t.rotation.x=Math.PI/2; t.position.y=-0.015; table.add(t); }
  vipGlow.layers.set(HIDDEN);
  let g=1, spin=2.6, offW=-1;
  const skins=document.getElementById("skinsInner");
  if(skins) skins.addEventListener("click",e=>{ const c=e.target.closest(".scard"); if(!c) return;
    if(e.target.closest(".sbuy")){ H.previewTint=null; return; }
    H.previewTint=c.dataset.band; skins.querySelectorAll(".scard").forEach(x=>x.classList.toggle("peek",x===c)); });
  const P0=new THREE.Vector3(), Q0=new THREE.Quaternion(), look=new THREE.Vector3(), mtx=new THREE.Matrix4(), Q1=new THREE.Quaternion(), P1=new THREE.Vector3();
  function updateGarage(dt,extraFov){
    const inSkins=shown("skinsPanel"), on=!state.running && !shown("gameOverScreen") && !shown("pauseScreen") && !isPaused && (shown("startScreen")||inSkins);
    if(!inSkins) H.previewTint=null;
    g+=((on?1:0)-g)*Math.min(1,dt*(on?5:7)); if(g<0.004) g=0; if(g>0.996) g=1;
    if(camera.fov!==setFov) baseFov=camera.fov;                    // resize() just reset the lens
    const vp=getViewportSize(), wide=vp.w/vp.h>=1.15, small=wide&&vp.h<600; shownFov+=(extraFov-shownFov)*Math.min(1,dt*5);
    const fov=mix(baseFov+shownFov,wide?36:52,g); table.visible=g>0;
    if(g>0){
      P0.copy(camera.position); Q0.copy(camera.quaternion); P1.set(player.position.x,1.55,PLAYER_Z+(small?8.4:wide?7.6:8.6)); look.set(player.position.x,small?1.0:0.72,PLAYER_Z-0.6);
      mtx.lookAt(P1,look,camera.up); Q1.setFromRotationMatrix(mtx); camera.position.lerpVectors(P0,P1,g); camera.quaternion.copy(Q0).slerp(Q1,g);
      spin=(spin+dt*0.55)%TAU; const r=M.rider(); if(r){ const a=spin>Math.PI?spin-TAU:spin; r.root.rotation.y+=a*g;
        // spin about the middle of the bike, not its back wheel
        r.root.position.x-=Math.sin(r.root.rotation.y)*-0.9*g; r.root.position.z+=(-0.9+Math.cos(r.root.rotation.y)*0.9)*g; r.root.position.y+=0.02*g; if(r.shadow) r.shadow.visible=g<0.3; }
      table.position.set(player.position.x,GROUND+0.02,PLAYER_Z-0.9); table.scale.setScalar(g); rimM.color.copy(lin(H.previewTint||H.skinTint()));
      if(g>=1||on) spinIdle=true;
    } else if(spinIdle){ spinIdle=false; spin=2.6; const r=M.rider(); if(r&&r.shadow) r.shadow.visible=true; }
    if(g>0){ camera.fov=fov; setFov=fov; camera.setViewOffset(vp.w,vp.h,wide?vp.w*0.23*g:0,wide?0:vp.h*0.24*g,vp.w,vp.h); offW=1; }
    else { if(offW>0){ offW=-1; camera.clearViewOffset(); camera.aspect=vp.w/vp.h; } if(Math.abs(camera.fov-fov)>0.01||setFov!==fov){ camera.fov=fov; setFov=fov; camera.updateProjectionMatrix(); } }
  }
  let spinIdle=true;

  /* ================================== JUMPS ==================================
   * Kicker ramps, timed off the run clock with their own hash (never the seeded RNG), so the
   * Daily Run gives everyone the same ramps. Ride one: you clear HODLERs, honeypots, fake drops
   * and red candles while airborne, can still smash scammers, and score the landing.
   * Cyan = jump, gold (every third) = big air. No ramps during a boss fight.
   * Tricks: J.trick("flip"|"spin") while airborne. Chain them for more; touch down mid-trick and
   * you wipe out (combo lost, no landing points, no life lost). */
  const TRICKS={flip:{dur:0.66,pts:40},spin:{dur:0.52,pts:30}};
  const RL=4.6, RW=1.75, GRAV=15, FRONT=1.9, ramps=[], J={y:0,vy:0,air:false,t:0,T:1,big:false,pitch:0,sq:0,sqv:0,slot:0,cleared:0,cam:0,tr:null,done:[],g:GRAV};
  const hash=n=>{ const v=Math.sin(n*127.1+(window.__runSalt!=null?window.__runSalt:Math.floor(Date.now()/864e5))*311.7)*43758.5453; return v-Math.floor(v); }, slotAt=i=>8+i*11+hash(i)*4;
  function canvasTex(w,h,draw){ const c=document.createElement("canvas"); c.width=w; c.height=h; draw(c.getContext("2d"),w,h); const t=new THREE.CanvasTexture(c); t.encoding=THREE.sRGBEncoding; t.anisotropy=4; return t; }
  function makeRamp(big){
    const g=new THREE.Group(), Hh=big?1.65:1.15, col=lin(big?"#ffd23f":"#21e6ff"), n=14, prof=t=>Hh*Math.pow(t,1.5), pos=[],uv=[],ix=[],sp=[];
    for(let i=0;i<=n;i++){ const t=i/n, z=RL/2-t*RL; pos.push(-RW,prof(t)+0.02,z,RW,prof(t)+0.02,z); uv.push(0,t*2,1,t*2); if(i<n){ const a=i*2; ix.push(a,a+1,a+2,a+1,a+3,a+2); }
      if(i<n){ const z2=RL/2-(i+1)/n*RL,y=prof(t),y2=prof((i+1)/n); for(const x of [-RW,RW]) sp.push(x,-0.4,z,x,y,z,x,y2,z2, x,-0.4,z,x,y2,z2,x,-0.4,z2); } }
    sp.push(-RW,-0.4,-RL/2,RW,-0.4,-RL/2,RW,Hh,-RL/2, -RW,-0.4,-RL/2,RW,Hh,-RL/2,-RW,Hh,-RL/2);
    const top=new THREE.BufferGeometry(); top.setAttribute("position",new THREE.Float32BufferAttribute(pos,3)); top.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2)); top.setIndex(ix);
    const tex=canvasTex(256,256,(x,w,h)=>{ x.fillStyle="#0b0a14"; x.fillRect(0,0,w,h); x.strokeStyle=big?"#ffd23f":"#21e6ff"; x.lineWidth=34; x.lineJoin="miter"; for(const o of [-20,108,236]){ x.beginPath(); x.moveTo(34,o+84); x.lineTo(128,o+10); x.lineTo(222,o+84); x.stroke(); } });
    tex.wrapT=THREE.RepeatWrapping; g.add(new THREE.Mesh(top,new THREE.MeshBasicMaterial({map:tex,side:THREE.DoubleSide})));
    const side=new THREE.BufferGeometry(); side.setAttribute("position",new THREE.Float32BufferAttribute(sp,3)); g.add(new THREE.Mesh(side,new THREE.MeshBasicMaterial({color:lin("#141024"),side:THREE.DoubleSide})));
    const glow=new THREE.MeshBasicMaterial({color:col}); for(const x of [-RW,RW]){ const pts=[]; for(let i=0;i<=n;i++) pts.push(new THREE.Vector3(x,prof(i/n)+0.03,RL/2-i/n*RL)); g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),20,0.055,6),glow)); }
    const lip=new THREE.Mesh(new THREE.CylinderGeometry(0.075,0.075,RW*2,8),glow); lip.rotation.z=Math.PI/2; lip.position.set(0,Hh+0.03,-RL/2); g.add(lip);
    const sign=new THREE.Mesh(new THREE.PlaneGeometry(2.6,1.3),new THREE.MeshBasicMaterial({transparent:true,depthWrite:false,map:canvasTex(256,128,(x,w)=>{ x.font="900 "+(big?46:62)+"px Orbitron, Impact, sans-serif"; x.textAlign="center"; x.fillStyle=x.shadowColor=big?"#ffd23f":"#7df3ff"; x.shadowBlur=12; x.fillText(big?"BIG AIR":"JUMP",w/2,62); x.lineWidth=10; x.strokeStyle=x.fillStyle; x.beginPath(); x.moveTo(100,84); x.lineTo(128,110); x.lineTo(156,84); x.stroke(); })})); g.add(sign);
    g.visible=false; scene.add(g); return {g,big,Hh,prof,tex,sign,x:0,z:0,on:false,used:false}; }
  for(let i=0;i<4;i++) ramps.push(makeRamp(i>1));
  const rampT=(q,z)=>(q.z+RL/2-z)/RL;                                // 0 at the foot, 1 at the lip
  function ground(x,z){ let h=roadLift(x,z); for(const q of ramps) if(q.on&&Math.abs(x-q.x)<RW+0.15){ const t=rampT(q,z); if(t>0&&t<=1) h+=q.prof(t); } return h; }
  H.bend=bend; H.lift=ground; H.liftFx=(x,z)=>ground(x,z)+(J.air?Math.max(0,J.y-ground(player.position.x,PLAYER_Z)):0)*sst(z,-14,PLAYER_Z);
  const flying=()=>J.air&&J.y-roadLift(player.position.x,PLAYER_Z)>0.6;
  const over=new Set([TYPE.HOLDER,TYPE.HONEYPOT,TYPE.DECOY].filter(t=>t!==undefined));
  const _resolve=window.resolve; let ramming=false;
  window.resolve=function(e){
    if(over.has(e.type)&&(e._over||flying())){ if(!e._over){ e._over=true; J.cleared++; popup(e.sprite.position.clone(),"CLEARED!","#7df3ff"); } return; }
    ramming=e.type===TYPE.RUGBOSS; try{ _resolve(e); }finally{ ramming=false; } };
  const _lose=window.loseLife; window.loseLife=function(p){ if(!ramming&&flying()){ if(p) popup(p,"DODGED!","#7df3ff"); return; } _lose(p); };
  function resetJumps(){ C.d=0; J.air=false; J.y=J.vy=J.pitch=J.sq=J.sqv=0; J.slot=0; J.cleared=0; J.tr=null; J.done=[]; for(const q of ramps){ q.on=false; q.g.visible=false; } }
  function land(){
    const p=new THREE.Vector3(player.position.x,GROUND+1.2,PLAYER_Z-1), n=J.done.length, bail=!!J.tr&&J.tr.t<J.tr.dur*0.86; if(J.tr&&!bail) J.done.push(J.tr.k); const tk=J.done.slice(), pts=(J.big?30:20)+J.cleared*10+tk.reduce((s,k)=>s+TRICKS[k].pts,0)*Math.max(1,tk.length); J.tr=null; J.done=[]; J.air=false; J.sqv=-(J.big?7:4.5); kick=Math.min(6,kick+2.5);
    for(const x of [-0.7,0.7]) burst(p.x+x,GROUND+0.3,PLAYER_Z,"#b9a8d8",7); shake(J.big?0.7:0.4); try{ noiseBurst(0.16,0.30,"lowpass",700,120,0.7); }catch(_){}
    try{ if(tg&&tg.HapticFeedback) tg.HapticFeedback.impactOccurred(J.big?"heavy":"medium"); }catch(_){}
    if(state.running&&bail){ state.combo=0; renderCombo(); popup(p,"WIPEOUT!","#ff3b5c"); flashColor("rgba(255,59,92,.4)",0.5); shake(0.9); }
    else if(state.running){ window.addScore(pts,p); const nm={flip:"BACKFLIP",spin:"360 SPIN"}; if(tk.length) showBanner(tk.length>1?tk.length+"x TRICK COMBO!":nm[tk[0]]+"!"); else if(J.cleared>1) showBanner("CLEARED x"+J.cleared); } if(window.__onLand) window.__onLand(tk,bail,J.cleared); J.cleared=0; }
  J.trick=k=>{ if(!J.air||J.tr||!state.running||!TRICKS[k]) return false; J.tr={k,t:0,dur:TRICKS[k].dur}; try{ sweep(420,900,0.18,"sine",0.10); }catch(_){} return true; };
  function preTerrain(dt,sp){                                         // before the models are placed
    const live=state.running||isPaused||shown("pauseScreen")||shown("gameOverScreen");
    const boss=window.__rugWarn||active.some(a=>!a.dead&&(a.type===TYPE.RUGBOSS||a.type===TYPE.BOSS)); steerRoad(dt,sp,live,boss);
    G.scroll=(G.scroll+sp)%240; G.amp+=((live?calm:0)-G.amp)*Math.min(1,dt*(live?1.2:6)); G.bump=mix(1,0.45,clamp((state.speed-9)/34,0,1));
    if(!live||(state.running&&state.elapsed<0.2)) resetJumps();
    for(const q of ramps) if(q.on){ q.z+=sp; if(q.z>CAM.z+4){ q.on=false; q.g.visible=false; } }
    if(state.running){ for(const a of active) if(a._over&&a.sprite.position.z<PLAYER_Z-5) a._over=false;
      if(state.elapsed>=slotAt(J.slot)){ const i=J.slot++, big=i%3===2, q=ramps.find(k=>!k.on&&k.big===big);
        if(q&&!boss&&!window.__lesson&&state.elapsed-slotAt(i)<1) launch(q,(hash(i+500)*2-1)*playHalfWidth*0.72,-62); } } }
  function launch(q,x,z){ q.on=true; q.used=false; q.z=z; q.x=x; q.g.visible=true; if(window.__onRamp) window.__onRamp(q); }
  // Particles and score popups belong to things on the bent road, so they move with it.
  const _emit=window.emitParticle; window.emitParticle=function(x,y,z,...a){ return _emit(x+bend(z),y+(z<PLAYER_Z-3?roadLift(x,z):J.y),z,...a); };
  const _popup=window.popup, pv=new THREE.Vector3(); window.popup=function(p,t,col){ if(!p) return; pv.set(p.x+bend(p.z),p.y+(p.z<PLAYER_Z-3?roadLift(p.x,p.z):J.y*0.8),p.z); _popup(pv,t,col); };
  let roll=0;
  function updateJump(dt,sp){
    for(const t of H.skyline){ if(t._x0===undefined) t._x0=t.position.x; t.position.x=t._x0+bend(t.position.z); }
    const T=performance.now()/1000;
    for(const q of ramps) if(q.on){ q.g.position.set(q.x+bend(q.z),GROUND+roadLift(q.x,q.z),q.z); q.g.rotation.y=-Math.atan((bend(q.z-2)-bend(q.z+2))/4); q.g.rotation.x=Math.atan((roadLift(q.x,q.z-2)-roadLift(q.x,q.z+2))/4); q.tex.offset.y=-(T*1.3)%1; q.sign.material.opacity=clamp((1-q.z)/7,0,1); q.sign.position.set(0,q.Hh+1.5+Math.sin(T*5)*0.14,-RL/2); }
    const r=M.rider(); if(!r) return; const x=player.position.x, gr=ground(x,PLAYER_Z), gf=ground(x,PLAYER_Z-FRONT); let want;
    if(!J.air){
      for(const q of ramps) if(q.on&&!q.used&&Math.abs(x-q.x)<RW&&rampT(q,PLAYER_Z-FRONT)>=1&&state.running){ q.used=true; J.air=true; J.big=q.big; J.vy=q.big?9.0:6.6; J.t=0; J.tr=null; J.done=[]; J.g=district===4?GRAV*0.62:GRAV; J.T=(J.vy+Math.sqrt(J.vy*J.vy+2*J.g*Math.max(0.1,J.y)))/J.g; J.cleared=0; kick=Math.min(6,kick+3); try{ sweep(240,q.big?980:680,0.28,"sawtooth",0.13); }catch(_){} break; }
      J.y+=(gr-J.y)*Math.min(1,dt*(gr>J.y?40:26)); want=Math.atan((gf-gr)/FRONT);
    } else { J.t+=dt; J.vy-=J.g*dt; J.y+=J.vy*dt; const k=clamp(J.t/J.T,0,1); want=J.tr?0:0.38*(1-k*1.5); if(J.tr){ J.tr.t+=dt; if(J.tr.t>=J.tr.dur){ J.done.push(J.tr.k); J.tr=null; } } if(J.y<=gr&&J.vy<0){ J.y=gr; land(); } }
    J.pitch+=(want-J.pitch)*Math.min(1,dt*(J.air?7:18)); J.sqv+=(-J.sq*260-J.sqv*15)*dt; J.sq+=J.sqv*dt;
    H.riderY=J.y; if(G.amp<0.002&&!J.air) return;                     // menu garage: leave the pose alone
    const k=J.tr?clamp(J.tr.t/J.tr.dur,0,1):0, turn=TAU*k*k*(3-2*k), flip=J.tr&&J.tr.k==="flip"?turn:0, whirl=J.tr&&J.tr.k==="spin"?turn:0, a=J.pitch+flip, o=r.root;
    roll+=(-C.k*26*clamp(state.speed/20,0.4,1.3)-roll)*Math.min(1,dt*4); o.rotation.z+=roll; o.rotation.y+=roll*0.55; o.rotation.x=a; r.fig.scale.y=1+clamp(J.sq,-0.16,0.10);
    if(flip){ const cy=1.15,cz=-0.85,s=Math.sin(flip),c=Math.cos(flip); o.position.y+=cy-(cy*c-cz*s); o.position.z+=cz-(cy*s+cz*c); }     // turn about the bike's middle
    if(whirl){ o.rotation.y+=whirl; o.position.x+=Math.sin(o.rotation.y)*0.9; o.position.z+=(Math.cos(o.rotation.y)-1)*0.9; }
    if(r.shadow){ const h=Math.max(0,J.y-gr); r.shadow.position.y=GROUND+0.03+gr; r.shadow.scale.multiplyScalar(1/(1+h*0.35)); }
    J.cam+=(((hills(PLAYER_Z)*0.55)+(J.air?Math.max(0,J.y-gr)*0.32:0))*(calm<1?0.4:1)-J.cam)*Math.min(1,dt*7); camera.position.y+=J.cam; if(calm===1) camera.rotateZ(roll*0.16); }

  /* =================================== FRAME ================================== */
  const prev=window.__frame;
  window.__frame=function(dt){ const sp=isPaused||shown("pauseScreen")?0:(state.running?state.speed:3.5)*dt;   // the same step the entities just took
    try{ preTerrain(dt,sp); }catch(e){ if(!frame.err){ frame.err=1; console.error("[world3d]",e); } }
    if(prev) prev(dt); try{ frame(dt,sp); }catch(e){ if(!frame.err){ frame.err=1; console.error("[world3d]",e); } } };
  function frame(dt,sp){
    updateDistrict(dt); updateJump(dt,sp); const lens=updateSpeed(dt,sp)+updateWreck(dt); updateGarage(dt,lens); updateRoad(dt,sp);   // road last: it mirrors the final camera
  }
  window.__world3d={hash,launch,shown,district:()=>district,DISTRICT_SECS,FRONT,RL,GRAV,flameMat,J,G,C,bend,ramps,ground,D,cur,mirror:()=>mirror,wreck:()=>wreck,setMirror:v=>{ mirror=v; U.useR.value=v?1:0; }};
})();
