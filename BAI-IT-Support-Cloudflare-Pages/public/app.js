const $=s=>document.querySelector(s),KEY='supportdesk-v1';const SLA_BY_PRIORITY=Object.freeze({Critical:4,High:12,Medium:24,Low:48});let categories=['Support','Network & Security'],notifyStates=new Map(),pics=[],tickets=[],demo=false,target=95,view='dashboard',ticketGroup='active';try{const saved=JSON.parse(localStorage.getItem(KEY)||'null');if(saved){tickets=saved.tickets||[];if(Array.isArray(saved.categories))categories.push(...saved.categories);pics=Array.isArray(saved.pics)?saved.pics.filter(p=>typeof p==='string'&&p.trim()):[];target=saved.target||95;demo=!!saved.demo}}catch{}tickets.forEach(t=>{if(SLA_BY_PRIORITY[t.priority])t.sla=SLA_BY_PRIORITY[t.priority]});tickets.forEach(t=>{if(!Array.isArray(t.holdPeriods))t.holdPeriods=[];if(t.status==='Hold'&&!t.holdPeriods.some(p=>!p.end))t.holdPeriods.push({start:new Date().toISOString(),end:null})});const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const local=d=>new Date(new Date(d).getTime()+7*36e5).toISOString().slice(0,16),fmt=d=>new Date(d).toLocaleString('id-ID',{timeZone:'Asia/Jakarta',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' WIB',hours=t=>effectiveHours(t),onTime=t=>hours(t)<=Number(t.sla),selected=()=>tickets.filter(t=>canSeeTicket(t)&&matchesPeriod(t));let dataSyncQueue=Promise.resolve();function save(){try{const snapshot={tickets,target,demo,pics,categories};localStorage.setItem(KEY,JSON.stringify(snapshot));if(activeUser){const payload=JSON.stringify(snapshot);dataSyncQueue=dataSyncQueue.catch(()=>{}).then(async()=>{const response=await fetch("/api/data",{method:"PUT",credentials:"same-origin",headers:{"content-type":"application/json"},body:payload});let result;try{result=await response.json()}catch{throw Error("Respons server tidak valid.")}if(!response.ok||result.ok===false)throw Error(result.error||"Sinkronisasi database gagal.");return result}).catch(error=>{toast("Sinkronisasi server gagal: "+error.message);console.error("BAI ticket sync:",error)})}return true}catch{alert("Penyimpanan gagal. Ekspor data sebelum menutup halaman.");return false}}function toast(m){$('#toast').textContent=m;$('#toast').style.display='block';setTimeout(()=>$('#toast').style.display='none',2500)}function group(ts){const normalized=ts.map(t=>({...t,pic:canonicalPic(t.pic)}));return [...new Set(normalized.map(t=>t.pic))].map(pic=>{let all=normalized.filter(t=>t.pic===pic),done=all.filter(t=>t.status==='Selesai'),ok=done.filter(onTime);return{pic,all,done,ok,pct:done.length?ok.length/done.length*100:null}}).sort((a,b)=>b.all.length-a.all.length)}
function renderAnalytics(){
 const ts=selected(),done=ts.filter(t=>t.status==='Selesai'),active=ts.filter(isActiveTicket),late=active.filter(t=>!onTime(t)),onTimeDone=done.filter(onTime),avg=done.length?done.reduce((n,t)=>n+hours(t),0)/done.length:0,pct=done.length?onTimeDone.length/done.length*100:null;
 const metric=(label,value,sub)=>'<article><small>'+label+'</small><strong>'+value+'</strong><span>'+sub+'</span></article>';
 $('#analytics-metrics').innerHTML=metric('TOTAL TIKET',ts.length,'Dalam filter periode')+metric('TIKET AKTIF',active.length,'Masih membutuhkan tindak lanjut')+metric('KEPATUHAN SLA',pct===null?'—':pct.toFixed(1)+'%',onTimeDone.length+' dari '+done.length+' tiket selesai tepat waktu')+metric('RATA-RATA RESOLUSI',done.length?avg.toFixed(1)+' jam':'—','Hanya tiket selesai, di luar waktu Hold')+metric('MELEWATI SLA',late.length,'Tiket aktif melewati target');
 const now=new Date(),months=Array.from({length:6},(_,i)=>{const d=new Date(now.getFullYear(),now.getMonth()-5+i,1);return{key:d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'),label:d.toLocaleDateString('id-ID',{month:'short',year:'2-digit'}),count:0}});const monthMap=new Map(months.map(m=>[m.key,m]));ts.forEach(t=>{const key=local(t.created).slice(0,7);if(monthMap.has(key))monthMap.get(key).count++});const maxMonth=Math.max(1,...months.map(m=>m.count));
 $('#analytics-months').innerHTML=months.map(m=>'<div class="analytics-bar-row"><span>'+esc(m.label)+'</span><div><i style="width:'+(m.count/maxMonth*100)+'%"></i></div><b>'+m.count+'</b></div>').join('');
 const categoriesMap=new Map();ts.forEach(t=>{const k=t.category||'Belum dikategorikan';categoriesMap.set(k,(categoriesMap.get(k)||0)+1)});const cats=[...categoriesMap].sort((a,b)=>b[1]-a[1]),maxCat=Math.max(1,...cats.map(x=>x[1]));
 $('#analytics-categories').innerHTML=cats.length?cats.map(([name,count])=>'<div class="analytics-bar-row"><span title="'+esc(name)+'">'+esc(name)+'</span><div><i style="width:'+(count/maxCat*100)+'%"></i></div><b>'+count+'</b></div>').join(''):'<p class="analytics-empty">Belum ada data kategori.</p>';
 const priorities=['Critical','High','Medium','Low'];$('#analytics-priorities').innerHTML=priorities.map(p=>{const all=ts.filter(t=>t.priority===p),closed=all.filter(t=>t.status==='Selesai'),ontime=closed.filter(onTime),rate=closed.length?ontime.length/closed.length*100:null;return '<tr><td><strong>'+p+'</strong></td><td>'+all.length+'</td><td>'+closed.length+'</td><td>'+ontime.length+'</td><td>'+(rate===null?'—':rate.toFixed(1)+'%')+'</td></tr>'}).join('');
 $('#analytics-category-rows').innerHTML=cats.map(([name])=>{const all=ts.filter(t=>(t.category||'Belum dikategorikan')===name),closed=all.filter(t=>t.status==='Selesai'),mean=closed.length?closed.reduce((n,t)=>n+hours(t),0)/closed.length:null,rate=closed.length?closed.filter(onTime).length/closed.length*100:null;return '<tr><td><strong>'+esc(name)+'</strong></td><td>'+all.length+'</td><td>'+closed.length+'</td><td>'+(mean===null?'—':mean.toFixed(1))+'</td><td>'+(rate===null?'—':rate.toFixed(1)+'%')+'</td></tr>'}).join('')||'<tr><td colspan="5" class="analytics-empty">Belum ada data kategori.</td></tr>';
}

function render(){if(!activeUser)return;if(!sessionEnabled()){logout();return}syncAssignedAccounts();refreshPeriodYears();let ts=selected(),done=ts.filter(t=>t.status==='Selesai'),ok=done.filter(onTime),open=ts.filter(t=>isActiveTicket(t)),late=open.filter(t=>!onTime(t)),pct=done.length?ok.length/done.length*100:null;$('#target').value=target;$('#target').disabled=!isSuperAdmin();$('#target').title='Hanya Super Admin yang dapat mengatur target KPI';$('#cards').innerHTML=[['Total tiket',ts.length,'▤','Seluruh permintaan di periode ini'],['Tiket aktif',open.length,'◷',`${open.filter(t=>t.status==='Diproses').length} sedang diproses`],['SLA terpenuhi',pct===null?'—':pct.toFixed(1)+'%','✓',`${ok.length} dari ${done.length} tiket selesai`],['Melewati SLA',late.length,'↗','Tiket aktif yang perlu perhatian']].map(([a,b,c,d])=>`<article class="card"><div class="card-top"><span>${a}</span><span>${c}</span></div><strong>${b}</strong><small>${d}</small></article>`).join('');$('#percent').textContent=pct===null?'—':pct.toFixed(1)+'%';$('#donut').style.background=done.length?`conic-gradient(#15966f ${pct}%,#e4776b ${pct}% 100%)`:'#edf1f3';$('#legend').innerHTML=[['#15966f','Tepat waktu',ok.length],['#e4776b','Lewat SLA',done.length-ok.length],['#aebbc9','Belum selesai',open.length]].map(([c,a,b])=>`<div><span><i class="dot" style="background:${c}"></i>${a}</span><b>${b}</b></div>`).join('');let gs=group(ts);$('#bars').innerHTML=gs.length?gs.slice(0,4).map(g=>`<div class="barrow"><div class="barlabel"><span class="pic-name">${esc(g.pic)} <span class="pic-done-count">· ${g.done.length} selesai</span></span><b>${g.pct===null?'—':g.pct.toFixed(1)+'%'}</b></div><div class="track"><div class="fill" style="width:${g.pct||0}%;background:${g.pct!==null&&g.pct<target?'#dba47c':'#27977f'}"></div></div></div>`).join(''):'<div class="empty">Belum ada data PIC</div>';$('#kpirows').innerHTML=gs.map(g=>`<tr><td><strong>${esc(g.pic)}</strong></td><td>${g.all.length}</td><td>${g.done.length}</td><td>${g.ok.length}</td><td>${g.pct===null?'—':g.pct.toFixed(1)+'%'}</td><td>${g.done.length?(g.done.reduce((s,t)=>s+hours(t),0)/g.done.length).toFixed(1)+' jam':'—'}</td><td><span class="pill ${g.pct===null?'gray':g.pct>=target?'green':'amber'}">${g.pct===null?'Belum dinilai':g.pct>=target?'Tercapai':'Di bawah target'}</span></td></tr>`).join('')||'<tr><td colspan="7" class="empty">Belum ada data untuk periode ini.</td></tr>';renderTicketList(ts);if(isAdmin()){renderPics();renderCategories()}document.querySelectorAll('[data-discussion]').forEach(button=>button.onclick=()=>openDiscussion(button.dataset.discussion));document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>edit(b.dataset.edit));document.querySelectorAll('[data-assign-account]').forEach(select=>select.onchange=()=>{try{assignTicketAccount(select.dataset.assignAccount,select.value);toast('Penugasan PIC berhasil diperbarui')}catch(error){toast(error.message)}render()});document.querySelectorAll('[data-quick-status]').forEach(select=>select.onchange=()=>openQuickStatus(select.dataset.quickStatus,select.value));renderSlaAlerts();if(view==='analytics')renderAnalytics();if(typeof refreshDiscussionNotifications==='function')refreshDiscussionNotifications()}function edit(id){if(!activeUser||id&&!isAdmin())return;renderPics();renderCategories();let f=$('#form');f.reset();$('#error').textContent='';let t=tickets.find(t=>t.id===id);$('#ticket-pic-field').classList.toggle('hidden',!t);$('#ticket-status-field').classList.toggle('hidden',!t);if(!t)f.elements.status.value='Baru';$('#formtitle').textContent=t?'Detail & edit tiket':'Buat tiket baru';$('#delete').style.visibility=t?'visible':'hidden';if(t){for(let k of ['id','title','requester','department','pic','category','priority','status','sla','notes','rejectionReason','holdReason'])f.elements[k].value=t[k]||'';f.elements.created.value=local(t.created);f.elements.resolved.value=t.resolved?local(t.resolved):''}else{f.elements.id.value='';f.elements.created.value=local(Date.now())}if(!isAdmin()){f.elements.requester.value=activeUser.name;f.elements.status.value='Baru'}syncAssignmentDisplay(false);syncTicketSla();syncStatusFields();$('#modal').showModal()}$('#add').onclick=()=>edit();$('#close').onclick=()=>$('#modal').close();$('#form').onsubmit=e=>{e.preventDefault();if(!activeUser)return;let f=e.target,v=Object.fromEntries(new FormData(f));if(!isAdmin()&&v.id){$('#error').textContent='User hanya dapat membuat tiket baru.';return}let existingTicket=tickets.find(t=>t.id===v.id);if(!existingTicket)v.status='Baru';let now=Date.now(),previous=existingTicket,stamps=ticketTimestamps(previous,v.status,now),created=new Date(stamps.created),resolved=stamps.resolved?new Date(stamps.resolved):null;v.title=v.title.trim();v.rejectionReason=(v.rejectionReason||'').trim();v.holdReason=(v.holdReason||'').trim();if(v.status==='Ditolak'&&!v.rejectionReason){$('#error').textContent='Alasan penolakan wajib diisi.';return}if(v.status==='Hold'&&!v.holdReason){$('#error').textContent='Alasan Hold wajib diisi.';return}if(!categories.includes(v.category)){$('#error').textContent='Pilih kategori dari daftar yang tersedia.';return}Object.assign(v,ticketAssignment(previous,v.category));v.requester=v.requester.trim();v.department=(v.department||'').trim();if(!v.department){$('#error').textContent='Departemen wajib diisi.';return}let err=!v.title||!v.pic||!v.requester?'Judul, PIC, dan pelapor wajib diisi.':v.status==='Selesai'&&!resolved?'Isi waktu selesai untuk tiket Selesai.':resolved&&resolved<created?'Waktu selesai harus setelah waktu tiket dibuat.':created>Date.now()||resolved>Date.now()?'Waktu dibuat dan selesai tidak boleh di masa depan.':v.status!=='Selesai'&&resolved?'Kosongkan waktu selesai atau ubah status menjadi Selesai.':'';if(err){$('#error').textContent=err;return}Object.assign(v,stamps);v.sla=SLA_BY_PRIORITY[v.priority];if(!Number.isFinite(v.sla)||v.sla<=0)return;let idx=tickets.findIndex(t=>t.id===v.id);v.ownerId=previous?previous.ownerId:activeUser.id;v.holdPeriods=nextHoldPeriods(previous,v.status,now);if(idx>=0)tickets[idx]=v;else{v.id='IT-'+Date.now().toString(36).toUpperCase();tickets.push(v)}save();$('#modal').close();render();toast('Tiket berhasil disimpan')};$('#delete').onclick=async()=>{if(!isAdmin())return;if(confirm('Hapus tiket ini?')){const id=$('#form').elements.id.value;try{const response=await fetch('/api/tickets/'+encodeURIComponent(id),{method:'DELETE',credentials:'same-origin'});const result=await response.json();if(!response.ok||result.ok===false)throw Error(result.error||'Tiket gagal dihapus.');tickets=tickets.filter(t=>t.id!==id);save();$('#modal').close();render();toast('Tiket dihapus')}catch(error){$('#error').textContent=error.message}}};$('#target').onchange=e=>{if(!isSuperAdmin()){e.target.value=target;return}let v=Number(e.target.value);if(v<1||v>100){e.target.value=target;return}target=v;save();render()};['search','status','period','period-year','ticket-grouping'].forEach(id=>$('#'+id)?.addEventListener('input',render));function navigateToView(nextView){
 if(!activeUser||(!isAdmin()&&!['tickets','dashboard','problems'].includes(nextView)))return false;
 view=nextView;document.querySelectorAll('[data-view]').forEach(x=>x.classList.toggle('active',x.dataset.view===view));
 const problems=view==='problems';$('#problems-panel').classList.toggle('hidden',!problems);
 const analytics=view==='analytics';$('#analytics-panel').classList.toggle('hidden',!analytics);
 $('#charts').classList.toggle('hidden',view==='tickets'||view==='pics'||view==='categories'||view==='accounts'||problems||analytics);
 $('#cards').classList.toggle('hidden',view==='pics'||view==='categories'||view==='accounts'||problems||analytics);
 $('#account-panel').classList.toggle('hidden',view!=='accounts');renderAccounts();
 $('#pic-panel').classList.toggle('hidden',view!=='pics');$('#category-panel').classList.toggle('hidden',view!=='categories');
 $('.toolbar').classList.toggle('hidden',view==='pics'||view==='categories'||view==='accounts');
 $('.notice').classList.toggle('hidden',view==='pics'||view==='categories'||view==='accounts');
 $('#ticket-panel').classList.toggle('hidden',view==='kpi'||view==='analytics'||view==='pics'||view==='categories'||view==='accounts'||problems);
 $('#kpi-panel').classList.toggle('hidden',view!=='kpi');
 if(analytics)renderAnalytics();
 $('.sla-policy').classList.toggle('hidden',false);$('.sla-alert-panel').classList.toggle('hidden',problems);
 $('#crumb').textContent={dashboard:'Overview',problems:'Problem Berulang & AI',analytics:'IT Service Analytics',tickets:'Daftar tiket',kpi:'Kinerja & KPI',pics:'Kelola PIC',categories:'Kelola Kategori',accounts:'Kelola User'}[view];
 $('#title').textContent={dashboard:'Dashboard IT Support',problems:'Problem Berulang & AI Solution',analytics:'IT Service Analytics',tickets:'Daftar Tiket IT Support',kpi:'Kinerja & KPI Tim Support',pics:'Kelola PIC IT Support',categories:'Kelola Kategori Layanan TI',accounts:'Kelola User & Role'}[view];
 if(problems)renderProblems();else{window.scrollTo({top:0,behavior:'instant'});render();}return true;
}
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>navigateToView(b.dataset.view)));
$('#export').onclick=()=>{if(!isAdmin())return;let rows=[['ID','Judul','Nama Pelapor','Departemen','PIC','Kategori','Prioritas','Status','Dibuat (WIB)','Selesai (WIB)','SLA jam','Durasi jam','SLA hasil','Target KPI %','Catatan','Alasan penolakan','Alasan Hold','Ditolak pada (WIB)'],...selected().map(t=>[t.id,t.title,t.requester,t.department,t.pic,t.category||'Belum dikategorikan',t.priority,t.status,wibExport(t.created),t.resolved?wibExport(t.resolved):'',t.sla,hours(t).toFixed(2),t.status==='Ditolak'?'Tidak dinilai':t.status==='Selesai'?(onTime(t)?'Tepat waktu':'Lewat SLA'):(onTime(t)?'Dalam SLA':'Lewat SLA'),target,t.notes,t.rejectionReason,t.holdReason,t.rejectedAt?wibExport(t.rejectedAt):''])],csv='\uFEFF'+rows.map(r=>r.map(v=>'"'+String(v??'').replace(/^[=+@\-]/,"'$&").replace(/"/g,'""')+'"').join(',')).join('\r\n'),url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='BAI-IT-Support-'+($('#period-year').value||'semua-tahun')+'-'+($('#period').value||'semua-bulan')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};render();setInterval(render,30000);

function normalizePic(name){return String(name??'').trim().replace(/\s+/g,' ')}
function canonicalPic(name){const clean=normalizePic(name),key=clean.toLocaleLowerCase('id-ID');return ['rizwan syaifullah','rizwan syaifulah'].includes(key)?'Rizwan Syaifullah':clean}
function syncPics(){const seen=new Set();pics=[...pics,...tickets.map(t=>t.pic)].filter(p=>typeof p==='string'&&p.trim()).map(canonicalPic).filter(p=>{const key=p.toLocaleLowerCase('id-ID');if(seen.has(key))return false;seen.add(key);return true}).sort((a,b)=>a.localeCompare(b,'id-ID'))}
function renderPics(){
 syncPics();
 if(!isAdmin()){$('#pic-rows').innerHTML='';$('#pic-period-rows').innerHTML='';return}
 $('#pic-count').textContent=pics.length+' PIC';
 $('#pic-rows').innerHTML=pics.map(p=>{const assigned=tickets.filter(t=>canonicalPic(t.pic)===p);return '<tr><td><strong>'+esc(p)+'</strong></td><td>'+assigned.length+'</td><td>'+assigned.filter(isActiveTicket).length+'</td></tr>'}).join('')||'<tr><td colspan="3" class="empty">Belum ada PIC.</td></tr>';
 const mode=$('#pic-period-grouping')?.value||'month',periodTickets=selected(),buckets=new Map();
 periodTickets.forEach(t=>{
  const info=ticketGroupingInfo(t,mode),pic=canonicalPic(t.pic)||'Belum ditugaskan',key=info.key+'|'+pic;
  if(!buckets.has(key))buckets.set(key,{periodKey:info.key,periodLabel:info.label,pic,all:[],active:0,done:0,rejected:0});
  const row=buckets.get(key);row.all.push(t);if(isActiveTicket(t))row.active++;if(t.status==='Selesai')row.done++;if(t.status==='Ditolak')row.rejected++;
 });
 const rows=[...buckets.values()].sort((a,b)=>b.periodKey.localeCompare(a.periodKey)||a.pic.localeCompare(b.pic,'id'));
 $('#pic-period-rows').innerHTML=rows.map(row=>'<tr><td><strong>'+esc(row.periodLabel||'Semua periode')+'</strong></td><td>'+esc(row.pic)+'</td><td><strong>'+row.all.length+'</strong></td><td>'+row.active+'</td><td>'+row.done+'</td><td>'+row.rejected+'</td></tr>').join('')||'<tr><td colspan="6" class="empty">Belum ada tiket pada periode ini.</td></tr>';
}
$('#pic-form').onsubmit=e=>{e.preventDefault();if(!isAdmin())return;syncPics();const name=normalizePic($('#pic-name').value);$('#pic-error').textContent='';if(!name){$('#pic-error').textContent='Nama PIC wajib diisi.';return}if(pics.some(p=>p.toLocaleLowerCase('id-ID')===name.toLocaleLowerCase('id-ID'))){$('#pic-error').textContent='Nama PIC sudah ada dalam daftar.';return}pics.push(name);if(!save()){pics.pop();return}$('#pic-name').value='';renderPics();toast('PIC berhasil ditambahkan dan tersedia pada dropdown tiket')};
$('#pic-period-grouping').addEventListener('change',renderPics);syncPics();save();renderPics();

function syncTicketSla(){const f=$('#form');f.elements.sla.value=SLA_BY_PRIORITY[f.elements.priority.value]||''}
$('#form').elements.priority.addEventListener('change',syncTicketSla);

function slaAlertState(t,now=Date.now()){
 if(!isActiveTicket(t)||t.status==='Hold')return null;
 const targetHours=SLA_BY_PRIORITY[t.priority];if(!targetHours)return null;
 const due=slaDeadline(t,now),remaining=due-now;
 if(!Number.isFinite(remaining))return null;
 if(remaining<=0)return{ticket:t,kind:'late',remaining,due};
 if(remaining<=targetHours*36e5*.2)return{ticket:t,kind:'warning',remaining,due};
 return null;
}
function alertDuration(ms){const minutes=Math.max(1,Math.ceil(Math.abs(ms)/60000)),h=Math.floor(minutes/60),m=minutes%60;return(h?h+' jam ':'')+(m?m+' menit':h?'':'1 menit')}
function renderSlaAlerts(){
 const now=Date.now(),alerts=tickets.filter(canSeeTicket).map(t=>slaAlertState(t,now)).filter(Boolean).sort((a,b)=>a.due-b.due),late=alerts.filter(a=>a.kind==='late').length,warning=alerts.length-late;
 const states=new Map(alerts.map(a=>[a.ticket.id,a.kind])),fresh=alerts.filter(a=>notifyStates.get(a.ticket.id)!==a.kind);notifyStates=states;
 $('#alert-count').textContent=alerts.length;
 $('#alert-health').textContent=late?'Perlu penanganan':warning?'Mendekati tenggat':'SLA aman';$('#alert-health').className='pill '+(late?'red':warning?'amber':'green');
 const summary=alerts.length?warning+' tiket mendekati batas SLA · '+late+' tiket melewati SLA':'Tidak ada tiket aktif yang mendekati atau melewati batas SLA.';
 if($('#alert-summary').textContent!==summary)$('#alert-summary').textContent=summary;
 $('#sla-alerts').innerHTML=alerts.map(a=>{const t=a.ticket;return '<article class="sla-alert '+a.kind+'"><div class="alert-symbol">'+(a.kind==='late'?'!':'◷')+'</div><div class="alert-body"><div><span class="pill '+(a.kind==='late'?'red':'amber')+'">'+(a.kind==='late'?'Melewati SLA':'SLA segera berakhir')+'</span><span class="alert-ticket">'+esc(t.id)+' · '+esc(t.priority)+'</span></div><strong>'+esc(t.title)+'</strong><small>PIC: '+esc(t.pic)+' · Target '+SLA_BY_PRIORITY[t.priority]+' jam · Tenggat '+fmt(a.due)+'</small></div><div class="alert-action"><b>'+(a.kind==='late'?'Lewat ':'Sisa ')+alertDuration(a.remaining)+'</b><button type="button" class="edit" data-alert-edit="'+esc(t.id)+'">Buka tiket ↗</button></div></article>'}).join('');
 document.querySelectorAll('[data-alert-edit]').forEach(b=>b.onclick=()=>edit(b.dataset.alertEdit));
 if(fresh.length)toast('Peringatan SLA: '+fresh.length+' tiket perlu perhatian. Lihat Notifikasi SLA.');
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)render()});window.addEventListener('focus',render);

function normalizeCategory(name){return name.trim().replace(/\s+/g,' ')}
function syncCategories(){const seen=new Set();categories=[...categories,...tickets.map(t=>t.category)].filter(n=>typeof n==='string'&&n.trim()).map(normalizeCategory).filter(n=>{const key=n.toLocaleLowerCase('id-ID');if(seen.has(key))return false;seen.add(key);return true})}
function renderCategories(){syncCategories();const select=$('#ticket-category'),current=select.value,options='<option value="">Pilih kategori</option>'+categories.map(n=>'<option value="'+esc(n)+'">'+esc(n)+'</option>').join('');if(select.innerHTML!==options){select.innerHTML=options;select.value=current}$('#category-count').textContent=categories.length+' KATEGORI';$('#category-rows').innerHTML=categories.map(n=>{const assigned=tickets.filter(t=>t.category&&normalizeCategory(t.category).toLocaleLowerCase('id-ID')===n.toLocaleLowerCase('id-ID'));return '<tr><td><strong>'+esc(n)+'</strong></td><td>'+assigned.length+'</td><td>'+assigned.filter(t=>isActiveTicket(t)).length+'</td></tr>'}).join('')}
$('#category-form').onsubmit=e=>{e.preventDefault();if(!isAdmin())return;syncCategories();const name=normalizeCategory($('#category-name').value);$('#category-error').textContent='';if(!name){$('#category-error').textContent='Nama kategori wajib diisi.';return}if(categories.some(n=>n.toLocaleLowerCase('id-ID')===name.toLocaleLowerCase('id-ID'))){$('#category-error').textContent='Kategori sudah ada dalam daftar.';return}categories.push(name);if(!save()){categories.pop();return}$('#category-name').value='';renderCategories();toast('Kategori berhasil ditambahkan dan tersedia pada dropdown tiket')};
syncCategories();save();renderCategories();

function isActiveTicket(t){return !['Selesai','Ditolak'].includes(t.status)}
function matchesTicketGroup(t,group){return group==='completed'?t.status==='Selesai':group==='rejected'?t.status==='Ditolak':isActiveTicket(t)}
function syncStatusFields(){const f=$('#form'),rejected=f.elements.status.value==='Ditolak',held=f.elements.status.value==='Hold';$('#rejection-field').classList.toggle('hidden',!rejected);$('#hold-field').classList.toggle('hidden',!held);f.elements.rejectionReason.required=rejected;f.elements.holdReason.required=held;f.elements.resolved.required=false;syncTimeDisplay()}
$('#form').elements.status.addEventListener('change',syncStatusFields);
document.querySelectorAll('[data-ticket-group]').forEach(b=>b.onclick=()=>{ticketGroup=b.dataset.ticketGroup;$('#status').value='';document.querySelectorAll('[data-ticket-group]').forEach(x=>x.classList.toggle('active',x.dataset.ticketGroup===ticketGroup));render()});
function ticketGroupingInfo(ticket,mode){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(ticket.created));
 const part=type=>parts.find(p=>p.type===type)?.value||'';
 const year=Number(part('year')),month=Number(part('month')),day=Number(part('day'));
 if(!year||!month||!day)return{key:'unknown',label:'Tanggal tidak tercatat'};
 if(mode==='day')return{key:`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`,label:new Date(Date.UTC(year,month-1,day)).toLocaleDateString('id-ID',{weekday:'long',day:'2-digit',month:'long',year:'numeric',timeZone:'UTC'})};
 if(mode==='month')return{key:`${year}-${String(month).padStart(2,'0')}`,label:new Date(Date.UTC(year,month-1,1)).toLocaleDateString('id-ID',{month:'long',year:'numeric',timeZone:'UTC'})};
 if(mode==='year')return{key:String(year),label:String(year)};
 if(mode==='week'){
  const date=new Date(Date.UTC(year,month-1,day)),weekday=date.getUTCDay()||7;
  date.setUTCDate(date.getUTCDate()-weekday+1);
  const start=new Date(date),end=new Date(date);end.setUTCDate(end.getUTCDate()+6);
  const thursday=new Date(date);thursday.setUTCDate(thursday.getUTCDate()+3);
  const weekYear=thursday.getUTCFullYear(),firstThursday=new Date(Date.UTC(weekYear,0,4));
  firstThursday.setUTCDate(firstThursday.getUTCDate()-((firstThursday.getUTCDay()||7)-4));
  const week=Math.floor((thursday-firstThursday)/604800000)+1;
  const fmtDate=d=>d.toLocaleDateString('id-ID',{day:'2-digit',month:'short',timeZone:'UTC'});
  return{key:`${weekYear}-W${String(week).padStart(2,'0')}`,label:`Minggu ${week} · ${fmtDate(start)} – ${fmtDate(end)} ${weekYear}`};
 }
 return{key:'all',label:''};
}
function renderTicketList(ts){
 const search=$('#search').value.toLowerCase(),status=$('#status').value,grouping=$('#ticket-grouping')?.value||'none';
 for(const group of ['active','completed','rejected'])$('#'+group+'-count').textContent=ts.filter(t=>matchesTicketGroup(t,group)).length;
 const list=ts.filter(t=>matchesTicketGroup(t,ticketGroup)&&(!status||t.status===status)&&[t.id,t.title,t.pic,t.requester,t.department,t.category,t.notes,t.rejectionReason,t.holdReason].join(' ').toLowerCase().includes(search)).sort((a,b)=>new Date(b.created)-new Date(a.created));$('#count').textContent=list.length;
 let previousGroup=null;
 $('#rows').innerHTML=list.map(t=>{
 const info=ticketGroupingInfo(t,grouping),heading=grouping!=='none'&&info.key!==previousGroup?'<tr class="ticket-period-heading"><td colspan="7"><span>'+esc(info.label)+'</span><b>'+list.filter(x=>ticketGroupingInfo(x,grouping).key===info.key).length+' tiket</b></td></tr>':'';
 previousGroup=info.key;
 const done=t.status==='Selesai',rejected=t.status==='Ditolak',remaining=Number(t.sla)-hours(t),color=rejected?'gray':done?(onTime(t)?'green':'red'):remaining<0?'red':remaining<Number(t.sla)*.2?'amber':'green',reason=t.status==='Ditolak'?t.rejectionReason:t.status==='Hold'?t.holdReason:null;
 return heading+'<tr><td><span class="ticketid">'+esc(t.id)+' · '+fmt(t.created)+'</span><strong>'+esc(t.title)+'</strong><small>'+esc(t.requester)+' · '+esc(t.department||'Departemen belum diisi')+' · '+esc(t.category||'Belum dikategorikan')+'</small></td><td><span class="pill '+(['High','Critical'].includes(t.priority)?'red':t.priority==='Medium'?'amber':'gray')+'">'+esc(t.priority)+'</span></td><td>'+assignmentCell(t)+'</td><td>'+(!isAdmin()||!isActiveTicket(t)?'<span class="pill '+(rejected?'red':'green')+'">'+esc(t.status)+'</span>':'')+(isAdmin()&&isActiveTicket(t)?'<select class="quick-status-select" data-quick-status="'+esc(t.id)+'" aria-label="Ubah status '+esc(t.id)+'">'+['Baru','Diproses','Hold','Selesai','Ditolak'].map(status=>'<option'+(status===t.status?' selected':'')+'>'+status+'</option>').join('')+'</select>':'')+(reason?'<div class="current-status-reason">'+esc(reason)+'</div>':'')+'</td><td><span class="pill '+color+'">'+(rejected?'Tidak dinilai':t.status==='Hold'?'Ⅱ Dijeda · '+(remaining<0?'Lewat ':'Sisa ')+Math.abs(remaining).toFixed(1)+' jam':done?(onTime(t)?'✓ Tepat waktu':'Lewat SLA'):(remaining<0?'Lewat ':'Sisa ')+Math.abs(remaining).toFixed(1)+' jam')+'</span><small style="margin-top:5px">'+(rejected?'Ditolak: '+(t.rejectedAt?fmt(t.rejectedAt):'—'):'Target '+esc(t.sla)+' jam · '+(t.status==='Hold'?'Tenggat dijeda':fmt(slaDeadline(t))))+'</small>'+(t.status==='Hold'?'<small>SLA dijeda</small>':'')+'</td><td class="ticket-description">'+ticketDescription(t)+'</td><td>'+discussionButton(t)+'</td></tr>';
 }).join('')||'<tr><td colspan="7" class="empty">Tidak ada tiket pada kelompok atau filter ini.</td></tr>';
}

function pauseMilliseconds(t,until=Date.now()){
 const created=new Date(t.created).getTime(),limit=Number(until);let total=0;
 for(const p of t.holdPeriods||[]){const start=Math.max(created,new Date(p.start).getTime()),end=Math.min(limit,p.end?new Date(p.end).getTime():limit);if(Number.isFinite(start)&&Number.isFinite(end)&&end>start)total+=end-start}
 return total;
}
function effectiveHours(t,now=Date.now()){const end=new Date(t.resolved||t.rejectedAt||now).getTime();return Math.max(0,end-new Date(t.created).getTime()-pauseMilliseconds(t,end))/36e5}
function slaDeadline(t,now=Date.now()){return new Date(t.created).getTime()+Number(t.sla)*36e5+pauseMilliseconds(t,now)}
function nextHoldPeriods(previous,status,now=Date.now()){
 const periods=(previous?.holdPeriods||[]).map(p=>({...p}));const stamp=new Date(now).toISOString();
 if(status==='Hold'){if(!periods.some(p=>!p.end))periods.push({start:stamp,end:null})}
 else{for(const p of periods)if(!p.end)p.end=stamp}
 return periods;
}

function openQuickStatus(id,status){if(!isAdmin())return;
 const t=tickets.find(t=>t.id===id);render();if(!t||!isActiveTicket(t)||t.status===status)return;
 const f=$('#quick-status-form');f.reset();f.elements.ticketId.value=id;f.elements.previousStatus.value=t.status;f.elements.nextStatus.value=status;
 $('#quick-ticket-info').textContent=t.id+' · '+t.title+' · '+t.status+' → '+status;$('#quick-error').textContent='';
 const needsReason=['Hold','Ditolak'].includes(status);$('#quick-reason-label').classList.toggle('hidden',!needsReason);f.elements.reason.required=needsReason;
 $('#quick-reason-label').firstChild.textContent=status==='Ditolak'?'Alasan penolakan (wajib)':'Alasan Hold (wajib)';
 $('#quick-resolved-label').classList.toggle('hidden',!['Selesai','Ditolak'].includes(status));f.elements.resolved.required=false;f.elements.resolved.value=['Selesai','Ditolak'].includes(status)?local(Date.now()):'';
 $('#quick-status-hint').textContent=status==='Hold'?'SLA dijeda setelah status disimpan.':t.status==='Hold'&&isActiveTicket({status})?'SLA akan melanjutkan sisa waktu sebelumnya.':status==='Ditolak'?'Tiket dipindahkan ke tab Ditolak dan tidak dinilai dalam KPI SLA.':status==='Selesai'?'Waktu ditutup dicatat otomatis saat disimpan. Tiket dipindahkan ke tab Selesai.':'Status diperbarui tanpa mengubah informasi tiket lainnya.';
 $('#quick-status-modal').showModal();
}
function closeQuickStatus(){$('#quick-status-modal').close()}
$('#quick-close').onclick=closeQuickStatus;$('#quick-cancel').onclick=closeQuickStatus;
$('#quick-status-form').onsubmit=e=>{
 e.preventDefault();if(!isAdmin())return;const f=e.target,t=tickets.find(t=>t.id===f.elements.ticketId.value),status=f.elements.nextStatus.value,reason=f.elements.reason.value.trim(),now=Date.now();
 if(!t||!isActiveTicket(t)||t.status!==f.elements.previousStatus.value){$('#quick-error').textContent='Status tiket sudah berubah. Tutup form dan pilih kembali.';return}
 if(!['Baru','Diproses','Hold','Selesai','Ditolak'].includes(status))return;
 if(['Hold','Ditolak'].includes(status)&&!reason){$('#quick-error').textContent=status==='Hold'?'Alasan Hold wajib diisi.':'Alasan penolakan wajib diisi.';return}
 const before={...t},stamps=ticketTimestamps(t,status,now);t.holdPeriods=nextHoldPeriods(t,status,now);t.status=status;Object.assign(t,stamps);
 if(status==='Hold')t.holdReason=reason;if(status==='Ditolak')t.rejectionReason=reason;
 if(!save()){Object.assign(t,before);return}closeQuickStatus();render();toast('Status tiket diperbarui menjadi '+status);
};

function ticketDescription(t){return '<div class="ticket-note"><p>'+esc(t.notes&&t.notes.trim()?t.notes:'—')+'</p></div>'}

function ticketTimestamps(previous,status,now=Date.now()){
 const stamp=new Date(now).toISOString();return{created:previous?previous.created:stamp,resolved:status==='Selesai'?(previous?.status==='Selesai'&&previous.resolved?previous.resolved:stamp):null,rejectedAt:status==='Ditolak'?(previous?.status==='Ditolak'&&previous.rejectedAt?previous.rejectedAt:stamp):null};
}
function syncTimeDisplay(){const f=$('#form'),previous=tickets.find(t=>t.id===f.elements.id.value),stamps=ticketTimestamps(previous,f.elements.status.value);f.elements.created.value=local(stamps.created);f.elements.resolved.value=stamps.resolved||stamps.rejectedAt?local(stamps.resolved||stamps.rejectedAt):''}

function normalizedAccountName(name){return String(name||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('id-ID')}
function categoryAssignment(category){
 const mapping={'support':'Wahyu Zulkarnain','network & security':'Rizwan Syaifullah'},name=mapping[normalizedAccountName(category)];
 if(!name)return{pic:'Belum ditugaskan',assignedAccountId:null,assignmentMode:'auto'};
 const matches=accounts.filter(a=>accountEnabled(a)&&['administrator','superadmin'].includes(a.role)&&normalizedAccountName(a.name)===normalizedAccountName(name));
 return{pic:matches.length===1?matches[0].name:name,assignedAccountId:matches.length===1?matches[0].id:null,assignmentMode:'auto'};
}
function ticketAssignment(previous,category){
 if(previous&&!isActiveTicket(previous))return{pic:previous.pic,assignedAccountId:previous.assignedAccountId||null,assignmentMode:previous.assignmentMode||'legacy',assignedBy:previous.assignedBy,assignedAt:previous.assignedAt};
 if(previous&&normalizedAccountName(previous.category)===normalizedAccountName(category))return{pic:previous.pic||'Belum ditugaskan',assignedAccountId:previous.assignedAccountId||null,assignmentMode:previous.assignmentMode||'legacy',assignedBy:previous.assignedBy,assignedAt:previous.assignedAt};
 return categoryAssignment(category);
}
function syncAssignmentDisplay(categoryChanged=false){const f=$('#form'),previous=categoryChanged?null:tickets.find(t=>t.id===f.elements.id.value),assignment=ticketAssignment(previous,f.elements.category.value);f.elements.pic.value=f.elements.category.value?assignment.pic:'';$('#assignment-help').textContent=assignment.assignmentMode==='manual'?'PIC ditugaskan administrator. Ubah dari daftar tiket.':assignment.assignedAccountId?'PIC otomatis mengikuti kategori.':f.elements.category.value?'PIC otomatis: '+assignment.pic+'. Administrator perlu memastikan akun tujuan tersedia dengan role Administrator.':'Pilih kategori untuk menentukan PIC secara otomatis.'}
$('#form').elements.category.addEventListener('change',()=>syncAssignmentDisplay(true));
function syncAssignedAccounts(){let changed=false;for(const t of tickets){
 if(!isActiveTicket(t))continue;
 if(t.assignmentMode==='auto'&&!t.assignedAccountId){const a=categoryAssignment(t.category);if(a.assignedAccountId){Object.assign(t,a);changed=true}}
 const account=accounts.find(a=>a.id===t.assignedAccountId);if(account&&t.pic!==account.name){t.pic=account.name;changed=true}
 }if(changed)save()}
function assignmentCell(t){
 const current=accounts.find(a=>a.id===t.assignedAccountId),label=current?current.name:t.pic||'Belum ditugaskan';if(!isAdmin()||!isActiveTicket(t))return esc(!isActiveTicket(t)?t.pic||label:label);
 const admins=accounts.filter(a=>accountEnabled(a)&&['administrator','superadmin'].includes(a.role)),selected=admins.some(a=>a.id===t.assignedAccountId);
 return '<select class="assignment-select" data-assign-account="'+esc(t.id)+'" aria-label="Assign PIC '+esc(t.id)+'">'+(!selected?'<option value="" selected disabled>'+esc(label)+'</option>':'')+admins.map(a=>'<option value="'+esc(a.id)+'" '+(a.id===t.assignedAccountId?'selected':'')+'>'+esc(a.name)+' ('+esc(a.username)+')</option>').join('')+'</select>'+(!current&&t.assignmentMode==='auto'?'<small class="assignment-pending">Akun PIC belum terhubung. Buat/pilih akun Administrator dengan nama yang sesuai.</small>':'');
}
function assignTicketAccount(ticketId,accountId){
 if(!isAdmin())throw Error('Hanya administrator yang dapat melakukan assign tiket.');const t=tickets.find(t=>t.id===ticketId),account=accounts.find(a=>a.id===accountId&&accountEnabled(a)&&['administrator','superadmin'].includes(a.role));
 if(!t)throw Error('Tiket tidak ditemukan.');if(!isActiveTicket(t))throw Error('PIC tiket Selesai atau Ditolak sudah dikunci.');if(!account)throw Error('Pilih akun dengan role Administrator.');
 const before={...t};Object.assign(t,{pic:account.name,assignedAccountId:account.id,assignmentMode:'manual',assignedBy:activeUser.id,assignedAt:new Date().toISOString()});if(!save()){Object.assign(t,before);throw Error('Penugasan gagal disimpan.')}
}

function matchesPeriod(t){const date=local(t.created),month=$('#period').value,year=$('#period-year').value;return(!month||date.slice(5,7)===month)&&(!year||date.slice(0,4)===year)}
function periodYears(now=Date.now()){const currentYear=Number(local(now).slice(0,4));return Array.from({length:Math.max(0,currentYear-2026+1)},(_,index)=>String(2026+index))}
function refreshPeriodYears(){const select=$('#period-year'),current=select.value,years=periodYears(),options='<option value="">Semua tahun</option>'+years.map(y=>'<option value="'+y+'">'+y+'</option>').join('');if(select.innerHTML!==options){select.innerHTML=options;select.value=years.includes(current)?current:''}}

function wibExport(date){return new Date(new Date(date).getTime()+7*36e5).toISOString().slice(0,19).replace('T',' ')+' WIB'}
function updateWibClock(){refreshPeriodYears();$('#wib-clock').textContent=new Date().toLocaleString('id-ID',{timeZone:'Asia/Jakarta',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})+' WIB'}
updateWibClock();setInterval(updateWibClock,1000);

async function loadAppData(){
 const response=await fetch("/api/data",{credentials:"same-origin",cache:"no-store"});let data;try{data=await response.json()}catch{throw Error("Respons data server tidak valid.")}if(!response.ok||data.ok===false)throw Error(data.error||"Data tiket tidak dapat dimuat.");
 const localData=(()=>{try{return JSON.parse(localStorage.getItem(KEY)||"null")}catch{return null}})();
 if((data.tickets||[]).length===0&&Array.isArray(localData?.tickets)&&localData.tickets.length){
  tickets=localData.tickets.map(t=>({...t,ownerId:activeUser.id,assignedAccountId:null,assignedBy:null,assignmentMode:"legacy"}));
  categories=Array.isArray(localData.categories)?localData.categories:categories;pics=Array.isArray(localData.pics)?localData.pics:pics;target=Number(localData.target)||95;demo=!!localData.demo;
  await fetch("/api/data",{method:"PUT",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({tickets,categories,pics,target,demo})}).then(async r=>{const x=await r.json();if(!r.ok||x.ok===false)throw Error(x.error||"Migrasi data lokal gagal.")});
 }else{
  tickets=(data.tickets||[]).map(t=>({...t,sla:Number(t.sla)||24,holdPeriods:Array.isArray(t.holdPeriods)?t.holdPeriods:[]}));
  categories=Array.isArray(data.categories)?data.categories:["Support","Network & Security"];pics=Array.isArray(data.pics)?data.pics:[];target=Number(data.target)||95;demo=!!data.demo;
 }
 localStorage.setItem(KEY,JSON.stringify({tickets,target,demo,pics,categories}));syncPics();syncCategories();render();
}


const problemStopWords=new Set(['yang','dan','atau','di','ke','dari','pada','untuk','dengan','tidak','bisa','ada','saat','ketika','user','pengguna','kendala','masalah','error','issue','gangguan','tolong','mohon','terjadi','karena','agar','the','and','for','with']);
function problemTokens(value){return [...new Set(String(value||'').toLocaleLowerCase('id-ID').replace(/https?:\/\/\S+/g,' ').replace(/[^\p{L}\p{N}]+/gu,' ').split(/\s+/).filter(w=>w.length>2&&!problemStopWords.has(w)))];}
function problemSimilarity(a,b){const A=new Set(a),B=new Set(b);if(!A.size||!B.size)return{score:0,common:0};let common=0;for(const w of A)if(B.has(w))common++;return{score:common/(A.size+B.size-common),common};}
function buildProblemGroups(ts){
 const groups=[];
 for(const t of [...ts].sort((a,b)=>new Date(b.created)-new Date(a.created))){
  const titleTokens=problemTokens(t.title),contextTokens=problemTokens([t.category,t.notes].join(' ')).slice(0,36),cat=String(t.category||'').trim().toLowerCase();
  let best=null,bestScore=0;
  for(const g of groups){
   const titleSim=problemSimilarity(titleTokens,g.titleTokens),contextSim=problemSimilarity(contextTokens,g.contextTokens);
   const sameCat=!cat||!g.category||cat===g.category;
   const titleMatch=titleSim.common>=1&&titleSim.score>=0.25;
   const contextMatch=contextSim.common>=3&&contextSim.score>=0.18;
   const score=Math.max(titleMatch?titleSim.score:0,contextMatch?contextSim.score*0.86:0);
   const valid=(titleMatch||contextMatch)&&(sameCat||score>=0.34);
   if(valid&&score>bestScore){best=g;bestScore=score}
  }
  if(best){best.tickets.push(t);if(!best.category)best.category=cat;best.contextTokens=[...new Set([...best.contextTokens,...contextTokens])].slice(0,48);}
  else groups.push({titleTokens,contextTokens,category:cat,tickets:[t]});
 }
 return groups.filter(g=>g.tickets.length>=2).map(g=>{
  const all=g.tickets,done=all.filter(t=>t.status==='Selesai'),active=all.filter(t=>isActiveTicket(t)),counts=new Map();
  for(const t of all){const k=String(t.title||'Masalah tanpa judul').trim();counts.set(k,(counts.get(k)||0)+1)}
  return{title:[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]||'Masalah berulang',tickets:all,count:all.length,active:active.length,done:done.length,category:[...new Set(all.map(t=>t.category).filter(Boolean))].join(', ')||'Belum dikategorikan',departments:[...new Set(all.map(t=>t.department).filter(Boolean))]};
 }).sort((a,b)=>b.count-a.count||b.active-a.active);
}
function problemVisibleTickets(){return tickets.filter(canSeeTicket);}
let problemRefreshing=false,problemLastRefresh=0;
async function refreshProblemData(showToast=false){
 if(!activeUser||problemRefreshing)return false;
 problemRefreshing=true;
 try{
  await dataSyncQueue.catch(()=>{});
  const response=await fetch('/api/data',{credentials:'same-origin',cache:'no-store'});
  let data;try{data=await response.json()}catch{throw Error('Respons database tiket tidak valid.')}
  if(!response.ok||data.ok===false)throw Error(data.error||'Data tiket terbaru tidak dapat dimuat.');
  tickets=(data.tickets||[]).map(t=>({...t,sla:Number(t.sla)||24,holdPeriods:Array.isArray(t.holdPeriods)?t.holdPeriods:[]}));
  if(isAdmin()){
   categories=Array.isArray(data.categories)?data.categories:categories;
   pics=Array.isArray(data.pics)?data.pics:pics;
   target=Number(data.target)||target;
   demo=!!data.demo;
  }
  localStorage.setItem(KEY,JSON.stringify({tickets,target,demo,pics,categories}));
  problemLastRefresh=Date.now();
  if(view==='problems')renderProblems();
  if(showToast)toast('Data ticketing terbaru berhasil disinkronkan.');
  return true;
 }catch(error){
  console.error('Problem intelligence sync:',error);
  if(showToast)toast('Sinkronisasi gagal: '+error.message);
  return false;
 }finally{problemRefreshing=false}
}
function problemAnalysis(g){
 const ticketsInGroup=g.tickets||[];
 const stop=new Set(['yang','dan','atau','untuk','dari','pada','dengan','karena','agar','dalam','tidak','ada','ini','itu','sudah','belum','bisa','dapat','akan','saat','ketika','oleh','ke','di','dengan','the','and','for','from','with','this','that','was','were','have','has','not','error','masalah','gangguan','tiket','user','pengguna','mohon','tolong']);
 const words=new Map();
 for(const t of ticketsInGroup){
  const text=[t.title,t.notes,t.holdReason,t.rejectionReason].filter(Boolean).join(' ').toLocaleLowerCase('id-ID');
  const tokens=text.match(/[a-z0-9][a-z0-9._-]{2,}/g)||[];
  for(const w of new Set(tokens)){if(!stop.has(w))words.set(w,(words.get(w)||0)+1)}
 }
 const repeated=[...words].filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1]).slice(0,8);
 const notes=ticketsInGroup.filter(t=>String(t.notes||'').trim());
 const completedNotes=ticketsInGroup.filter(t=>t.status==='Selesai'&&String(t.notes||'').trim());
 const active=ticketsInGroup.filter(isActiveTicket);
 const departments=[...new Set(ticketsInGroup.map(t=>String(t.department||'').trim()).filter(Boolean))];
 const categories=[...new Set(ticketsInGroup.map(t=>String(t.category||'').trim()).filter(Boolean))];
 const formatNote=t=>String(t.notes||'').trim().replace(/\\s+/g,' ').slice(0,420);
 const dateLabel=t=>t.created?new Date(t.created).toLocaleDateString('id-ID',{timeZone:'Asia/Jakarta',day:'2-digit',month:'short',year:'numeric'}):'Tanggal tidak dicatat';
 const evidence=ticketsInGroup.slice(0,6).map(t=>'<li><b>'+esc(t.id||'Tanpa ID')+' · '+esc(t.title||'Tanpa judul')+'</b><small>'+esc(t.department||'Departemen tidak dicatat')+' · '+esc(t.status||'Status tidak dicatat')+' · '+esc(dateLabel(t))+'</small><p>'+esc(formatNote(t)||'Tidak ada uraian/catatan pada tiket ini.')+'</p></li>').join('');
 const completed=completedNotes.slice(0,5).map(t=>'<li><b>'+esc(t.id||'Tanpa ID')+' · '+esc(t.title||'Tanpa judul')+'</b><p>'+esc(formatNote(t))+'</p></li>').join('');
 const activeList=active.slice(0,5).map(t=>'<li>'+esc(t.id||'Tanpa ID')+' · '+esc(t.title||'Tanpa judul')+' — '+esc(t.status||'Status tidak dicatat')+'</li>').join('');
 const summary='Terdapat '+ticketsInGroup.length+' tiket dengan pola judul/uraian yang mirip'+(categories.length?' pada kategori '+categories.join(', '):'')+'.'+(departments.length?' Tiket berasal dari departemen: '+departments.join(', ')+'.':'');
 const cause=repeated.length
  ?'Istilah yang muncul berulang dalam judul/catatan tiket: '+repeated.map(([w,n])=>'"'+w+'" ('+n+' tiket)').join(', ')+'. Ini menunjukkan petunjuk gejala yang tercatat, belum membuktikan akar penyebab teknis.'
  :'Belum ada kata kunci teknis yang cukup konsisten pada catatan tiket untuk menyimpulkan dugaan akar penyebab. Perlu uraian gejala, lokasi/perangkat, pesan error, dan hasil pemeriksaan.';
 const handling=completed.length
  ?'Gunakan catatan pada tiket berstatus Selesai berikut sebagai riwayat tindakan yang pernah dicatat. Sistem tidak menganggapnya sebagai solusi teruji bila catatan tidak menjelaskan tindakan dan hasil pengujian.'
  :'Belum ada catatan tindakan pada tiket selesai dalam kelompok ini. Teknisi perlu memeriksa tiket aktif, mencatat langkah pemeriksaan, tindakan, dan hasil uji sebelum menetapkan solusi.';
 const followup=active.length
  ?'Prioritaskan tiket aktif berikut dan bandingkan gejala serta hasil pemeriksaannya:'
  :'Tidak ada tiket aktif dalam kelompok ini. Tinjau kembali tiket selesai untuk memastikan tindakan yang dicatat benar-benar menyelesaikan gangguan.';
 return{summary,cause,handling,evidence,completed,activeList,followup,counts:{notes:notes.length,completed:completedNotes.length,active:active.length},category:categories.join(', ')||'Belum dikategorikan'};
}
function formulateProblemSolution(index){
 const g=buildProblemGroups(problemVisibleTickets())[Number(index)];if(!g)return;
 const p=problemAnalysis(g),out=$('#problem-ai-output');
 out.innerHTML='<div class="problem-ai-result"><span class="problem-ai-label">ANALISIS BERDASARKAN DATA TIKET · '+esc(p.category)+'</span><h3>'+esc(g.title)+'</h3><p class="problem-ai-meta">'+g.count+' tiket terkait · '+g.active+' masih aktif · '+g.done+' selesai · '+p.counts.notes+' memiliki catatan</p><h4>1. Rumusan masalah</h4><p>'+esc(p.summary)+'</p><h4>2. Bukti dan uraian dari tiket</h4><ul>'+p.evidence+'</ul><h4>3. Indikasi penyebab dari catatan tiket</h4><p>'+esc(p.cause)+'</p><h4>4. Riwayat penanganan yang pernah dicatat</h4><p>'+esc(p.handling)+'</p>'+(p.completed?'<ul>'+p.completed+'</ul>':'<p>Belum ada catatan tindakan pada tiket selesai.</p>')+'<h4>5. Tindak lanjut yang disarankan</h4><p>'+esc(p.followup)+'</p>'+(p.activeList?'<ul>'+p.activeList+'</ul>':'')+'<p>Catat untuk setiap pemeriksaan: perangkat/aset dan lokasi, waktu kejadian, pesan error, langkah diagnosis, tindakan perbaikan, serta hasil uji pengguna. Rumusan akar masalah dan solusi final baru ditetapkan setelah bukti teknis tersebut tersedia.</p><p class="problem-ai-disclaimer">Analisis ini merangkum data aktual tiket yang dapat diakses akun Anda. Sistem tidak mengarang akar masalah atau menganggap catatan selesai sebagai solusi terverifikasi.</p></div>';
}
function renderProblems(){
 const root=$('#problems-panel');if(!root||root.classList.contains('hidden')||!activeUser)return;
 const ts=problemVisibleTickets(),groups=buildProblemGroups(ts),affected=groups.reduce((n,g)=>n+g.count,0),active=groups.reduce((n,g)=>n+g.active,0);
 $('#problem-total').textContent=ts.length;$('#problem-groups').textContent=groups.length;$('#problem-affected').textContent=affected;$('#problem-active').textContent=active;
 $('#problem-updated').textContent=(problemLastRefresh?'Sinkron D1 · ':'Data lokal · ')+new Date(problemLastRefresh||Date.now()).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'});
 $('#problem-list').innerHTML=groups.length?groups.map((g,i)=>'<article class="problem-item"><div class="problem-item-main"><div><span class="problem-rank">#'+(i+1)+'</span><span class="problem-category">'+esc(g.category)+'</span></div><h4>'+esc(g.title)+'</h4><p>'+g.count+' tiket berulang · '+g.active+' aktif · '+g.done+' selesai</p><small>Departemen: '+esc(g.departments.join(', ')||'Belum dicatat')+'</small></div><button type="button" class="problem-solve" data-problem-index="'+i+'">✦ Rumuskan solusi</button></article>').join(''):'<div class="problem-empty"><b>Belum ditemukan masalah berulang</b><p>Belum ada dua tiket atau lebih dengan pola judul atau uraian yang cukup mirip pada seluruh histori tiket yang dapat Anda akses. Lengkapi judul dan uraian tiket agar pola gangguan lebih mudah dikenali.</p></div>';
}
$('#problem-list')?.addEventListener('click',e=>{const b=e.target.closest('[data-problem-index]');if(b)formulateProblemSolution(b.dataset.problemIndex)});
$('#problem-refresh')?.addEventListener('click',()=>refreshProblemData(true));
setInterval(()=>{if(view==='problems')refreshProblemData(false)},30000);
