/* Original technical illustrations. All dimensions are local drawing units. */
const paths = {
 undo:'M4 6v6h6M4 12l3-3c5-5 13-2 13 5v4',redo:'M20 6v6h-6m6 0-3-3c-5-5-13-2-13 5v4',
 fly:'m3 11 18-8-8 18-2-8Z',ruler:'m3 15 12-12 6 6L9 21Zm10-10 3 3m-6 0 2 2m-5 1 3 3m-6 0 2 2',
 trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
 bench:'M3 18h18M5 18V8l7-4 7 4v10M9 18v-5h6v5',home:'m3 11 9-7 9 7M5 10v10h14V10M10 20v-6h4v6',cube:'m12 3 8 4.5v9L12 21l-8-4.5v-9ZM4 7.5l8 4.5 8-4.5M12 12v9',circuit:'M3 7h8l3 4h6M3 16h6l3-3m-9-6a1.5 1.5 0 1 0 0 .1m17 3.9a1.5 1.5 0 1 0 0 .1M3 16a1.5 1.5 0 1 0 0 .1',link:'m10 13 4-4m-6 6-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m2 5a3 3 0 0 0 4 0l4-4a3 3 0 0 0-4-4l-2 2',code:'m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18',assistant:'M12 2c1.2 5.5 2.5 7 8 9-5.5 1.5-6.8 3.5-8 9-1.2-5.5-2.8-7.5-8-9 5.2-2 6.8-3.5 8-9Zm7 13 1.2 2.8L23 19l-2.8 1.2L19 23l-1.2-2.8L15 19l2.8-1.2Z',settings:'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6',folder:'M3 6h7l2 2h9v11H3Z',plus:'M12 5v14M5 12h14',search:'M16 16l5 5m-4-11a7 7 0 1 1-14 0 7 7 0 1 1 14 0',chevron:'m9 5 7 7-7 7',down:'m6 9 6 6 6-6',play:'m7 4 13 8-13 8Z',pause:'M8 4v16M16 4v16',stop:'M5 5h14v14H5Z',reset:'M4 9a8 8 0 1 1 0 7m0-13v6h6',clock:'M12 7v5l4 2m5-2a9 9 0 1 1-18 0 9 9 0 1 1 18 0',check:'m4 12 5 5L20 6',split:'M3 5h18v14H3Zm10 0v14',panel:'M3 4h18v16H3Zm6 0v16',rightpanel:'M3 4h18v16H3Zm12 0v16',bottom:'M3 4h18v16H3Zm0 10h18',target:'M3 8V4h5m8 0h5v4m0 8v4h-5m-8 0H3v-4',orbit:'M19 6c-3-2-9 0-13 4s-5 8-2 9 9-1 13-5 5-7 2-8Zm-8 5h2v2h-2Z',move:'M12 2v20M2 12h20M9 5l3-3 3 3m4 4 3 3-3 3M5 9l-3 3 3 3m4 4 3 3 3-3',rotate:'M6 6a8 8 0 1 1-2 8m0-11v6h6',hand:'M7 12V6a1.4 1.4 0 0 1 2.8 0v5-7a1.4 1.4 0 0 1 2.8 0v7-6a1.4 1.4 0 0 1 2.8 0v6-4a1.4 1.4 0 0 1 2.8 0v8c0 4-2 6-6 6-3 0-5-2-7-5l-2-4c-.5-1 1-2 2-1Z',pointer:'m5 3 14 9-7 1-3 7Z',layers:'m12 3 9 5-9 5-9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5',upload:'M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5',download:'M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4',compile:'m3 12 5 5L20 5',chart:'M3 4v16h18M5 14l4-5 4 5 6-8',terminal:'m3 7 5 5-5 5m8 0h9',chip:'M6 6h12v12H6ZM9 2v4m6-4v4m-6 12v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4',file:'M5 3h9l5 5v13H5Zm9 0v6h5',arrow:'M4 12h15m-6-6 6 6-6 6',close:'m5 5 14 14M19 5 5 19',warn:'m12 3 10 17H2Zm0 5v5m0 2v2',book:'M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1Zm9 1v14',bolt:'m13 2-9 12h7l-1 8 10-13h-8Z',sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2m-3 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',history:'M3 5v5h5m-5 0a9 9 0 1 1 1 7m8-11v6l4 2',save:'M4 3h13l4 4v14H4Zm4 0v7h9V3M8 21v-7h9v7',sliders:'M5 4v16M12 4v16M19 4v16M2 9h6m1 7h6m1-9h6',message:'M3 4h18v13H9l-5 4v-4H3Z',send:'m3 4 18 8-18 8 3-8Zm3 8h15',minus:'M5 12h14',grid:'M3 3h7v7H3Zm11 0h7v7h-7ZM3 14h7v7H3Zm11 0h7v7h-7Z',list:'M8 6h13M8 12h13M8 18h13M3 6h1m-1 6h1m-1 6h1',plug:'M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0Zm7 10v4',eye:'M2 12q10-14 20 0-10 14-20 0Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0',wire:'M3 17h6V7h12m-18 10a1 1 0 1 0 .1 0M21 7a1 1 0 1 0 .1 0',keyboard:'M2 6h20v12H2Zm4 4h1m3 0h1m3 0h1m3 0h1M7 14h10',branch:'M6 4v16m0-7c8 0 12-1 12-7M4 3h4v4H4Zm12 0h4v4h-4ZM4 17h4v4H4Z',scale:'M3 18h18l-3-9H6Zm5-12h8m-4 0v3',sensor:'M8 8a6 6 0 0 0 0 8m8-8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14m14-14a10 10 0 0 1 0 14m-6-7a1 1 0 1 1-2 0 1 1 0 1 1 2 0',motor:'M4 7h14v10H4Zm14 4h4v2h-4M2 9h2m-2 6h2',pin:'M12 21s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12Zm2-12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',drop:'M12 2s-7 8-7 13a7 7 0 0 0 14 0c0-5-7-13-7-13Z',copy:'M8 8h12v13H8Zm-4 9H2V2h13v3',external:'M4 6h10m-10 0v14h14V10m-7 3L21 3m-7 0h7v7',key:'M15 3a6 6 0 1 1-4 10l-7 7H2v-4l7-7a6 6 0 0 1 6-6Z',blocks:'M4 4h7v7H4Zm10 3h6v6h-6ZM6 14h7v7H6Z',moon:'M19 15A8 8 0 0 1 9 4a9 9 0 1 0 10 11Z'
};
function ic(n,size=17){return '<svg class="ico" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+(paths[n]||paths.chip)+'"/></svg>'}
function mark(){return '<svg class="brandmark" viewBox="0 0 34 34" aria-hidden="true"><rect x=".5" y=".5" width="33" height="33" rx="7" fill="var(--accent)"/><path fill="var(--accent-ink)" d="M7 23V10l9-4 9 4v6l-5 2 7 6-5 3-9-9v8Zm6-9 4 2 5-3-5-2Z"/></svg>'}
const svgNS='http://www.w3.org/2000/svg';
function artWorld(opts={}) {
 const yaw=opts.angle||0, a=(26+yaw)*Math.PI/180;
 const X=Math.cos(a),Y=Math.sin(a)*1.42;
 const pr=opts.project||((x,y,z)=>[+(71+x*X+y*Y).toFixed(1),+(188-x*Math.sin(a)*.80+y*Math.cos(a)*.60-z).toFixed(1)]);
 const c=(p)=>p.join(','), ps=(pts)=>pts.map(p=>c(pr(...p))).join(' ');
 const face=(pts,fill,stroke='#26312d',sw=.8)=>'<polygon points="'+ps(pts)+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+sw+'" stroke-linejoin="round"/>';
 const line=(p,q,col,w=1,dash='')=>'<path d="M'+c(pr(...p))+' L'+c(pr(...q))+'" stroke="'+col+'" stroke-width="'+w+'" fill="none" '+(dash?'stroke-dasharray="'+dash+'"':'')+'/>';
 const box=(x,y,z,w,d,h,colors)=>{const [t,f,l]=colors;return face([[x,y,z+h],[x+w,y,z+h],[x+w,y+d,z+h],[x,y+d,z+h]],t)+face([[x,y,z],[x,y+d,z],[x,y+d,z+h],[x,y,z+h]],l)+face([[x,y+d,z],[x+w,y+d,z],[x+w,y+d,z+h],[x,y+d,z+h]],f)};
 const silver=['#c4cfbd','#768677','#929f8e'],metal=['#9fad9f','#607365','#7f9081'],dark=['#50625c','#2f423c','#3c5149'],brass=['#f3c978','#b68443','#d9a359'],blue=['#85ada8','#507e7b','#65928b'];
 let s='<defs><radialGradient id="fruit" cx=".32" cy=".23" r=".82"><stop stop-color="#ffa083"/><stop offset=".42" stop-color="#e76e51"/><stop offset="1" stop-color="#993d31"/></radialGradient></defs>';
 // Contact shadows, several extrusion channels, bolted feet and braces.
 s+=face([[-10,-7,-2],[291,-7,-2],[291,81,-2],[-10,81,-2]],'#20332e35','none');
 for(let x of [7,125,254]) for(let y of [3,61]){s+=box(x-4,y-3,0,17,16,3,dark)+box(x,y,3,8,9,38,metal)+line([x+2,y+9,4],[x+2,y+9,37],'#c6cdb0',1.3)}
 s+=box(0,7,20,265,6,4,metal)+box(0,60,19,265,5,5,metal)+box(-4,0,40,280,71,12,silver);
 s+=box(-4,2,50,280,68,6,dark);
 for(let x=0;x<271;x+=7) s+=line([x,4,56.3],[x,67,56.3],x%14===0?'#64756b':'#485a51',1.1);
 s+=box(-3,-2,53,281,4,5,metal)+box(-3,69,47,281,4,8,silver)+line([0,73,50],[275,73,50],'#526459',1.8);
 for(let x=4;x<276;x+=28){let p=pr(x,73.4,51.5);s+='<circle cx="'+p[0]+'" cy="'+p[1]+'" r="1.35" fill="#33473e"/>'}
 function tomato(x,y,r){const [u,v]=pr(x,y,56+r*.87);return '<g transform="translate('+u+' '+v+') scale('+r/14+')"><ellipse cx="1" cy="10" rx="16" ry="6" fill="#18251d65"/><path d="M0-9c5-4 12-2 15 4 5 9-2 19-12 20-11 2-21-5-20-14 0-7 6-12 12-11Z" fill="url(#fruit)" stroke="#783f30" stroke-width=".8"/><path d="m-1-9-7-4 6 1 2-6 2 6 8-1-6 4 3 3-8-3-5 2Z" fill="#51643a"/><path d="M0-10q2-4 1-7" fill="none" stroke="#687445" stroke-width="1.6"/><path d="M-12-3q1-4 5-5" fill="none" stroke="#ffc2a0" stroke-width="1.6" opacity=".8"/></g>'}
 // Backend portal and edge controller, rendered in depth order.
 s+=box(178,-5,55,14,8,57,blue);
 s+=box(169,-5,110,28,83,8,silver)+box(172,17,103,19,33,7,dark);
 s+=face([[173,11,105],[173,62,105],[173,62,57],[173,11,57]],'#92d2bd28','#93c9b787',.7);
 s+=box(216,9,56,35,54,2,silver);s+=line([220,56,58.5],[245,56,58.5],'#839381',1);s+=tomato(226,36,13);
 s+=tomato(166,38,13);s+=box(179,71,54,10,8,58,blue)+line([182,79,58],[182,79,108],'#c3ddd0',1);
 s+=tomato(100,33,14);s+=tomato(48,40,13);
 // Rotating servo assembly mounted to conveyor, with a forked sorting gate.
 s+=box(70,64,55,29,18,3,metal)+box(73,62,58,22,18,17,brass)+box(71,62,74,26,18,5,dark);
 s+=box(79,65,79,10,10,6,silver);
 const anchor=pr(83,70,86);s+='<g class="gate-arm" data-x="'+anchor[0]+'" data-y="'+anchor[1]+'">';s+=face([[78,70,85],[81,75,85],[124,38,85],[122,32,85]],'#f3cc81','#8a6e3e',1);
 s+=face([[81,75,85],[124,38,85],[124,38,76],[81,75,79]],'#d7a45b','#8a6e3e',1);
 s+='</g>';const screw=pr(83,70,86);s+='<ellipse cx="'+screw[0]+'" cy="'+screw[1]+'" rx="3.2" ry="2" fill="#54685b"/>';
 s+=box(216,73,27,35,10,21,dark)+box(221,84,33,12,1,8,blue);
 for(let i=0;i<3;i++)s+=line([238+i*3,84,32],[238+i*3,84,40],'#acbaab',1);
 const pos={'Diverter arm':[84,72,84],'Weigh plate':[240,50,58],'Color zone':[180,32,95],'Conveyor frame':[55,71,47],'Belt drive':[228,80,40],'Tomato batch':[48,40,70]};const [cx,cy]=pr(...(pos[opts.selected]||pos['Diverter arm']));
 if(opts.gizmo){for(const [ex,ey,col,letter] of [[36,-15,'#f39988','X'],[24,19,'#9dd0a4','Y'],[0,-47,'#83c6d6','Z']])s+='<path d="M'+cx+' '+cy+'l'+ex+' '+ey+'" stroke="'+col+'" stroke-width="2"/><circle cx="'+(cx+ex)+'" cy="'+(cy+ey)+'" r="3.3" fill="'+col+'"/><text x="'+(cx+ex+5)+'" y="'+(cy+ey+2)+'" fill="var(--text)" font-size="9">'+letter+'</text>'}
 if(opts.callouts!==false){for(const [i,point,dx,dy] of [['01',[108,55,83],-22,-34],['02',[180,14,116],-20,-21],['03',[245,52,59],30,-21]]){let [u,v]=pr(...point);const col=i==='01'?'var(--accent)':'var(--text-muted)';s+='<g stroke="'+col+'" stroke-width=".9" fill="none"><path d="M'+u+' '+v+'l'+dx+' '+dy+'h'+(dx>0?10:-10)+'"/><circle cx="'+u+'" cy="'+v+'" r="2.2" fill="var(--canvas)"/></g><g transform="translate('+(u+dx+(dx>0?18:-18))+' '+(v+dy)+')"><rect x="-10" y="-6.5" width="20" height="13" rx="3" fill="var(--surface-2)" stroke="'+col+'" stroke-width=".8"/><text fill="'+col+'" font-size="8.5" text-anchor="middle" y="3">'+i+'</text></g>'}}
 return '<svg class="world-art" viewBox="48 -33 335 273" role="img" aria-label="Isometric tomato sorting conveyor with four tomatoes, a servo gate and a color sensing portal" font-family="Consolas,monospace">'+s+'</svg>'
}
const circParts={
 uno:[29,88,187,107],servo:[246,42,81,56],bread:[64,230,226,64],color:[223,141,52,35],weight:[270,180,54,33]
};
function artCircuit(opts={}){
 const marks=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
 const rect=(x,y,w,h,fill,rx=0,stroke='none')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+rx+'" fill="'+fill+'" stroke="'+stroke+'"/>';
 const label=(x,y,t,fill='var(--text-muted)',sz=7)=>'<text x="'+x+'" y="'+y+'" fill="'+fill+'" font-size="'+sz+'">'+t+'</text>';
 const dot=(x,y,r,color)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+color+'"/>';
 let s='';
 function wire(d,color){return '<path d="'+d+'" fill="none" stroke="var(--canvas)" stroke-width="5"/><path d="'+d+'" fill="none" stroke="var(--wire-'+color+')" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'}
 // Sockets are deliberately drawn independently of the board outline.
 s+=rect(26,90,181,101,'#47796c',6,'#92ac9e')+rect(21,106,24,24,'#bcc3b3',2,'#43564d')+rect(22,110,5,16,'#56655a')+rect(24,164,25,15,'#33413b',2)+rect(59,132,28,13,'#263a32',2);
 for(let i=0;i<4;i++)s+=dot([37,196,37,196][i],[98,98,181,181][i],3,'#c0cab7')+dot([37,196,37,196][i],[98,98,181,181][i],1.5,'#445c50');
 s+=rect(104,145,67,19,'#26362f',2)+marks(12,i=>rect(106+i*5.3,142,2,3,'#c4c9b2')+rect(106+i*5.3,164,2,3,'#c4c9b2'));
 s+=rect(52,93,124,7,'#2f3b32',1)+rect(68,181,113,7,'#2f3b32',1)+marks(18,i=>rect(54+i*6.9,95,2.5,2.5,'#a4aa91'))+marks(16,i=>rect(70+i*6.9,183,2.5,2.5,'#a4aa91'));
 s+=label(92,120,'UNO', '#e7e9d7',15)+label(92,130,'ATmega328P','#d0dfc9',6)+label(70,107,'13  12  11  10   9   8   7   6   5', '#d2dbc4',4.5)+label(72,178,'POWER              ANALOG IN', '#d7dec8',5.6);
 s+=rect(57,155,17,7,'#a9b5a5',3)+rect(53,116,10,8,'#d4c6a6',1)+dot(58,120,3,'#925a42')+dot(182,137,2,'#e6c880');
 s+=rect(247,56,62,36,'#c79d59',4,'#ecd299')+rect(245,56,66,8,'#70583d',2)+rect(239,66,8,13,'#a88650',2)+rect(309,66,8,13,'#a88650',2);
 s+=dot(275,72,11,'#e3d9ae')+'<path d="m255 78 40-17 2 5-40 17Z" fill="#e9e6cc" stroke="#6c735f"/>'+dot(276,72,2.3,'#657163')+label(247,44,'Servo · D9');
 s+=rect(228,139,45,29,'#78989c',3,'#aec3b8')+rect(240,144,13,14,'#293a37',1)+marks(4,i=>dot([233,266,233,266][i],[145,145,161,161][i],2.3,'#e6dfb3'))+label(225,131,'TCS3200');
 s+=rect(279,183,42,23,'#7d9474',2,'#bfcdb1')+rect(292,189,11,7,'#394439',1)+label(280,177,'HX711');
 s+=rect(52,228,246,65,'#d7d7c2',4,'#949c89')+rect(57,235,234,1.2,'#b1705e')+rect(57,238,234,1.2,'#799aa0')+rect(57,283,234,1.2,'#b1705e')+rect(57,286,234,1.2,'#799aa0')+rect(60,260,229,3,'#9caa97',1);
 for(let r of [244,249,254,269,274,279])s+=marks(30,i=>rect(67+i*7.1,r,2.8,2.7,'#758274',.5));
 s+=wire('M128 96V68Q128 63 133 63H224Q229 63 229 68V75H244','signal')+wire('M107 184V208Q107 213 112 213H216Q221 213 221 208V83Q221 79 226 79H244','red')+wire('M114 184V200Q114 205 119 205H212Q216 205 216 201V87Q216 83 221 83H244','ground');
 s+=wire('M147 96V79Q147 75 152 75H202Q210 75 210 82V150Q210 154 216 154H228','sda')+wire('M244 168V216Q244 220 240 220H195V246','sda')+wire('M290 205V217Q290 224 281 224H248V247','signal')+wire('M97 186V216Q97 220 91 220H75V247','red')+wire('M84 184V207Q84 210 79 210H63V250Q63 255 69 255H82','ground');
 const pins=[['D9',128,96],['D6',147,96],['5V',97,184],['GND',84,184],['SIG',244,75],['A1',156,184],['OUT',228,154],['D2',168,96],['DT',299,205]];
 if(opts.extra)s+=wire('M168 96V82H207V110H317V163H328V215H299V205','signal');
 for(const pair of opts.wires||[]){const start=pins.find(p=>p[0]===pair[0]),end=pins.find(p=>p[0]===pair[1]);if(start&&end){const mid=(start[1]+end[1])/2;s+=wire('M'+start[1]+' '+start[2]+'H'+mid+'V'+end[2]+'H'+end[1],'sda')}}
 for(const [n,x,y] of pins){s+=dot(x,y,2,'#ece9bf')+'<g class="pin" tabindex="0" role="button" aria-label="Pin '+n+'" data-pin="'+n+'"><circle cx="'+x+'" cy="'+y+'" r="7" fill="transparent"/><title>Pin '+n+'</title></g>'}
 if(opts.tip){s+=rect(109,65,49,15,'var(--surface-0)',3,'var(--accent)')+label(114,75.5,'UNO · D9','var(--accent)',7.7)}
 s+=label(54,307,'Breadboard',undefined,7.5);
 return '<svg class="circuit-art" role="group" aria-label="Tomato sorter circuit and named pins" viewBox="8 29 327 285" font-family="Consolas,monospace">'+s+'</svg>'
}
function thumb(id){
 const designs={
 uno:'<rect x="3" y="6" width="23" height="16" rx="3" fill="#689483"/><path d="M7 9h15m-14 10h15" stroke="#d0d2af" stroke-width="2" stroke-dasharray="1 1"/><rect x="1" y="11" width="6" height="5" fill="#c6c9b8"/><path d="M13 13h8v3h-8z" fill="#34473c"/>',
 bread:'<rect x="2" y="7" width="24" height="15" rx="2" fill="#c7cbb8"/><path d="M5 10h18m-18 9h18" stroke="#9f796c"/><path d="M5 13h18m-18 3h18" stroke="#647767" stroke-width="2" stroke-dasharray="1 2"/>',
 servo:'<path d="M5 11h16v10H5z" fill="#c59a57"/><path d="M3 12h20m-11 0V7" stroke="#7d6a4d" stroke-width="3"/><path d="m4 10 17-6" stroke="#ded7b4" stroke-width="3"/><path d="m19 21 4 3 4-1" fill="none" stroke="#d79775"/>',
 color:'<rect x="3" y="7" width="22" height="16" rx="2" fill="#789d9e"/><path d="M10 11h8v8h-8z" fill="#3a5148"/><path d="M6 10v2m16-2v2M6 18v2m16-2v2" stroke="#e0d6aa" stroke-width="2"/>',
 load:'<path d="m2 18 20-12 4 5L6 23Z" fill="#bbc5b7"/><path d="m7 18 1-1m7-4 3-2" stroke="#53635a" stroke-width="3"/><path d="m21 9 3-4 3 1" stroke="#d6a481" fill="none"/>',
 led:'<path d="M11 16v8m5-8v6" stroke="#a3b4a5"/><path d="M7 17h14v-2h-2V9c0-7-10-7-10 0v6H7Z" fill="#db856c"/><path d="M12 8v4" stroke="#f6ba99"/>',
 button:'<path d="M4 12h20v10H4z" fill="#909d90"/><circle cx="14" cy="13" r="6" fill="#46574e"/><path d="M6 20v4m16-4v4" stroke="#d4cfaf"/>',
 motor:'<path d="m4 11 6-4 10 1 1 11-7 3-10-3Z" fill="#a1ad9c"/><path d="m5 12 9 2 6-3m-6 3v7" fill="none" stroke="#66766b"/><path d="m20 12 6-2" stroke="#d3b878" stroke-width="2"/>',
 pot:'<circle cx="14" cy="15" r="8" fill="#9cad99"/><path d="M12 14V4h4v10z" fill="#d0c9ac"/><path d="M9 21v4m5-3v4m5-5v4" stroke="#c7a870"/>',
 lcd:'<rect x="1" y="7" width="26" height="16" rx="2" fill="#6c8c71"/><rect x="4" y="10" width="20" height="9" fill="#b6cba1"/><path d="M6 13h12m-12 3h8" stroke="#526d53" stroke-dasharray="2 1"/>',
 ultrasonic:'<rect x="2" y="10" width="24" height="11" fill="#789e9d"/><g fill="#adb9af" stroke="#556960" stroke-width="2"><circle cx="7" cy="13" r="5"/><circle cx="21" cy="13" r="5"/></g>',
 fsr:'<path d="m13 16-7 9" stroke="#cbbe8d" stroke-width="4"/><circle cx="17" cy="11" r="8" fill="#6c7c72" stroke="#bdc3a5" stroke-width="2"/>',
 solenoid:'<path d="M5 9h16v12H5z" fill="#c19470"/><path d="M8 9v12m3-12v12m3-12v12m3-12v12" stroke="#976342"/><path d="M1 15h5m15 0h6" stroke="#bec4ac" stroke-width="3"/>'
 };return '<svg class="part-thumb" viewBox="0 0 28 28" aria-hidden="true">'+(designs[id]||designs.motor)+'</svg>'}
