/* ============================================================================
   XZILLA — 3D MODEL LAYER
   Replaces every flat billboard (rider, scammers, pickups, boss, projectiles)
   with a real lit 3D model.

   HOW IT FITS IN: the THREE.Sprite objects still exist and still own ALL gameplay
   (position, hit-boxes, spawning, pooling, daily-seed RNG). This layer only READS them:
   each frame it moves a 3D model to wherever its sprite is, and parks the sprite on a
   render layer the camera cannot see. Nothing here may write to an entity or call the
   seeded RNG. If a model fails to build, its sprite simply stays visible.

   Each rigid part is baked into ONE geometry (vertex colour + per-vertex glow), so a
   whole character costs about 5-8 draw calls. `?2d=1` turns the layer off.
   Loaded last, so its __frame wrapper runs after every other hook has moved things.
   ========================================================================== */
(function models3D(){
  "use strict";
  if(typeof THREE==="undefined" || typeof scene==="undefined" || !window.__X3D) return;
  if(/[?&]2d=1\b/.test(location.search)) return;

  const H = window.__X3D, TAU = Math.PI*2, HIDDEN = 31;
  const GROUND = -0.70;                 // world y of the road surface (see floor in game.js)
  const V = (x,y,z)=>new THREE.Vector3(x,y,z);
  // The composer works in linear light and gamma-encodes on the way to the screen.
  const lin = c=>new THREE.Color(c).convertSRGBToLinear();

  /* ============================ GEOMETRY KIT ============================ */
  const sph=(r,w,h)=>new THREE.SphereGeometry(r,w||20,h||14);
  const cyl=(a,b,h,s)=>new THREE.CylinderGeometry(a,b,h,s||16);
  const cone=(r,h,s)=>new THREE.ConeGeometry(r,h,s||10);
  const box=(x,y,z)=>new THREE.BoxGeometry(x,y,z);
  const torus=(r,t,a,s,arc)=>new THREE.TorusGeometry(r,t,a||8,s||24,arc||TAU);
  const lathe=(pts,s)=>new THREE.LatheGeometry(pts.map(p=>new THREE.Vector2(p[0],p[1])),s||28);
  function shape(pts){ const s=new THREE.Shape(); pts.forEach((p,i)=>i?s.lineTo(p[0],p[1]):s.moveTo(p[0],p[1])); s.closePath(); return s; }
  function ext(s,depth,bevel){
    const g=new THREE.ExtrudeGeometry(s instanceof THREE.Shape?s:shape(s),
      {depth, bevelEnabled:!!bevel, bevelSize:bevel||0, bevelThickness:bevel||0, bevelSegments:2, curveSegments:12});
    g.translate(0,0,-depth/2); return g; }
  const turn=(g,q)=>g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));   // r128 geometries lack applyQuaternion
  /* Tapered tube through points — horns, tentacles, drips. */
  function horn(pts,r0,r1,seg){
    const n=seg||12, rs=8, curve=new THREE.CatmullRomCurve3(pts.map(p=>V(p[0],p[1],p[2])));
    const g=new THREE.TubeGeometry(curve,n,1,rs,false), P=g.attributes.position, c=V(0,0,0), v=V(0,0,0);
    for(let i=0;i<=n;i++){ curve.getPointAt(i/n,c); const r=r0+(r1-r0)*(i/n);
      for(let j=0;j<=rs;j++){ const k=i*(rs+1)+j; v.fromBufferAttribute(P,k).sub(c).multiplyScalar(r).add(c); P.setXYZ(k,v.x,v.y,v.z); } }
    g.computeVertexNormals(); return g; }

  /* Part list -> baked geometry. */
  class Parts{
    constructor(){ this.l=[]; }
    /* o: {p:[x,y,z], r:[rx,ry,rz], s:n|[x,y,z], glow:0..1} */
    add(g,color,o){ o=o||{};
      const p=o.p||[0,0,0], r=o.r||[0,0,0], s=o.s===undefined?[1,1,1]:(typeof o.s==="number"?[o.s,o.s,o.s]:o.s);
      const m=new THREE.Matrix4().compose(V(p[0],p[1],p[2]),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0],r[1],r[2])), V(s[0],s[1],s[2]));
      g.applyMatrix4(m); this.l.push({g,c:lin(color),glow:o.glow||0}); return this; }   // a `color` attribute on g shades it
    /* rounded limb from a to b */
    limb(a,b,r0,r1,color,o){
      const A=V(a[0],a[1],a[2]), B=V(b[0],b[1],b[2]), d=B.clone().sub(A), L=d.length()||1e-4;
      const g=cyl(r1,r0,L,12);
      turn(g,new THREE.Quaternion().setFromUnitVectors(V(0,1,0),d.normalize()));
      const m=A.clone().add(B).multiplyScalar(0.5); g.translate(m.x,m.y,m.z);
      this.add(g,color,o); this.add(sph(r0,12,8),color,{p:a,glow:o&&o.glow}); this.add(sph(r1,12,8),color,{p:b,glow:o&&o.glow}); return this; }
    bake(){
      let nv=0, ni=0;
      for(const {g} of this.l){ nv+=g.attributes.position.count; ni+=g.index?g.index.count:g.attributes.position.count; }
      const pos=new Float32Array(nv*3), nor=new Float32Array(nv*3), col=new Float32Array(nv*3), gl=new Float32Array(nv), idx=new Uint32Array(ni);
      let v=0,i=0;
      for(const {g,c,glow} of this.l){ const n=g.attributes.position.count;
        pos.set(g.attributes.position.array.subarray(0,n*3),v*3); nor.set(g.attributes.normal.array.subarray(0,n*3),v*3);
        const sh=g.attributes.color; for(let k=0;k<n;k++){ const q=sh?sh.getX(k):1; col[(v+k)*3]=c.r*q; col[(v+k)*3+1]=c.g*q; col[(v+k)*3+2]=c.b*q; gl[v+k]=glow; }
        if(g.index) for(let k=0;k<g.index.count;k++) idx[i++]=g.index.array[k]+v; else for(let k=0;k<n;k++) idx[i++]=v+k;
        v+=n; g.dispose(); }
      const out=new THREE.BufferGeometry();
      out.setAttribute("position",new THREE.BufferAttribute(pos,3)); out.setAttribute("normal",new THREE.BufferAttribute(nor,3));
      out.setAttribute("color",new THREE.BufferAttribute(col,3)); out.setAttribute("aGlow",new THREE.BufferAttribute(gl,1));
      out.setIndex(new THREE.BufferAttribute(idx,1)); return out; }
  }

  /* ============================== MATERIALS ============================== */
  // Glossy toy plastic + a neon rim, which is what keeps black characters readable at night.
  function patchToon(sh){
    sh.uniforms.uRim={value:this.userData.rim};
    sh.vertexShader="attribute float aGlow;\nvarying float vGlow;\n"+sh.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nvGlow=aGlow;");
    sh.fragmentShader="varying float vGlow;\nuniform vec3 uRim;\n"+sh.fragmentShader.replace("#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n"+
      "float xRim=pow(1.0-clamp(dot(normalize(vViewPosition),normal),0.0,1.0),2.4);\n"+
      "totalEmissiveRadiance+=diffuseColor.rgb*vGlow+uRim*xRim*(1.0-vGlow);\n"+
      "diffuseColor.rgb*=1.0-vGlow;");
  }
  function toon(rim,strength){
    const m=new THREE.MeshPhongMaterial({vertexColors:true, shininess:60, specular:0x555566});
    m.userData.rim=lin(rim).multiplyScalar(strength===undefined?0.7:strength);
    m.onBeforeCompile=patchToon; m.customProgramCacheKey=()=>"xz-toon"; return m; }

  const texLoader=new THREE.TextureLoader(), artCache={};
  function art(url){ if(artCache[url]) return artCache[url];
    const m=new THREE.MeshBasicMaterial({color:0x140a1e});
    texLoader.load(url,t=>{ t.encoding=THREE.sRGBEncoding; t.anisotropy=4; m.map=t; m.color.set(0xffffff); m.needsUpdate=true; try{ renderer.initTexture(t); }catch(_){} });
    return artCache[url]=m; }

  /* Neon lettering on transparent canvas; redrawn once Orbitron has loaded. */
  const redraws=[];
  function neon(text,color,o){ o=o||{};
    const lines=text.split("\n"), W=512, Hh=o.h||(lines.length>1?300:160), c=document.createElement("canvas"); c.width=W; c.height=Hh;
    const t=new THREE.CanvasTexture(c); t.encoding=THREE.sRGBEncoding; t.anisotropy=4;
    const draw=()=>{ const x=c.getContext("2d"); x.clearRect(0,0,W,Hh); x.textAlign="center"; x.textBaseline="middle"; x.lineJoin="round";
      let fs=o.size||140; const font=()=>{ x.font="900 "+fs+"px "+(o.font||"Orbitron, sans-serif"); };
      font(); while(fs>20 && Math.max(...lines.map(l=>x.measureText(l).width))>W*0.88){ fs-=4; font(); }
      lines.forEach((l,i)=>{ const y=Hh/2+(i-(lines.length-1)/2)*fs*1.02;
        if(!o.solid){ x.shadowColor=color; x.shadowBlur=20; x.lineWidth=fs*0.24; x.strokeStyle=color; x.strokeText(l,W/2,y); x.shadowBlur=0;
          x.lineWidth=fs*0.10; x.strokeStyle="#120418"; x.strokeText(l,W/2,y); }
        x.fillStyle=o.fill||"#ffffff"; x.fillText(l,W/2,y); });
      t.needsUpdate=true; };
    draw(); redraws.push(draw);
    return new THREE.MeshBasicMaterial({map:t,transparent:true,depthWrite:false,side:o.back?THREE.DoubleSide:THREE.FrontSide}); }
  try{ document.fonts.load("900 100px Orbitron").then(()=>redraws.forEach(f=>f())).catch(()=>{}); }catch(_){}

  /* Label plate that wraps round a torso: z = z0 - k*x^2 */
  function plate(w,h,k){ const g=new THREE.PlaneGeometry(w,h,12,1), P=g.attributes.position;
    for(let i=0;i<P.count;i++) P.setZ(i,-k*P.getX(i)*P.getX(i)); g.computeVertexNormals(); return g; }

  /* Smooth closed outline from the right-hand half (top -> bottom), in art pixels. */
  function outline(half,px,n){
    const pts=half.concat(half.slice(1,-1).reverse().map(p=>[-p[0],p[1]])).map(p=>V(p[0]*px,p[1]*px,0));
    return new THREE.CatmullRomCurve3(pts,true,"catmullrom",0.5).getPoints(n).slice(0,n); }
  /* The painted face, wrapped on to the front of the head ellipsoid (a,b,c). */
  function face(half,px,cx,cy,iw,ih,head,lift){
    const N=40,R=8, o=outline(half,px,N), pos=[], uv=[], idx=[];
    const z=(x,y)=>head[2]*Math.sqrt(Math.max(0.02,1-(x*x)/(head[0]*head[0])-(y*y)/(head[1]*head[1])))+lift;
    const put=(x,y)=>{ pos.push(x,y,z(x,y)); uv.push((cx+x/px)/iw, 1-(cy-y/px)/ih); };
    put(0,0); for(let r=1;r<=R;r++) for(const p of o) put(p.x*r/R,p.y*r/R);
    const at=(r,i)=>r===0?0:1+(r-1)*N+((i+N)%N);       // outline runs clockwise from the top
    for(let r=0;r<R;r++) for(let i=0;i<N;i++){
      idx.push(at(r+1,i),at(r,i),at(r+1,i+1)); if(r>0) idx.push(at(r,i),at(r,i+1),at(r+1,i+1)); }
    const g=new THREE.BufferGeometry(); g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2)); g.setIndex(idx); g.computeVertexNormals();
    const rim=new THREE.CatmullRomCurve3(o.map(p=>V(p.x,p.y,z(p.x,p.y))),true);
    return {g, rim:r=>new THREE.TubeGeometry(rim,64,r,8,true)}; }

  /* ============================ MODEL REGISTRY ============================
   * def(kind,{rim, shadow, parts:{name:{at:[pivot], geo:Parts}}, decals:[{on,g,m,p,r}], anim})
   * Geometry is baked once per kind and shared by every instance. */
  const KIND={}, FREE={};
  function def(kind,o){ o.mat=toon(o.rim,o.rimK);
    for(const n in o.parts) o.parts[n].baked=o.parts[n].geo.bake();
    KIND[kind]=o; FREE[kind]=[]; }

  const shadowMat=(function(){ const S=64,c=document.createElement("canvas"); c.width=c.height=S; const x=c.getContext("2d");
    const g=x.createRadialGradient(S/2,S/2,2,S/2,S/2,S/2); g.addColorStop(0,"rgba(0,0,0,.75)"); g.addColorStop(.55,"rgba(0,0,0,.42)"); g.addColorStop(1,"rgba(0,0,0,0)");
    x.fillStyle=g; x.fillRect(0,0,S,S); return new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(c),transparent:true,depthWrite:false}); })();
  const shadowGeo=new THREE.PlaneGeometry(1,1); shadowGeo.rotateX(-Math.PI/2);

  function make(kind){
    const K=KIND[kind], root=new THREE.Group(), fig=new THREE.Group(), m={kind,root,fig,part:{},ph:Math.random()*TAU,seen:0};
    root.add(fig);
    for(const n in K.parts){ const d=K.parts[n], mesh=new THREE.Mesh(d.baked,d.mat||K.mat); if(d.at) mesh.position.set(d.at[0],d.at[1],d.at[2]);
      fig.add(mesh); m.part[n]=mesh; }
    for(const d of K.decals||[]){ const q=new THREE.Mesh(d.g,d.m); if(d.p) q.position.set(d.p[0],d.p[1],d.p[2]); if(d.r) q.rotation.set(d.r[0],d.r[1],d.r[2]);
      (d.on==="root"?root:d.on?m.part[d.on]:fig).add(q); }
    if(K.shadow){ m.shadow=new THREE.Mesh(shadowGeo,shadowMat); m.shadow.scale.set(K.shadow[0],1,K.shadow[1]); scene.add(m.shadow); }
    scene.add(root); return m; }
  function take(kind){ const m=FREE[kind].pop()||make(kind); m.root.visible=true; if(m.shadow) m.shadow.visible=true;
    m.root.rotation.set(0,0,0); m.root.scale.setScalar(1); m.fig.position.set(0,0,0); m.fig.rotation.set(0,0,0); m.fig.scale.setScalar(1); m.px=undefined;
    for(const n in m.part){ const at=KIND[kind].parts[n].at||[0,0,0]; m.part[n].position.set(at[0],at[1],at[2]); m.part[n].rotation.set(0,0,0); } return m; }
  function give(m){ m.root.visible=false; if(m.shadow) m.shadow.visible=false; FREE[m.kind].push(m); }

  /* Shared run cycle for anything with arms and legs. */
  function run(m,t,spd,amp){ const s=Math.sin(t*spd+m.ph), P=m.part;
    if(P.legL){ P.legL.rotation.x=s*amp; P.legR.rotation.x=-s*amp; }
    if(P.armL){ P.armL.rotation.x=-s*amp*0.7; P.armR.rotation.x=s*amp*0.7; }
    m.fig.position.y=Math.abs(s)*0.10; m.fig.rotation.z=s*0.05; m.fig.rotation.y=Math.sin(t*spd*0.5+m.ph)*0.16; }

  /* A pair of mirrored parts. f(side, Parts) with side -1 / +1 */
  const pair=(f)=>{ const a=new Parts(), b=new Parts(); f(-1,a); f(1,b); return [a,b]; };

  /* Hooded head: ellipsoid pulled up to a point. */
  function hood(a,b,c,peak,back){ const g=sph(1,28,20), P=g.attributes.position;
    for(let i=0;i<P.count;i++){ const x=P.getX(i),y=P.getY(i),z=P.getZ(i), k=Math.max(0,(y-0.55)/0.45);
      P.setXYZ(i,x*a,y*b+k*k*peak,z*c-k*k*(back||0)); }
    g.computeVertexNormals(); return g; }
  /* Ragged cloak: open cone whose hem zig-zags. */
  function cloak(r0,r1,h,teeth,depth){ const seg=teeth*2, g=new THREE.CylinderGeometry(r0,r1,h,seg,3,true), P=g.attributes.position;
    for(let i=0;i<P.count;i++) if(P.getY(i)<-h/2+1e-3 && (i%(seg+1))%2) P.setY(i,P.getY(i)-depth);
    g.computeVertexNormals(); return g; }
  function crack(L,pts,color,r){ L.add(horn(pts,r||0.013,0.006,8),color,{glow:1}); }

  /* =============================== SCAMMERS =============================== */
  function scammer(kind,c){
    const body=new Parts(), HY=c.headY, hd=c.head;
    const f=face(c.half,c.px,c.cx,c.cy,c.iw,c.ih,hd,0.03);
    body.add(hood(hd[0],hd[1],hd[2],c.peak,0.18),c.hood,{p:[0,HY,0]});
    body.add(f.rim(c.rimR||0.055),c.rimC,{p:[0,HY+c.faceY,0],glow:c.rimGlow||0});
    c.build(body,HY);
    const [aL,aR]=pair((s,L)=>c.arm(s,L)), [lL,lR]=pair((s,L)=>c.leg(s,L));
    def(kind,{rim:c.rim,rimK:c.rimK,shadow:[2.1,1.5],
      parts:{body:{geo:body}, armL:{at:[-c.sh[0],c.sh[1],0],geo:aL}, armR:{at:[c.sh[0],c.sh[1],0],geo:aR},
             legL:{at:[-c.hip[0],c.hip[1],0],geo:lL}, legR:{at:[c.hip[0],c.hip[1],0],geo:lR}},
      decals:[{on:"body",g:f.g,m:art(c.img),p:[0,HY+c.faceY,0]},
              {on:"body",g:plate(c.tag[0],c.tag[1],c.tag[4]||0.25),m:neon(c.name,c.tagC),p:[0,c.tag[2],c.tag[3]],r:[0,0,c.tilt||0]}],
      anim:(m,t)=>{ run(m,t,c.spd,0.65); if(c.extra) c.extra(m,t); }});
  }
  const boot=(L,s,col,trim)=>{ L.limb([0,0,0],[0,-0.28,0],0.13,0.14,col);
    L.add(sph(0.19,14,10),col,{p:[s*0.02,-0.36,0.08],s:[1,0.72,1.35]});
    if(trim) L.add(torus(0.17,0.025,6,20),trim,{p:[s*0.02,-0.43,0.08],r:[Math.PI/2,0,0],s:[1,1.35,1],glow:0.6}); };

  function buildScammers(){
    scammer("rugger",{ name:"RUGGER",img:"images/rugger.webp",iw:690,ih:825,cx:345,cy:360,px:0.0034,
      half:[[0,185],[60,160],[115,105],[165,30],[195,-40],[180,-75],[110,-125],[0,-160]],
      head:[0.86,0.88,0.72],headY:1.82,faceY:-0.06,peak:0.24,hood:0x7a1cf0,rimC:0x3d0a86,rimR:0.06,rim:0xc06bff,
      tag:[1.75,0.55,0.93,0.66,0.22],tagC:"#a030ff",sh:[0.5,1.12],hip:[0.26,0.48],spd:9,
      build(L,y){
        for(const s of [-1,1]){
          L.add(horn([[s*0.50,y+0.58,0.12],[s*0.72,y+0.82,0.14],[s*0.76,y+1.06,0.10],[s*0.60,y+1.30,0.05]],0.17,0.015,14),0x4a2a5e);
          for(let i=0;i<3;i++) L.add(torus(0.155-i*0.032,0.02,6,16),0x9a5cc8,{p:[s*(0.60+i*0.065),y+0.68+i*0.13,0.135],r:[Math.PI/2,s*(0.5-i*0.2),0]});
          L.add(cone(0.24,0.80,4),0x5b4048,{p:[s*1.08,y+0.18,0.05],r:[0,0,-s*1.12],s:[1,1,0.32]});
          L.add(cone(0.15,0.60,4),0x9c3c58,{p:[s*1.05,y+0.17,0.12],r:[0,0,-s*1.12],s:[1,1,0.3]});
        }
        L.add(cloak(0.34,0.78,0.95,9,0.22),0x6a18d8,{p:[0,0.78,0],s:[1,1,0.82]});
        L.add(sph(0.42),0x3a2430,{p:[0,0.85,0],s:[1,1.1,0.85]});
        L.add(torus(0.40,0.10,8,24),0x5512b8,{p:[0,1.20,0.05],r:[Math.PI/2,0,0]}); },
      arm(s,L){ L.limb([0,0,0],[s*0.34,-0.24,0.18],0.17,0.15,0x7a1cf0); L.add(sph(0.15,12,10),0x3a2430,{p:[s*0.42,-0.30,0.24]});
        for(let i=-1;i<2;i++) L.add(cone(0.045,0.2,6),0xe8d8ff,{p:[s*0.45+i*0.09,-0.38,0.36],r:[2.2,0,0]}); },
      leg(s,L){ L.limb([0,0,0],[0,-0.28,0.02],0.15,0.14,0x3a2430); L.add(sph(0.18,12,8),0x3a2430,{p:[0,-0.36,0.10],s:[1,0.6,1.4]});
        for(let i=-1;i<2;i++) L.add(cone(0.04,0.14,6),0xe8d8ff,{p:[i*0.1,-0.40,0.36],r:[1.7,0,0]}); } });

    scammer("kol",{ name:"KOL",img:"images/paid_kol.webp",iw:728,ih:811,cx:418,cy:320,px:0.0034,
      half:[[0,185],[70,172],[130,115],[170,30],[178,-40],[150,-100],[80,-138],[0,-146]],
      head:[0.80,0.90,0.74],headY:1.88,faceY:-0.05,peak:0.16,hood:0xff7a12,rimC:0xffb52e,rimR:0.065,rimGlow:0.25,rim:0xffb060,
      tag:[0.95,0.44,0.98,0.50,0.30],tagC:"#ff7a1f",sh:[0.44,1.18],hip:[0.21,0.46],spd:12,
      build(L){
        L.add(sph(0.46),0x141c2c,{p:[0,0.88,0],s:[1,1.05,0.88]});
        L.add(torus(0.40,0.07,8,24),0xe8932a,{p:[0,0.55,0],r:[Math.PI/2,0,0],s:[1,0.88,1]});
        L.add(torus(0.36,0.09,8,24),0xff7a12,{p:[0,1.24,0.02],r:[Math.PI/2,0,0]});
        L.add(box(0.03,0.62,0.03),0xffc24a,{p:[0,0.86,0.41],glow:0.6}); },
      arm(s,L){ L.limb([0,0,0],[s*0.40,-0.20,0.10],0.17,0.16,0xff7a12); L.add(torus(0.14,0.045,8,18),0xffc24a,{p:[s*0.44,-0.22,0.11],r:[0,Math.PI/2,s*0.45]});
        L.add(sph(0.15,12,10),0x111722,{p:[s*0.54,-0.25,0.14]});
        if(s<0){   // gold megaphone, aimed at the player
          L.add(cyl(0.045,0.045,0.42,10),0x15161c,{p:[-0.56,-0.10,0.18]});
          L.add(cyl(0.10,0.15,0.34,16),0xff7a12,{p:[-0.56,0.20,0.16],r:[Math.PI/2,0,0]});
          L.add(lathe([[0.12,0],[0.17,0.14],[0.27,0.28],[0.42,0.38],[0.44,0.40],[0.40,0.37],[0.24,0.25],[0.02,0.06]],28),0xffb52e,{p:[-0.56,0.20,0.30],r:[Math.PI/2,0,0]});
          L.add(sph(0.08,12,8),0xffe08a,{p:[-0.56,0.20,0.62],glow:0.7});
        } else for(let i=-1;i<2;i++) L.limb([0.60,-0.24,0.16],[0.74,-0.18+i*0.09,0.20],0.045,0.035,0x111722); },
      leg(s,L){ boot(L,s,0x16203a,0xffb52e); } });

    scammer("snake",{ name:"SNAKE",img:"images/snake.webp",iw:600,ih:897,cx:303,cy:320,px:0.0033,
      half:[[0,180],[60,150],[130,75],[172,0],[186,-50],[150,-105],[80,-150],[0,-182]],
      head:[0.80,0.90,0.70],headY:1.88,faceY:0,peak:0.26,hood:0x8a12a8,rimC:0xff5cf0,rimR:0.04,rimGlow:0.8,rim:0xff5cf0,
      tag:[1.15,0.46,1.02,0.53,0.30],tagC:"#ff2bd6",tilt:0.09,sh:[0.42,1.18],hip:[0.21,0.46],spd:8,
      build(L,y){
        L.add(sph(0.48),0x7a1096,{p:[0,0.88,0],s:[1,1.05,0.88]});
        L.add(torus(0.40,0.075,8,24),0x5a0a70,{p:[0,0.55,0],r:[Math.PI/2,0,0],s:[1,0.88,1]});
        L.add(ext([[-0.26,0],[0.26,0],[0.17,0.20],[-0.17,0.20]],0.04,0.01),0x9a1cba,{p:[0,0.60,0.42]});
        for(const s of [-1,1]){ L.limb([s*0.10,1.30,0.42],[s*0.12,1.10,0.49],0.022,0.022,0xffd0fa,{glow:0.6});
          crack(L,[[s*0.50,y+0.45,0.42],[s*0.62,y+0.25,0.42],[s*0.60,y+0.02,0.50]],0xff5cf0);
          crack(L,[[s*0.25,y+0.78,0.28],[s*0.42,y+0.62,0.36],[s*0.50,y+0.45,0.42]],0xff5cf0); }
        // rattling tail curling out behind
        L.add(horn([[0,0.62,-0.35],[0.28,0.32,-0.75],[0.62,0.38,-0.85],[0.80,0.75,-0.72]],0.17,0.03,16),0xb01cd0); },
      arm(s,L){ L.limb([0,0,0],[s*0.40,-0.32,0.10],0.17,0.15,0x8a12a8); L.add(torus(0.13,0.04,8,18),0x5a0a70,{p:[s*0.42,-0.35,0.10],r:[1.1,0,s*0.8]});
        L.add(sph(0.14,12,10),0x3a0648,{p:[s*0.50,-0.42,0.13]}); },
      leg(s,L){ L.limb([0,0,0],[0,-0.26,0],0.18,0.15,0x7a1096); L.add(sph(0.18,14,10),0xe040d8,{p:[s*0.02,-0.36,0.08],s:[1,0.65,1.35]}); },
      extra(m,t){ m.fig.rotation.y=Math.sin(t*4+m.ph)*0.32; m.fig.position.x=Math.sin(t*4+m.ph)*0.08; } });

    scammer("fudster",{ name:"FUDSTER",img:"images/fudster.webp",iw:645,ih:956,cx:320,cy:440,px:0.0032,
      half:[[0,185],[60,140],[130,80],[180,0],[200,-50],[170,-88],[90,-120],[0,-128]],
      head:[0.82,0.88,0.70],headY:1.80,faceY:-0.04,peak:0.28,hood:0x1c2438,rimC:0x0c1220,rimR:0.06,rim:0x58b8ff,rimK:0.6,
      tag:[1.72,0.56,0.95,0.66,0.22],tagC:"#ff2b3c",tilt:0.13,sh:[0.46,1.12],hip:[0.22,0.48],spd:10,
      build(L,y){
        for(const s of [-1,1]){
          const c=[[0.55,0.52],[0.78,0.72],[0.92,0.96],[0.90,1.22],[0.78,1.44]];
          for(let i=0;i<4;i++){ const a=c[i], b=c[i+1], r=0.17-i*0.034;      // segmented lava horns
            L.limb([s*a[0],y+a[1],0.08],[s*(a[0]+(b[0]-a[0])*0.86),y+a[1]+(b[1]-a[1])*0.86,0.08],r,r-0.028,0x7a1a14);
            L.add(torus(r+0.005,0.022,6,16),0xff7a2a,{p:[s*a[0],y+a[1],0.08],r:[Math.PI/2,-s*Math.atan2(b[0]-a[0],b[1]-a[1])*-1,0],glow:1}); }
          L.add(cone(0.055,0.20,8),0xff7a2a,{p:[s*0.75,y+1.50,0.08],r:[0,0,s*0.45],glow:0.8});
          crack(L,[[s*0.15,y+0.90,0.30],[s*0.32,y+0.72,0.40],[s*0.30,y+0.60,0.50],[s*0.50,y+0.42,0.50]],0xff6a2a,0.018);
          crack(L,[[s*0.74,y+0.22,0.28],[s*0.68,y+0.05,0.40],[s*0.72,y-0.12,0.34]],0xff6a2a,0.018);
          crack(L,[[s*0.22,0.72,0.57],[s*0.34,0.50,0.60],[s*0.30,0.30,0.66]],0xff6a2a,0.02); }
        L.add(cloak(0.32,0.72,0.95,8,0.26),0x161c2e,{p:[0,0.80,0],s:[1,1,0.85]});
        L.add(sph(0.40),0x10141f,{p:[0,0.86,0],s:[1,1.1,0.85]});
        L.add(torus(0.40,0.09,8,24),0x242e46,{p:[0,1.20,0.04],r:[Math.PI/2,0,0]}); },
      arm(s,L){ L.limb([0,0,0],[s*0.40,-0.18,0.20],0.16,0.18,0x1c2438); L.add(torus(0.17,0.02,6,18),0xff6a2a,{p:[s*0.42,-0.19,0.21],r:[0,Math.PI/2,0],glow:1});
        for(let i=-1;i<2;i++) L.limb([s*0.48,-0.24,0.26],[s*0.62,-0.30+i*0.08,0.38],0.04,0.025,0xe8e2d4); },
      leg(s,L){ boot(L,s,0x2a1a1c,0xff6a2a); } });
  }

  /* =============================== HAZARDS =============================== */
  function buildHazards(){
    // HODLER — neon diamond face, crystal mohawk, diamond hands
    { const T=0x2ff5e4, D=0x0d1c20, body=new Parts(), y=1.72;
      body.add(sph(0.70,28,20),D,{p:[0,y,0],s:[1,0.92,0.9]});
      const Z=0.60, seg=(a,b,r,z2)=>body.limb([a[0],y+a[1],a[2]||Z],[b[0],y+b[1],b[2]||z2||Z],r||0.026,r||0.026,T,{glow:1});
      const A=[-0.42,0.36,0.50],B=[0.42,0.36,0.50],C=[0.76,0.04,0.40],E=[0,-0.56,0.55],F=[-0.76,0.04,0.40];
      seg(A,B);seg(B,C);seg(C,E);seg(E,F);seg(F,A);
      seg(A,[-0.52,0.06,0.52],0.014);seg([-0.52,0.06,0.52],F,0.014);seg(B,[0.52,0.06,0.52],0.014);seg([0.52,0.06,0.52],C,0.014);
      for(const s of [-1,1]){ for(const k of [-1,1]) body.add(box(0.30,0.065,0.05),0xeafffc,{p:[s*0.24,y+0.09,0.66],r:[0,s*0.3,k*0.78],glow:1});
        body.add(sph(0.16,12,10),D,{p:[s*0.70,y-0.05,-0.02]}); }
      body.add(torus(0.17,0.026,8,18,Math.PI),T,{p:[0,y-0.14,0.65],r:[0.1,0,Math.PI],glow:1});
      [[0,0.95,0],[-0.17,0.74,0.18],[0.17,0.74,-0.18],[-0.32,0.5,0.36],[0.32,0.5,-0.36],[0,0.66,0,-0.2],[0,0.62,0,0.2]].forEach(a=>
        body.add(cone(0.12,a[1],5),0x1fd8cc,{p:[a[0],y+0.55+a[1]/2,a[3]||0],r:[(a[3]||0)*1.2,0,a[2]],glow:0.45}));
      body.add(sph(0.42),0x101a1e,{p:[0,0.86,0],s:[1,1.05,0.85]});
      body.add(torus(0.36,0.06,8,24),0x1a2a30,{p:[0,0.58,0],r:[Math.PI/2,0,0]});
      const [aL,aR]=pair((s,L)=>{ L.limb([0,0,0],[s*0.40,-0.24,0.16],0.15,0.13,0x101a1e); L.add(sph(0.14,12,10),D,{p:[s*0.50,-0.27,0.22]});
        L.add(new THREE.OctahedronGeometry(0.19),0x5cfff2,{p:[s*0.56,0.02,0.28],s:[1,1.15,1],glow:0.55}); });
      const [lL,lR]=pair((s,L)=>boot(L,s,0x0e171b,T));
      def("hodler",{rim:T,rimK:0.75,shadow:[2,1.5],
        parts:{body:{geo:body},armL:{at:[-0.40,1.12,0],geo:aL},armR:{at:[0.40,1.12,0],geo:aR},legL:{at:[-0.2,0.46,0],geo:lL},legR:{at:[0.2,0.46,0],geo:lR}},
        decals:[{on:"body",g:plate(1.25,0.44,0.3),m:neon("HODLER","#17d8c8"),p:[0,0.88,0.47]}],
        anim:(m,t)=>{ run(m,t,6,0.5); m.part.armL.rotation.x=m.part.armR.rotation.x=-0.25+Math.sin(t*6+m.ph)*0.15; }}); }

    // HONEYPOT — jar with dripping honey
    { const body=new Parts();
      body.add(lathe([[0,0.18],[0.66,0.18],[0.86,0.32],[0.90,0.60],[0.90,1.45],[0.82,1.68],[0.70,1.78],[0,1.78]],36),0x2a1650);
      body.add(cyl(0.80,0.80,0.36,36),0x3d2478,{p:[0,2.04,0]}); body.add(torus(0.80,0.05,8,36),0x6a48b8,{p:[0,2.22,0],r:[Math.PI/2,0,0]});
      body.add(cyl(0.78,0.80,0.05,36),0x4c3090,{p:[0,2.24,0]});
      body.add(torus(0.80,0.11,10,36),0xffa21a,{p:[0,1.76,0],r:[Math.PI/2,0,0],glow:0.45});
      for(let i=0;i<11;i++){ const a=i/11*TAU+0.2, L=0.18+((i*7)%5)*0.09, x=Math.sin(a)*0.88, z=Math.cos(a)*0.88;
        body.limb([x,1.72,z],[x*1.02,1.72-L,z*1.02],0.075,0.085,0xffa21a,{glow:0.45}); }
      body.add(sph(0.22,14,10),0xffa21a,{p:[-0.42,2.24,0.30],s:[1,0.5,1],glow:0.45}); body.limb([-0.48,2.22,0.62],[-0.48,1.98,0.70],0.07,0.08,0xffa21a,{glow:0.45});
      body.add(ext([[-0.30,0],[0.30,0],[0,0.52]],0.05,0.03),0x1a1206,{p:[0,1.10,0.88]});
      body.add(ext([[-0.24,0],[0.24,0],[0,0.42]],0.05,0.02),0xffe23a,{p:[0,1.135,0.92],glow:0.8});
      body.add(box(0.055,0.17,0.03),0x1a1206,{p:[0,1.35,0.975]}); body.add(sph(0.034,8,6),0x1a1206,{p:[0,1.21,0.975]});
      body.add(torus(0.88,0.025,6,36),0xffa21a,{p:[0,0.34,0],r:[Math.PI/2,0,0],glow:1});
      const [aL,aR]=pair((s,L)=>{ L.limb([0,0,0],[s*0.26,-0.36,0.10],0.10,0.12,0x2a1650); L.add(sph(0.18,12,10),0x3d2478,{p:[s*0.28,-0.50,0.14]}); });
      const [lL,lR]=pair((s,L)=>{ L.limb([0,0,0],[0,-0.14,0],0.12,0.12,0x2a1650); L.add(sph(0.22,14,10),0x3d2478,{p:[0,-0.18,0.10],s:[1,0.6,1.3]}); });
      def("honeypot",{rim:0xb48cff,shadow:[2.5,2],
        parts:{body:{geo:body},armL:{at:[-0.88,1.25,0],geo:aL},armR:{at:[0.88,1.25,0],geo:aR},legL:{at:[-0.38,0.3,0.1],geo:lL},legR:{at:[0.38,0.3,0.1],geo:lR}},
        decals:[{on:"body",g:plate(1.75,0.56,0.55),m:neon("HONEYPOT","#ff8a1a"),p:[0,0.83,0.97]}],
        anim:(m,t)=>{ run(m,t,7,0.4); }}); }

    // FAKE DROP — sulking gremlin behind a gift box
    { const T=0x35f0ea, D=0x12101c, body=new Parts(), y=1.90;
      body.add(sph(0.66,28,20),D,{p:[0,y,0],s:[1.08,0.98,0.95]});
      for(const s of [-1,1]){ body.add(sph(0.18,12,10),D,{p:[s*0.72,y-0.05,-0.02]});
        body.add(ext([[-0.19,0.13],[0.17,-0.03],[0.13,-0.14],[-0.03,-0.18],[-0.17,-0.08]].map(p=>[-s*p[0],p[1]]).sort(()=>0),0.05,0.015),T,{p:[s*0.27,y-0.02,0.60],r:[0,s*0.42,0],glow:1});
        body.add(sph(0.05,10,8),0x04282c,{p:[s*0.25,y-0.08,0.655]}); }
      body.add(torus(0.12,0.02,6,14,Math.PI),T,{p:[0,y-0.33,0.56],r:[-0.3,0,0],glow:0.7});
      body.add(sph(0.38),D,{p:[0,0.90,-0.12]});
      body.add(box(1.10,0.92,0.85),0x1a1630,{p:[0,0.82,0.28]}); body.add(box(1.22,0.20,0.97),0x272048,{p:[0,1.36,0.28]});
      body.add(box(0.17,1.13,0.99),0x1fc8c4,{p:[0,0.91,0.28],glow:0.35}); body.add(box(1.24,0.06,0.16),0x1fc8c4,{p:[0,1.45,0.28],glow:0.35});
      for(const s of [-1,1]){ body.add(torus(0.17,0.06,8,18),T,{p:[s*0.20,1.56,0.40],r:[0,s*0.4,s*0.5],s:[1.25,0.8,1],glow:0.5});
        body.limb([s*0.05,1.50,0.42],[s*0.28,1.34,0.80],0.05,0.04,T,{glow:0.5}); }
      body.add(sph(0.09,10,8),0xb8fffb,{p:[0,1.54,0.44],glow:0.7});
      const [aL,aR]=pair((s,L)=>{ L.limb([0,0,0],[s*0.30,-0.28,0.24],0.12,0.12,D); L.add(sph(0.15,12,10),0x1c1830,{p:[s*0.26,-0.36,0.42]}); });
      const [lL,lR]=pair((s,L)=>boot(L,s,D,T));
      def("fakedrop",{rim:0x5cc8ff,rimK:0.8,shadow:[2.2,1.8],
        parts:{body:{geo:body},armL:{at:[-0.42,1.16,0],geo:aL},armR:{at:[0.42,1.16,0],geo:aR},legL:{at:[-0.24,0.46,0],geo:lL},legR:{at:[0.24,0.46,0],geo:lR}},
        decals:[{on:"body",g:plate(1.06,0.72,0),m:neon("FAKE\nDROP","#12cfd0"),p:[0,0.83,0.79]}],
        anim:(m,t)=>{ run(m,t,7,0.45); m.part.armL.rotation.x=m.part.armR.rotation.x=0; }}); }
  }

  /* =============================== PICKUPS =============================== */
  function pickup(kind,color,label,L,o){ o=o||{};
    // hovering prize inside a slowly turning neon hoop, name floating underneath
    const hoop=new Parts(); hoop.add(torus(1.02,0.035,8,48),color,{glow:1});
    for(let i=0;i<3;i++) hoop.add(new THREE.OctahedronGeometry(0.10),0xffffff,{p:[Math.cos(i/3*TAU)*1.02,Math.sin(i/3*TAU)*1.02,0],glow:0.9});
    def(kind,{rim:color,rimK:0.5,shadow:[1.7,1.3], parts:{item:{at:[0,1.62,0],geo:L},hoop:{at:[0,1.62,0],geo:hoop}},
      decals:[{on:"root",g:plate(1.7,0.5,0),m:neon(label,color,{size:104}),p:[0,0.40,0.35]}],
      anim:(m,t)=>{ m.fig.position.y=Math.sin(t*3+m.ph)*0.10; m.part.item.rotation.y=o.spin?t*2.4+m.ph:Math.sin(t*2.2+m.ph)*0.75;
        m.part.item.rotation.z=o.tilt||0; m.part.hoop.rotation.set(Math.sin(t*1.3+m.ph)*0.35,Math.cos(t*1.1+m.ph)*0.35,t*1.2); }}); }

  function buildPickups(){
    { const L=new Parts(), s=k=>[[0,0.70],[0.28,0.60],[0.56,0.52],[0.56,0.05],[0.44,-0.30],[0.22,-0.55],[0,-0.70],[-0.22,-0.55],[-0.44,-0.30],[-0.56,0.05],[-0.56,0.52],[-0.28,0.60]].map(p=>[p[0]*k,p[1]*k]);
      L.add(ext(s(1),0.18,0.05),0xd8fff2); L.add(ext(s(0.82),0.28,0.05),0x12b886,{glow:0.35});
      for(const z of [0.20,-0.20]){ L.limb([-0.20,0.0,z],[-0.04,-0.18,z],0.06,0.06,0xffffff,{glow:0.9}); L.limb([-0.04,-0.18,z],[0.24,0.22,z],0.06,0.06,0xffffff,{glow:0.9}); }
      pickup("shield","#2effb0","SHIELD",L); }
    { const L=new Parts(); L.add(sph(0.46,24,18),0xff7a1f,{glow:0.35});
      const ico=new THREE.IcosahedronGeometry(1), P=ico.attributes.position, seen={}, up=V(0,1,0);
      for(let i=0;i<P.count;i++){ const v=V(P.getX(i),P.getY(i),P.getZ(i)).normalize(), k=v.toArray().map(n=>n.toFixed(2)).join(); if(seen[k]) continue; seen[k]=1;
        const g=cone(0.17,0.42,8); turn(g,new THREE.Quaternion().setFromUnitVectors(up,v)); g.translate(v.x*0.58,v.y*0.58,v.z*0.58); L.add(g,0xffd23f,{glow:0.4}); }
      pickup("bomb","#ffd23f","LIQUIDATE",L,{spin:1}); }
    { const L=new Parts(), h=new THREE.Shape(); h.moveTo(0,-0.62); h.bezierCurveTo(-0.95,-0.02,-0.66,0.66,-0.30,0.60); h.bezierCurveTo(-0.10,0.58,0,0.42,0,0.32);
      h.bezierCurveTo(0,0.42,0.10,0.58,0.30,0.60); h.bezierCurveTo(0.66,0.66,0.95,-0.02,0,-0.62);
      L.add(ext(h,0.22,0.10),0xff2b50,{glow:0.35}); L.add(sph(0.10,10,8),0xffe0e6,{p:[-0.30,0.36,0.22],s:[1.2,0.8,0.4],glow:0.8});
      pickup("heart","#ff3b5c","+1 LIFE",L); }
    { const L=new Parts(); for(const s of [-1,1]){ L.add(cyl(0.46,0.46,0.10,24),0x2f8fb0,{p:[0,s*0.62,0]}); L.add(cone(0.38,0.58,20),0x9df6ff,{p:[0,s*0.28,0],r:[s>0?Math.PI:0,0,0],glow:0.4}); }
      for(let i=0;i<3;i++) L.limb([Math.sin(i/3*TAU)*0.40,-0.6,Math.cos(i/3*TAU)*0.40],[Math.sin(i/3*TAU)*0.40,0.6,Math.cos(i/3*TAU)*0.40],0.035,0.035,0xd8fbff);
      pickup("slow","#7df9ff","SLOW-MO",L,{tilt:0.25}); }
    { const L=new Parts(); L.add(cyl(0.66,0.66,0.18,32),0xffc21f,{r:[Math.PI/2,0,0]}); L.add(torus(0.64,0.07,8,32),0xffe58a,{glow:0.3});
      for(const f of [1,-1]){ const z=f*0.13;                       // "×2" embossed on both faces
        for(const k of [-1,1]) L.add(box(0.30,0.08,0.06),0x5a2c00,{p:[f*-0.28,-0.02,z],r:[0,0,k*0.78]});
        [[[0.05,0.16],[0.16,0.27]],[[0.16,0.27],[0.32,0.24]],[[0.32,0.24],[0.36,0.08]],[[0.36,0.08],[0.06,-0.26]],[[0.06,-0.26],[0.40,-0.26]]].forEach(q=>
          L.limb([f*q[0][0],q[0][1],z],[f*q[1][0],q[1][1],z],0.045,0.045,0x5a2c00)); }
      pickup("x2","#ffd23f","DOUBLE",L); }
    { const L=new Parts(); L.add(torus(0.40,0.17,12,24,Math.PI),0xff2bd6,{p:[0,0.10,0],glow:0.2});
      for(const s of [-1,1]){ L.add(cyl(0.17,0.17,0.36,16),0xff2bd6,{p:[s*0.40,-0.08,0],glow:0.2}); L.add(cyl(0.175,0.175,0.22,16),0xf4f4ff,{p:[s*0.40,-0.36,0],glow:0.3}); }
      pickup("magnet","#ff2bd6","MAGNET",L,{tilt:0.3}); }
    { const L=new Parts(); L.add(box(0.62,0.34,0.44),0x39424c,{p:[0,-0.18,-0.20]}); L.add(box(0.16,0.40,0.20),0x20262c,{p:[0,-0.48,-0.26],r:[-0.25,0,0]});
      for(let i=-1;i<2;i++){ L.add(cyl(0.10,0.12,0.85,14),0x707c88,{p:[i*0.32,0.02,0.28],r:[Math.PI/2,0,i*-0.22]});
        L.add(torus(0.10,0.04,8,16),0xc0ff3a,{p:[i*0.41,0.02,0.70],r:[0,i*0.22,0],glow:1}); }
      pickup("tri","#c0ff3a","TRI-CANNON",L); }
    { const L=new Parts(); rocketShape(L,1); pickup("rocketpk","#ff8a3a","ROCKETS",L,{tilt:0.5}); }
  }
  /* upright rocket, nose +y, about 1.4 tall */
  function rocketShape(L){
    L.add(lathe([[0,-0.52],[0.20,-0.52],[0.26,-0.20],[0.25,0.20],[0.17,0.50],[0,0.78]],20),0xf2f2fa);
    L.add(lathe([[0.205,0.38],[0.17,0.50],[0.09,0.67],[0,0.80]],20),0xff3b3b); L.add(torus(0.10,0.03,8,16),0x3a4660,{p:[0,0.16,0.24]}); L.add(sph(0.09,12,8),0x7de8ff,{p:[0,0.16,0.21],glow:0.6});
    for(let i=0;i<3;i++) L.add(ext([[0.16,-0.18],[0.46,-0.52],[0.46,-0.70],[0.16,-0.50]],0.05,0.01),0xff5a2a,{r:[0,i/3*TAU+0.5,0]});
    L.add(cone(0.15,0.42,12),0xffc23a,{p:[0,-0.72,0],r:[Math.PI,0,0],glow:1}); }

  /* ============================= PROJECTILES ============================= */
  function buildProjectiles(){
    { const L=new Parts(); L.add(box(0.66,1.42,0.66),0xe8142c,{glow:0.40}); L.add(box(0.10,2.36,0.10),0xff5a6e,{glow:0.8});
      for(const s of [-1,1]) L.add(box(0.72,0.07,0.72),0xff9aa8,{p:[0,s*0.70,0],glow:0.9});
      def("candle",{rim:0xff8090,shadow:[1.2,0.9],parts:{body:{geo:L}},anim:(m,t)=>{ m.fig.rotation.set(0.25,t*6+m.ph,Math.sin(t*5+m.ph)*0.18); }}); }
    { const L=new Parts(); rocketShape(L); const g=new Parts(); L.l.forEach(q=>{ q.g.rotateX(-Math.PI/2); g.l.push(q); });
      def("rocket",{rim:0xffb060,shadow:[0.9,1.3],parts:{body:{geo:g}},anim:(m,t)=>{ m.fig.rotation.z=t*9; }}); }
    { const L=new Parts(); L.add(sph(0.10,8,6),0xffe27a,{s:[1,1,6],glow:1}); def("bullet",{rim:0xffd23f,parts:{body:{geo:L}}}); }
    const words=H.promoWords||["SOON™"];
    words.forEach((w,i)=>{ const L=new Parts(), r=0.22, X=1.0, Y=0.52, s=new THREE.Shape();
      s.moveTo(-X+r,-Y); s.lineTo(-0.2,-Y); s.lineTo(0,-Y-0.36); s.lineTo(0.2,-Y); s.lineTo(X-r,-Y); s.quadraticCurveTo(X,-Y,X,-Y+r); s.lineTo(X,Y-r); s.quadraticCurveTo(X,Y,X-r,Y);
      s.lineTo(-X+r,Y); s.quadraticCurveTo(-X,Y,-X,Y-r); s.lineTo(-X,-Y+r); s.quadraticCurveTo(-X,-Y,-X+r,-Y);
      L.add(ext(s,0.20,0.07),0x8b5cff,{glow:0.75}); const k=ext(s,0.36,0.02); k.scale(0.90,0.84,1); L.add(k,0x160c38);
      def("promo"+i,{rim:0x8b5cff,shadow:[1.8,0.9],parts:{body:{geo:L}},decals:[{on:"body",g:plate(1.7,0.60,0),m:neon(w,"#8b5cff",{solid:1,fill:"#efe6ff",size:110}),p:[0,0,0.22]}],
        anim:(m,t)=>{ m.fig.rotation.set(Math.sin(t*4+m.ph)*0.12,Math.sin(t*3+m.ph)*0.40,Math.sin(t*5+m.ph)*0.10); }}); });
  }

  /* =============================== RUG BOSS =============================== */
  function wheel(L,r,w,col,hub,lugs){
    L.add(torus(r*0.70,r*0.30,10,28),col,{r:[0,Math.PI/2,0],s:[1,1,1]}); L.add(cyl(r*0.97,r*0.97,w*0.80,28),col,{r:[0,0,Math.PI/2]});
    for(let i=0;i<lugs;i++){ const a=i/lugs*TAU; for(const s of [-1,1]) L.add(box(w*0.48,r*0.10,r*0.17),0x3a3f46,{p:[s*w*0.23,Math.cos(a+s*0.1)*r,Math.sin(a+s*0.1)*r],r:[a+s*0.1,s*0.35,0]}); }
    for(const s of [-1,1]){ L.add(cyl(r*0.48,r*0.48,0.04,20),hub,{p:[s*w*0.42,0,0],r:[0,0,Math.PI/2]});
      for(let i=0;i<5;i++) L.add(box(0.05,r*0.40,r*0.10),0x14161a,{p:[s*(w*0.42+0.02),Math.cos(i/5*TAU)*r*0.26,Math.sin(i/5*TAU)*r*0.26],r:[i/5*TAU,0,0]}); } }
  function buildBoss(){
    const P=0xff4fe6, R=0xc81e48, U=0x6a1a86, K=0x3a1248, truck=new Parts(), kj=new Parts(), y=5.0;
    // --- monster truck, tailgate towards the camera
    truck.add(box(3.1,0.30,4.6),0x1c1e26,{p:[0,1.75,-1.2]}); truck.add(box(0.22,0.80,2.6),0x262a36,{p:[-1.46,2.25,-0.2]}); truck.add(box(0.22,0.80,2.6),0x262a36,{p:[1.46,2.25,-0.2]});
    truck.add(box(3.1,0.66,0.18),0x2c3140,{p:[0,2.18,1.05]}); truck.add(box(2.9,1.75,1.7),0x20242f,{p:[0,2.75,-2.4]}); truck.add(box(2.6,0.75,0.06),0x51307a,{p:[0,3.10,-1.53],glow:0.4});
    truck.add(box(2.9,0.75,1.5),0x262a36,{p:[0,2.25,-3.7]});
    truck.add(box(3.5,0.36,0.34),0x8a90a0,{p:[0,1.50,1.22]}); truck.add(box(0.9,0.22,0.05),0x15171d,{p:[0,1.52,1.41]});
    for(const s of [-1,1]){ truck.add(box(0.26,0.62,0.12),0xff2436,{p:[s*1.42,2.28,1.12],glow:1}); truck.add(box(0.26,0.14,0.14),0xffd0a0,{p:[s*1.42,1.92,1.12],glow:0.9});
      truck.limb([s*1.52,2.65,0.9],[s*1.52,3.35,0.4],0.07,0.07,0x8a90a0); truck.limb([s*1.52,3.35,0.4],[s*1.52,3.35,-1.4],0.07,0.07,0x8a90a0);
      truck.add(box(0.95,0.16,1.7),0x262a36,{p:[s*1.95,2.18,0]}); truck.add(box(0.95,0.16,1.7),0x262a36,{p:[s*1.95,2.18,-3.1]});
      truck.limb([s*0.7,1.7,0.6],[s*1.5,1.0,0],0.08,0.08,0xffd23f); truck.add(cyl(0.12,0.12,0.7,12),0x9aa0b0,{p:[s*0.75,1.25,1.15],r:[Math.PI/2,0,0]}); }
    truck.add(cyl(0.13,0.13,3.4,12),0x50545e,{p:[0,0.98,0],r:[0,0,Math.PI/2]}); truck.add(cyl(0.13,0.13,3.4,12),0x50545e,{p:[0,0.98,-3.1],r:[0,0,Math.PI/2]}); truck.add(sph(0.36,14,10),0x3a3e48,{p:[0,0.98,0]});
    const wh=()=>{ const L=new Parts(); wheel(L,0.98,0.95,0x16181c,0x8a2a4a,16); return L; };
    // --- kaiju standing in the bed
    const f=face([[0,150],[90,140],[160,95],[205,20],[205,-60],[165,-120],[90,-155],[0,-165]],0.0052,316,255,632,876,[1.32,1.12,1.10],0.03);
    kj.add(sph(1,30,22),K,{p:[0,y,0],s:[1.32,1.12,1.10]});
    kj.add(f.rim(0.07),R,{p:[0,y,0]});
    kj.add(sph(1.15,26,18),K,{p:[0,3.10,-0.05],s:[1.08,1.10,0.85]});
    for(let i=0;i<5;i++) kj.add(torus(0.98-i*0.05,0.09,6,30),i%2?U:R,{p:[0,3.86-i*0.32,-0.02],r:[Math.PI/2,0,0],s:[1.06+i*0.02,0.86,1]});
    for(const s of [-1,1]){
      kj.add(horn([[s*0.80,y+0.70,0],[s*1.45,y+0.85,0.05],[s*1.78,y+1.30,0.12],[s*1.62,y+1.92,0.20]],0.34,0.02,18),U);
      for(let i=0;i<3;i++) kj.add(torus(0.33-i*0.05,0.035,6,18),P,{p:[s*(1.02+i*0.24),y+0.745+i*0.08,0.02],r:[0,Math.PI/2,s*(0.25+i*0.2)],glow:0.6});
      [[1.28,0.10,0.9],[1.26,-0.30,1.3],[1.05,-0.68,1.8]].forEach(q=>kj.add(cone(0.16,0.62,6),0x9a34c8,{p:[s*(q[0]+0.12),y+q[1],0.1],r:[0,0,-s*(q[2]+0.45)]}));
      [[1.05,4.02,0.5],[1.35,3.82,0.9],[1.52,3.52,1.3]].forEach(q=>kj.add(cone(0.20,0.72,6),P,{p:[s*q[0],q[1],-0.05],r:[0,0,-s*q[2]],glow:0.35}));
      kj.limb([s*0.55,2.5,0.1],[s*0.62,1.95,0.3],0.42,0.40,U); }
    for(let i=0;i<9;i++){ const a=(i-4)*0.32, q=i%2?0.42:0.62; kj.add(cone(0.17,q,5),i%2?0xff3b6a:P,{p:[Math.sin(a)*0.9,y+Math.cos(a)*1.10,0.35-Math.abs(i-4)*0.06],r:[0.35,0,-a],glow:0.3}); }
    for(let i=0;i<6;i++) kj.add(cone(0.24,0.8,4),R,{p:[0,5.9-i*0.62,-0.75-Math.sin(i/5*Math.PI)*0.35],r:[-0.9-i*0.12,0,0]});
    const [aL,aR]=pair((s,L)=>{ L.limb([0,0,0],[s*0.62,-0.75,0.30],0.40,0.34,U); L.limb([s*0.62,-0.75,0.30],[s*0.40,-1.42,0.95],0.34,0.28,U);
      for(let i=0;i<4;i++) L.add(torus(0.42-i*0.02,0.075,6,18),i%2?0x8a2ab0:R,{p:[s*(0.10+i*0.15),-0.12-i*0.18,0.05+i*0.07],r:[Math.PI/2-0.3,s*0.65,0]});
      L.add(sph(0.36,14,10),K,{p:[s*0.36,-1.50,1.05]}); for(let i=-1;i<2;i++) L.add(cone(0.08,0.36,6),0xff9cf4,{p:[s*0.36+i*0.20,-1.62,1.36],r:[2.1,0,0],glow:0.4}); });
    def("rugboss",{boss:1,rim:P,rimK:0.55,shadow:[6.2,5.5],
      parts:{truck:{geo:truck},kaiju:{geo:kj},armL:{at:[-1.05,3.75,0],geo:aL},armR:{at:[1.05,3.75,0],geo:aR},
        w0:{at:[-1.98,0.98,0],geo:wh()},w1:{at:[1.98,0.98,0],geo:wh()},w2:{at:[-1.98,0.98,-3.1],geo:wh()},w3:{at:[1.98,0.98,-3.1],geo:wh()}},
      decals:[{on:"kaiju",g:f.g,m:art("images/rug_boss.webp"),p:[0,y,0]},{on:"kaiju",g:plate(2.05,1.2,0.20),m:neon("RUG\nBOSS","#ff3df0",{fill:"#ffd8ff"}),p:[0,3.10,1.12]}],
      anim:(m,t,dt)=>{ const k=m.part, r=(state.running?state.speed:4)*dt*2.2; for(const w of [k.w0,k.w1,k.w2,k.w3]) w.rotation.x-=r;
        k.kaiju.rotation.z=Math.sin(t*3.1)*0.05; k.kaiju.rotation.y=Math.sin(t*1.7)*0.14; k.kaiju.position.y=Math.abs(Math.sin(t*6))*0.07;
        k.armL.rotation.x=-0.35+Math.sin(t*6)*0.45; k.armR.rotation.x=-0.35-Math.sin(t*6)*0.45; k.truck.rotation.z=Math.sin(t*9)*0.012; }});
    const W={w0:{at:[-1.98,0.98,0],geo:wh()},w1:{at:[1.98,0.98,0],geo:wh()},w2:{at:[-1.98,0.98,-3.1],geo:wh()},w3:{at:[1.98,0.98,-3.1],geo:wh()}}, W2={}; for(const n in W) W2[n]={at:W[n].at,geo:wh()};
    const roll=(m,dt)=>{ const r=(state.running?state.speed:4)*dt*2.2; for(const n of ["w0","w1","w2","w3"]) m.part[n].rotation.x-=r; };
    // --- LIQUIDATOR: war robot with a laser cannon on each shoulder. __laser (0..1) is the charge.
    { const S=0x39424f, D=0x161b24, X=0xff2a3c, b=new Parts(), h=new Parts();
      b.add(box(2.3,1.7,1.5),S,{p:[0,3.05,-0.1]}); b.add(box(1.7,0.75,0.20),D,{p:[0,3.20,0.70]}); b.add(box(1.5,0.55,1.1),D,{p:[0,2.05,-0.1]}); b.add(cyl(0.34,0.34,0.14,24),X,{p:[0,2.42,0.70],r:[Math.PI/2,0,0],glow:1});
      for(const s of [-1,1]){ b.add(box(0.80,0.62,1.15),S,{p:[s*1.55,3.72,-0.05],r:[0,0,-s*0.18]}); b.add(box(0.84,0.09,1.19),X,{p:[s*1.55,3.52,-0.05],r:[0,0,-s*0.18],glow:0.9});
        b.limb([s*1.60,3.35,0],[s*1.85,2.55,0.45],0.22,0.26,D); b.add(box(0.56,0.52,0.72),S,{p:[s*1.85,2.35,0.62]}); for(const k of [-1,0,1]) b.add(cone(0.075,0.34,6),X,{p:[s*1.85+k*0.17,2.24,1.10],r:[Math.PI/2,0,0],glow:0.5});
        for(let i=0;i<3;i++) b.add(box(0.05,0.07,0.9),X,{p:[s*1.17,2.65+i*0.26,-0.1],glow:0.7}); }
      h.add(box(1.45,1.05,1.20),S); h.add(box(1.18,0.30,0.16),D,{p:[0,0.12,0.58]}); h.add(box(1.04,0.15,0.10),X,{p:[0,0.12,0.67],glow:1}); h.add(box(0.95,0.26,0.16),D,{p:[0,-0.34,0.58]}); for(let i=-2;i<3;i++) h.add(box(0.09,0.20,0.06),0xaab4c4,{p:[i*0.18,-0.34,0.67]});
      h.add(box(1.0,0.12,1.0),D,{p:[0,0.58,0]}); for(const s of [-1,1]){ h.add(cyl(0.20,0.20,0.14,16),D,{p:[s*0.79,0,0],r:[0,0,Math.PI/2]}); h.limb([s*0.55,0.5,-0.2],[s*0.80,1.30,-0.45],0.05,0.025,0xaab4c4); h.add(sph(0.09,10,8),X,{p:[s*0.80,1.33,-0.45],glow:1}); }
      const gun=()=>{ const L=new Parts(); L.add(box(0.72,0.62,1.3),D,{p:[0,0,-0.2]}); L.add(cyl(0.25,0.30,1.5,18),S,{p:[0,0,0.95],r:[Math.PI/2,0,0]}); for(let i=0;i<3;i++) L.add(torus(0.31,0.045,8,22),X,{p:[0,0,0.55+i*0.38],glow:0.9}); L.add(cyl(0.19,0.19,0.05,18),0xffd0d4,{p:[0,0,1.71],r:[Math.PI/2,0,0],glow:1}); return L; };
      def("liqboss",{boss:1,rim:X,rimK:0.6,shadow:[6.2,5.5],parts:Object.assign({truck:{geo:truck},kaiju:{geo:b},head:{at:[0,4.60,0.05],geo:h},gunL:{at:[-1.62,4.50,0],geo:gun()},gunR:{at:[1.62,4.50,0],geo:gun()}},W),
        decals:[{on:"kaiju",g:plate(1.62,0.70,0),m:neon("LIQUIDATED","#ff2a3c",{fill:"#ffe0e2"}),p:[0,3.20,0.82]}],
        anim:(m,t,dt)=>{ roll(m,dt); const k=m.part,c=window.__laser||0; k.head.rotation.y=Math.sin(t*1.3)*0.35*(1-c); k.kaiju.position.y=Math.abs(Math.sin(t*5))*0.04; for(const g of [k.gunL,k.gunR]){ g.rotation.x=0.18+c*0.12; g.position.z=c>0.96?-0.35:c*0.12; g.rotation.z=c*Math.sin(t*60)*0.03; } }}); }
    // --- WHALE DUMPER: a fat blue whale in a gold chain, dumping rows of red candles
    { const B=0x2f7fd0, D=0x1c5596, Y=0xffc02a, b=new Parts();
      b.add(sph(1,34,26),B,{p:[0,3.95,-0.35],s:[1.95,1.95,1.60]}); b.add(sph(1,30,22),0xd8ecfa,{p:[0,3.35,0.0],s:[1.62,1.35,1.42]}); for(let i=-3;i<4;i++) b.add(horn([[i*0.36,3.50,1.38-Math.abs(i)*0.10],[i*0.37,2.95,1.36-Math.abs(i)*0.10],[i*0.34,2.40,1.02-Math.abs(i)*0.09]],0.026,0.018,10),0x8fb4d2);
      b.add(horn([[-1.30,4.05,0.98],[-0.65,3.72,1.36],[0,3.62,1.46],[0.65,3.72,1.36],[1.30,4.05,0.98]],0.055,0.055,24),0x0d2745);
      for(const s of [-1,1]){ b.add(sph(0.33,18,14),0xffffff,{p:[s*0.80,4.62,0.98],s:[1,1.05,0.6]}); b.add(sph(0.16,14,10),0x0a0f1c,{p:[s*0.72,4.60,1.20],s:[1,1.1,0.5]}); b.add(box(0.74,0.17,0.22),D,{p:[s*0.80,4.96,1.08],r:[0.1,s*0.25,s*0.38]}); }
      for(let i=0;i<=16;i++){ const a=(i/16-0.5)*2.5; b.add(torus(0.125,0.045,6,12),Y,{p:[Math.sin(a)*1.68,3.22-Math.cos(a)*0.55+0.35,Math.cos(a)*1.42],r:[0,a,i%2?0.5:-0.5],glow:0.2}); } b.add(cyl(0.40,0.40,0.12,28),Y,{p:[0,2.68,1.50],r:[Math.PI/2-0.1,0,0],glow:0.25});
      b.add(cyl(0.95,0.95,0.09,28),0x0b0b12,{p:[0,5.72,-0.35]}); b.add(cyl(0.60,0.56,0.95,28),0x0b0b12,{p:[0,6.18,-0.35]}); b.add(cyl(0.61,0.61,0.18,28),Y,{p:[0,5.86,-0.35],glow:0.3});
      const fin=pair((s,L)=>{ L.add(sph(1,18,12),D,{p:[s*0.62,-0.42,0.18],s:[0.78,0.20,0.42],r:[0,0,-s*0.62]}); }), tail=new Parts(); tail.limb([0,0,0],[0,1.5,-0.5],0.55,0.24,B); for(const s of [-1,1]) tail.add(sph(1,18,12),D,{p:[s*0.72,1.82,-0.55],s:[0.86,0.18,0.44],r:[0,0,s*0.42]});
      def("whaleboss",{boss:1,rim:0x5cc8ff,rimK:0.55,shadow:[6.2,5.5],parts:Object.assign({truck:{geo:truck},kaiju:{geo:b},armL:{at:[-1.72,3.75,0.2],geo:fin[0]},armR:{at:[1.72,3.75,0.2],geo:fin[1]},tail:{at:[0,3.5,-1.7],geo:tail}},W2),
        decals:[{on:"kaiju",g:new THREE.CircleGeometry(0.34,28),m:neon("$","#a86a00",{fill:"#5a3500",solid:1,h:512,size:420}),p:[0,2.69,1.575],r:[-0.1,0,0]}],
        anim:(m,t,dt)=>{ roll(m,dt); const k=m.part, d=window.__dump||0; k.kaiju.rotation.z=Math.sin(t*2.6)*0.06; k.kaiju.position.y=Math.abs(Math.sin(t*4))*0.08-d*0.35; k.armL.rotation.z=-0.2-d*1.3+Math.sin(t*5)*0.2; k.armR.rotation.z=0.2+d*1.3-Math.sin(t*5)*0.2; k.tail.rotation.x=Math.sin(t*3)*0.12; }}); }
  }

  /* ================================ XRIDER ================================
   * Seen from behind, so forward is -z. The rider is a sculpted mesh (tools/sculpt-rider.js ->
   * models/rider.bin) with close-ups from the character sheet
   * (images/rider-atlas.webp: three head views, brush logo, X patch, shoe) placed on it. Green paint is
   * recoloured by the equipped skin; the eyes keep their own colour. */
  let rider=null;
  const metal=(stops,hi)=>{ const S=128,c=document.createElement("canvas"); c.width=c.height=S; const x=c.getContext("2d"), g=x.createLinearGradient(0,0,0,S);
    stops.forEach(q=>g.addColorStop(q[0],q[1])); x.fillStyle=g; x.fillRect(0,0,S,S);
    if(hi>.9){ const v=x.createLinearGradient(0,0,S,0); [[.10,0],[.27,.75],[.36,.85],[.50,.12],[.78,0],[.88,.40],[.96,0]].forEach(q=>v.addColorStop(q[0],"rgba(214,222,228,"+q[1]+")")); x.fillStyle=v; x.fillRect(0,S*.22,S,S*.56); }   // side streaks, so upright tubes shine too
    const h=x.createRadialGradient(44,30,1,44,30,24); h.addColorStop(0,"rgba(255,255,255,"+hi+")"); h.addColorStop(1,"rgba(255,255,255,0)"); x.fillStyle=h; x.fillRect(0,0,S,S);
    const t=new THREE.CanvasTexture(c); t.encoding=THREE.sRGBEncoding; return new THREE.MeshMatcapMaterial({matcap:t,side:THREE.DoubleSide}); };
  const chrome=metal([[0,"#f0f4f6"],[.17,"#a4acb2"],[.35,"#363b40"],[.47,"#08090b"],[.56,"#17171b"],[.66,"#868c92"],[.76,"#33363b"],[1,"#070809"]],.95), gun=metal([[0,"#4a5053"],[.26,"#1c2022"],[.50,"#08090a"],[.68,"#15181a"],[1,"#040505"]],.60);
  /* Grid surface f(u,v)->[x,y,z], u and v in 0..1. */
  function surf(nu,nv,f){ const p=[],ix=[]; for(let j=0;j<=nv;j++) for(let i=0;i<=nu;i++) p.push(...f(i/nu,j/nv));
    for(let j=0;j<nv;j++) for(let i=0;i<nu;i++){ const a=j*(nu+1)+i,b=a+1,c=a+nu+1; ix.push(a,b,c,b,c+1,c); }
    const g=new THREE.BufferGeometry(); g.setAttribute("position",new THREE.Float32BufferAttribute(p,3)); g.setIndex(ix); g.computeVertexNormals(); return g; }
  /* Fat street tyre with cut chevron grooves, axle along x. */
  function tyre(r,w){ const n=22; return surf(176,26,(a,v)=>{ const u=v*2-1, s=Math.abs(u), A=-a*TAU, f=(a*n+s*0.95)%1;
      let R=r*(1-0.10*Math.pow(s,2.4)-0.30*Math.pow(Math.max(0,s-0.72)/0.28,1.6)); if(s>0.10&&s<0.80&&f<0.20) R-=0.024;
      const x=w/2*Math.sin(Math.min(1,s*1.12)*Math.PI/2)*Math.sign(u)*(s>0.9?1-(s-0.9)*1.2:1); return [x,Math.cos(A)*R,Math.sin(A)*R]; }); }
  function rims(r,w){ const G=new Parts(); for(const s of [-1,1]){ G.add(torus(r*0.63,r*0.055,8,36),0,{p:[s*w*0.40,0,0],r:[0,Math.PI/2,0]});
      for(let i=0;i<7;i++){ const a=i/7*TAU; G.limb([s*w*0.30,0,0],[s*w*0.38,Math.cos(a)*r*0.62,Math.sin(a)*r*0.62],r*0.065,r*0.045,0); } }
    G.add(cyl(r*0.17,r*0.17,w*0.95,18),0,{r:[0,0,Math.PI/2]}); for(const s of [-1,1]) G.add(torus(r*0.42,r*0.07,4,40),0,{p:[s*w*0.44,0,0],r:[0,Math.PI/2,0]}); return G.bake(); }
  /* One mohawk scale: diamond section, swept backwards, dark root to bright tip. */
  function blade(o,up,bk,len,w,t,lean){ const N=6,p=[],c=[],ring=[]; for(let i=0;i<=N;i++){ const s=i/N, k=(1-s)*(1+0.35*Math.sin(s*Math.PI)), q=o.clone().addScaledVector(up,len*s-0.05).addScaledVector(bk,len*0.12*s*s); q.x+=lean*len*s;
      ring.push([q.clone().addScaledVector(bk,-w*k),q.clone().setX(q.x+t*k),q.clone().addScaledVector(bk,w*k),q.clone().setX(q.x-t*k)]); }
    const put=(v,s)=>{ p.push(v.x,v.y,v.z); const b=0.16+0.84*Math.pow(s,1.5); c.push(b,b,b); };
    for(let i=0;i<N;i++) for(let j=0;j<4;j++){ const a=ring[i][j],b=ring[i][(j+1)%4],d=ring[i+1][j],e=ring[i+1][(j+1)%4],s=i/N,u=(i+1)/N; put(a,s);put(d,u);put(b,s); put(b,s);put(d,u);put(e,u); }
    const g=new THREE.BufferGeometry(); g.setAttribute("position",new THREE.Float32BufferAttribute(p,3)); g.setAttribute("color",new THREE.Float32BufferAttribute(c,3)); g.computeVertexNormals(); return g; }

  /* Skin of the sculpt: baked colour + occlusion, with the paintings laid over it. */
  function skinMaterial(tint){
    const atlas={value:new THREE.DataTexture(new Uint8Array(4),1,1)};
    texLoader.load("images/rider-atlas.webp",t=>{ t.anisotropy=4; atlas.value=t; try{ renderer.initTexture(t); }catch(_){} });
    const m=new THREE.MeshPhongMaterial({vertexColors:true,shininess:15,specular:0x121413});
    m.onBeforeCompile=sh=>{ sh.uniforms.tAtlas=atlas; sh.uniforms.uTint={value:tint};
      sh.vertexShader="attribute float aHead; varying float oH; varying vec3 oP,oN;\n"+sh.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\noP=position; oN=normal; oH=aHead;");
      sh.fragmentShader="varying float oH; varying vec3 oP,oN; uniform sampler2D tAtlas; uniform vec3 uTint;\n// p: sheet pixel, r: its rectangle in the atlas, o: crop origin on the sheet, k: crop scale\nvec3 pick(vec2 p,vec4 r,vec2 o,float k){ vec2 a=clamp(r.xy+(p-o)*k,r.xy+1.5,r.zw-1.5); return pow(texture2D(tAtlas,vec2(a.x/1024.,1.-a.y/1260.)).rgb,vec3(2.2)); }\n"+sh.fragmentShader
        .replace("#include <color_fragment>",`#include <color_fragment>
          vec3 paint=vec3(0.); {
            bool hd=oH>.75, sh=oH>.3&&oH<=.75&&oP.y<.9; vec3 c=vec3(0.); float cov=0., keep=0.;
            if(hd){                                   // head: three matched views, chosen by the ellipsoid's own normal (the side view is mirrored before its own eye)
              vec3 q=oP-vec3(0.,2.305,-.648), N=normalize(q/vec3(.25,.22,.255));
              vec3 F=pick(vec2(1089.-q.x/.00685,543.-q.y/.0066),vec4(0.,0.,486.,435.),vec2(1008.,455.),3.);
              vec3 B=pick(vec2(1444.+q.x/.0078,530.-q.y/.0074),vec4(500.,0.,944.,435.),vec2(1370.,455.),3.);
              vec3 S=pick(vec2(1292.-abs(-16.-q.z/.00815),531.-q.y/.00825),vec4(0.,440.,420.,875.),vec2(1205.,455.),3.);
              F=mix(F,vec3(F.b),smoothstep(.25,.28,q.y)); B=mix(B,vec3(B.b),smoothstep(.0,.03,B.g-B.b)); S=mix(S,vec3(S.b),smoothstep(.30,.36,length(q.yz*vec2(1.05,1.))));  // painted mohawk -> scale; the real one is geometry
              float wf=smoothstep(.42,.54,-N.z), wb=smoothstep(.45,.62,N.z); c=mix(mix(S,B,wb),F,wf)*1.35+.003; cov=1.-smoothstep(.72,.90,N.y);
              keep=wf*step(1.98,oP.y)*step(oP.y,2.44); }
            else if(sh){ float u=abs(oP.x)-.67, w=oP.z+1.14, a=u*.2-w*.98; vec2 k=vec2(1253.,978.)-a/.00494*vec2(.973,-.229)-(oP.y-.35)/.00494*vec2(.229,.973);
              c=pick(k,vec4(430.,440.,946.,896.),vec2(1168.,850.),3.)*1.7+.003; cov=smoothstep(.35,.60,abs(oN.x))*(1.-smoothstep(.66,.74,oP.y)); }
            else {
              vec2 l=vec2(1437.5+oP.x/.0040,902.-(oP.y-1.535)/.0040); vec3 L=pick(l,vec4(0.,900.,385.,1252.),vec2(1350.,840.),2.2); float m=smoothstep(.06,.22,L.g)*smoothstep(.30,.50,oN.z)*step(abs(oP.x),.36)*step(abs(oP.y-1.535),.25)*step(-.45,oP.z);
              vec3 d=vec3(abs(oP.x),oP.yz)-vec3(.56,1.78,-.60); vec2 e=vec2(dot(d,vec3(.698,-.140,-.702)),dot(d,vec3(-.386,.756,-.528)));   // X patch on the upper sleeve
              vec3 P=pick(vec2(1474.,979.)+e*vec2(1.,-1.)/.0056,vec4(400.,900.,528.,1052.),vec2(1458.,960.),4.); float n=smoothstep(.06,.25,P.g)*step(max(abs(e.x),abs(e.y)),.088)*smoothstep(.2,.5,dot(vec3(abs(oN.x)*sign(oN.x*oP.x),oN.yz),vec3(.605,.640,.474)));
              c=mix(P,L,m); cov=max(m,n); }
            float g=smoothstep(.015,.10,c.g-max(c.r*mix(1.,.9,keep),c.b))*cov, lum=max(c.r,c.g);
            diffuseColor.rgb=mix(diffuseColor.rgb,c,cov); vec3 gc=mix(uTint*lum,c,keep); diffuseColor.rgb=mix(diffuseColor.rgb,gc,g); paint+=gc*g*mix(.45,.75,keep);
          }`)
        .replace("#include <specularmap_fragment>","#include <specularmap_fragment>\nif(oH>.75) specularStrength*=.18;")
        .replace("#include <emissivemap_fragment>","#include <emissivemap_fragment>\ntotalEmissiveRadiance+=paint+uTint*.13*pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),3.);"); };
    m.customProgramCacheKey=()=>"xz-rider"; return m; }
  function loadSculpt(m,mat){
    const low=window.matchMedia("(pointer:coarse)").matches;      // phones: about half the triangles
    fetch("models/rider"+(low?"-lo":"")+".bin?v=4").then(r=>{ if(!r.ok) throw new Error("rider mesh "+r.status); return r.arrayBuffer(); }).then(b=>{
      const h=new DataView(b), n=h.getUint32(0,true), ni=h.getUint32(4,true), S=h.getFloat32(8,true), q=new Int16Array(b,12,n*3), p=new Float32Array(n*3), g=new THREE.BufferGeometry();
      for(let i=0;i<p.length;i++) p[i]=q[i]*S; const raw=new Uint8Array(b,12+n*9,n*4), c=new Float32Array(n*3), hd=new Float32Array(n);
      for(let i=0;i<n;i++){ hd[i]=raw[i*4+3]/255; for(let k=0;k<3;k++) { const v=Math.pow(raw[i*4+k]/255,2.2); c[i*3+k]=hd[i]>.75?v:v/(1+v*14); } }
      g.setAttribute("position",new THREE.BufferAttribute(p,3)); g.setAttribute("normal",new THREE.BufferAttribute(new Int8Array(b,12+n*6,n*3),3,true)); g.setAttribute("color",new THREE.BufferAttribute(c,3)); g.setAttribute("aHead",new THREE.BufferAttribute(hd,1));
      const at=12+n*13; g.setIndex(new THREE.BufferAttribute(new Uint16Array(b.slice(at+at%2,at+at%2+ni*2)),1)); m.fig.add(m.body=new THREE.Mesh(g,mat));
    }).catch(e=>{ console.error("[models3d] rider mesh, using the flat rider",e); m.fig.visible=false; player.layers.set(0); }); }

  function buildRider(){
    // Laid out from the sheet's side view: 1 px = 0.0088, road at px y 366, rear axle at px x 850 = z 0.10.
    const K=0x15181a, K2=0x0c0e0f, L=new Parts(), T=new Parts(), C=new Parts(), G=new Parts(), w1=new Parts(), w2=new Parts(), RZ=0.10, FZ=-1.90, R1=0.54, R2=0.53;
    w1.add(tyre(R1,0.60),0x191b1d); w2.add(tyre(R2,0.46),0x191b1d);
    // --- fenders, seat, tank, frame
    const fender=(cz,cy,r,w,a0,a1)=>surf(14,34,(u,v)=>{ const s=u*2-1,a=a0+(a1-a0)*v,R=r-0.09*Math.pow(Math.abs(s),3); return [s*w/2*(1-0.25*Math.pow(Math.abs(v*2-1),6)),cy+Math.cos(a)*R,cz+Math.sin(a)*R]; });
    G.add(fender(RZ,R1,0.655,0.68,-1.0,0.74),0); G.add(fender(FZ,R2,0.640,0.54,-0.62,0.72),0);
    T.add(fender(RZ,R1,0.661,0.20,-0.55,0.42),0xffffff,{glow:0.25}); T.add(fender(FZ,R2,0.646,0.16,-0.55,0.55),0xffffff,{glow:0.25});
    L.add(sph(0.30,24,16),K2,{p:[0,0.97,-0.42],s:[1.0,0.34,1.5]}); G.add(sph(0.30,32,20),0,{p:[0,1.17,-1.27],s:[0.82,0.70,1.18]}); G.add(sph(0.20,20,14),0,{p:[0,1.09,-1.04],s:[0.90,0.70,1.1]});
    for(const s of [-1,1]){ 
      { const g=ext([[-0.62,0.74],[-0.56,0.93],[-0.38,0.94],[-0.29,0.82],[-0.34,0.68],[-0.54,0.66]],0.075,0.018); g.rotateY(-Math.PI/2); G.add(g,0,{p:[s*0.238,0,0]}); C.add(torus(0.088,0.012,8,32),0,{p:[s*0.294,0.80,-0.46],r:[0,Math.PI/2,0]}); }  }
    C.add(cyl(0.055,0.055,0.03,16),0,{p:[0,1.385,-1.27]});
    L.limb([0,0.92,-0.40],[0,1.14,-1.52],0.05,0.05,K); L.add(box(0.20,0.50,0.62),0x060708,{p:[0,0.70,-0.60]});
    // --- V-twin, after the sheet: black finned barrels with bright edges, rocker covers, pushrods, bolted covers
    const slab=(pts,x,d,b)=>{ const g=ext(pts,d,b); g.rotateY(-Math.PI/2); g.translate(x,0,0); return g; };        // pts are [z,y]; extruded along x
    const pill=(z0,y0,r0,z1,y1,r1)=>{ const o=[]; for(let i=0;i<=14;i++){ const a=Math.PI/2+i/14*Math.PI; o.push([z0+Math.cos(a)*r0,y0+Math.sin(a)*r0]); } for(let i=0;i<=14;i++){ const a=-Math.PI/2+i/14*Math.PI; o.push([z1+Math.cos(a)*r1,y1+Math.sin(a)*r1]); } return o; };
    const bolts=(x,y,z,R,n,q)=>{ for(let i=0;i<n;i++){ const a=(i+0.5)/n*TAU; C.add(cyl(q,q,0.016,6),0,{p:[x,y+Math.cos(a)*R,z+Math.sin(a)*R],r:[0,0,Math.PI/2]}); } };
    G.add(slab([[-1.36,0.36],[-1.28,0.60],[-1.08,0.70],[-0.74,0.69],[-0.38,0.60],[-0.30,0.36],[-0.48,0.23],[-1.22,0.23]],0,0.40,0.03),0);
    for(const q of [-1,1]){ const rx=q*0.40, up=V(0,Math.cos(rx),Math.sin(rx)), o=V(0,0.62,-1.02+q*0.075), at=(h,x,z)=>[x||0,o.y+up.y*h-(z||0)*up.z,o.z+up.z*h+(z||0)*up.y], R=[rx,0,0];
      G.add(cyl(0.120,0.128,0.30,20),0,{p:at(0.12),r:R});
      for(let i=0;i<9;i++){ const w=0.150+i*0.0035, p=at(0.015+i*0.030); G.add(cyl(w,w,0.012,24),0,{p,r:R}); C.add(torus(w,0.0042,5,30),0,{p,r:[rx+Math.PI/2,0,0]}); }
      G.add(ext([[-0.165,-0.045],[0.165,-0.045],[0.165,0.03],[0.13,0.05],[-0.13,0.05],[-0.165,0.03]],0.27,0.012),0,{p:at(0.310),r:R}); for(const k of [-0.02,0.012]) C.add(box(0.345,0.007,0.300),0,{p:at(0.310+k),r:R});
      C.add(ext([[-0.135,-0.03],[0.135,-0.03],[0.115,0.03],[0.07,0.05],[-0.07,0.05],[-0.115,0.03]],0.19,0.014),0,{p:at(0.392),r:R});
      for(const s of [-1,1]){ for(const k of [-0.045,0.045]){ const a=[s*0.205,0.66,-1.02+q*0.05+k*0.6], b=at(0.300,s*0.182,k); C.limb(a,b,0.0115,0.0115,0); C.add(cyl(0.020,0.020,0.045,10),0,{p:[a[0],a[1]+0.015,a[2]],r:R}); }
        T.add(horn([at(0.34,s*0.12,q*0.12),at(0.40,s*0.21,q*0.10),[s*0.20,0.985,-1.02+q*0.05],[s*0.10,0.98,-1.02]],0.0085,0.0085,14),0xffffff,{glow:0.35}); } }                       // plug leads
    for(const s of [-1,1]){
      // primary cover with derby disc, timing cover, air cleaner (badge added below)
      G.add(slab(pill(-1.09,0.455,0.175,-0.52,0.435,0.150),s*0.250,0.055,0.018),0); C.add(slab(pill(-1.09,0.455,0.182,-0.52,0.435,0.157),s*0.222,0.012,0.004),0);
      C.add(cyl(0.098,0.110,0.030,30),0,{p:[s*0.300,0.435,-0.52],r:[0,0,-s*Math.PI/2]}); G.add(cyl(0.070,0.070,0.012,26),0,{p:[s*0.318,0.435,-0.52],r:[0,0,Math.PI/2]}); bolts(s*0.318,0.435,-0.52,0.084,6,0.0085);
      C.add(torus(0.128,0.013,8,34),0,{p:[s*0.298,0.455,-1.09],r:[0,Math.PI/2,0]}); C.add(torus(0.062,0.009,8,26),0,{p:[s*0.300,0.455,-1.09],r:[0,Math.PI/2,0]}); bolts(s*0.300,0.455,-1.09,0.150,10,0.0095); for(let i=0;i<5;i++) C.add(box(0.012,0.010,0.230),0,{p:[s*0.300,0.380+i*0.036,-0.805]});
      G.add(cyl(0.060,0.060,0.10,18),0,{p:[s*0.17,0.80,-1.02],r:[0,0,Math.PI/2]}); G.add(cyl(0.108,0.112,0.060,34),0,{p:[s*0.250,0.80,-1.02],r:[0,0,-s*Math.PI/2]}); C.add(torus(0.106,0.012,8,36),0,{p:[s*0.281,0.80,-1.02],r:[0,Math.PI/2,0]});
      // cradle, footboard bracket, regulator, oil lines
      G.add(horn([[s*0.05,1.30,-1.555],[s*0.15,0.82,-1.44],[s*0.20,0.30,-1.35],[s*0.20,0.165,-1.12],[s*0.20,0.165,-0.55],[s*0.21,0.40,-0.24],[s*0.20,0.90,-0.22]],0.036,0.036,40),0);
      C.add(horn([[s*0.20,0.70,-0.46],[s*0.27,0.60,-0.40],[s*0.25,0.50,-0.36],[s*0.19,0.42,-0.36]],0.011,0.011,14),0); C.add(horn([[s*0.23,0.70,-0.52],[s*0.29,0.63,-0.62],[s*0.23,0.58,-0.72]],0.010,0.010,12),0); G.add(cyl(0.055,0.055,0.16,18),0,{p:[s*0.10,0.36,-1.40]}); C.add(torus(0.055,0.006,6,20),0,{p:[s*0.10,0.43,-1.40],r:[Math.PI/2,0,0]});
    }
    for(const s of [-1,1]){
      // twin exhausts per side (world3d.js puts the flames at the lower tips)
      const pipe=(pts,r0,r1)=>{ C.add(horn(pts,r0,r1,34),0); const e=pts[pts.length-1]; C.add(torus(r1,0.011,8,22),0,{p:e}); L.add(cyl(r1*0.95,r1*0.95,0.02,18),0x020202,{p:[e[0],e[1],e[2]-0.012],r:[Math.PI/2,0,0]}); };
      pipe([[s*0.12,0.88,-1.30],[s*0.27,0.80,-1.39],[s*0.34,0.56,-1.39],[s*0.40,0.30,-1.27],[s*0.42,0.21,-1.02],[s*0.43,0.205,-0.62],[s*0.45,0.24,-0.40],[s*0.47,0.36,0.20]],0.043,0.088);
      pipe([[s*0.12,0.87,-0.68],[s*0.28,0.80,-0.65],[s*0.36,0.60,-0.70],[s*0.41,0.42,-0.62],[s*0.43,0.39,-0.42],[s*0.46,0.545,0.16]],0.042,0.080);
      for(const [x,y,z,q,a] of [[0.442,0.222,-0.47,0.082,0.12],[0.462,0.312,-0.03,0.089,0.20],[0.438,0.415,-0.34,0.074,0.26],[0.452,0.490,-0.09,0.080,0.28]]) C.add(torus(q,0.011,8,26),0,{p:[s*x,y,z],r:[-a,0,0]});
      C.limb([s*0.20,0.34,-1.12],[s*0.62,0.33,-1.12],0.026,0.026,0); L.add(box(0.30,0.045,0.16),K2,{p:[s*0.67,0.322,-1.12],r:[0,-s*0.2,0]});
      C.limb([s*0.35,R1,RZ],[s*0.24,0.45,-0.60],0.036,0.038,0); C.limb([s*0.35,0.60,0.06],[s*0.27,0.98,-0.26],0.032,0.032,0);
      // fork, ape-hanger bars, grips, levers
      C.limb([s*0.29,R2,FZ],[s*0.22,1.03,-1.76],0.054,0.054,0); C.limb([s*0.22,1.03,-1.76],[s*0.20,1.56,-1.61],0.038,0.038,0); C.add(cyl(0.06,0.06,0.09,16),0,{p:[s*0.29,R2,FZ],r:[0,0,Math.PI/2]});
      C.add(horn([[0,1.53,-1.60],[s*0.20,1.53,-1.60],[s*0.40,1.64,-1.62],[s*0.55,1.87,-1.58],[s*0.68,2.03,-1.49],[s*0.815,1.995,-1.41],[s*0.98,1.927,-1.376],[s*1.155,1.856,-1.34]],0.034,0.032,46),0);
      L.limb([s*0.815,1.995,-1.41],[s*1.145,1.860,-1.342],0.047,0.047,K2); C.add(sph(0.052,14,10),0,{p:[s*1.165,1.852,-1.338]}); C.limb([s*0.80,2.01,-1.47],[s*1.21,1.88,-1.52],0.013,0.011,0);
    }
    for(const s of [-1,1]) for(const [k,q,h] of [[0.18,0.066,0.10],[0.62,0.064,0.05],[0.95,0.066,0.09]]) C.add(cyl(q,q,h,20),0,{p:[s*(0.29-0.07*k),R2+(1.03-R2)*k,FZ+0.14*k],r:[0.27,0,s*0.12]});
    G.add(box(0.56,0.065,0.15),0,{p:[0,1.06,-1.75],r:[-0.28,0,0]}); C.add(box(0.50,0.060,0.15),0,{p:[0,1.50,-1.63],r:[-0.28,0,0]});
    G.add(sph(0.205,26,18),0,{p:[0,1.35,-1.74],s:[1,1,0.72]}); G.add(cyl(0.198,0.198,0.10,34),0,{p:[0,1.35,-1.85],r:[Math.PI/2,0,0]}); C.add(torus(0.198,0.022,10,36),0,{p:[0,1.35,-1.90]}); L.add(cyl(0.190,0.190,0.02,34),0x060708,{p:[0,1.35,-1.896],r:[Math.PI/2,0,0]});
    const LA=0.60; L.add(box(0.40,0.03,0.13),K2,{p:[0,R1+0.665*Math.cos(LA),RZ+0.665*Math.sin(LA)],r:[LA,0,0]}); T.add(horn([[-0.15,0,0],[0,0,0],[0.15,0,0]],0.034,0.034,8),0xffffff,{p:[0,R1+0.685*Math.cos(LA),RZ+0.685*Math.sin(LA)],glow:1});
    // --- mohawk: seven big crystals (angles and lengths off the side view) with shards between and beside them
    const HY=2.305,HZ=-0.648; const crystal=(a,l,w,t,x,lean)=>{ const up=V(0,Math.cos(a),Math.sin(a)), bk=V(0,-Math.sin(a),Math.cos(a)); T.add(blade(V(x,HY+up.y*0.455,HZ+up.z*0.49),up,bk,l,w,t,lean),0xffffff,{glow:0.30}); };
    [[-.74,.13],[-.40,.20],[-.04,.29],[.27,.35],[.58,.37],[.90,.37],[1.20,.32],[1.51,.27],[1.80,.21],[2.05,.13]].forEach(([a,l])=>{ crystal(a,l,0.088,0.050,0,0); crystal(a+0.16,l*0.45,0.050,0.034,0,0); for(const s of [-1,1]) crystal(a+0.05,l*(a<0.3?0.62:0.40),0.050,0.030,s*0.05,s*(a<0.3?0.40:0.22)); });

    const tint=toon(0xffffff,0.10); tint.specular.set(0x20241c); tint.shininess=30; tint.side=THREE.DoubleSide;
    const glyph=draw=>{ const c=document.createElement("canvas"); c.width=c.height=256; const x=c.getContext("2d"); x.strokeStyle="#fff"; x.lineCap="round"; x.lineJoin="round"; draw(x); const t=new THREE.CanvasTexture(c); t.encoding=THREE.sRGBEncoding; t.anisotropy=4; return new THREE.MeshBasicMaterial({map:t,transparent:true,depthWrite:false}); };
    const ex=(x,cx,cy,r)=>{ x.beginPath(); x.moveTo(cx-r,cy-r*1.2); x.lineTo(cx+r,cy+r*1.2); x.moveTo(cx+r,cy-r*1.2); x.lineTo(cx-r,cy+r*1.2); x.stroke(); };
    const lamp=glyph(x=>{ const g=x.createRadialGradient(128,128,10,128,128,126); g.addColorStop(0,"rgba(255,255,255,.34)"); g.addColorStop(.75,"rgba(255,255,255,.16)"); g.addColorStop(1,"rgba(255,255,255,0)"); x.fillStyle=g; x.fillRect(0,0,256,256);
      x.shadowColor="#fff"; x.shadowBlur=14; x.lineWidth=15; for(const k of [-1,0,1]) ex(x,128+k*56,104,17); x.lineWidth=12; x.beginPath(); for(let i=0;i<=8;i++) x.lineTo(72+i*14,i%2?182:160); x.stroke(); });
    const badge=glyph(x=>{ x.fillStyle="#fff"; x.lineWidth=16; x.beginPath(); x.arc(128,128,112,0,TAU); x.stroke(); x.lineWidth=30; ex(x,128,128,40); });
    def("rider",{rim:0x39ff7a,rimK:0.42,shadow:[2.2,3.0],
      parts:{body:{geo:L},accent:{geo:T,mat:tint},chrome:{geo:C,mat:chrome},gun:{geo:G,mat:gun},rear:{at:[0,R1,RZ],geo:w1},front:{at:[0,R2,FZ],geo:w2}},
      decals:[{on:"rear",g:rims(R1,0.60),m:chrome},{on:"front",g:rims(R2,0.46),m:chrome},{on:"body",g:new THREE.CircleGeometry(0.188,32),m:lamp,p:[0,1.35,-1.910],r:[0,Math.PI,0]},
        ...[-1,1].map(s=>({on:"body",g:new THREE.CircleGeometry(0.088,28),m:badge,p:[s*0.252,1.185,-1.27],r:[0,s*Math.PI/2,0]})),...[-1,1].map(s=>({on:"body",g:new THREE.CircleGeometry(0.086,28),m:badge,p:[s*0.2825,0.80,-1.02],r:[0,s*Math.PI/2,0]})),...[-1,1].map(s=>({on:"body",g:new THREE.CircleGeometry(0.072,28),m:badge,p:[s*0.2965,0.80,-0.46],r:[0,s*Math.PI/2,0]}))]});
    const M=KIND.rider.mat; M.shininess=26; M.specular.set(0x1e2224); M.side=THREE.DoubleSide;
    rider=make("rider"); rider.tint=tint; rider.logo=badge; rider.lamp=lamp; rider.last=""; rider.root.rotation.order="YXZ";
    loadSculpt(rider,skinMaterial(tint.color));
    player.layers.set(HIDDEN); if(H.shadow) H.shadow.layers.set(HIDDEN);
  }

  /* Shield bubble: a real sphere whose rim lights up, replacing the flat halo. */
  const bubble=new THREE.Mesh(sph(1.75,32,22),new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    uniforms:{c:{value:new THREE.Color("#39ff7a")},o:{value:0},t:{value:0}},
    vertexShader:"varying vec3 n,v,p;void main(){vec4 m=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;v=-m.xyz;p=position;gl_Position=projectionMatrix*m;}",
    fragmentShader:"varying vec3 n,v,p;uniform vec3 c;uniform float o,t;void main(){float f=pow(1.-abs(dot(normalize(n),normalize(v))),3.);float b=smoothstep(.94,1.,sin(p.y*7.-t*4.));gl_FragColor=vec4(c*(f*.75+b*.10)*o,1.);}"}));
  bubble.visible=false; scene.add(bubble);

  /* ================================ LIGHTS ================================
   * Everything else in the scene is unlit (MeshBasic / sprites), so these only touch models. */
  scene.add(new THREE.HemisphereLight(0xcfd8ff,0x5a2a78,0.72));
  const key=new THREE.DirectionalLight(0xfff4e8,0.85); key.position.set(-5,11,15); scene.add(key);
  const back=new THREE.DirectionalLight(0xff5cc8,0.75); back.position.set(4,9,-14); scene.add(back);

  /* ================================= BUILD ================================ */
  const guard=(n,f)=>{ try{ f(); }catch(e){ console.warn("[models3d] "+n+" failed, keeping sprites:",e); } };
  guard("scammers",buildScammers); guard("hazards",buildHazards); guard("pickups",buildPickups);
  guard("projectiles",buildProjectiles); guard("boss",buildBoss); guard("rider",buildRider);
  // Build one of each up front and upload it, so first appearances never hitch mid-run.
  guard("prewarm",()=>{ const all=Object.keys(KIND).filter(k=>k!=="rider").map(make); renderer.compile(scene,camera);
    all.forEach(m=>m.root.traverse(o=>{ if(o.material&&o.material.map&&o.material.map.image) renderer.initTexture(o.material.map); })); all.forEach(give); });

  const byType={};
  byType[TYPE.HOLDER]="hodler"; byType[TYPE.SHIELD]="shield"; byType[TYPE.BOMB]="bomb"; byType[TYPE.HONEYPOT]="honeypot"; byType[TYPE.DECOY]="fakedrop";
  byType[TYPE.RUGBOSS]="rugboss"; byType[TYPE.PWR_SLOW]="slow"; byType[TYPE.PWR_X2]="x2"; byType[TYPE.PWR_MAG]="magnet"; byType[TYPE.HEART]="heart";
  byType[TYPE.PWR_TRI]="tri"; byType[TYPE.PWR_ROCKET]="rocketpk";
  const BOSS=["rugboss","liqboss","whaleboss"].map(k=>KIND[k]?k:"rugboss");
  const SCAM=["kol","rugger","snake","fudster"];     // order of myScammerMats in game.js

  /* ============================== FRAME SYNC ============================== */
  const live=new Map(), flying=[]; let tick=0, T=0, bub=0, yaw=0;
  function sync(sprite,kind){                          // model for this sprite, (re)assigned if its kind changed
    if(!KIND[kind]){ sprite.layers.set(0); return null; }
    let m=live.get(sprite);
    if(m && m.kind!==kind){ give(m); m=null; }
    if(!m){ m=take(kind); live.set(sprite,m); sprite.layers.set(HIDDEN); }
    m.seen=tick; return m; }
  // H.lift / H.liftFx come from world3d.js: height of the hilly road here (Fx: also follows an airborne rider).
  const lift=(x,z)=>H.lift?H.lift(x,z):0, liftFx=(x,z)=>H.liftFx?H.liftFx(x,z):0;
  function put(m,x,y,z,s,fx){ const up=fx?liftFx(x,z):lift(x,z); x+=H.bend?H.bend(z):0; m.root.position.set(x,y+up,z);
    if(m.shadow){ const K=KIND[m.kind].shadow; m.shadow.position.set(x,GROUND+0.03+up,z-(KIND[m.kind].boss?1.4:0)); m.shadow.scale.set(K[0]*s,1,K[1]*s); } }

  const prev=window.__frame;
  window.__frame=function(dt){ if(prev) prev(dt); try{ frame(dt); }catch(e){ if(!frame.err){ frame.err=1; console.error("[models3d]",e); } } };
  function frame(dt){
    tick++; T+=dt;
    for(const a of active){ const s=a.sprite; if(a.dead||!s.visible) continue;
      const m=sync(s, a.type===TYPE.SCAMMER ? (SCAM[H.scammers.indexOf(s.material)]||"kol") : a.type===TYPE.RUGBOSS ? BOSS[window.__bossKind|0] : byType[a.type]); if(!m) continue;
      const K=KIND[m.kind], p=s.position; m.scam=a.type===TYPE.SCAMMER;
      if(a.type===TYPE.RUGBOSS){
        const vx=m.px===undefined?0:(p.x-m.px)/Math.max(dt,1e-3); m.px=p.x; m.vx=(m.vx||0)+(vx-(m.vx||0))*Math.min(1,dt*8);
        put(m,p.x,GROUND+(p.y-(a._by||p.y))*0.6,p.z,1); m.root.rotation.y=THREE.MathUtils.clamp(-m.vx*0.045,-0.38,0.38); m.root.rotation.z=THREE.MathUtils.clamp(m.vx*0.008,-0.08,0.08);
      } else {
        const sc=a._bs?s.scale.x/a._bs:1, sy=a._bs?s.scale.y/a._bs:1;       // inherit pop-in + squash
        put(m,p.x,GROUND,p.z,sc); m.root.scale.set(sc,sy,sc); m.root.rotation.y=THREE.MathUtils.clamp(-p.x*0.05,-0.3,0.3);
      }
      if(K.anim) K.anim(m,T,dt); }
    for(const t of H.THROWS.live){ const pi=H.promoIndex(t.material), m=sync(t,pi>=0?"promo"+pi:"candle"); if(!m) continue; put(m,t.position.x,t.position.y,t.position.z,1); KIND[m.kind].anim(m,T,dt); }
    for(const r of H.ROCKETS.live){ const m=sync(r,"rocket"); if(!m) continue; put(m,r.position.x,r.position.y,r.position.z,1,1); m.root.rotation.y=Math.atan2(-r._vx,-r._vz); KIND.rocket.anim(m,T,dt); }
    for(const b of H.CANNON.live){ const m=sync(b,"bullet"); if(!m) continue; put(m,b.position.x,b.position.y,b.position.z,1,1); m.root.rotation.y=Math.atan2(-b._vx,-b._vz); }

    // Sprite gone this frame: a smashed scammer gets punted down the road, the rest vanish.
    live.forEach((m,s)=>{ if(m.seen===tick) return; live.delete(s);
      if(KIND[m.kind].boss && H.wreck && H.wreck(m)) return;          // world3d.js owns it until the wreck ends
      if(m.scam && state.running && state.elapsed>0.3 && m.root.position.z<CAM.z-3 && flying.length<8){
        const d=m.root.position.x-(H.bend?H.bend(m.root.position.z):0)-player.position.x; m.life=0; m.vel=[(d||0.1)*4+(Math.random()-0.5)*5,9+Math.random()*4,-15-Math.random()*8]; m.spin=[-9-Math.random()*6,(Math.random()-0.5)*8]; if(m.shadow) m.shadow.visible=false; flying.push(m); }
      else give(m); m.scam=false; });
    for(let i=flying.length-1;i>=0;i--){ const m=flying[i]; m.life+=dt; m.vel[1]-=24*dt; const p=m.root.position;
      p.x+=m.vel[0]*dt; p.y+=m.vel[1]*dt; p.z+=m.vel[2]*dt; m.root.rotation.x+=m.spin[0]*dt; m.root.rotation.z+=m.spin[1]*dt; m.root.scale.setScalar(Math.max(0.01,1-m.life*1.25));
      if(m.life>0.75){ flying.splice(i,1); give(m); } }

    if(rider){ const p=player.position, sk=H.previewTint||H.skinTint(), c=/^#39ff7a$/i.test(sk)?"#96ff12":sk /* OG green = the sheet's lime */, k=player.scale.x/3;
      if(c!==rider.last){ rider.last=c; rider.tint.color.copy(lin(c)); rider.logo.color.copy(lin(c)); rider.lamp.color.copy(lin(c)).multiplyScalar(1.5); KIND.rider.mat.userData.rim.copy(lin(c)).multiplyScalar(0.26); bubble.material.uniforms.c.value.set(c); }
      put(rider,p.x,GROUND+(p.y-0.9),p.z,1); rider.root.scale.setScalar(0.94*k);
      yaw+=(lean*0.75-yaw)*Math.min(1,dt*12); rider.root.rotation.set(0,yaw,lean*0.85);
      const sp=(state.running?state.speed:3.5)*dt; rider.part.rear.rotation.x-=sp; rider.part.front.rotation.x-=sp*1.1;
      const on=typeof shieldActive!=="undefined"&&shieldActive&&state.running; bub+=((on?1:0)-bub)*Math.min(1,dt*12); bubble.visible=bub>0.02;
      if(bubble.visible){ bubble.position.set(p.x,GROUND+1.45+(H.riderY||0),p.z-0.6); bubble.scale.setScalar((1+Math.sin(T*6)*0.03)*(0.85+bub*0.15)); bubble.material.uniforms.o.value=bub; bubble.material.uniforms.t.value=T; } }
  }
  window.__models3d={kinds:KIND,live,make,give,lin,GROUND,HIDDEN,rider:()=>rider};
})();
