let shapeDrag=null;
function normalizedMesh(faces){
 const {lo,hi,size}=bounds3(faces),pos=[(lo[0]+hi[0])/2,(lo[1]+hi[1])/2,lo[2]];
 return {pos,size,mesh:faces.map(face=>face.map(pt=>pt.map((v,i)=>(v-pos[i])/size[i])))};
}
function geometryDialog(title,body,submit,label){
 showDialog(title,body,btn('close','Cancel','','outline')+btn(submit,label,'check','primary'));
}
function groupSelection(){
 const set=selectedShapes(),solids=set.filter(o=>o.mode==='Solid'),holes=set.filter(o=>o.mode==='Hole');
 if(set.length<2||!solids.length){statusMsg('Select a solid and another object to group');return}
 let mesh=[];for(const item of solids)mesh=combineFaces(mesh,shapeFaces(item));for(const item of holes)mesh=combineFaces(mesh,shapeFaces(item),true);
 if(!mesh.length){statusMsg('The hole removes the entire solid');return}
 const group=Object.assign(newShape('Group',shapeName('Group')),normalizedMesh(mesh),{color:solids[0].color,children:structuredClone(set)});
 group.originalBounds={pos:[...group.pos],size:[...group.size]};cad.items=cad.items.filter(o=>!cad.selected.includes(o.id));cad.items.push(group);cad.selected=[group.id];commitEdit(holes.length?'Subtract hole and group':'Group solids','World');render();
}
function ungroupSelection(){
 const o=currentShape();if(!o?.children)return;
 const old=o.originalBounds,transformed=o.mirror||o.rot.some(v=>v!==0)||o.size.some((v,i)=>v!==old.size[i])||o.pos.some((v,i)=>v!==old.pos[i]);
 const children=o.children.map(child=>{
  const result=structuredClone(child);if(transformed){
   const local=shapeFaces(child).map(f=>f.map(p=>p.map((v,i)=>(v-old.pos[i])/old.size[i])));
   Object.assign(result,normalizedMesh(transformMesh(local,o)),{rot:[0,0,0],mirror:false});
  }return result;
 });
 cad.items=cad.items.filter(item=>item!==o);cad.items.push(...children);cad.selected=children.map(x=>x.id);commitEdit('Ungroup '+o.name,'World');render();
}
function cloneShape(o){
 const copy=structuredClone(o);copy.id=crypto.randomUUID();copy.name=shapeName(o.name);
 function freshChildren(item){for(const c of item.children||[]){c.id=crypto.randomUUID();freshChildren(c)}}freshChildren(copy);return copy;
}
function setShapeField(key,value){
 const o=currentShape();if(!o)return;const [prop,idx]=key.split(':');if(idx!==undefined){const v=Number(value);if(value===''||!Number.isFinite(v)||prop==='size'&&v<=0){render();statusMsg('Enter a valid dimension or coordinate');return;}o[prop][+idx]=v}
 else if(['segments','mass','friction'].includes(prop)){if(value===''||!Number.isFinite(+value)||+value<0)return;o[prop]=prop==='segments'?Math.max(6,Math.min(48,Math.round(+value))):+value}
 else {if(prop==='word'&&!value.trim()){render();statusMsg('Enter at least one character');return}o[prop]=prop==='binding'&&value==='Unbound'?null:value;}
 const names={size:'Resize',pos:'Move',rot:'Rotate',segments:'Set segments on',color:'Recolor',material:'Set material on',binding:'Bind',body:'Set body on',mass:'Set mass on',friction:'Set friction on',word:'Edit text on'};
 commitEdit((names[prop]||'Edit')+' '+o.name,prop==='binding'?'Bindings':'World');render();
}
function shapeAction(k,v){
 const o=currentShape(),set=selectedShapes();switch(k){
 case 'shapeadd':addShape(v);break;
 case 'shapetab':cad.tab=v;render();break;
 case 'ruler':cad.ruler=!cad.ruler;render();break;
 case 'solidmode':if(o){o.mode=v;commitEdit('Set '+o.name+' to '+v,'World');render()}break;
 case 'placeworld':if(o?.mode==='Solid'){
  let name=o.name,n=2;while(Object.hasOwn(s.objects,name)||['constructor','prototype','__proto__'].includes(name))name=o.name+' '+n++;
  const entry={...objectDefaults()['Conveyor frame'],shape:structuredClone(o),body:o.body,mass:String(o.mass),friction:String(o.friction)};
  ['x','y','z'].forEach((k,i)=>entry[k]=String(o.pos[i]));
  ['rx','ry','rz'].forEach((k,i)=>entry[k]=String(o.rot[i]));
  s.objects[name]=entry;s.selected=name;s.inspectPart=false;commitEdit('Place '+name+' in world','World');
  resetCamera();frameWorld(name);route('world');undoNotice('Placed '+name);
 }break;
 case 'group':groupSelection();break;
 case 'ungroup':ungroupSelection();break;
 case 'duplicate':if(o){const copy=cloneShape(o);copy.pos[0]+=10;cad.items.push(copy);cad.selected=[copy.id];commitEdit('Duplicate '+o.name,'World');render()}break;
 case 'mirror':if(o){o.mirror=!o.mirror;commitEdit('Mirror '+o.name+' on X','World');render()}break;
 case 'array':if(o)geometryDialog('Array selection',field('Axis','array-axis',['X','Y','Z'],'X')+'<label class="field">Copies<input id="copy-count" type="number" min="1" max="12" value="3"></label><label class="field">Spacing (mm)<input id="array-spacing" type="number" step="any" value="24"></label>','arraygo','Create array');break;
 case 'arraygo':{const count=$('#copy-count'),spacing=$('#array-spacing');if(!o||!count.reportValidity()||!Number.isInteger(count.valueAsNumber)||!Number.isFinite(spacing.valueAsNumber))break;
  const ids=[o.id],axis='XYZ'.indexOf($('#array-axis').value);
  for(let i=1;i<=count.valueAsNumber;i++){const copy=cloneShape(o);copy.pos[axis]+=i*spacing.valueAsNumber;cad.items.push(copy);ids.push(copy.id)}
  cad.selected=ids;$('#modal').close();commitEdit('Array '+o.name,'World');render();break}
 case 'align':if(set.length>1)geometryDialog('Align selection',field('Axis','align-axis',['X','Y','Z'],'X')+field('Reference','align-edge',['Minimum','Center','Maximum'],'Center'),'aligngo','Align');break;
 case 'aligngo':{const i='XYZ'.indexOf($('#align-axis').value),edge=$('#align-edge').value;
  const anchors=set.map(item=>{const b=bounds3(shapeFaces(item));return edge==='Minimum'?b.lo[i]:edge==='Maximum'?b.hi[i]:(b.lo[i]+b.hi[i])/2});
  const target=edge==='Minimum'?Math.min(...anchors):edge==='Maximum'?Math.max(...anchors):anchors.reduce((a,b)=>a+b,0)/anchors.length;
  set.forEach((item,j)=>item.pos[i]+=target-anchors[j]);$('#modal').close();commitEdit('Align '+set.length+' objects on '+'XYZ'[i],'World');render();break}
 case 'delete':if(set.length){cad.items=cad.items.filter(item=>!cad.selected.includes(item.id));cad.selected=[];const n=set.length===1?set[0].name:set.length+' objects';commitEdit('Delete '+n,'World');render();undoNotice('Deleted '+n)}break;
 case 'saveshape':if(o){const copy=cloneShape(o);copy.name=o.name;if(!putPref('myShapes',JSON.stringify([...cad.saved,copy]))){statusMsg('My shapes storage is full or unavailable');break}cad.saved.push(copy);cad.tab='My shapes';render();statusMsg('Saved to My shapes')}break;
 case 'shapeexport':if(!cad.items.length){statusMsg('Add a shape to export');break}
  geometryDialog('Export model',field('Format','export-format',['STL','OBJ'],'STL')+field('Geometry','export-scope',o?['Selection','All solids']:['All solids'],o?'Selection':'All solids')+'<p class="help">Coordinates are in millimetres. Group holes with a solid before exporting a cut.</p>','exportmesh','Export');break;
 case 'exportmesh':{const items=$('#export-scope').value==='Selection'?set:cad.items.filter(item=>item.mode==='Solid');if(!items.length){statusMsg('Select a solid to export');break}
  const faces=items.flatMap(shapeFaces),type=$('#export-format').value.toLowerCase(),name=(items.length===1?items[0].name:s.project).replace(/[<>:"/\\|?*\x00-\x1F]/g,'_');
  const fmt=p=>p.map(v=>Number(v.toFixed(5))).join(' ');let source;
  if(type==='obj')source='o shape\n'+faces.map((f,i)=>f.map(p=>'v '+fmt(p)).join('\n')+'\nf '+[3*i+1,3*i+2,3*i+3].join(' ')).join('\n');
  else source='solid shape\n'+faces.map(f=>'facet normal '+fmt(unit3(cross3(vsub(f[1],f[0]),vsub(f[2],f[0]))))+'\nouter loop\n'+f.map(p=>'vertex '+fmt(p)).join('\n')+'\nendloop\nendfacet').join('\n')+'\nendsolid shape';
  const url=URL.createObjectURL(new Blob([source],{type:'text/plain'}));const link=document.createElement('a');link.href=url;link.download=name+'.'+type;link.click();setTimeout(()=>URL.revokeObjectURL(url),1500);$('#modal').close();break}
 default:return false;
 }return true;
}
function focusHandle(key){const field=document.querySelector('[data-cad-field="'+key+'"]');field?.focus();field?.select?.()}
function endShapeDrag(e){
 if(!shapeDrag)return;const {key,start,x,y,object}=shapeDrag;shapeDrag=null;
 if(e.type==='pointercancel'){render();return}
 const delta=Math.abs(e.clientX-x)>Math.abs(e.clientY-y)?e.clientX-x:y-e.clientY;
 if(Math.abs(delta)<3){focusHandle(key);return}
 const [prop,i]=key.split(':');object[prop][i]=prop==='size'?Math.max(.1,start+Math.round(delta/3/cad.snap)*cad.snap):prop==='rot'?start+Math.round(delta):start+Math.round(delta/3/cad.snap)*cad.snap;
 commitEdit((prop==='rot'?'Rotate ':prop==='pos'?'Lift ':'Resize ')+object.name,'World');render();
}
document.addEventListener('dragstart',e=>{const tile=e.target.closest('[data-shape]');if(tile)e.dataTransfer.setData('text/x-workplane-shape',tile.dataset.shape)});
document.addEventListener('dragover',e=>{if(e.target.closest('#cadplane')&&e.dataTransfer.types.includes('text/x-workplane-shape'))e.preventDefault()});
document.addEventListener('drop',e=>{
 const svg=e.target.closest('#cadplane')?.querySelector('.workplane-svg');if(!svg)return;e.preventDefault();
 const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse()),project=cadProjector(),z=project([0,0,0]),a=vsub(project([1,0,0]),z),b=vsub(project([0,1,0]),z),det=a[0]*b[1]-a[1]*b[0];
 if(Math.abs(det)<.3){statusMsg('Use Iso or Top view to place on XY');return}
 const X=p.x-z[0],Y=p.y-z[1],snap=v=>Math.round(v/cad.snap)*cad.snap;
 addShape(e.dataTransfer.getData('text/x-workplane-shape'),[snap((X*b[1]-Y*b[0])/det),snap((a[0]*Y-a[1]*X)/det),0]);
});
document.addEventListener('click',e=>{const pick=e.target.closest('[data-pick]');if(pick)pickShape(pick.dataset.pick,e.shiftKey)});
document.addEventListener('pointerdown',e=>{const h=e.target.closest('[data-handle]'),o=currentShape();if(!h||!o)return;e.preventDefault();const key=h.dataset.handle,[prop,i]=key.split(':');shapeDrag={key,start:o[prop][i],x:e.clientX,y:e.clientY,object:o};h.setPointerCapture(e.pointerId)});
document.addEventListener('pointermove',e=>{if(!shapeDrag)return;const h=e.target.closest('[data-handle]'),{key,start,x,y}=shapeDrag;if(!h)return;const d=Math.abs(e.clientX-x)>Math.abs(e.clientY-y)?e.clientX-x:y-e.clientY;const t=h.querySelector('text');if(t&&Math.abs(d)>2)t.textContent=(start+Math.round(d/(key.startsWith('rot')?1:3))).toFixed(0)+(key.startsWith('rot')?'°':' mm')});
for(const event of ['pointerup','pointercancel'])document.addEventListener(event,endShapeDrag);
document.addEventListener('keydown',e=>{
 if(!['Enter',' '].includes(e.key))return;
 const handle=e.target.closest('[data-handle]'),picked=e.target.closest('[data-pick]'),action=e.target.closest('svg [data-act]');
 if(handle||picked||action){e.preventDefault();e.stopImmediatePropagation();if(handle)focusHandle(handle.dataset.handle);else if(picked)pickShape(picked.dataset.pick,e.shiftKey);else act(action.dataset.act)}
});

