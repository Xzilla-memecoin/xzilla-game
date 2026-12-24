/* Sculpts Xzilla (rider only, not the bike) and writes models/rider.bin for models3d.js.
 *   node tools/sculpt-rider.js                      desktop mesh
 *   node tools/sculpt-rider.js 0.029 rider-lo       phone mesh
 * Signed-distance shapes, blended smoothly, meshed with surface nets; fold detail goes into
 * the normals and ambient occlusion into the vertex colours. Proportions are traced from
 * the turnaround sheet because its views are projected back on to this mesh at runtime.
 * File: u32 vertexCount, u32 indexCount, f32 posScale, i16 pos[3n], i8 nrm[3n], u8 rgb+isHead[4n], pad, u16 index[]. */
const fs=require("fs"),path=require("path");
const VOX=+process.argv[2]||0.0205, LO=[-1.20,0.32,-1.66], HI=[1.20,2.92,0.04];
const mix=(a,b,t)=>a+(b-a)*t, cl=(x,a,b)=>x<a?a:x>b?b:x, sst=(a,b,x)=>{x=cl((x-a)/(b-a),0,1);return x*x*(3-2*x)};
const smin=(a,b,k)=>{const h=Math.max(k-Math.abs(a-b),0)/k;return Math.min(a,b)-h*h*k*.25};
const hash=(x,y,z)=>{let h=Math.imul(x,374761393)^Math.imul(y,668265263)^Math.imul(z,2147483647-59);h=Math.imul(h^(h>>>13),1274126177);return((h^(h>>>16))>>>0)/4294967296};
function noise(x,y,z){const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z);let a=x-i,b=y-j,c=z-k;a=a*a*(3-2*a);b=b*b*(3-2*b);c=c*c*(3-2*c);
  return mix(mix(mix(hash(i,j,k),hash(i+1,j,k),a),mix(hash(i,j+1,k),hash(i+1,j+1,k),a),b),mix(mix(hash(i,j,k+1),hash(i+1,j,k+1),a),mix(hash(i,j+1,k+1),hash(i+1,j+1,k+1),a),b),c)}
const ridge=(x,y,z)=>{const n=1-Math.abs(2*noise(x,y,z)-1);return n*n};
function cracks(x,y,z){const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z);let f=9,s=9;for(let a=-1;a<2;a++)for(let b=-1;b<2;b++)for(let c=-1;c<2;c++){const u=i+a,v=j+b,w=k+c;
  const d=Math.hypot(u+hash(u,v,w)-x,v+hash(u+7,v,w)-y,w+hash(u,v+7,w)-z);if(d<f){s=f;f=d}else if(d<s)s=d}return s-f}
// --- primitives
const ell=(x,y,z,a,b,c)=>{const k=Math.hypot(x/a,y/b,z/c),q=Math.hypot(x/(a*a),y/(b*b),z/(c*c));return q<1e-6?-Math.min(a,b,c):k*(k-1)/q};
function cap(x,y,z,A,B,r0,r1){const bx=B[0]-A[0],by=B[1]-A[1],bz=B[2]-A[2],px=x-A[0],py=y-A[1],pz=z-A[2],t=cl((px*bx+py*by+pz*bz)/(bx*bx+by*by+bz*bz),0,1);cap.t=t;return Math.hypot(px-bx*t,py-by*t,pz-bz*t)-mix(r0,r1,t)}
const rbox=(x,y,z,a,b,c,r)=>{const q=Math.abs(x)-a+r,w=Math.abs(y)-b+r,e=Math.abs(z)-c+r;return Math.hypot(Math.max(q,0),Math.max(w,0),Math.max(e,0))+Math.min(Math.max(q,w,e),0)-r};
function spike(x,y,z,o,n,len,r){const px=x-o[0],py=y-o[1],pz=z-o[2],h=px*n[0]+py*n[1]+pz*n[2],q=Math.hypot(px-n[0]*h,py-n[1]*h,pz-n[2]*h),t=cl(h/len,0,1);return Math.max((q-r*Math.pow(1-t,.85))*.92,-h-.05,h-len)}
// --- anatomy, measured off the turnaround sheets: 1 px = 0.0088, road at px y 366, rear axle z 0.10 (-z is forward)
const HC=[0,2.305,-.648],HA=[.50,.47,.505],SP=[];
for(let r=0;r<7;r++){const th=.42+r*.33,n=Math.round(5+10*Math.sin(th));for(let i=0;i<n;i++){const a=(i+(r%2)*.5)/n*6.28318+.13,d=[Math.sin(th)*Math.cos(a),Math.cos(th),Math.sin(th)*Math.sin(a)];
  if(Math.abs(d[0])<.24||(d[2]<-.30&&Math.abs(d[0])<.93&&d[1]<.80))continue;SP.push({o:HC.map((c,k)=>c+d[k]*HA[k]),n:d,l:.085+.03*hash(r,i,3),r:.032})}}
const COL={head:[29,30,29],jacket:[27,28,28],rib:[24,25,25],glove:[27,28,28],pants:[23,24,24],shoe:[30,32,31],sole:[58,62,60],spike:[66,70,66],lining:[17,18,18]};
let M="";
function sdf(X,y,z,fine){
  const x=Math.abs(X); let d=1e3,m="jacket"; const put=(q,n)=>{if(q<d){d=q;m=n}};
  if(y<2.15){ const t=sst(1.22,1.85,y),w=mix(.43,.355,t); let q=smin(rbox(x,y-1.51,z+.50,w,.33,.36,.20),ell(x-.20,y-1.74,z+.50,.25,.17,.27),.12);
    if(fine){ q+=.011*(1-ridge(X*9+y*4,y*15+X*5,z*9))+.024*(1-ridge(X*3.4,y*7+X*2.5,z*3.2))*(.55+.8*sst(1.65,1.25,y)); if(Math.abs(x-.345)<.011&&z>-.3) q+=.007;
      if(z<-.7){ const zx=Math.abs(X-.012*Math.sin(y*9)); if(zx<.045) q+=.020; else if(zx<.075) q-=.012; if(zx<.012) q-=.016*(Math.sin(y*260)>0?1:.4); if(Math.abs(y-1.42-(x-.2)*.5)<.012&&x>.14&&x<.29) q+=.016; } }
    const S=[.34,1.74,-.48],E=[.70,1.62,-.86],W=[.90,1.88,-1.26]; let a=cap(x,y,z,S,E,.190,.170),b=cap(x,y,z,E,W,.170,.115); let s=smin(a,b,.09);
    if(fine){ const bend=Math.exp(-Math.pow(Math.hypot(x-.70,y-1.64,z+.86)/.19,2)); s+=.012*(1-ridge(x*17,y*9,z*13+x*7))+.021*(1-ridge(x*9+y*2,y*3.5,z*4+x*6))+bend*.030*(1-ridge(x*5+7,y*13,z*6)); }
    put(smin(q,s,.10),"jacket");
    { const ang=Math.atan2(X,z+.50),rr=Math.hypot(x/.43,(z+.50)/.375),h=Math.abs(y-1.225); put(Math.max((rr-1)*.36-.012*(fine?Math.abs(Math.sin(ang*36)):.5),h-.055)*.9,"rib"); }
    { let c=cap(x,y,z,[.86,1.828,-1.18],[.915,1.899,-1.29],.125,.110); if(fine) c+=.007*Math.abs(Math.sin(Math.atan2(y-1.87,x-.89)*9)); put(c,"rib"); } }
  if(y>1.65&&y<2.25){ let q=smin(ell(x,y-1.885,z+.42,.37,.125,.29),ell(x,y-1.83,z+.72,.34,.13,.25),.08); q=smin(q,ell(x,y-1.955,z+.25,.27,.095,.14),.06);
    if(fine) q+=.014*(1-ridge(X*4,y*9+Math.abs(X)*7,z*4)); const k=smin(d,q,.05); if(q<d)m="jacket"; d=k; }
  if(y>1.75){ let h=ell(X,y-HC[1],z-HC[2],...HA); if(z<HC[2]){ h=smin(h,ell(x,y-2.10,z+.87,.33,.17,.24),.12);            // muzzle
      h=smin(h,cap(x,y,z,[.05,2.30,-1.125],[.37,2.50,-.965],.052,.060),.07); h=-smin(-h,ell(x-.25,y-2.255,z+1.13,.17,.075,.075),.05); }   // brow, eye socket
    if(fine){ const c=cracks(X*6.4+3,y*6.4,z*6.4),q=sst(-1.02,-.72,z); h+=(.0085*(1-sst(0,.13,c))-.003*noise(X*30,y*30,z*30))*q; } put(h,"head");
    for(const s of SP){ if(Math.abs(X-s.o[0])<.2&&Math.abs(y-s.o[1])<.2&&Math.abs(z-s.o[2])<.2){ const q=spike(X,y,z,s.o,s.n,s.l,s.r); if(q<d-.004)m="spike"; d=smin(d,q,.018); } } }
  if(x>.7&&y>1.65&&z<-1){ const gx=x-.015,gy=y+.08,gz=z+.48; let g=ell(gx-.945,gy-2.005,gz+.88,.120,.110,.120);
    for(let f=0;f<4;f++){ const fx=.872+f*.054,fy=2.055-f*.020; g=smin(g,cap(gx,gy,gz,[fx,fy+.045,-.86],[fx+.006,fy+.030,-.985],.038,.036),.018); g=smin(g,cap(gx,gy,gz,[fx+.006,fy+.030,-.985],[fx+.004,fy-.085,-1.0],.036,.032),.014); }
    g=smin(g,cap(gx,gy,gz,[.87,1.97,-.90],[.86,1.925,-.985],.042,.036),.02); if(fine) g+=.004*(1-ridge(X*14,y*14,z*14)); put(g,"glove"); }
  if(y<1.5){ const H=[.20,1.12,-.47],K=[.56,1.11,-1.05],A=[.60,.74,-.94]; let a=cap(x,y,z,H,K,.245,.200),b=cap(x,y,z,K,A,.195,.150),s=smin(a,b,.09); s=smin(s,ell(x,y-1.13,z+.46,.40,.17,.33),.12);
    if(fine){ const kn=Math.exp(-Math.pow(Math.hypot(x-.56,y-1.06,z+1.0)/.2,2)),an=sst(.95,.74,y)*(x>.42?1:0); s+=.013*(1-ridge(x*13,y*14+z*6,z*12))+.026*(1-ridge(x*7,y*5+z*5,z*6))+kn*.030*(1-ridge(x*4,y*11,z*7))+an*.030*(1-ridge(x*2,y*17,z*3)); } put(s,"pants"); }
  if(y<.95&&x>.4){ const u=x-.67,w=z+1.14,a=u*.2-w*.98,b=u*.98+w*.2;      // a runs heel -> toe
    const wd=mix(.112,.138,sst(-.15,.2,a)); let up=smin(rbox(a+.17,y-.535,b,.205,.115,wd,.085),ell(a-.15,y-.475,b,.235,.115,wd+.004),.08); up=smin(up,cap(a,y,b,[-.17,.60,0],[-.19,.72,0],.128,.135),.05); up=Math.max(up,.415-y);
    if(fine){ if(Math.abs(a-.09)<.007&&y<.55) up+=.007; if(a>-.06&&a<.17&&Math.abs(b)<.06&&y>.52) up-=.012*Math.abs(Math.sin(a*62)); }
    put(up,"shoe"); let so=rbox(a,y-.392,b,.400,.040,wd+.014,.034); if(fine) so+=.005*(Math.sin(a*110)>0?1:0)*(y<.385?1:0); put(so,"sole"); }
  M=m; return d; }
// `node tools/sculpt-rider.js chain`: prints where the necklace rests on the jacket (CHAIN in models3d.js).
if(process.argv[2]==="chain"){const out=[];for(let i=0;i<40;i++){const a=i/40*6.28318,f=(1-Math.cos(a))/2,P=t=>{const r=.70-.55*t,y=2.05-.20*f*f-(.43+.02*f)*t;return[Math.sin(a)*r,y,-.5+Math.cos(a)*r]};let t=0;while(t<1&&sdf(...P(t),false)>.020)t+=.004;out.push(P(t).map(v=>+v.toFixed(3)))}console.log("CHAIN "+JSON.stringify(out));process.exit()}
// --- surface nets with coarse culling
const N=[0,1,2].map(i=>Math.ceil((HI[i]-LO[i])/VOX)+1),[nx,ny,nz]=N,F=new Float32Array(nx*ny*nz).fill(1),B=6,id=(i,j,k)=>i+nx*(j+ny*k);
const P=(i,a)=>LO[a]+i*VOX;
for(let k=0;k<nz;k+=B)for(let j=0;j<ny;j+=B)for(let i=0;i<nx;i+=B){const c=sdf(P(i+B/2,0),P(j+B/2,1),P(k+B/2,2),false);if(Math.abs(c)>B*VOX*1.9){if(c<0)for(let c1=k;c1<Math.min(nz,k+B);c1++)for(let b=j;b<Math.min(ny,j+B);b++)for(let a=i;a<Math.min(nx,i+B);a++)F[id(a,b,c1)]=-1;continue}
  for(let c1=k;c1<Math.min(nz,k+B);c1++)for(let b=j;b<Math.min(ny,j+B);b++)for(let a=i;a<Math.min(nx,i+B);a++)F[id(a,b,c1)]=sdf(P(a,0),P(b,1),P(c1,2),true)}
const vid=new Int32Array(nx*ny*nz).fill(-1),vp=[],tri=[];
for(let k=0;k<nz-1;k++)for(let j=0;j<ny-1;j++)for(let i=0;i<nx-1;i++){let n=0,sx=0,sy=0,sz=0;const f=(a,b,c)=>F[id(i+a,j+b,k+c)];
  for(let e=0;e<12;e++){const ax=e>>2,u=e&1,v=(e>>1)&1,p=[0,0,0],q=[0,0,0];p[(ax+1)%3]=q[(ax+1)%3]=u;p[(ax+2)%3]=q[(ax+2)%3]=v;q[ax]=1;const A=f(...p),Z=f(...q);if((A<0)===(Z<0))continue;const t=A/(A-Z);n++;p[ax]=t;sx+=p[0];sy+=p[1];sz+=p[2]}
  if(n){vid[id(i,j,k)]=vp.length/3;vp.push(P(i+sx/n,0),P(j+sy/n,1),P(k+sz/n,2))}}
for(let k=1;k<nz-1;k++)for(let j=1;j<ny-1;j++)for(let i=1;i<nx-1;i++)for(let ax=0;ax<3;ax++){const o=[i,j,k],q=[i,j,k];q[ax]++;const a=F[id(...o)]<0,b=F[id(...q)]<0;if(a===b)continue;const u=(ax+1)%3,v=(ax+2)%3,g=(du,dv)=>{const c=[i,j,k];c[u]-=du;c[v]-=dv;return vid[id(...c)]};
  const A=g(0,0),Bq=g(1,0),C=g(1,1),D=g(0,1);if(A<0||Bq<0||C<0||D<0)continue;if(a)tri.push(A,Bq,C,A,C,D);else tri.push(A,C,Bq,A,D,C)}
const n=vp.length/3; if(n>65535) throw new Error("too many vertices: "+n);
const S=2.95/32767,pos=new Int16Array(n*3),nrm=new Int8Array(n*3),rgb=new Uint8Array(n*4),E=.006;
const dirs=[];for(let i=0;i<28;i++){const y=1-2*(i+.5)/28,r=Math.sqrt(1-y*y),a=i*2.399963;dirs.push([Math.cos(a)*r,y,Math.sin(a)*r])}
for(let i=0;i<n;i++){let x=vp[i*3],y=vp[i*3+1],z=vp[i*3+2];const g=(e,f)=>{let a=sdf(x+e,y,z,f)-sdf(x-e,y,z,f),b=sdf(x,y+e,z,f)-sdf(x,y-e,z,f),c=sdf(x,y,z+e,f)-sdf(x,y,z-e,f);const l=Math.hypot(a,b,c)||1;return[a/l,b/l,c/l]};
  const nn=g(E,true),ng=g(.02,false); const c0=sdf(x,y,z,true);const mat=M; let occ=0,w=0; for(const d of dirs){const c=d[0]*ng[0]+d[1]*ng[1]+d[2]*ng[2];if(c<.1)continue;w+=c;for(const t of [.05,.13,.27]){const q=sdf(x+d[0]*t+ng[0]*.012,y+d[1]*t+ng[1]*.012,z+d[2]*t+ng[2]*.012,false);occ+=c*cl(1-q/(t*.62),0,1)/3}}
  const ao=Math.pow(cl(1-occ/w*1.05,0,1),1.25); let curv=0;for(const [a,b,c] of [[1,0,0],[0,1,0],[0,0,1]]){curv+=sdf(x+a*.016,y+b*.016,z+c*.016,true)+sdf(x-a*.016,y-b*.016,z-c*.016,true)-2*c0}
  const wear=cl(curv*11,-.5,1.1),sh=(.30+.70*ao)*(1+wear),C=COL[mat]; for(let k=0;k<3;k++){rgb[i*4+3]=mat==="head"||mat==="spike"?255:mat==="shoe"||mat==="sole"?128:0;pos[i*3+k]=Math.round(cl(vp[i*3+k]/S,-32767,32767));nrm[i*3+k]=Math.round(nn[k]*127);rgb[i*4+k]=cl(Math.round(C[k]*sh*(1+.18*(noise(x*22,y*22,z*22)-.5))*1.6),0,255)}}
const head=Buffer.alloc(12);head.writeUInt32LE(n,0);head.writeUInt32LE(tri.length,4);head.writeFloatLE(S,8);const b=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength),pad=Buffer.alloc((12+n*13)%2);
fs.writeFileSync(path.join(__dirname,"../models/"+(process.argv[3]||"rider")+".bin"),Buffer.concat([head,b(pos),b(nrm),b(rgb),pad,b(Uint16Array.from(tri))]));
console.log("verts",n,"tris",tri.length/3,"KB",((12+n*13+tri.length*2)/1024)|0);
