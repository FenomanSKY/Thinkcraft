/* Project-wide history. View, focus, simulation time and credentials are session state. */
const journal={steps:[],cursor:0,saved:'',lastTextAt:0};
function historyState(){
 return JSON.stringify({code:s.code,objects:s.objects,devices:s.devices,links:s.links,limits:s.limits||{},extra:!!s.extra,wires:s.wires||[],shapes:cad.items,history:s.history||[],decisions:s.decisions||{},error:s.error});
}
function resetJournal(){
 const state=historyState();journal.steps=[{name:'Opened project',domain:'Project',state}];journal.cursor=0;journal.saved=state;journal.lastTextAt=0;
}
function syncHistoryButtons(){
 const undo=document.querySelector('.topbar [data-act="globalundo"]'),redo=document.querySelector('[data-act="globalredo"]');
 if(undo)undo.disabled=!journal.cursor;if(redo)redo.disabled=journal.cursor>=journal.steps.length-1;
}
function commitEdit(name,domain,typing=false){
 if(!journal.steps.length){resetJournal();return false}
 const state=historyState(),previous=journal.steps[journal.cursor];if(state===previous.state)return false;
 const notice=$('#notice');if(notice?.querySelector('[data-act="globalundo"]')){notice.classList.remove('show');notice.replaceChildren()}
 journal.steps.splice(journal.cursor+1);
 const now=Date.now(),step={name,domain,state};
 if(typing&&previous.typing&&journal.lastTextAt&&now-journal.lastTextAt<800&&previous.state!==journal.saved)journal.steps[journal.cursor]={...step,typing:true};
 else{journal.steps.push({...step,typing});journal.cursor++}
 journal.lastTextAt=typing?now:0;s.dirty=state!==journal.saved;syncHistoryButtons();
 const panel=document.querySelector('.rightscroll');if(s.historyOpen&&panel)panel.innerHTML=historyPanel();
 const status=document.querySelector('.statusbar>span:last-child');if(work()&&status)status.innerHTML=ic(s.dirty?'file':'check',12)+(s.dirty?'Unsaved changes':'Saved locally');
 return true;
}
function restoreStep(index){
 if(!Number.isInteger(index)||index<0||index>=journal.steps.length||index===journal.cursor)return;
 const previous=JSON.parse(journal.steps[index].state);cad.items=previous.shapes;delete previous.shapes;Object.assign(s,previous);
 cad.selected=cad.selected.filter(id=>cad.items.some(o=>o.id===id));if(!cad.selected.length&&cad.items.length)cad.selected=[cad.items.at(-1).id];
 if(!s.objects[s.selected])s.selected=Object.keys(s.objects)[0]||'';
 journal.cursor=index;journal.lastTextAt=0;s.dirty=journal.steps[index].state!==journal.saved;s.compiled=false;s.uploaded=false;
 render();statusMsg(index?'Restored · '+journal.steps[index].name:'Restored project start');
}
function historyControls(){
 return '<div class="history-tools">'+iconBtn('globalundo','Undo (Ctrl+Z)','undo','',journal.cursor?'':'disabled')+iconBtn('globalredo','Redo (Ctrl+Shift+Z / Ctrl+Y)','redo','',journal.cursor<journal.steps.length-1?'':'disabled')+btn('history','History','history','history-open'+(s.historyOpen?' on':''),'title="Project history" aria-expanded="'+!!s.historyOpen+'"')+'</div>';
}
function historyPanel(){
 return '<div class="inspsection"><div class="linehead"><h4>Project history</h4>'+tag((journal.steps.length-1)+' edits')+'</div><p class="help">Select a step to restore the project to that moment.</p></div><ol class="timeline">'+journal.steps.map((step,i)=>'<li class="'+(i===journal.cursor?'present':i>journal.cursor?'future':'')+'"><button data-act="restore:'+i+'" '+(i===journal.cursor?'aria-current="step"':'')+'><span class="history-marker">'+ic(({World:'cube',Circuit:'circuit',Sketch:'code',Assistant:'assistant',Bindings:'link',Project:'folder'})[step.domain]||'file',15)+'</span><span><small>'+esc(step.domain)+(i===journal.cursor?' · Current':'')+'</small><b>'+esc(step.name)+'</b></span></button></li>').join('')+'</ol>';
}
function undoNotice(label){
 const n=$('#notice');clearTimeout(statusMsg.timer);n.innerHTML=esc(label)+' <span aria-hidden="true">·</span> '+btn('globalundo','Undo','','textlink');n.classList.add('show');
 statusMsg.timer=setTimeout(()=>n.classList.remove('show'),5000);
}
function recordAction(a){
 const [k,v]=a.split(':');if(k==='apply')return; // AI proposals commit inside applyAI, including Auto-apply.
 const names={addpart:['Add '+(allParts.find(p=>p[0]===s.part)?.[1]||'component'),'Circuit'],bindsave:['Save '+(bindOptions[+v]?.[2]||'signal')+' binding','Bindings'],unbind:['Remove signal binding','Bindings'],reject:['AI: reject proposal','Assistant']};
 if(names[k]){const changed=commitEdit(...names[k]);if(changed&&k==='unbind')undoNotice('Removed binding')}
}
function demoHistory(){
 s.ai='pending';
 s.objects['Diverter arm'].x='90';commitEdit('Move Diverter arm','World');
 s.wires=[['D9','SIG']];commitEdit('Add wire D9 → Servo','Circuit');
 s.code=s.code.replace(fixLine,fixLine.slice(0,-1));s.error=true;commitEdit('Edit sketch.ino','Sketch');
 s.repair=true;applyAI(0);
 const extra=['Box','Wedge','Cylinder'].map((k,i)=>newShape(k,'Test piece '+(i+1),[i*24,-30,0]));cad.items.push(...extra);commitEdit('Add 3 test pieces','World');
 cad.items.splice(-3);commitEdit('Delete 3 objects','World');undoNotice('Deleted 3 objects');
}

