/* Original parametric meshes. Coordinates are millimetres, with Z pointing up. */
const shapeNames = ['Box','Cylinder','Sphere','Cone','Pyramid','Torus','Tube','Prism','Wedge','3D text','Roller','Perforated plate','L bracket','Gear'];
const basicColors = ['#9db7a2','#d4aa67','#85a9ad','#ca8774','#a8a1bd'];
const vadd=(a,b)=>a.map((v,i)=>v+b[i]), vsub=(a,b)=>a.map((v,i)=>v-b[i]);
const vmul=(a,k)=>a.map(v=>v*k), dot3=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit3=a=>vmul(a,1/(Math.hypot(...a)||1));
const tau=Math.PI*2;
function loft(rings, cap=true){
 const faces=[],n=rings[0].length;
 for(let j=1;j<rings.length;j++)for(let i=0;i<n;i++){
  const k=(i+1)%n; faces.push([rings[j-1][i],rings[j-1][k],rings[j][k]],[rings[j-1][i],rings[j][k],rings[j][i]]);
 }
 if(cap)for(const [ring,bottom] of [[rings[0],true],[rings.at(-1),false]]){
  const center=vmul(ring.reduce(vadd,[0,0,0]),1/n);
  for(let i=0;i<n;i++){const tri=[center,ring[i],ring[(i+1)%n]];faces.push(bottom?tri.reverse():tri)}
 }
 return faces.filter(t=>Math.hypot(...cross3(vsub(t[1],t[0]),vsub(t[2],t[0])))>1e-8);
}
function blockMesh(x=-.5,y=-.5,z=0,w=1,d=1,h=1){
 const pts=[[x,y],[x+w,y],[x+w,y+d],[x,y+d]];
 return loft([z,z+h].map(k=>pts.map(([a,b])=>[a,b,k])));
}
function circular(n,r,z,offset=[0,0]){
 return Array.from({length:n},(_,i)=>{const a=tau*i/n;return [offset[0]+r*Math.cos(a),offset[1]+r*Math.sin(a),z]});
}
function ringSolid(outer,inner){
 const n=outer.length, faces=[];
 for(let i=0;i<n;i++){const j=(i+1)%n;const quad=[outer[i],outer[j],inner[j],inner[i]];
  const rings=[0,1].map(z=>quad.map(p=>[p[0],p[1],z]));
  faces.push([rings[1][0],rings[1][1],rings[1][2]],[rings[1][0],rings[1][2],rings[1][3]],
   [rings[0][2],rings[0][1],rings[0][0]],[rings[0][3],rings[0][2],rings[0][0]]);
  for(const k of [0,2]){const l=k+1;faces.push([rings[0][k],rings[0][l],rings[1][l]],[rings[0][k],rings[1][l],rings[1][k]])}
 }return faces;
}
function makeMesh(kind,segments=24,word='R'){
 const n=Math.max(6,Math.min(48,Math.round(segments)));
 if(kind==='Box')return blockMesh();
 if(kind==='L bracket')return [...blockMesh(-.5,-.5,0,1,1,.18),...blockMesh(-.5,.31,.18,1,.19,.82)];
 if(kind==='Wedge')return loft([-.5,.5].map(y=>[[-.5,y,0],[.5,y,0],[-.5,y,1]])).map(f=>f.slice().reverse());
 if(kind==='Perforated plate'){
  const outer=circular(24,.5,0).map(([x,y])=>{const k=.5/Math.max(Math.abs(x),Math.abs(y));return [x*k,y*k]});
  return [-.25,.25].flatMap(x=>[-.25,.25].flatMap(y=>ringSolid(outer,circular(24,.20,0)).map(f=>f.map(p=>[p[0]*.5+x,p[1]*.5+y,p[2]]))));
 }
 if(kind==='Tube'||kind==='Gear'){
  const count=kind==='Gear'?48:n, out=circular(count,.5,0);
  if(kind==='Gear')out.forEach((p,i)=>{if(i%4===0||i%4===3){p[0]*=.81;p[1]*=.81}});
  return ringSolid(out,circular(count,kind==='Tube'?.32:.13,0));
 }
 if(kind==='Torus'){
  const rings=Array.from({length:13},(_,i)=>{const a=tau*i/12;return circular(n,.34+.16*Math.cos(a),.5+.5*Math.sin(a))});
  return loft(rings,false);
 }
 if(kind==='Sphere')return loft(Array.from({length:13},(_,i)=>{const a=Math.PI*i/12;return circular(n,.5*Math.sin(a),.5-.5*Math.cos(a))}),false);
 if(kind==='3D text'){
  const c=document.createElement('canvas');c.width=64;c.height=12;const ctx=c.getContext('2d');
  ctx.fillStyle='#fff';ctx.font='bold 11px monospace';ctx.fillText(String(word||'R').slice(0,8),0,10);
  const w=Math.min(64,Math.max(1,Math.ceil(ctx.measureText(String(word||'R').slice(0,8)).width))),pix=ctx.getImageData(0,0,w,12).data, faces=[];
  for(let y=0;y<12;y++){let start=-1;for(let x=0;x<=w;x++){const ink=x<w&&pix[(y*w+x)*4+3]>75;if(ink&&start<0)start=x;if(!ink&&start>=0){faces.push(...blockMesh(start/w-.5,.5-(y+1)/12,0,(x-start)/w,1/12,1));start=-1}}}return faces;
 }
 let count=kind==='Pyramid'?4:kind==='Prism'?6:n;
 const layers=kind==='Roller'?[[.28,0],[.28,.1],[.49,.1],[.49,.9],[.28,.9],[.28,1]]:[[.5,0],[['Cone','Pyramid'].includes(kind)?0:.5,1]];
 return loft(layers.map(([radius,z])=>circular(count,radius,z)));
}
function transformMesh(faces,o){
 const [ax,ay,az]=(o.rot||[0,0,0]).map(v=>v*Math.PI/180), sx=Math.sin(ax),cx=Math.cos(ax),sy=Math.sin(ay),cy=Math.cos(ay),sz=Math.sin(az),cz=Math.cos(az);
 return faces.map(face=>{const vertices=face.map(pt=>{
  let [x,y,z]=pt.map((p,i)=>p*o.size[i]);if(o.mirror)x=-x;
  [y,z]=[y*cx-z*sx,y*sx+z*cx];[x,z]=[x*cy+z*sy,-x*sy+z*cy];
  return vadd([x*cz-y*sz,x*sz+y*cz,z],o.pos);
 });return o.mirror?vertices.reverse():vertices});
}
function shapeFaces(o){return transformMesh(o.mesh||makeMesh(o.kind,o.segments,o.word),o)}
function bounds3(faces){
 const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const tri of faces)for(const p of tri)for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i])}
 return {lo,hi,size:hi.map((v,i)=>Math.max(.001,v-lo[i]))};
}
function lighting(hex,n){
 const light=.68+.32*Math.max(0,dot3(n,unit3([-.3,-.5,1])));
 return '#'+[1,3,5].map(i=>Math.round(parseInt(hex.slice(i,i+2),16)*light).toString(16).padStart(2,'0')).join('');
}
function paintMesh(faces,project,color,hole=false){
 const polys=[];
 for(const tri of faces){
  const [a,b,c]=tri.map(project),n=unit3(cross3(vsub(tri[1],tri[0]),vsub(tri[2],tri[0])));
  if((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])>=-.001)continue;
  const fill=hole?'#88b5b2':lighting(color,n);
  polys.push({depth:(a[2]+b[2]+c[2])/3,svg:'<path d="M'+[a,b,c].map(p=>p[0].toFixed(2)+' '+p[1].toFixed(2)).join('L')+'Z" fill="'+fill+'" stroke="'+fill+'" stroke-width=".6" stroke-linejoin="round"/>'});
 }return polys.sort((a,b)=>a.depth-b.depth).map(p=>p.svg).join('');
}
const glyphCache=new Map();
function shapeGlyph(kind){
 if(!glyphCache.has(kind)){
  const zScale=({'Perforated plate':.18,Gear:.28,Torus:.36,'3D text':.16,'L bracket':.6,Tube:.7})[kind]||1;
  const project=([x,y,z])=>[25+23*(x*.86+y*.50),19+zScale*9+11*(x*.50-y*.86)-19*z*zScale,x*.50-y*.86+z*.7*zScale];
  glyphCache.set(kind,'<svg class="shape-glyph" aria-hidden="true" viewBox="0 0 50 35">'+paintMesh(makeMesh(kind,12),project,['Cylinder','Cone','Roller','Tube'].includes(kind)?'#b6b99d':'#a3bcaa')+'</svg>');
 }return glyphCache.get(kind);
}

