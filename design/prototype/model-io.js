let importDraft=null,importRequest=0;
function sampleImport(){
 const shape=newShape('Roller','Guide roller');shape.size=[24,24,48];
 return {name:'guide-roller.stl',faces:shapeFaces(shape),unit:'mm'};
}
function importDialog(sample=false){
 importRequest++;importDraft=sample?sampleImport():null;
 showDialog('Import model','<div class="import-layout"><div class="file-preview" id="import-preview"></div><div class="import-fields"><label class="file-picker">'+ic('folder',14)+' Choose file<input type="file" id="model-file" accept=".stl,.obj,.3mf"></label><small class="micro">STL, OBJ, 3MF</small>'+field('File units','import-unit',['mm','cm','inch'],'mm')+'<label class="field">Scale<input id="import-scale" type="number" min=".000001" step="any" value="1"></label><label class="axislabel">Position <small>mm</small></label><div class="axes">'+['X','Y','Z'].map((k,i)=>'<label>'+k+'<input id="import-p'+i+'" aria-label="Import position '+k+'" type="number" step="any" value="0"></label>').join('')+'</div></div></div><p class="formerror" id="import-error" role="alert"></p>',btn('importsample','Use sample','','textlink')+'<div class="fill"></div>'+btn('close','Cancel','','outline')+btn('modelimport','Import to workplane','upload','primary'),'import-dialog');refreshImport();
}
function refreshImport(){
 const el=$('#import-preview');if(!el)return;
 const go=$('[data-act="modelimport"]');go.disabled=!importDraft;
 if(!importDraft){el.innerHTML=ic('cube',38)+'<span>Model preview</span>';return}
 const {name,faces}=importDraft,{lo,hi,size}=bounds3(faces),center=vmul(vadd(lo,hi),.5),scale=115/Math.max(...size);
 const proj=p=>{const [x,y,z]=vsub(p,center);return [95+scale*(x*.82+y*.57),83+scale*(x*.32-y*.44-z*.80),x*.57-y*.82+z*.60]};
 const units={mm:1,cm:10,inch:25.4},factor=units[$('#import-unit').value]*Number($('#import-scale').value||1);
 el.innerHTML='<svg viewBox="0 0 190 165" aria-label="Mesh preview" role="img">'+paintMesh(faces,proj,'#a4bba7')+'</svg><b>'+esc(name)+'</b><small>'+size.map(v=>Number((v*factor).toFixed(2))).join(' × ')+' mm</small>';
}
async function read3mf(buf){
 const view=new DataView(buf),bytes=new Uint8Array(buf),nameDecoder=new TextDecoder();let eocd=bytes.length-22;
 while(eocd>=Math.max(0,bytes.length-65557)&&view.getUint32(eocd,true)!==0x06054b50)eocd--;
 if(eocd<0)throw Error('Invalid 3MF package');
 let at=view.getUint32(eocd+16,true);const count=view.getUint16(eocd+10,true);let chosen;
 for(let i=0;i<count;i++){if(view.getUint32(at,true)!==0x02014b50)throw Error('Invalid 3MF directory');
  const len=view.getUint16(at+28,true),name=nameDecoder.decode(bytes.subarray(at+46,at+46+len));
  if(/^3D\/[^/]+\.model$/i.test(name)){chosen={offset:view.getUint32(at+42,true),method:view.getUint16(at+10,true),size:view.getUint32(at+20,true),raw:view.getUint32(at+24,true)};break}
  at+=46+len+view.getUint16(at+30,true)+view.getUint16(at+32,true);
 }
 if(!chosen||chosen.raw>8e6)throw Error('Choose a 3MF with one local model under 8 MB');
 const pos=chosen.offset+30+view.getUint16(chosen.offset+26,true)+view.getUint16(chosen.offset+28,true);
 let blob=new Blob([bytes.subarray(pos,pos+chosen.size)]);
 if(chosen.method===8)blob=await new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();else if(chosen.method!==0)throw Error('Unsupported 3MF compression');
 const xml=new DOMParser().parseFromString(await blob.text(),'application/xml');
 if(xml.querySelector('parsererror'))throw Error('Invalid model XML');
 const defs=new Map([...xml.getElementsByTagNameNS('*','object')].map(o=>[o.getAttribute('id'),o]));
 function placed(item,parents=new Set()){
  const id=item.getAttribute('objectid'),o=defs.get(id);if(!o||parents.has(id))throw Error('Invalid 3MF component');
  const verts=[...o.getElementsByTagNameNS('*','vertex')].map(e=>['x','y','z'].map(k=>Number(e.getAttribute(k))));
  const tris=[...o.getElementsByTagNameNS('*','triangle')].map(e=>['v1','v2','v3'].map(k=>verts[Number(e.getAttribute(k))]));
  const children=[...o.getElementsByTagNameNS('*','component')].flatMap(c=>placed(c,new Set([...parents,id])));
  const m=item.getAttribute('transform')?.trim().split(/\s+/).map(Number);
  return tris.concat(children).map(t=>t.map(p=>m?[0,1,2].map(i=>p[0]*m[i]+p[1]*m[i+3]+p[2]*m[i+6]+m[i+9]):p));
 }
 const units={micron:.001,millimeter:1,centimeter:10,inch:25.4,foot:304.8,meter:1000},factor=units[xml.documentElement.getAttribute('unit')||'millimeter']||1;
 return [...xml.getElementsByTagNameNS('*','item')].flatMap(el=>placed(el)).map(f=>f.map(p=>vmul(p,factor)));
}
async function parseModel(file){
 if(file.size>8e6)throw Error('Choose a model under 8 MB for this preview');
 const ext=file.name.split('.').at(-1).toLowerCase(),buf=await file.arrayBuffer();let faces=[];
 if(ext==='3mf')faces=await read3mf(buf);
 else if(ext==='obj'){
  const vertices=[];for(const raw of new TextDecoder().decode(buf).split(/\r?\n/)){
   const [key,...v]=raw.split('#')[0].trim().split(/\s+/);
   if(key==='v')vertices.push(v.slice(0,3).map(Number));
   if(key==='f'){const pts=v.map(s=>{const i=Number(s.split('/')[0]);return vertices[i<0?vertices.length+i:i-1]});for(let i=2;i<pts.length;i++)faces.push([pts[0],pts[i-1],pts[i]])}
  }
 }else if(ext==='stl'){
  const d=new DataView(buf),n=buf.byteLength>=84?d.getUint32(80,true):0;
  if(n&&84+n*50===buf.byteLength){for(let i=0;i<n;i++)faces.push([0,1,2].map(k=>[0,1,2].map(j=>d.getFloat32(96+i*50+k*12+j*4,true))))}
  else{const txt=new TextDecoder().decode(buf),v=[...txt.matchAll(/\bvertex\s+([-\d.e+]+)\s+([-\d.e+]+)\s+([-\d.e+]+)/gi)].map(m=>m.slice(1).map(Number));for(let i=0;i+2<v.length;i+=3)faces.push(v.slice(i,i+3))}
 }else throw Error('Choose STL, OBJ or 3MF');
 if(!faces.length||faces.length>12000||faces.some(f=>f.some(p=>!p||p.length!==3||p.some(v=>!Number.isFinite(v)))))throw Error('Choose a valid mesh with 1–12,000 triangles for this preview');
 return {name:file.name,unit:'mm',faces};
}
function commitImport(){
 if(!importDraft)return;
 const units={mm:1,cm:10,inch:25.4},scale=$('#import-scale'),pos=[0,1,2].map(i=>$('#import-p'+i).valueAsNumber);
 if(!scale.reportValidity()||!(scale.valueAsNumber>0)||pos.some(v=>!Number.isFinite(v))){$('#import-error').textContent='Enter a positive scale and three coordinates.';return}
 const factor=units[$('#import-unit').value]*scale.valueAsNumber,model=normalizedMesh(importDraft.faces);
 const shape=Object.assign(newShape('Mesh',shapeName(importDraft.name.replace(/\.[^.]+$/,''))),model,{pos,size:model.size.map(v=>v*factor),source:importDraft.name});
 cad.items.push(shape);cad.selected=[shape.id];commitEdit('Import '+importDraft.name,'World');$('#modal').close();if(s.route!=='design')route('design');else render();undoNotice('Imported '+shape.name);
}
document.addEventListener('change',async e=>{if(e.target.id==='model-file'){
 const file=e.target.files[0];if(!file)return;const input=e.target,request=++importRequest;importDraft=null;refreshImport();$('#import-error').textContent='';
 try{const parsed=await parseModel(file);if(!input.isConnected||request!==importRequest)return;importDraft=parsed;$('#import-unit').value='mm'}catch(err){if(!input.isConnected||request!==importRequest)return;$('#import-error').textContent=err.message}
 refreshImport();
 }else if(e.target.id==='import-unit')refreshImport();
});
document.addEventListener('input',e=>{if(e.target.id==='import-scale')refreshImport()});

