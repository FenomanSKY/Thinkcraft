/* Plane splitting for the small editable prototype meshes. A group also keeps its operands. */
const planeTolerance=1e-5;
class MeshPartition {
 constructor(polygons=[]){this.faces=[];this.front=null;this.back=null;this.normal=null;this.build(polygons)}
 split(face,coplanarFront,coplanarBack,front,back){
  const d=face.map(p=>dot3(this.normal,p)-this.offset);
  const sides=d.map(x=>x>planeTolerance?1:x< -planeTolerance?2:0);
  const type=sides.reduce((a,b)=>a|b,0);
  if(!type){const fn=cross3(vsub(face[1],face[0]),vsub(face[2],face[0]));(dot3(fn,this.normal)>=0?coplanarFront:coplanarBack).push(face);return}
  if(type===1){front.push(face);return}if(type===2){back.push(face);return}
  const f=[],b=[];
  for(let i=0;i<face.length;i++){
   const j=(i+1)%face.length;if(sides[i]!==2)f.push(face[i]);if(sides[i]!==1)b.push(face[i]);
   if((sides[i]|sides[j])===3){const v=vadd(face[i],vmul(vsub(face[j],face[i]),d[i]/(d[i]-d[j])));f.push(v);b.push(v)}
  }
  if(f.length>=3)front.push(f);if(b.length>=3)back.push(b);
 }
 build(polys){
  if(!polys.length)return;
  if(!this.normal){const p=polys[0];this.normal=unit3(cross3(vsub(p[1],p[0]),vsub(p[2],p[0])));this.offset=dot3(this.normal,p[0])}
  const f=[],b=[];for(const p of polys)this.split(p,this.faces,this.faces,f,b);
  if(f.length){this.front??=new MeshPartition();this.front.build(f)}if(b.length){this.back??=new MeshPartition();this.back.build(b)}
 }
 invert(){this.faces=this.faces.map(p=>p.slice().reverse());this.normal=vmul(this.normal,-1);this.offset=-this.offset;this.front?.invert();this.back?.invert();[this.front,this.back]=[this.back,this.front]}
 clip(polys){if(!this.normal)return polys;let f=[],b=[];for(const p of polys)this.split(p,f,b,f,b);if(this.front)f=this.front.clip(f);return f.concat(this.back?this.back.clip(b):[])}
 clipTo(tree){this.faces=tree.clip(this.faces);this.front?.clipTo(tree);this.back?.clipTo(tree)}
 all(){return this.faces.concat(this.front?.all()||[],this.back?.all()||[])}
}
function combineFaces(left,right,subtract=false){
 if(!left.length)return subtract?[]:right;if(!right.length)return left;
 const a=new MeshPartition(left),b=new MeshPartition(right);
 if(subtract)a.invert();
 a.clipTo(b);b.clipTo(a);b.invert();b.clipTo(a);b.invert();a.build(b.all());
 if(subtract)a.invert();
 return a.all().flatMap(p=>p.slice(2).map((v,i)=>[p[0],p[i+1],v])).filter(p=>Math.hypot(...cross3(vsub(p[1],p[0]),vsub(p[2],p[0])))>planeTolerance);
}

