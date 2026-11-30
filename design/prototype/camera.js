const cameraDefaults=()=>({mode:'Orbit',lens:'Perspective',view:'Iso',yaw:30,pitch:30,speed:1,center:[132,38,58],distance:510,active:false});
let camera=cameraDefaults(),cameraDrag=null;
const cameraTargets={'Diverter arm':[84,70,77],'Color zone':[182,31,91],'Weigh plate':[238,45,58],'Belt drive':[230,75,40],'Tomato batch':[82,38,68],'Conveyor frame':[132,36,38]};
function viewCube(action){
 const view=action==='cadview'?cad.baseView:camera.view;
 return '<div class="view-cube"><svg viewBox="0 0 83 73" role="group" aria-label="Camera direction">'+[
 ['Top','40,3 76,19 42,36 7,20',42,23],['Front','7,21 41,37 41,67 7,49',24,46],['Right','43,37 76,21 76,49 43,67',59,46]
 ].map(([n,points,x,y])=>'<g aria-pressed="'+(view===n)+'" data-act="'+action+':'+n+'" tabindex="0" role="button" aria-label="'+n+' view"><polygon points="'+points+'"/><text x="'+x+'" y="'+y+'">'+n.toUpperCase()+'</text></g>').join('')+'</svg>'+btn(action+':Iso','Iso','','cube-iso','aria-pressed="'+(view==='Iso')+'"')+'</div>';
}
function cameraAxes(){
 const a=camera.yaw*Math.PI/180,b=camera.pitch*Math.PI/180,c=Math.cos,sn=Math.sin;
 return {right:[c(a),sn(a),0],down:[-sn(a)*sn(b),c(a)*sn(b),-c(b)],near:[-sn(a)*c(b),c(a)*c(b),sn(b)]};
}
function worldProjection(){
 const basis=cameraAxes();
 return (x,y,z)=>{const d=vsub([x,y,z],camera.center),depth=dot3(d,basis.near);
  const zoom=camera.lens==='Perspective'?510/Math.max(95,camera.distance-depth):510/camera.distance;
  return [+(215+dot3(d,basis.right)*zoom*1.13).toFixed(2),+(103+dot3(d,basis.down)*zoom*1.13).toFixed(2)];
 };
}
function placedFaces(entry){
 return shapeFaces({...entry.shape,pos:['x','y','z'].map(k=>+entry[k]),rot:['rx','ry','rz'].map(k=>+entry[k])});
}
function frameWorld(name){
 const item=s.objects[name],all=Object.values(s.objects).filter(o=>o.shape);
 camera.active=true;s.pan=[0,0];s.zoom=1;
 if(name&&!item?.shape){camera.center=[...(cameraTargets[name]||[132,38,58])];camera.distance=280;return}
 if(!name&&!all.length){camera.center=[132,38,58];camera.distance=510;return}
 const faces=name?placedFaces(item):all.flatMap(placedFaces);
 if(!name&&!s.blank)faces.push([[-10,-7,0],[291,81,118],[132,38,58]]);
 const {lo,hi,size}=bounds3(faces);camera.center=vmul(vadd(lo,hi),.5);camera.distance=Math.max(65,Math.hypot(...size)*2);
}
function cameraModel(){
 const placed=Object.entries(s.objects).filter(([,o])=>o.shape);
 const project=camera.active||placed.length?worldProjection():undefined;
 const art=artWorld({project,angle:s.angle,gizmo:s.route==='world'&&!s.objects[s.selected]?.shape,selected:s.selected});
 if(!placed.length)return art;
 const basis=cameraAxes(),pr=project||worldProjection(),pj=p=>[...pr(...p),dot3(p,basis.near)];
 const parts=placed.map(([name,o])=>'<g aria-label="'+esc(name)+'">'+paintMesh(placedFaces(o),pj,o.shape.color)+'</g>').join('');
 return s.blank?'<svg class="world-art" viewBox="48 -33 335 273" role="img" aria-label="Placed workplane shapes">'+parts+'</svg>':art.replace('</svg>',parts+'</svg>');
}
function repaintWorld(){
 const m=$('#worldmodel');if(m){m.innerHTML=cameraModel();applyCamera();if(s.sim==='Running')animateGate()}
}
function resetCamera(){camera=cameraDefaults();s.pan=[0,0];s.zoom=1;s.angle=0}
function changeView(n){
 const angles={Top:[0,89.8],Front:[0,0],Right:[90,0],Iso:[30,30]};
 if(!angles[n])return;camera.active=true;camera.view=n;[camera.yaw,camera.pitch]=angles[n];
 camera.lens=n==='Iso'?'Perspective':'Orthographic';camera.mode='Orbit';releaseFly();s.pan=[0,0];s.zoom=1;render();
}
function cameraBar(){
 return '<div class="camera-bar"><div class="cam-mode">'+['Orbit','Fly'].map(v=>btn('cammode:'+v,v,v==='Orbit'?'orbit':'fly',camera.mode===v?'on':'','aria-pressed="'+(camera.mode===v)+'"')).join('')+'</div>'+btn('projection',camera.lens,'cube','projection')+'<label>Speed <select id="camera-speed" aria-label="Camera speed">'+[.5,1,2,4].map(n=>'<option value="'+n+'" '+(camera.speed===n?'selected':'')+'>'+n+'×</option>').join('')+'</select></label><div class="fill"></div>'+iconBtn('camhome','Camera home','home')+iconBtn('fitselection','Fit to selection','pin')+iconBtn('fitall','Fit all','target')+'</div>';
}
function cameraHUD(){
 if(camera.mode!=='Fly')return viewCube('camview')+'<div class="camera-help">Right-drag orbit · Middle-drag pan · Wheel zoom</div>';
 return viewCube('camview')+'<i class="aim" aria-hidden="true"></i><div class="fly-guide"><b>'+ic('fly',14)+' Fly mode</b><span>Click canvas for mouse look</span><div><kbd>WASD</kbd> Move <kbd>Q/E</kbd> Down/up <kbd>Shift</kbd> Faster <kbd>Esc</kbd> Exit</div></div>';
}
function releaseFly(){if(document.pointerLockElement)document.exitPointerLock()}
function cameraAction(k,v){
 if(k==='camview'){changeView(v);return true}
 if(k==='cadview'){cad.baseView=v;render();return true}
 if(k==='cammode'){camera.mode=v;camera.active=true;if(v==='Fly'){camera.view='Free';camera.lens='Perspective';s.tool='pointer'}else releaseFly();render();$('#worldcanvas')?.focus({preventScroll:true});return true}
 if(k==='projection'){camera.active=true;camera.lens=camera.lens==='Perspective'?'Orthographic':'Perspective';if(camera.lens==='Orthographic'){camera.mode='Orbit';releaseFly()}render();return true}
 if(['camhome','fitall','fitselection'].includes(k)){
  if(k==='camhome'){resetCamera();releaseFly();if(Object.values(s.objects).some(o=>o.shape))frameWorld(null)}
  else frameWorld(k==='fitselection'?s.selected:null);
  render();return true;
 }return false;
}
function lookCamera(dx,dy){camera.active=true;camera.view='Free';camera.yaw=(camera.yaw+dx*.32)%360;camera.pitch=Math.max(-88,Math.min(88,camera.pitch+dy*.26));repaintWorld()}
function cameraKey(e){
 if(camera.mode!=='Fly'||!['world','camera'].includes(s.route)||$('#modal').open||e.ctrlKey||e.metaKey||e.altKey||e.target.closest('input,select,textarea,[contenteditable]'))return false;
 const key=e.key.toLowerCase();
 if(key==='escape'){releaseFly();camera.mode='Orbit';render();return true}
 if(!'wasdqe'.split('').includes(key))return false;
 const b=cameraAxes(),step=(e.shiftKey?12:3)*camera.speed;
 const vec=({w:vmul(b.near,-1),s:b.near,d:b.right,a:vmul(b.right,-1),q:[0,0,-1],e:[0,0,1]})[key];
 camera.center=vadd(camera.center,vmul(vec,step));camera.active=true;repaintWorld();return true;
}
function cameraPointerDown(e){
 const world=e.target.closest('#worldcanvas');if(!world||e.target.closest('button,[data-act]'))return false;
 const type=e.button===2?'orbit':e.button===1?'pan':camera.mode==='Fly'?'fly':s.tool==='orbit'?'orbit':s.tool==='hand'?'pan':null;
 if(!type)return false;
 e.preventDefault();world.focus({preventScroll:true});cameraDrag={type,x:e.clientX,y:e.clientY};
 if(type==='fly'&&world.requestPointerLock){try{world.requestPointerLock()?.catch(()=>{})}catch{}}
 if(!document.pointerLockElement)world.setPointerCapture(e.pointerId);
 return true;
}
function cameraPointerMove(e){
 if(document.pointerLockElement&&camera.mode==='Fly'){lookCamera(e.movementX,e.movementY);return true}
 if(!cameraDrag)return false;const dx=e.clientX-cameraDrag.x,dy=e.clientY-cameraDrag.y;cameraDrag.x=e.clientX;cameraDrag.y=e.clientY;
 if(cameraDrag.type==='pan'){s.pan=[s.pan[0]+dx,s.pan[1]+dy];applyCamera()}else lookCamera(dx,dy);return true;
}
document.addEventListener('contextmenu',e=>{if(e.target.closest('#worldcanvas'))e.preventDefault()});
let hadPointerLock=false;
document.addEventListener('pointerlockchange',()=>{
 const locked=!!document.pointerLockElement;
 if(hadPointerLock&&!locked&&camera.mode==='Fly'){camera.mode='Orbit';render()}
 hadPointerLock=locked;cameraDrag=null;
});

