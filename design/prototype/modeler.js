/* Shape workspace, selection and parameter commands. */
function newShape(kind,name=kind,pos=[0,0,0]){
 const size={'L bracket':[82,48,38],'Perforated plate':[80,46,5],Roller:[24,24,52],Gear:[40,40,8],Tube:[24,24,22],Torus:[32,32,10],'3D text':[42,16,5]};
 return {id:crypto.randomUUID(),name,kind,pos:[...pos],size:size[kind]?.slice()||[24,24,24],rot:[0,0,0],segments:24,color:basicColors[0],material:'Aluminium',mode:'Solid',body:'Static',mass:.15,friction:.45,binding:null};
}
function shapeDemo(){
 const plate=newShape('L bracket','Servo mount'),bore=newShape('Cylinder','Mounting bore',[-16,-4,0]);
 bore.size=[16,16,17];bore.mode='Hole';bore.color=basicColors[2];
 return [plate,bore];
}
const cad={items:[],selected:[],tab:'Shapes',snap:1,ruler:true,nextId:1,axis:'X',saved:[],baseView:'Iso'};
function resetCad(items){cad.items=items??shapeDemo();cad.selected=cad.items.length?[cad.items.at(-1).id]:[];cad.tab='Shapes'}
const currentShape=()=>cad.items.find(o=>o.id===cad.selected.at(-1));
const selectedShapes=()=>cad.items.filter(o=>cad.selected.includes(o.id));
function pickShape(id,multi=false){
 if(!cad.items.some(o=>o.id===id))return;
 cad.selected=multi?(cad.selected.includes(id)?cad.selected.filter(k=>k!==id):[...cad.selected,id]):[id];render();
}
function shapeName(name){let label=name,n=2;while(cad.items.some(o=>o.name===label))label=name+' '+n++;return label}
function addShape(kind,position){
 const stored=cad.saved.find(o=>o.id===kind);
 if(!stored&&!shapeNames.includes(kind))return;
 const o=stored?structuredClone(stored):newShape(kind);
 o.id=crypto.randomUUID();if(stored&&o.children)o.children=cloneShape(stored).children;o.name=shapeName(o.name);o.pos=position||[Math.round(cad.items.length%3*9),-30,0];
 cad.items.push(o);cad.selected=[o.id];commitEdit('Add '+o.name,'World');render();
}
function cadLibrary(){
 const tile=(k,name,kind)=>'<button class="shape-tile" draggable="true" data-shape="'+esc(k)+'" data-act="shapeadd:'+esc(k)+'">'+shapeGlyph(shapeNames.includes(kind)?kind:'Box')+'<span>'+esc(name)+'</span></button>';
 const section=(h,kinds)=>'<h3 class="shape-group">'+h+'</h3><div class="shape-tiles">'+kinds.map(k=>tile(k,k,k)).join('')+'</div>';
 const contents=cad.tab==='Shapes'?section('Basic shapes',shapeNames.slice(0,10))+section('Engineering',shapeNames.slice(10)):cad.saved.length?'<div class="shape-tiles">'+cad.saved.map(o=>tile(o.id,o.name,o.kind)).join('')+'</div>':'<p class="help">Save a selection to reuse it in another project on this device.</p>';
 return '<aside class="library cad-library"><div class="panehead"><h2>'+ic('blocks')+'Shape library</h2>'+iconBtn('left','Collapse library','panel')+'</div><div class="lib-tabs">'+['Shapes','My shapes'].map(n=>btn('shapetab:'+n,n,'',cad.tab===n?'active':'')).join('')+'</div><div class="libscroll">'+contents+'</div><div class="libfoot">'+btn('import','Import model','upload','outline full')+'</div></aside>';
}
const cadButton=(a,name,icon,disabled=false)=>btn(a,name,icon,'cad-command',disabled?'disabled':'');
function cadProjector(){
 const angles={Top:[0,89.8],Front:[0,0.4],Right:[90,0.4],Iso:[-31,27]};
 const [yaw,elev]=angles[cad.baseView]||angles.Iso;const a=yaw*Math.PI/180,b=elev*Math.PI/180;
 return ([x,y,z])=>{const xx=x*Math.cos(a)-y*Math.sin(a),depth=x*Math.sin(a)+y*Math.cos(a);return [357+xx*3.7,268-depth*Math.sin(b)*3.7-z*Math.cos(b)*3.7,-depth*Math.cos(b)+z*Math.sin(b)]};
}
function cadPlane(){
 const pj=cadProjector(),o=currentShape(),multiple=cad.selected.length>1;
 const pt=p=>p.slice(0,2).map(x=>x.toFixed(1)).join(' '),line=(a,b,cls)=>'<path class="'+cls+'" d="M'+pt(pj(a))+'L'+pt(pj(b))+'"/>';
 let grid='';for(let n=-180;n<=180;n+=10){grid+=line([n,-115,0],[n,115,0],n===0?'datum':'gridline')+line([-180,n,0],[180,n,0],n===0?'datum':'gridline')}
 let solids='';const items=[...cad.items].sort((a,b)=>(a.mode==='Hole')-(b.mode==='Hole')||pj(a.pos)[2]-pj(b.pos)[2]);
 for(const item of items){
  const faces=shapeFaces(item),isHole=item.mode==='Hole',body=paintMesh(faces,pj,item.color,isHole);
  const content=isHole?'<g opacity=".83">'+body+'</g><g clip-path="url(#clip-'+item.id+')"><path d="'+Array.from({length:145},(_,i)=>'M'+(i*8-320)+' 465l480-480').join('')+'" fill="none" stroke="var(--info)" stroke-width="1.2" opacity=".8"/></g>':body;
  const clip=isHole?'<defs><clipPath id="clip-'+item.id+'">'+body+'</clipPath></defs>':'';
  solids+=clip+'<g role="button" tabindex="0" aria-label="Select '+esc(item.name)+'" data-pick="'+esc(item.id)+'">'+content+'</g>';
 }
 let handles='';
 if(o){
  const {lo,hi}=bounds3(shapeFaces(o)),[x,y,z]=lo,[X,Y,Z]=hi;
  const boxEdges=[[[x,y,z],[X,y,z]],[[X,y,z],[X,Y,z]],[[X,Y,z],[x,Y,z]],[[x,Y,z],[x,y,z]],[[x,y,Z],[X,y,Z]],[[X,y,Z],[X,Y,Z]],[[X,Y,Z],[x,Y,Z]],[[x,Y,Z],[x,y,Z]],[[x,y,z],[x,y,Z]],[[X,y,z],[X,y,Z]],[[X,Y,z],[X,Y,Z]],[[x,Y,z],[x,Y,Z]]];
  handles+=boxEdges.map(e=>line(...e,'selection-edge')).join('');
  const handle=(p,k,label,dx,dy)=>{
   const a=pj(p),hx=a[0]+dx,hy=a[1]+dy,txt=label+' '+o.size[k]+' mm';
   return '<g class="dimension" tabindex="0" role="button" aria-label="Edit '+label+'" data-handle="size:'+k+'"><path d="M'+pt(a)+'L'+hx+' '+hy+'"/><rect class="handle-point" x="'+(a[0]-3)+'" y="'+(a[1]-3)+'" width="6" height="6"/><rect x="'+(hx-36)+'" y="'+(hy-11)+'" width="72" height="22" rx="4"/><text x="'+hx+'" y="'+(hy+4)+'">'+txt+'</text></g>';
  };
  handles+=handle([X,y,z],0,'L',39,30)+handle([x,Y,z],1,'W',-63,18)+handle([X,Y,Z],2,'H',70,-18);
  const p=pj([(x+X)/2,(y+Y)/2,Z]);
  handles+='<g class="lift-handle" role="button" tabindex="0" aria-label="Lift on Z" data-handle="pos:2"><path d="M'+pt(p)+'v-34m-5 7 5-7 5 7"/><text x="'+(p[0]+8)+'" y="'+(p[1]-27)+'">Z</text></g>';
  const anchor=pj([x,y,Z]);handles+='<g class="rotate-handles" transform="translate('+(anchor[0]-83)+' '+(anchor[1]-50)+')">'+['X','Y','Z'].map((v,i)=>'<g role="button" tabindex="0" aria-label="Rotate '+v+'" data-handle="rot:'+i+'" transform="translate('+(i*21)+' 0)"><circle r="9"/><text y="4">'+v+'</text></g>').join('')+'</g>';
 }
 const ruler=cad.ruler?'<g class="work-ruler" transform="translate(35 439)"><path d="M0 0h185'+Array.from({length:11},(_,i)=>'M'+(i*18.5)+' 0v-'+(i%2?5:9)).join('')+'"/><text y="16">0</text><text x="83" y="16">25</text><text x="173" y="16">50 mm</text></g>':'';
 return '<section class="stage designstage"><div class="stagehead"><h2>'+ic('layers',16)+'Shape design</h2><span>'+cad.items.length+' objects · mm</span></div><div class="cad-toolbar">'+cadButton('group','Group','layers',!multiple)+cadButton('ungroup','Ungroup','branch',!o?.children)+cadButton('align','Align','sliders',!multiple)+cadButton('mirror','Mirror','split',!o)+cadButton('duplicate','Duplicate','copy',!o)+cadButton('array','Array','grid',!o)+iconBtn('delete','Delete selected objects','trash','',o?'':'disabled')+'</div><div class="cadplane" id="cadplane"><div class="cad-corner"><b>Workplane</b><span>XY · '+cad.baseView+'</span></div><svg class="workplane-svg" viewBox="0 0 760 472" role="group" aria-label="Shape workplane with editable dimension handles"><g class="cad-grid">'+grid+'</g>'+solids+handles+(cad.baseView==='Iso'?ruler:'')+'</svg>'+viewCube('cadview')+'</div><div class="cad-footer"><label>Grid snap <select id="cad-snap">'+[.1,.5,1,5,10].map(v=>'<option value="'+v+'" '+(v===cad.snap?'selected':'')+'>'+v+' mm</option>').join('')+'</select></label>'+btn('ruler','Ruler','ruler',cad.ruler?'on':'','aria-pressed="'+cad.ruler+'"')+'<span class="cad-hint">Shift-click to select multiple</span><div class="fill"></div>'+btn('placeworld','Place in world','cube','outline',o?.mode==='Solid'?'':'disabled title="Select a solid or group"')+btn('shapeexport','Export','download','outline')+'</div><div class="object-tray"><div class="tray-title">Workplane objects</div><div class="tray-items">'+cad.items.map(item=>'<button data-pick="'+esc(item.id)+'" class="'+(cad.selected.includes(item.id)?'selected':'')+'">'+ic(item.mode==='Hole'?'orbit':'cube',14)+esc(item.name)+'</button>').join('')+'</div></div></section>';
}
function availableSignals(){
 return bindOptions.filter((_,i)=>s.devices.includes(['servo','color','load','motor'][i])||(!s.blank&&i<3)).map(v=>v[0]);
}
function shapeInspector(){
 const o=currentShape();if(!o)return '<div class="inspsection"><h4>Shape properties</h4><p class="help">Choose a workplane object or add a shape from the library.</p></div>';
 const triple=(key,labels,title,unit)=>'<label class="axislabel">'+title+'<small>'+unit+'</small></label><div class="axes">'+labels.map((k,i)=>'<label><span>'+k+'</span><input type="number" step="any" '+(key==='size'?'min=".1"':'')+' data-cad-field="'+key+':'+i+'" aria-label="'+title+' '+k+'" value="'+Number(o[key][i].toFixed(2))+'"></label>').join('')+'</div>';
 const select=(id,arr,val)=>'<select data-cad-field="'+id+'">'+options(arr,val)+'</select>';
 return '<div class="inspsection"><div class="objectsum"><span class="objecttile">'+shapeGlyph(shapeNames.includes(o.kind)?o.kind:'Box')+'</span><div><div class="micro">'+esc(o.kind)+'</div><h3>'+esc(o.name)+'</h3></div></div><div class="solid-switch">'+['Solid','Hole'].map(k=>btn('solidmode:'+k,k,k==='Solid'?'cube':'orbit',o.mode===k?'picked':'','aria-pressed="'+(o.mode===k)+'"')).join('')+'</div></div><div class="inspsection"><h4>'+ic('ruler',14)+'Geometry</h4>'+triple('size',['L','W','H'],'Dimensions','mm')+triple('pos',['X','Y','Z'],'Position','mm')+triple('rot',['X','Y','Z'],'Rotation','°')+'<label class="field"><span>Segments</span><input type="number" min="6" max="48" data-cad-field="segments" value="'+o.segments+'"></label>'+(o.kind==='3D text'?'<label class="field"><span>Text</span><input maxlength="8" data-cad-field="word" value="'+esc(o.word||'R')+'"></label>':'')+'</div><div class="inspsection"><h4>'+ic('layers',14)+'Surface</h4><label class="field"><span>Color</span><input type="color" data-cad-field="color" value="'+o.color+'"></label><label class="field"><span>Material</span>'+select('material',['Aluminium','Steel','Plastic','Rubber'],o.material)+'</label></div><div class="inspsection"><h4>'+ic('cube',14)+'Physics</h4><label class="field"><span>Body type</span>'+select('body',['Static','Dynamic'],o.body)+'</label>'+['mass','friction'].map(k=>'<label class="field"><span>'+(k==='mass'?'Mass (kg)':'Friction')+'</span><input type="number" step=".01" min="0" data-cad-field="'+k+'" value="'+o[k]+'"></label>').join('')+'</div><div class="inspsection"><h4>'+ic('link',14)+'Binding</h4><label class="field"><span>Circuit signal</span>'+select('binding',['Unbound',...availableSignals()],o.binding||'Unbound')+'</label></div><div class="inspsection">'+btn('saveshape','Save to My shapes','save','outline full')+'</div>';
}

