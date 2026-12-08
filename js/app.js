/* === Supabase === */
let ppSupabase = null;
let ppSession = null;
let ppOrganizationId = null;
let ppUserRole = null;
let employeePortalUser = null;
const PP_CONFIG = window.PRESENCEPRO_SUPABASE || {};
const PP_SUPABASE_READY = window.supabase && PP_CONFIG.url && PP_CONFIG.key && !PP_CONFIG.url.includes('YOUR_PROJECT_REF') && !PP_CONFIG.key.includes('YOUR_SUPABASE');
if(PP_SUPABASE_READY){
  ppSupabase = window.supabase.createClient(PP_CONFIG.url, PP_CONFIG.key, {auth:{autoRefreshToken:true,persistSession:true,detectSessionInUrl:true}});
}
function ppHasSupabase(){return !!ppSupabase;}
function ppAuthModal(show){const m=document.getElementById('authModal'); if(m)m.classList.toggle('open',show);}
function ppSetAuthStatus(msg){const el=document.getElementById('authStatus');if(el)el.textContent=msg||'';}
function ppSetProfileIdentity(fullName,role){
  const cleanName=(fullName||'Compte administrateur').trim();
  const name=document.querySelector('.profile-text strong');
  const roleEl=document.querySelector('.profile-text span');
  const avatar=document.querySelector('.profile-mini .avatar');
  if(name)name.textContent=cleanName;
  const roleLabels={owner:'Propriétaire',admin:'Administrateur',manager:'Responsable',viewer:'Consultation',employee:'Agent'};
  if(roleEl)roleEl.textContent=roleLabels[role]||'Compte';
  if(avatar)avatar.textContent=cleanName.split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'PP';
}
function ppSetDemoIdentity(){
  ppSetProfileIdentity('Mode démonstration','viewer');
}
function ppCanManageEmployees(){
  return !ppHasSupabase() || (!!ppSession && ['owner','admin','manager'].includes(ppUserRole));
}
function ppCanReviewHR(){
  return !ppHasSupabase() || (!!ppSession && ['owner','admin','manager'].includes(ppUserRole));
}
function ppCanManageOrganizationSettings(){
  return !ppHasSupabase() || (!!ppSession && ['owner','admin'].includes(ppUserRole));
}
function ppApplyRoleUi(){
  const addButton=document.getElementById('addEmployeeBtn');
  if(addButton)addButton.hidden=!ppCanManageEmployees();
  const settingsNav=document.querySelector('[data-section="settings"]');
  if(settingsNav)settingsNav.hidden=!ppCanManageOrganizationSettings();
  const calendarForm=document.getElementById('companyCalendarForm');
  if(calendarForm)calendarForm.hidden=!ppCanReviewHR();
}
async function ppLoadOrganization(){
  const {data,error}=await ppSupabase.from('profiles').select('organization_id,full_name,role').eq('id',ppSession.user.id).maybeSingle();
  if(error)throw error;
  if(!data){
    ppUserRole=null;
    const pending=JSON.parse(localStorage.getItem('pp_pending_org')||'null');
    if(pending){
      const {data:orgId,error:orgErr}=await ppSupabase.rpc('create_organization',{p_name:pending.org,p_full_name:pending.name});
      if(orgErr)throw orgErr;
      localStorage.removeItem('pp_pending_org');
      ppOrganizationId=orgId;
      const {data:createdProfile,error:profileErr}=await ppSupabase.from('profiles').select('organization_id,full_name,role').eq('id',ppSession.user.id).maybeSingle();
      if(profileErr)throw profileErr;
      ppUserRole=createdProfile?.role||null;
      if(createdProfile?.organization_id)ppOrganizationId=createdProfile.organization_id;
      ppSetProfileIdentity(createdProfile?.full_name||pending.name,ppUserRole);
    }else{
      const {data:emp,error:empErr}=await ppSupabase.from('employees').select('organization_id').eq('auth_user_id',ppSession.user.id).maybeSingle();
      if(empErr)throw empErr;if(emp){ppOrganizationId=emp.organization_id;ppUserRole='employee';}
    }
  }else{ppOrganizationId=data.organization_id;ppUserRole=data.role||null;ppSetProfileIdentity(data.full_name,ppUserRole);}
}
function ppLocalDateISO(date=new Date()){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Kinshasa',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  const values=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function ppTime(value){return value?new Date(value).toLocaleTimeString('fr-FR',{timeZone:'Africa/Kinshasa',hour:'2-digit',minute:'2-digit'}):'—';}
function ppDateLabel(value){return value?new Date(value+'T00:00:00').toLocaleDateString('fr-FR'):'—';}
function ppMinutes(value){if(!value||!/^\d{2}:\d{2}$/.test(value))return null;const [h,m]=value.split(':').map(Number);return h*60+m;}
function ppGetSettings(){try{return JSON.parse(localStorage.getItem('presencepro_settings_v1')||'{}')}catch{return {};}}
function ppAttendanceStatus(arrival){if(!arrival)return 'absent';const cfg=ppGetSettings(),cutoff=ppMinutes(cfg.startTime||'08:00');const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Kinshasa',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(arrival)).map(p=>[p.type,p.value]));const mins=Number(parts.hour)*60+Number(parts.minute);return mins>(cutoff??480)+15?'late':'present';}

let dashboardInsightsRequest=0;
async function renderDashboardInsights(){
 const set=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
 const list=document.getElementById('dashboardLateList');
 const caption=document.getElementById('dashboardInsightsCaption');
 if(ppSupabase&&ppOrganizationId&&ppSession){
  const requestId=++dashboardInsightsRequest;
  try{
   const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Kinshasa',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
   const today=parts.year+'-'+parts.month+'-'+parts.day;
   const endMs=Date.parse(today+'T00:00:00Z');
   const startDate=new Date(endMs-29*86400000).toISOString().slice(0,10);
   let rows=[],offset=0;
   while(true){
    const {data,error}=await ppSupabase.from('attendance').select('employee_id,attendance_date,arrival_at,employees!attendance_employee_id_fkey(full_name)').eq('organization_id',ppOrganizationId).gte('attendance_date',startDate).lte('attendance_date',today).order('attendance_date',{ascending:false}).range(offset,offset+499);
    if(error)throw error;
    const batch=data||[];rows.push(...batch);
    if(batch.length<500)break;
    offset+=500;
    if(requestId!==dashboardInsightsRequest)return;
   }
   if(requestId!==dashboardInsightsRequest)return;
   const arrivals=rows.filter(r=>r.arrival_at);
   const lateRows=arrivals.filter(r=>ppAttendanceStatus(r.arrival_at)==='late');
   const lateByEmployee=new Map();
   for(const row of lateRows){
    const key=row.employee_id||row.employees?.full_name||'unknown';
    const current=lateByEmployee.get(key)||{name:row.employees?.full_name||'Employé',count:0};
    current.count++;
    lateByEmployee.set(key,current);
   }
   const repeated=[...lateByEmployee.values()].filter(item=>item.count>=3).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'fr')).slice(0,5);
   const rate=arrivals.length?Math.round(lateRows.length/arrivals.length*100):0;
   set('dashboardThirtyDayArrivals',String(arrivals.length));
   set('dashboardThirtyDayLateRate',arrivals.length?rate+'%':'—');
   set('dashboardRepeatedLateCount',String([...lateByEmployee.values()].filter(item=>item.count>=3).length));
   if(list)list.innerHTML=repeated.map(item=>'<tr><td>'+escapeHTML(item.name)+'</td><td><span class="dashboard-late-pill">'+item.count+' retards</span></td></tr>').join('')||'<tr><td colspan="2" class="dashboard-empty">Aucun retard récurrent détecté sur les 30 derniers jours.</td></tr>';
   if(caption)caption.textContent='Analyse du '+ppDateLabel(startDate)+' au '+ppDateLabel(today)+' · '+arrivals.length+' arrivées enregistrées';
  }catch(error){
   if(requestId!==dashboardInsightsRequest)return;
   console.error('Analyse RH du tableau de bord impossible:',error);
   set('dashboardThirtyDayArrivals','—');set('dashboardThirtyDayLateRate','—');set('dashboardRepeatedLateCount','—');
   if(list)list.innerHTML='<tr><td colspan="2" class="dashboard-empty">Indicateurs temporairement indisponibles. Réessayez après vérification de la connexion.</td></tr>';
   if(caption)caption.textContent='Impossible de charger les données des 30 derniers jours.';
  }
  return;
 }
 const arrivals=history.filter(r=>r[2]&&r[2]!=='—');
 const lateRows=arrivals.filter(r=>r[4]==='late');
 const lateByEmployee=new Map();
 lateRows.forEach(r=>lateByEmployee.set(r[1],(lateByEmployee.get(r[1])||0)+1));
 const repeated=[...lateByEmployee.entries()].filter(([,count])=>count>=3).sort((a,b)=>b[1]-a[1]).slice(0,5);
 const rate=arrivals.length?Math.round(lateRows.length/arrivals.length*100):0;
 set('dashboardThirtyDayArrivals',String(arrivals.length));
 set('dashboardThirtyDayLateRate',arrivals.length?rate+'%':'—');
 set('dashboardRepeatedLateCount',String([...lateByEmployee.values()].filter(count=>count>=3).length));
 if(list)list.innerHTML=repeated.map(([name,count])=>'<tr><td>'+escapeHTML(name)+'</td><td><span class="dashboard-late-pill">'+count+' retards</span></td></tr>').join('')||'<tr><td colspan="2" class="dashboard-empty">Aucun retard récurrent détecté sur les pointages chargés.</td></tr>';
 if(caption)caption.textContent='Analyse des données de démonstration · '+arrivals.length+' arrivées chargées';
}
function ppRefreshDashboard(){
  const total=employees.filter(e=>e.active!==false).length;
  const onTime=employees.filter(e=>e.active!==false&&e.status==='present').length;
  const late=employees.filter(e=>e.active!==false&&e.status==='late').length;
  const arrived=onTime+late;
  const absent=Math.max(0,total-arrived);
  const pct=total?Math.round(arrived/total*100):0;
  [['totalEmployees',total],['presentCount',arrived],['lateCount',late],['absentCount',absent]].forEach(([id,val])=>{const el=document.getElementById(id);if(el)el.textContent=val;});
  const ring=document.querySelector('#progressRing strong');if(ring)ring.textContent=pct+'%';
  const legends=document.querySelectorAll('.progress-wrap .legend>div strong');if(legends.length===3){legends[0].textContent=onTime;legends[1].textContent=late;legends[2].textContent=absent;}
  const positive=document.querySelector('#presentCount')?.parentElement?.querySelector('small');if(positive)positive.textContent=`${pct}% de l’effectif`;
  const ringEl=document.getElementById('progressRing');if(ringEl)ringEl.style.setProperty('--progress',pct+'%');
  renderDashboardInsights();
  renderReports();
}
async function ppFetchAllRows(buildQuery,pageSize=500){
  const rows=[];
  for(let offset=0;;offset+=pageSize){
    const {data,error}=await buildQuery().range(offset,offset+pageSize-1);
    if(error)throw error;
    const batch=data||[];
    rows.push(...batch);
    if(batch.length<pageSize)break;
  }
  return rows;
}
async function ppLoadEmployees(){
  if(!ppSupabase||!ppOrganizationId)return;
  const today=ppLocalDateISO();
  const since=new Date();since.setDate(since.getDate()-30);const sinceISO=ppLocalDateISO(since);
  const [employeeRows,attendanceRows]=await Promise.all([
    ppFetchAllRows(()=>ppSupabase.from('employees').select('*').eq('organization_id',ppOrganizationId).order('created_at',{ascending:true}).order('id',{ascending:true})),
    ppFetchAllRows(()=>ppSupabase.from('attendance').select('*').eq('organization_id',ppOrganizationId).gte('attendance_date',sinceISO).lte('attendance_date',today).order('attendance_date',{ascending:false}).order('created_at',{ascending:false}).order('id',{ascending:true}))
  ]);
  const employeeMap=new Map(employeeRows.map(e=>[e.id,e]));
  const todayAttendance=new Map();
  for(const row of attendanceRows){
    if(row.attendance_date===today&&!todayAttendance.has(row.employee_id))todayAttendance.set(row.employee_id,row);
  }
  const photoPaths=employeeRows.filter(e=>e.photo_path).map(e=>e.photo_path);
  const photoUrls=new Map();
  if(photoPaths.length){
    const {data: signedPhotos,error:photoError}=await ppSupabase.storage.from('employee-photos').createSignedUrls(photoPaths,3600);
    if(photoError)console.warn('PrésencePro : certaines photos ne peuvent pas être chargées.',photoError);
    for(const item of (signedPhotos||[])){
      if(item.path&&item.signedUrl)photoUrls.set(item.path,item.signedUrl);
    }
  }
  employees.length=0;
  for(const e of employeeRows){
    const a=todayAttendance.get(e.id);
    const arrival=a?.arrival_at||null;
    employees.push({id:e.id,name:e.full_name,email:e.email||'',code:e.code,department:e.department||'Autre',active:e.active!==false,status:ppAttendanceStatus(arrival),time:ppTime(arrival),initials:e.full_name.split(' ').map(x=>x[0]).join('').slice(0,2).toUpperCase(),photo:e.photo_path?photoUrls.get(e.photo_path)||'':'',authUserId:e.auth_user_id||null,accountLinked:!!e.auth_user_id,hireDate:e.hire_date||'',exitDate:e.exit_date||'',fingerprint:false,nativeBiometric:false,biometricId:null,supabaseId:e.id});
  }
  history.splice(0,history.length,...attendanceRows.map(r=>{const emp=employeeMap.get(r.employee_id);return [ppDateLabel(r.attendance_date),emp?.full_name||'Employé supprimé',ppTime(r.arrival_at),ppTime(r.departure_at),r.arrival_at?ppAttendanceStatus(r.arrival_at):'absent'];}));
  renderRecent();renderEmployees();renderHistory();renderBiometric();ppRefreshDashboard();
}
async function ppCompressEmployeePhoto(file){
  if(!file)return null;
  if(!file.type||!file.type.startsWith('image/'))throw new Error('Choisissez un fichier image.');
  if(file.size>15*1024*1024)throw new Error('La photo dépasse 15 Mo. Choisissez une image plus légère.');
  const objectUrl=URL.createObjectURL(file);
  try{
    const image=await new Promise((resolve,reject)=>{
      const img=new Image();
      img.onload=()=>resolve(img);
      img.onerror=()=>reject(new Error('Cette image ne peut pas être lue.'));
      img.src=objectUrl;
    });
    const maxSide=1280,scale=Math.min(1,maxSide/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const context=canvas.getContext('2d');
    if(!context)throw new Error('Compression photo indisponible sur cet appareil.');
    context.fillStyle='#ffffff';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
    const encode=quality=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Impossible de compresser cette photo.')),'image/jpeg',quality));
    let blob=await encode(0.82);
    for(const quality of [0.72,0.62,0.52]){
      if(blob.size<=450*1024)break;
      blob=await encode(quality);
    }
    if(blob.size>900*1024)throw new Error('La photo reste trop volumineuse après optimisation. Choisissez une autre image.');
    const base=(file.name||'photo-agent').replace(/\.[^.]+$/,'').replace(/[^a-z0-9_-]/gi,'_').slice(0,60)||'photo-agent';
    return new File([blob],base+'.jpg',{type:'image/jpeg',lastModified:Date.now()});
  }finally{URL.revokeObjectURL(objectUrl);}
}
async function ppCreateEmployee({name,email,code,department,photoFile}){
  const enrollmentCode='PP-'+crypto.randomUUID().replace(/-/g,'').slice(0,8).toUpperCase();
  const {data:e,error}=await ppSupabase.from('employees').insert({organization_id:ppOrganizationId,full_name:name,email:email.trim().toLowerCase(),code,department,enrollment_code:enrollmentCode}).select().single();
  if(error)throw error;
  let photoPath=null;
  if(photoFile){
    const optimizedPhoto=await ppCompressEmployeePhoto(photoFile);
    photoPath=`${ppOrganizationId}/${e.id}.jpg`;
    const {error:upErr}=await ppSupabase.storage.from('employee-photos').upload(photoPath,optimizedPhoto,{upsert:true,contentType:'image/jpeg'});
    if(upErr)throw upErr;
    const {error:upDbErr}=await ppSupabase.from('employees').update({photo_path:photoPath}).eq('id',e.id);
    if(upDbErr)throw upDbErr;
  }
  await ppLoadEmployees();
  return enrollmentCode;
}
async function ppRecordAttendance(emp,type){
  const now=new Date().toISOString(),date=ppLocalDateISO(),employeeId=emp.supabaseId||emp.id;
  const {data:existing,error:findError}=await ppSupabase.from('attendance').select('id,arrival_at,departure_at').eq('employee_id',employeeId).eq('attendance_date',date).maybeSingle();
  if(findError)throw findError;
  if(type==='arrival'&&existing?.arrival_at)throw new Error('L’arrivée est déjà enregistrée aujourd’hui.');
  if(type==='departure'&&!existing?.arrival_at)throw new Error('Enregistrez d’abord l’arrivée.');
  if(type==='departure'&&existing?.departure_at)throw new Error('Le départ est déjà enregistré aujourd’hui.');
  if(existing){const patch={source:'admin'};patch[type==='arrival'?'arrival_at':'departure_at']=now;const {error}=await ppSupabase.from('attendance').update(patch).eq('id',existing.id);if(error)throw error;}
  else{if(type!=='arrival')throw new Error('Enregistrez d’abord l’arrivée.');const payload={organization_id:ppOrganizationId,employee_id:employeeId,attendance_date:date,arrival_at:now,source:'admin'};const {error}=await ppSupabase.from('attendance').insert(payload);if(error)throw error;}
  await ppLoadEmployees();
}
async function ppSaveBiometricCredential(emp,credentialId){
  const {error}=await ppSupabase.from('biometric_credentials').upsert({organization_id:ppOrganizationId,employee_id:emp.supabaseId||emp.id,credential_id:credentialId,device_label:navigator.userAgent.slice(0,120)},{onConflict:'credential_id'});
  if(error)throw error;
}
async function ppLoadBiometricCredentials(){
  if(!ppSupabase||!ppOrganizationId)return;
  const {data,error}=await ppSupabase.from('biometric_credentials').select('employee_id,credential_id');
  if(error)throw error;
  for(const e of employees){const row=(data||[]).find(x=>x.employee_id===e.supabaseId||x.employee_id===e.id);e.nativeBiometric=!!row;e.biometricId=row?.credential_id||null;}
}
async function ppInit(){
  if(!ppHasSupabase()){ppSetDemoIdentity();return;}
  const {data}=await ppSupabase.auth.getSession();ppSession=data.session;employeePortalUser=data.session?.user||null;
  ppSupabase.auth.onAuthStateChange((_event,session)=>{
    const hadSession=!!ppSession;
    ppSession=session;
    employeePortalUser=session?.user||null;
    if(!session){
      if(ppChatRealtimeChannel&&ppSupabase){ppSupabase.removeChannel(ppChatRealtimeChannel);ppChatRealtimeChannel=null;}ppChatSubscriptionKey='';ppAgentConversationId=null;ppAdminConversationId=null;
      ppUserRole=null;
      ppOrganizationId=null;
      if(hadSession){
        employees.length=0;
        history.splice(0,history.length);
        const adminModalOpen=document.getElementById('authModal')?.classList.contains('open');
        const employeeModalOpen=document.getElementById('employeeAccessModal')?.classList.contains('open');
        const shell=document.getElementById('appShell');
        const privateWorkspaceOpen=!!shell&&(shell.classList.contains('mode-admin')||shell.classList.contains('mode-agent'));
        if(privateWorkspaceOpen&&!adminModalOpen&&!employeeModalOpen)backToHome();
        const profile=document.getElementById('agentProfileCard');
        if(profile)profile.innerHTML='<div class="agent-profile-empty">Session fermée. Reconnectez-vous pour consulter vos informations.</div>';
        const resetPrivateView=(id,html)=>{const element=document.getElementById(id);if(element)element.innerHTML=html;};
        resetPrivateView('employeeIdentity','<div class="person-avatar">?</div><div><strong>Non connecté</strong><small>Connectez votre compte employé.</small></div>');
        resetPrivateView('agentAccessActions','<button class="primary-btn" type="button" onclick="openEmployeeAccess(\'create\')">＋ Créer mon compte</button><button class="secondary-btn" type="button" onclick="openEmployeeAccess(\'login\')">🔑 Se connecter</button>');
        resetPrivateView('agentHistoryTable','<tr><td colspan="4" style="text-align:center;padding:28px;color:#738196">Connectez votre compte employé pour voir votre historique.</td></tr>');
        resetPrivateView('myLeaveRequests','');
        resetPrivateView('agentChatMessages','<div class="pp-chat-empty">Session fermée. Reconnectez-vous pour consulter vos messages.</div>');
        resetPrivateView('myAbsenceJustifications','');
        resetPrivateView('agentLastAttendance','Connectez votre compte employé pour afficher vos pointages.');
        resetPrivateView('kioskResult','');
        if(typeof qrScanner!=='undefined'&&qrScanner){qrScanner.stop().catch(()=>{});qrScanner=null;}
      }
    }
    ppApplyRoleUi();
  });
  if(!ppSession){return;}
  await ppBootCloud();
}
async function ppRefreshHRAlerts(){
 const set=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
 if(!ppSupabase||!ppSession||!ppOrganizationId){['dashboardPendingJustifications','dashboardPendingLeaves','dashboardPendingDevices','dashboardExpiringContracts','dashboardExpiredContracts'].forEach(id=>set(id,'—'));
  const contractList=document.getElementById('dashboardContractList');if(contractList)contractList.innerHTML='<tr><td colspan="3" class="dashboard-empty">Connectez-vous pour consulter les échéances.</td></tr>';return;}
 try{
  const [justifications,leaves,devices,contracts]=await Promise.all([
   ppSupabase.from('absence_justifications').select('id',{count:'exact',head:true}).eq('organization_id',ppOrganizationId).eq('status','pending'),
   ppSupabase.from('leave_requests').select('id',{count:'exact',head:true}).eq('organization_id',ppOrganizationId).eq('status','pending'),
   ppSupabase.from('employee_devices').select('id',{count:'exact',head:true}).eq('organization_id',ppOrganizationId).eq('status','pending'),
   ppSupabase.rpc('admin_get_contract_alerts')
  ]);
  if(justifications.error)throw justifications.error;
  if(leaves.error)throw leaves.error;
  if(devices.error)throw devices.error;
  if(contracts.error)throw contracts.error;
  const contractData=contracts.data||{};
  set('dashboardExpiringContracts',String(contractData.expiring_count??0));
  set('dashboardExpiredContracts',String(contractData.expired_count??0));
  const contractList=document.getElementById('dashboardContractList');
  if(contractList){
   const items=Array.isArray(contractData.items)?contractData.items:[];
   contractList.innerHTML=items.length?items.map(item=>'<tr><td>'+escapeHTML(item.employee_name||'Employé')+'</td><td>'+escapeHTML(item.contract_type||'—')+'</td><td>'+escapeHTML(ppDateLabel(item.end_date))+'</td></tr>').join(''):'<tr><td colspan="3" class="dashboard-empty">Aucune échéance dans les 30 prochains jours.</td></tr>';
  }
  const contractCaption=document.getElementById('dashboardContractsCaption');
  if(contractCaption)contractCaption.textContent='Période contrôlée : '+ppDateLabel(contractData.as_of)+' au '+ppDateLabel(contractData.horizon)+' · employés actifs';
  set('dashboardPendingJustifications',String(justifications.count||0));
  set('dashboardPendingLeaves',String(leaves.count||0));
  set('dashboardPendingDevices',String(devices.count||0));
  const total=(justifications.count||0)+(leaves.count||0)+(devices.count||0);
  set('dashboardAlertsCaption',total?total+' demande(s) nécessitent votre attention.':'Aucune demande en attente pour le moment.');
 }catch(error){
  console.error('Chargement des alertes RH impossible:',error);
  ['dashboardPendingJustifications','dashboardPendingLeaves','dashboardPendingDevices','dashboardExpiringContracts','dashboardExpiredContracts'].forEach(id=>set(id,'—'));
  const contractList=document.getElementById('dashboardContractList');if(contractList)contractList.innerHTML='<tr><td colspan="3" class="dashboard-empty">Échéances temporairement indisponibles.</td></tr>';
  const contractCaption=document.getElementById('dashboardContractsCaption');if(contractCaption)contractCaption.textContent='Impossible de charger les échéances.';
  set('dashboardAlertsCaption','Alertes indisponibles. Vérifiez les droits et la connexion.');
 }
}

async function ppBootCloud(){
  try{await ppLoadOrganization();ppApplyRoleUi();await ppLoadEmployees();await ppLoadOrganizationSettings();await loadLeaveRequests();await loadAbsenceJustifications();await loadCompanyCalendar();await ppRefreshHRAlerts();await loadAdminConversations();}
  catch(err){console.error(err);showToast('Connexion Supabase : '+(err.message||'erreur'));}
}
const employees = [
  {id:1,name:"Jean Mukendi",code:"EMP001",department:"Administration",status:"present",time:"07:58",initials:"JM",photo:"",fingerprint:true,biometricId:"FP-001"},
  {id:2,name:"Paul Kabeya",code:"EMP002",department:"Finance",status:"late",time:"08:32",initials:"PK",photo:"",fingerprint:true,biometricId:"FP-002"},
  {id:3,name:"Marie Kalala",code:"EMP003",department:"Ressources humaines",status:"present",time:"07:55",initials:"MK",photo:"",fingerprint:true,biometricId:"FP-003"},
  {id:4,name:"David Ilunga",code:"EMP004",department:"Informatique",status:"absent",time:"—",initials:"DI",photo:"",fingerprint:false,biometricId:null},
  {id:5,name:"Sarah Mbuyi",code:"EMP005",department:"Administration",status:"present",time:"07:49",initials:"SM",photo:"",fingerprint:true,biometricId:"FP-005"},
  {id:6,name:"Christian Banza",code:"EMP006",department:"Finance",status:"present",time:"08:02",initials:"CB",photo:"",fingerprint:true,biometricId:"FP-006"},
  {id:7,name:"Grâce Tshibanda",code:"EMP007",department:"Enseignement",status:"present",time:"07:51",initials:"GT",photo:"",fingerprint:true,biometricId:"FP-007"},
  {id:8,name:"Michel Kanku",code:"EMP008",department:"Informatique",status:"late",time:"08:21",initials:"MK",photo:"",fingerprint:false,biometricId:null}
];

const history = [
  ["07/10/2026","Jean Mukendi","07:58","16:04","present"],
  ["07/10/2026","Paul Kabeya","08:32","—","late"],
  ["07/10/2026","Marie Kalala","07:55","16:01","present"],
  ["07/10/2026","Sarah Mbuyi","07:49","16:08","present"],
  ["07/10/2026","Christian Banza","08:02","15:58","present"],
  ["06/10/2026","Jean Mukendi","07:53","16:03","present"],
  ["06/10/2026","Paul Kabeya","08:27","16:11","late"]
];

const labels = {present:"Présent",late:"En retard",absent:"Absent"};

function showApp(mode){
  const landing=document.getElementById('landingPage'), shell=document.getElementById('appShell');
  if(landing)landing.style.display='none';
  if(shell){shell.style.display='flex';shell.classList.remove('mode-admin','mode-agent');shell.classList.add(mode==='agent'?'mode-agent':'mode-admin');}
}
async function enterAdmin(afterAuthentication=false){
  // Un clic depuis l'accueil exige toujours une nouvelle saisie des identifiants.
  if(!afterAuthentication){
    if(ppSupabase && ppSession){
      try{await ppSupabase.auth.signOut();}catch(err){console.error('Déconnexion avant authentification:',err);}
      ppSession=null;ppUserRole=null;ppOrganizationId=null;employeePortalUser=null;
    }
    showApp('admin');ppAuthModal(true);ppSetAuthStatus('');
    const form=document.getElementById('authForm');if(form)form.reset();
    return;
  }
  if(!ppSession){showApp('admin');ppAuthModal(true);return;}
  try{
    await ppLoadOrganization();
    if(!['owner','admin'].includes(ppUserRole)){
      await ppSupabase.auth.signOut();
      ppSession=null;ppUserRole=null;ppOrganizationId=null;employeePortalUser=null;
      ppAuthModal(false);backToHome();
      showToast('Accès refusé : ce compte ne possède pas les droits administrateur.');
      return;
    }
    showApp('admin');ppAuthModal(false);navigateTo('dashboard');
    ppSetAuthStatus('');
  }catch(err){
    ppAuthModal(true);
    ppSetAuthStatus(err.message||'Impossible de vérifier les droits administrateur.');
  }
}
async function enterAgent(){
  showApp('agent');
  navigateTo('agentHome');
  await loadEmployeeIdentity();
  loadAgentHistory();loadMyLeaveRequests();loadMyAbsenceJustifications();loadAgentChat();
}
async function agentSignOut(){
  if(!ppSupabase||!employeePortalUser){backToHome();return;}
  if(!confirm('Voulez-vous vraiment déconnecter ce compte employé de ce téléphone ?'))return;
  try{
    const {error}=await ppSupabase.auth.signOut();
    if(error)throw error;
    ppSession=null;employeePortalUser=null;ppAgentConversationId=null;ppAdminConversationId=null;if(ppChatRealtimeChannel){ppSupabase.removeChannel(ppChatRealtimeChannel);ppChatRealtimeChannel=null;}ppChatSubscriptionKey='';
    const profile=document.getElementById('agentProfileCard'),identity=document.getElementById('employeeIdentity'),greeting=document.getElementById('agentGreeting');
    if(profile)profile.innerHTML='<div class="agent-profile-empty">Vous êtes déconnecté. Connectez-vous pour consulter votre profil.</div>';
    if(identity)identity.innerHTML='<div class="person-avatar">?</div><div><strong>Non connecté</strong><small>Connectez votre compte employé.</small></div>';
    if(greeting)greeting.textContent='👋';
    showToast('Compte employé déconnecté.');
    backToHome();
  }catch(e){showToast('Déconnexion impossible : '+(e.message||'erreur'));}
}
function backToHome(){
  const landing=document.getElementById('landingPage'), shell=document.getElementById('appShell');
  if(shell){shell.classList.remove('mode-admin','mode-agent');shell.style.display='none';}
  if(landing)landing.style.display='flex';
  ppAuthModal(false);
}
async function loadAgentHistory(){
  const body=document.getElementById('agentHistoryTable');
  if(!body)return;
  if(!ppSupabase||!employeePortalUser){body.innerHTML='<tr><td colspan="4" style="text-align:center;padding:28px;color:#738196">Connectez votre compte employé pour voir votre historique.</td></tr>';return;}
  try{
    const {data:emp}=await ppSupabase.from('employees').select('id,full_name').eq('auth_user_id',employeePortalUser.id).maybeSingle();
    if(!emp){body.innerHTML='<tr><td colspan="4" style="text-align:center;padding:28px;color:#738196">Votre compte n’est pas encore associé à un profil employé.</td></tr>';return;}
    const {data,error}=await ppSupabase.from('attendance').select('attendance_date,arrival_at,departure_at').eq('employee_id',emp.id).order('attendance_date',{ascending:false}).limit(50);
    if(error)throw error;
    body.innerHTML=(data||[]).map(r=>{const a=r.arrival_at?new Date(r.arrival_at).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}):'—';const d=r.departure_at?new Date(r.departure_at).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}):'—';const st=r.arrival_at?(r.departure_at?'Complet':'En cours'):'—';return `<tr><td>${new Date(r.attendance_date+'T00:00:00').toLocaleDateString('fr-FR')}</td><td>${a}</td><td>${d}</td><td><span class="status ${r.departure_at?'present':'late'}">${st}</span></td></tr>`}).join('')||'<tr><td colspan="4" style="text-align:center;padding:28px;color:#738196">Aucun pointage enregistré.</td></tr>';
  }catch(e){body.innerHTML=`<tr><td colspan="4" style="text-align:center;padding:28px;color:#b45309">Impossible de charger l’historique.</td></tr>`;}
}
function navigateTo(id){
  const agentSections=['agentHome','agentHistory','kiosk'];
  const shell=document.getElementById('appShell');
  if(shell?.classList.contains('mode-agent')&&!agentSections.includes(id)){
    showToast('Cette rubrique est réservée à l’administration.');
    id='agentHome';
  }
  const target=document.getElementById(id);
  if(!target)return;
  document.querySelectorAll(".page-section").forEach(s=>s.classList.remove("active"));
  target.classList.add("active");
  document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.section===id));
  const titles={dashboard:"Tableau de bord",employees:"Employés",attendance:"Pointage",biometric:"Biométrie",history:"Historique",reports:"Rapports",leaveRequests:"Congés & absences",devices:"Appareils des agents",security:"Journal de sécurité",kiosk:"Mode Pointage",settings:"Paramètres",agentHome:"Espace agent",agentHistory:"Mon historique"};
  document.getElementById("pageTitle").textContent=titles[id]||"PrésencePro";
  document.getElementById("sidebar").classList.remove("open");
  window.scrollTo({top:0,behavior:"smooth"});
  if(id==='leaveRequests')loadAdminConversations();
  if(id==='devices')loadOrganizationDevices();
  if(id==='security')loadSecurityEvents();
}

document.querySelectorAll(".nav-item").forEach(btn=>btn.addEventListener("click",()=>navigateTo(btn.dataset.section)));
document.getElementById("mobileMenu").addEventListener("click",()=>document.getElementById("sidebar").classList.toggle("open"));

function personHTML(name,code,initials,photo=""){
  const safeName=escapeHTML(name||"Employé");
  const safeCode=escapeHTML(code||"");
  const safeInitials=escapeHTML(initials||"?");
  const safePhoto=typeof photo==="string"&&/^https:\/\//i.test(photo)?escapeHTML(photo):"";
  const avatar=safePhoto
    ? `<img class="person-photo" src="${safePhoto}" alt="Photo de ${safeName}" width="70" height="70" loading="lazy">`
    : `<div class="person-avatar">${safeInitials}</div>`;
  return `<div class="person">${avatar}<div class="person-details"><strong>${safeName}</strong><small>${safeCode}</small></div></div>`;
}
function statusHTML(status){
  const safeStatus=["present","late","absent"].includes(status)?status:"absent";
  return `<span class="status ${safeStatus}">${escapeHTML(labels[safeStatus]||"Inconnu")}</span>`;
}

function renderRecent(){
  const body=document.getElementById("recentTable");if(!body)return;
  const rows=history.slice(0,5);
  body.innerHTML=rows.map(r=>{const emp=employees.find(e=>e.name===r[1]);const person=emp?personHTML(emp.name,emp.code,emp.initials,emp.photo):'<div class="person-details"><strong>'+escapeHTML(r[1])+'</strong></div>';return '<tr><td>'+person+'<small class="recent-date">'+escapeHTML(r[0])+'</small></td><td>'+escapeHTML(r[2]||'—')+'</td><td>'+escapeHTML(r[3]||'—')+'</td><td>'+statusHTML(r[4]==='absent'?'absent':r[4]==='late'?'late':'present')+'</td></tr>';}).join('')||'<tr><td colspan="4" class="dashboard-empty">Aucun pointage récent.</td></tr>';
}
function renderEmployees(){
  const q=(document.getElementById("employeeSearch").value||"").toLowerCase();
  const filter=document.getElementById("employeeFilter").value;
  const accountFilter=document.getElementById("employeeAccountFilter")?.value||"all";
  const list=employees.filter(e=>(e.name.toLowerCase().includes(q)||e.code.toLowerCase().includes(q))&&(filter==="all"||e.status===filter)&&(accountFilter==="all"||(accountFilter==="linked"&&e.accountLinked)||(accountFilter==="unlinked"&&!e.accountLinked)));
  document.getElementById("employeeTable").innerHTML=list.map(e=>`<tr><td>${personHTML(e.name,e.code,e.initials,e.photo)}</td><td>${escapeHTML(e.code)}</td><td>${escapeHTML(e.department)}</td><td>${e.accountLinked?'<span class="bio-ok">● Compte associé</span>':'<span class="bio-missing">● À associer</span>'}</td><td>${statusHTML(e.status)}</td><td>${escapeHTML(e.time)}</td><td><button class="ghost-btn employee-view-btn" type="button" data-employee-id="${escapeHTML(e.id)}">Voir</button></td></tr>`).join("")||`<tr><td colspan="7" style="text-align:center;color:#8794a6;padding:30px">Aucun employé trouvé.</td></tr>`;
}
function escapeHTML(value){return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
async function ppLoadEmployeeContracts(employeeId,container){
  if(!container)return;
  if(!ppSupabase||!employeeId){container.innerHTML='<p class="detail-empty">Les contrats sont disponibles avec un compte connecté.</p>';return;}
  try{
    const {data,error}=await ppSupabase.from('employee_contracts')
      .select('contract_type,start_date,end_date,notes,created_at')
      .eq('employee_id',employeeId)
      .order('start_date',{ascending:false})
      .order('created_at',{ascending:false})
      .limit(30);
    if(error)throw error;
    const today=ppLocalDateISO();
    const rows=data||[];
    container.innerHTML=rows.length
      ?'<h3>Historique des contrats</h3><div class="employee-detail-history-list">'+rows.map(item=>{
        const horizon=ppLocalDateISO(new Date(Date.now()+30*86400000));
        const status=item.start_date>today?'À venir':!item.end_date?'Sans échéance':item.end_date<today?'Échu':item.end_date<=horizon?'Expire bientôt':'En cours';
        return '<div class="employee-detail-history-row"><strong>'+escapeHTML(item.contract_type)+' · '+escapeHTML(status)+'</strong><span>Du '+escapeHTML(ppDateLabel(item.start_date))+' au '+escapeHTML(item.end_date?ppDateLabel(item.end_date):'sans échéance')+'</span>'+(item.notes?'<span>'+escapeHTML(item.notes)+'</span>':'')+'</div>';
      }).join('')+'</div>'
      :'<p class="detail-empty">Aucun contrat enregistré pour cet employé.</p>';
  }catch(error){
    console.error('Chargement des contrats impossible:',error);
    container.innerHTML='<p class="detail-empty">Historique des contrats indisponible pour le moment.</p>';
  }
}

async function showEmployeeDetails(employeeId){
  const emp=employees.find(e=>String(e.id)===String(employeeId)||String(e.supabaseId)===String(employeeId));
  if(!emp){showToast("Employé introuvable.");return;}
  const modal=document.getElementById("employeeDetailsModal");
  const body=document.getElementById("employeeDetailsBody");
  if(!modal||!body)return;
  const photo=emp.photo?`<img class="employee-detail-photo" src="${escapeHTML(emp.photo)}" alt="Photo de ${escapeHTML(emp.name)}">`:`<div class="employee-detail-photo employee-detail-initials">${escapeHTML(emp.initials||"?")}</div>`;
  const lifecycleToday=ppLocalDateISO();
  body.innerHTML=`<div class="employee-detail-heading">${photo}<div><h3>${escapeHTML(emp.name)}</h3><p>${escapeHTML(emp.code)}</p><span class="employee-active-badge ${emp.active===false?'inactive':''}">${emp.active===false?'Désactivé':'Actif'}</span></div></div>
  <form id="editEmployeeForm" class="employee-edit-form" data-employee-id="${escapeHTML(emp.id)}">
    <h3>Informations du profil</h3>
    <label>Nom complet<input id="editEmployeeName" required maxlength="120" value="${escapeHTML(emp.name)}"></label>
    <label>E-mail professionnel<input id="editEmployeeEmail" type="email" required maxlength="254" value="${escapeHTML(emp.email||"")}" placeholder="agent@entreprise.com"></label>
    <label>Matricule<input id="editEmployeeCode" readonly aria-describedby="employeeCodeHelp" value="${escapeHTML(emp.code)}"></label><small id="employeeCodeHelp">Le matricule est un identifiant permanent et ne peut pas être modifié ici.</small>
    <label>Département<select id="editEmployeeDepartment"><option ${emp.department==='Administration'?'selected':''}>Administration</option><option ${emp.department==='Finance'?'selected':''}>Finance</option><option ${emp.department==='Ressources humaines'?'selected':''}>Ressources humaines</option><option ${emp.department==='Informatique'?'selected':''}>Informatique</option><option ${emp.department==='Enseignement'?'selected':''}>Enseignement</option><option ${emp.department==='Autre'?'selected':''}>Autre</option></select></label>
    <label>Date d’entrée<input id="editEmployeeHireDate" type="date" value="${escapeHTML(emp.hireDate||'')}"></label>
    <label>Remplacer la photo (facultatif)<input id="editEmployeePhoto" type="file" accept="image/*"></label>
    <div class="employee-detail-grid"><div><small>Statut du jour</small><strong>${escapeHTML(labels[emp.status]||emp.status||"Non renseigné")}</strong></div><div><small>Dernier pointage</small><strong>${escapeHTML(emp.time||"—")}</strong></div><div><small>Compte agent</small><strong>${emp.accountLinked?"Associé":"Non associé"}</strong></div></div>
    <button class="primary-btn full" type="submit">Enregistrer les modifications</button><p class="employee-edit-note">Les changements sont réservés aux administrateurs et responsables autorisés.</p>
  </form><section id="employeeLifecyclePanel" class="employee-detail-history"><h3>${emp.active===false?'Réintégrer cet employé':'Enregistrer son départ'}</h3><form id="employeeLifecycleForm"><label>Date ${emp.active===false?'de réintégration':'de sortie'}<input id="employeeLifecycleDate" type="date" required max="${lifecycleToday}" value="${lifecycleToday}"></label><label>Motif<textarea id="employeeLifecycleReason" required minlength="3" maxlength="500" rows="3" placeholder="Expliquez brièvement la décision…"></textarea></label><button class="${emp.active===false?'primary-btn':'ghost-btn'} full" type="submit">${emp.active===false?'Confirmer la réintégration':'Confirmer le départ'}</button></form><div id="employeeLifecycleHistory"><p class="detail-loading">Chargement de l’historique RH…</p></div></section><section id="employeeContractsPanel" class="employee-detail-history"><h3>Contrats de travail</h3><form id="employeeContractForm"><label>Type de contrat<select id="employeeContractType" required><option value="CDI">CDI</option><option value="CDD">CDD</option><option value="Stage">Stage</option><option value="Consultance">Consultance</option><option value="Autre">Autre</option></select></label><label>Date de début<input id="employeeContractStart" type="date" required value="${lifecycleToday}"></label><label>Date de fin (obligatoire sauf CDI)<input id="employeeContractEnd" type="date"></label><label>Notes (facultatif)<textarea id="employeeContractNotes" maxlength="1000" rows="2" placeholder="Référence du contrat, observations…"></textarea></label><button class="primary-btn full" type="submit">Enregistrer le contrat</button></form><div id="employeeContractHistory"><p class="detail-loading">Chargement des contrats…</p></div></section><div id="employeeDeviceRequests" class="employee-detail-history"><h3>Appareils des agents</h3><p class="detail-loading">Chargement des demandes…</p></div><div class="employee-detail-history"><h3>Historique récent</h3><p class="detail-loading">Chargement de l’historique…</p></div>`;
  const editForm=body.querySelector('#editEmployeeForm');
  if(!ppCanManageEmployees()){
    editForm.querySelectorAll('input,select,button').forEach(control=>control.disabled=true);
    const save=editForm.querySelector('button[type="submit"]');if(save)save.hidden=true;
    const note=editForm.querySelector('.employee-edit-note');if(note)note.textContent='Mode consultation : vous pouvez consulter ce dossier, mais pas le modifier.';
  }
  editForm.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!ppCanManageEmployees()){showToast('Votre rôle ne permet pas de modifier les employés.');return;}
    const saveButton=editForm.querySelector('button[type="submit"]');saveButton.disabled=true;saveButton.textContent='Enregistrement…';
    const name=document.getElementById('editEmployeeName').value.trim();
    const email=document.getElementById('editEmployeeEmail').value.trim().toLowerCase();
    const code=document.getElementById('editEmployeeCode').value.trim().toUpperCase();
    const department=document.getElementById('editEmployeeDepartment').value;
    const hireDate=document.getElementById('editEmployeeHireDate').value||null;
    const photoFile=document.getElementById('editEmployeePhoto').files[0];
    if(employees.some(other=>other!==emp&&other.code.toUpperCase()===code)){showToast('Ce matricule est déjà utilisé.');saveButton.disabled=false;saveButton.textContent='Enregistrer les modifications';return;}
    try{
      const realId=emp.supabaseId||((typeof emp.id==='string'&&emp.id.includes('-'))?emp.id:null);
      if(ppSupabase&&ppSession&&ppOrganizationId&&realId){
        const patch={full_name:name,email,department,hire_date:hireDate};
        if(photoFile){
          const optimizedPhoto=await ppCompressEmployeePhoto(photoFile);
          const photoPath=`${ppOrganizationId}/${realId}.jpg`;
          const {error:uploadError}=await ppSupabase.storage.from('employee-photos').upload(photoPath,optimizedPhoto,{upsert:true,contentType:'image/jpeg'});
          if(uploadError)throw uploadError;
          patch.photo_path=photoPath;
        }
        const {error}=await ppSupabase.from('employees').update(patch).eq('id',realId).eq('organization_id',ppOrganizationId);
        if(error)throw error;
        await ppLoadEmployees();
        const refreshed=employees.find(x=>String(x.id)===String(realId));
        if(refreshed)showEmployeeDetails(refreshed.id);
      }else{
        emp.name=name;emp.email=email;emp.code=code;emp.department=department;emp.hireDate=hireDate;
        if(photoFile){emp.photo=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(photoFile);});}
        emp.initials=name.split(/\s+/).map(x=>x[0]).join('').slice(0,2).toUpperCase();
        renderEmployees();renderRecent();renderBiometric();showEmployeeDetails(emp.id);
        localStorage.setItem('pp_demo_employees',JSON.stringify(employees.map(({photo,...x})=>x)));
      }
      showToast('Profil employé mis à jour.');
    }catch(err){console.error(err);showToast('Modification impossible : '+(err.message||'vérifiez les droits Supabase.'));saveButton.disabled=false;saveButton.textContent='Enregistrer les modifications';}
  });
  const lifecycleForm=body.querySelector('#employeeLifecycleForm');
  if(lifecycleForm){
    if(!ppCanManageEmployees()){
      lifecycleForm.querySelectorAll('input,textarea,button').forEach(control=>control.disabled=true);
      lifecycleForm.hidden=true;
    }else{
      lifecycleForm.addEventListener('submit',async event=>{
        event.preventDefault();
        if(!ppCanManageEmployees()){showToast('Votre rôle ne permet pas de gérer les départs.');return;}
        const button=lifecycleForm.querySelector('button[type="submit"]');
        const eventDate=document.getElementById('employeeLifecycleDate').value;
        const reason=document.getElementById('employeeLifecycleReason').value.trim();
        if(!eventDate||reason.length<3){showToast('Indiquez une date et un motif valide.');return;}
        button.disabled=true;button.textContent='Enregistrement…';
        try{
          const realId=emp.supabaseId||((typeof emp.id==='string'&&emp.id.includes('-'))?emp.id:null);
          if(!ppSupabase||!realId)throw new Error('Cette opération nécessite un compte connecté.');
          const rpcName=emp.active===false?'admin_reinstate_employee':'admin_record_employee_departure';
          const rpcArgs=emp.active===false
            ?{p_employee_id:realId,p_rehire_date:eventDate,p_reason:reason}
            :{p_employee_id:realId,p_exit_date:eventDate,p_reason:reason};
          const {error}=await ppSupabase.rpc(rpcName,rpcArgs);
          if(error)throw error;
          showToast(emp.active===false?'Réintégration enregistrée.':'Départ enregistré et accès agent désactivé.');
          await ppLoadEmployees();
          const refreshed=employees.find(x=>String(x.id)===String(realId));
          if(refreshed)showEmployeeDetails(refreshed.id);
        }catch(err){
          console.error(err);showToast('Opération impossible : '+(err.message||'vérifiez les droits.'));
          button.disabled=false;button.textContent=emp.active===false?'Confirmer la réintégration':'Confirmer le départ';
        }
      });
    }
  }
  modal.classList.add("open");
  const contractHistory=body.querySelector('#employeeContractHistory');
  const contractEmployeeId=emp.supabaseId||((typeof emp.id==='string'&&emp.id.includes('-'))?emp.id:null);
  if(contractHistory)ppLoadEmployeeContracts(contractEmployeeId,contractHistory);
  const lifecycleHistory=body.querySelector('#employeeLifecycleHistory');
  if(lifecycleHistory&&ppSupabase&&emp.supabaseId){
    try{
      const {data,error}=await ppSupabase.from('employee_lifecycle_events').select('event_type,event_date,reason,created_at').eq('employee_id',emp.supabaseId).order('event_date',{ascending:false}).order('created_at',{ascending:false}).limit(20);
      if(error)throw error;
      lifecycleHistory.innerHTML=(data||[]).length?'<h3>Historique des départs et réintégrations</h3><div class="employee-detail-history-list">'+data.map(item=>'<div class="employee-detail-history-row"><strong>'+escapeHTML(item.event_type==='departure'?'Départ':'Réintégration')+' · '+escapeHTML(ppDateLabel(item.event_date))+'</strong><span>'+escapeHTML(item.reason)+'</span></div>').join('')+'</div>':'<p class="detail-empty">Aucun événement RH enregistré.</p>';
    }catch(err){console.error(err);lifecycleHistory.innerHTML='<p class="detail-empty">Historique RH indisponible pour le moment.</p>';}
  }
  const contractForm=body.querySelector('#employeeContractForm');
  if(contractForm){
    const typeInput=contractForm.querySelector('#employeeContractType');
    const endInput=contractForm.querySelector('#employeeContractEnd');
    const syncContractEnd=()=>{
      const isPermanent=typeInput.value==='CDI';
      endInput.required=!isPermanent;
      endInput.disabled=isPermanent;
      if(isPermanent)endInput.value='';
    };
    typeInput.addEventListener('change',syncContractEnd);
    syncContractEnd();
    if(!ppCanManageEmployees()){
      contractForm.hidden=true;
    }else{
      contractForm.addEventListener('submit',async event=>{
        event.preventDefault();
        if(!ppCanManageEmployees()){showToast('Votre rôle ne permet pas de gérer les contrats.');return;}
        const button=contractForm.querySelector('button[type="submit"]');
        const realId=emp.supabaseId||((typeof emp.id==='string'&&emp.id.includes('-'))?emp.id:null);
        const contractType=typeInput.value;
        const startDate=contractForm.querySelector('#employeeContractStart').value;
        const endDate=endInput.value||null;
        const notes=contractForm.querySelector('#employeeContractNotes').value.trim()||null;
        if(!ppSupabase||!realId){showToast('La gestion des contrats nécessite un compte connecté.');return;}
        if(!startDate||(contractType!=='CDI'&&!endDate)){showToast('Vérifiez les dates du contrat.');return;}
        if(endDate&&endDate<startDate){showToast('La date de fin doit être égale ou postérieure à la date de début.');return;}
        button.disabled=true;button.textContent='Enregistrement…';
        try{
          const {error}=await ppSupabase.rpc('admin_add_employee_contract',{
            p_employee_id:realId,p_contract_type:contractType,p_start_date:startDate,p_end_date:endDate,p_notes:notes
          });
          if(error)throw error;
          showToast('Contrat enregistré dans le dossier employé.');
          contractForm.reset();
          contractForm.querySelector('#employeeContractStart').value=ppLocalDateISO();
          syncContractEnd();
          await ppLoadEmployeeContracts(realId,body.querySelector('#employeeContractHistory'));
        }catch(err){
          console.error(err);showToast('Enregistrement du contrat impossible : '+(err.message||'vérifiez les droits.'));
        }finally{
          button.disabled=false;button.textContent='Enregistrer le contrat';
        }
      });
    }
  }
  const deviceBox=body.querySelector('#employeeDeviceRequests');
  if(emp.supabaseId|| (typeof emp.id==='string'&&emp.id.includes('-')))ppLoadDeviceRequests(emp.supabaseId||emp.id,deviceBox);
  const historyBox=body.querySelectorAll(".employee-detail-history")[1];
  try{
    let rows=[];
    const realId=emp.supabaseId||((typeof emp.id==="string"&&emp.id.includes("-"))?emp.id:null);
    if(ppSupabase&&realId){
      const {data,error}=await ppSupabase.from("attendance").select("attendance_date,arrival_at,departure_at").eq("employee_id",realId).order("attendance_date",{ascending:false}).limit(7);
      if(error)throw error;
      rows=(data||[]).map(r=>({date:new Date(r.attendance_date+"T00:00:00").toLocaleDateString("fr-FR"),arrival:r.arrival_at?new Date(r.arrival_at).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"}):"—",departure:r.departure_at?new Date(r.departure_at).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"}):"—"}));
    }else{
      rows=history.filter(r=>r[1]===emp.name).slice(0,7).map(r=>({date:r[0],arrival:r[2],departure:r[3]}));
    }
    historyBox.innerHTML=`<h3>Historique récent</h3>${rows.length?`<div class="employee-detail-history-list">${rows.map(r=>`<div class="employee-detail-history-row"><strong>${escapeHTML(r.date)}</strong><span>Arrivée : ${escapeHTML(r.arrival)}</span><span>Départ : ${escapeHTML(r.departure)}</span></div>`).join("")}</div>`:'<p class="detail-empty">Aucun pointage trouvé pour cet employé.</p>'}`;
  }catch(err){console.error(err);historyBox.innerHTML='<h3>Historique récent</h3><p class="detail-empty">Impossible de charger l’historique pour le moment.</p>';}
}

let historyPage=1;
const HISTORY_PAGE_SIZE=25;
let historyRequestId=0;
function changeHistoryPage(direction){historyPage=Math.max(1,historyPage+direction);renderHistory();}
function renderHistory(){
  if(ppSupabase&&ppOrganizationId&&ppSession){loadHistoryPageFromServer();return;}
  const q=(document.getElementById('historySearch')?.value||'').toLowerCase();
  const dateFilter=document.getElementById('historyDate')?.value||'';
  const list=history.filter(r=>r[1].toLowerCase().includes(q)&&(!dateFilter||r[0]===ppDateLabel(dateFilter)));
  const pages=Math.max(1,Math.ceil(list.length/HISTORY_PAGE_SIZE));historyPage=Math.min(historyPage,pages);
  const start=(historyPage-1)*HISTORY_PAGE_SIZE;
  renderHistoryRows(list.slice(start,start+HISTORY_PAGE_SIZE),start,list.length,pages);
}
async function loadHistoryPageFromServer(){
  const requestId=++historyRequestId;const body=document.getElementById('historyTable');if(!body)return;
  const q=(document.getElementById('historySearch')?.value||'').trim();const dateFilter=document.getElementById('historyDate')?.value||'';
  const start=(historyPage-1)*HISTORY_PAGE_SIZE;const end=start+HISTORY_PAGE_SIZE-1;
  const prev=document.getElementById('historyPrev'),next=document.getElementById('historyNext');if(prev)prev.disabled=true;if(next)next.disabled=true;
  body.innerHTML='<tr><td colspan="5" style="text-align:center;padding:28px;color:#738196">Chargement des pointages…</td></tr>';
  try{
    let query=ppSupabase.from('attendance').select('attendance_date,arrival_at,departure_at,employees!attendance_employee_id_fkey!inner(full_name)',{count:'exact'}).eq('organization_id',ppOrganizationId).order('attendance_date',{ascending:false}).range(start,end);
    if(dateFilter)query=query.eq('attendance_date',dateFilter);
    if(q)query=query.ilike('employees.full_name','%'+q.replace(/[%_]/g,'\\$&')+'%');
    const {data,error,count}=await query;if(error)throw error;if(requestId!==historyRequestId)return;
    const total=count||0;const pages=Math.max(1,Math.ceil(total/HISTORY_PAGE_SIZE));
    if(historyPage>pages){historyPage=pages;return loadHistoryPageFromServer();}
    const rows=(data||[]).map(r=>[ppDateLabel(r.attendance_date),r.employees?.full_name||'Employé',ppTime(r.arrival_at),ppTime(r.departure_at),r.arrival_at?ppAttendanceStatus(r.arrival_at):'absent']);
    renderHistoryRows(rows,start,total,pages);
  }catch(error){if(requestId!==historyRequestId)return;console.error('Chargement de l’historique impossible:',error);body.innerHTML='<tr><td colspan="5" style="text-align:center;padding:28px;color:#b45309">Impossible de charger cet historique. Réessayez.</td></tr>';const info=document.getElementById('historyPageInfo');if(info)info.textContent='Erreur de chargement';if(prev)prev.disabled=historyPage<=1;if(next)next.disabled=true;}
}
function renderHistoryRows(rows,start,total,pages){
  const body=document.getElementById('historyTable');if(!body)return;
  body.innerHTML=rows.map(r=>`<tr><td>${escapeHTML(r[0])}</td><td><strong>${escapeHTML(r[1])}</strong></td><td>${escapeHTML(r[2])}</td><td>${escapeHTML(r[3])}</td><td>${statusHTML(r[4])}</td></tr>`).join('')||'<tr><td colspan="5" style="text-align:center;padding:28px;color:#738196">Aucun pointage trouvé pour ces filtres.</td></tr>';
  const info=document.getElementById('historyPageInfo');if(info)info.textContent=total?'Affichage '+(start+1)+'–'+Math.min(start+rows.length,total)+' sur '+total:'Aucun résultat';
  const prev=document.getElementById('historyPrev'),next=document.getElementById('historyNext');if(prev)prev.disabled=historyPage<=1;if(next)next.disabled=historyPage>=pages;
  const pageLabel=document.getElementById('historyPageNumber');if(pageLabel)pageLabel.textContent='Page '+historyPage+' / '+pages;
}
let reportPage=1;
const REPORT_PAGE_SIZE=25;
let reportRequestId=0;
let absenceRegisterRows=[];
let absencePage=1;
const ABSENCE_PAGE_SIZE=25;
function reportRows(){
  const from=document.getElementById('reportFrom')?.value||'',to=document.getElementById('reportTo')?.value||'',dept=document.getElementById('reportDepartment')?.value||'all';
  return history.filter(r=>{const iso=r[0].split('/').reverse().join('-');const emp=employees.find(e=>e.name===r[1]);return (!from||iso>=from)&&(!to||iso<=to)&&(dept==='all'||emp?.department===dept);});
}
function renderReports(){
  if(ppSupabase&&ppOrganizationId&&ppSession){loadReportPageFromServer();return;}
  const rows=reportRows(),total=rows.length,pages=Math.max(1,Math.ceil(total/REPORT_PAGE_SIZE));reportPage=Math.min(reportPage,pages);
  const start=(reportPage-1)*REPORT_PAGE_SIZE;renderReportRows(rows.slice(start,start+REPORT_PAGE_SIZE),start,total,pages);
  ['reportPresenceRate','reportAbsenceCount','reportLeaveDays','reportLateRate'].forEach(id=>{const el=document.getElementById(id);if(el)el.textContent='—';});
  const caption=document.getElementById('reportPresenceCaption');if(caption)caption.textContent='Connectez-vous à Supabase pour calculer l’assiduité.';

}
function buildReportQuery(){
  const from=document.getElementById('reportFrom')?.value||'',to=document.getElementById('reportTo')?.value||'',dept=document.getElementById('reportDepartment')?.value||'all';
  let query=ppSupabase.from('attendance').select('attendance_date,arrival_at,departure_at,employees!attendance_employee_id_fkey!inner(full_name,department)',{count:'exact'}).eq('organization_id',ppOrganizationId).order('attendance_date',{ascending:false});
  if(from)query=query.gte('attendance_date',from);if(to)query=query.lte('attendance_date',to);if(dept!=='all')query=query.eq('employees.department',dept);
  return query;
}
async function loadReportPageFromServer(){
  const requestId=++reportRequestId,body=document.getElementById('reportTable');if(!body)return;
  const start=(reportPage-1)*REPORT_PAGE_SIZE;body.innerHTML='<tr><td colspan="5" style="text-align:center;padding:24px;color:#738196">Chargement du rapport…</td></tr>';
  try{
    const {data,error,count}=await buildReportQuery().range(start,start+REPORT_PAGE_SIZE-1);
    if(error)throw error;if(requestId!==reportRequestId)return;
    const total=count||0,pages=Math.max(1,Math.ceil(total/REPORT_PAGE_SIZE));
    if(reportPage>pages){reportPage=pages;return loadReportPageFromServer();}
    const rows=(data||[]).map(r=>[ppDateLabel(r.attendance_date),r.employees?.full_name||'Employé',ppTime(r.arrival_at),ppTime(r.departure_at),r.arrival_at?ppAttendanceStatus(r.arrival_at):'absent']);
    renderReportRows(rows,start,total,pages);
    loadReportSummaryFromServer(requestId);
  }catch(error){if(requestId!==reportRequestId)return;console.error('Chargement du rapport impossible:',error);body.innerHTML='<tr><td colspan="5" style="text-align:center;padding:24px;color:#b45309">Impossible de charger le rapport. Réessayez.</td></tr>';const count=document.getElementById('reportRecordCount');if(count)count.textContent='—';}
}


function ppNationalHolidaysForYear(year){
 const fixed=[[1,1,'Nouvel An'],[1,4,'Journée des Martyrs de l’indépendance'],[1,16,'Journée du héros national Laurent-Désiré Kabila'],[1,17,'Journée du héros national Patrice Emery Lumumba'],[4,6,'Journée du combat de Simon Kimbangu et de la conscience africaine'],[5,1,'Fête du travail'],[5,17,'Journée des Forces armées'],[6,30,'Journée de l’indépendance'],[8,1,'Fête des parents'],[12,25,'Noël']];
 const grouped=new Map();
 for(const [month,day,name] of fixed){
  const legalDate=new Date(Date.UTC(year,month-1,day)),observed=new Date(legalDate),moved=legalDate.getUTCDay()===0;
  if(moved)observed.setUTCDate(observed.getUTCDate()-1);
  const iso=observed.toISOString().slice(0,10);
  const label=moved?name+' (congé observé la veille du '+String(day).padStart(2,'0')+'/'+String(month).padStart(2,'0')+')':name;
  grouped.set(iso,[...(grouped.get(iso)||[]),label]);
 }
 return [...grouped.entries()].map(([calendar_date,names])=>({calendar_date,label:names.join(' ; '),day_type:'holiday',source:'national_law'})).sort((a,b)=>a.calendar_date.localeCompare(b.calendar_date));
}
async function importRdcNationalHolidays(){
 if(!ppSupabase||!ppSession||!ppOrganizationId){showToast('Connectez-vous comme administrateur.');return;}
 const year=Number(document.getElementById('calendarYear')?.value);
 if(!Number.isInteger(year)||year<2023||year>2100){showToast('Choisissez une année comprise entre 2023 et 2100.');return;}
 const button=document.getElementById('importNationalHolidaysButton');if(button){button.disabled=true;button.textContent='Importation…';}
 try{
  const holidays=ppNationalHolidaysForYear(year);
  const {data:existing,error:readError}=await ppSupabase.from('company_calendar_days').select('calendar_date').eq('organization_id',ppOrganizationId).gte('calendar_date',year+'-01-01').lte('calendar_date',year+'-12-31');
  if(readError)throw readError;
  const existingDates=new Set((existing||[]).map(row=>row.calendar_date));
  const toInsert=holidays.filter(day=>!existingDates.has(day.calendar_date)).map(day=>({...day,organization_id:ppOrganizationId,created_by:ppSession.user.id}));
  const skipped=holidays.length-toInsert.length;
  if(toInsert.length){const {error}=await ppSupabase.from('company_calendar_days').upsert(toInsert,{onConflict:'organization_id,calendar_date',ignoreDuplicates:true});if(error)throw error;}
  await loadCompanyCalendar();await loadReportSummaryFromServer(reportRequestId);
  showToast(toInsert.length+' date(s) légale(s) importée(s) pour '+year+'. '+skipped+' date(s) déjà présentes conservées.');
 }catch(error){console.error(error);showToast('Importation impossible : '+(error.message||'vérifiez les permissions.'));}
 finally{if(button){button.disabled=false;button.textContent='Importer les jours légaux';}}
}

async function loadCompanyCalendar(){
 const body=document.getElementById('companyCalendarTable');if(!body)return;
 if(!ppSupabase||!ppSession||!ppOrganizationId){body.innerHTML='<tr><td colspan="4">Connectez-vous comme responsable.</td></tr>';return;}
 try{const {data,error}=await ppSupabase.from('company_calendar_days').select('id,calendar_date,label,day_type,source').eq('organization_id',ppOrganizationId).order('calendar_date',{ascending:true}).limit(300);if(error)throw error;
 const canManageCalendar=ppCanReviewHR();
 body.innerHTML=(data||[]).map(d=>'<tr><td>'+escapeHTML(ppDateLabel(d.calendar_date))+'</td><td>'+escapeHTML(d.label)+'</td><td>'+escapeHTML(d.day_type==='holiday'?'Jour férié':d.day_type==='working_exception'?'Jour travaillé exceptionnel':'Jour non travaillé')+'</td><td>'+escapeHTML(d.source==='national_law'?'Jours légaux RDC':'Entreprise')+'</td><td>'+(canManageCalendar?'<button class="ghost-btn" type="button" onclick="deleteCompanyCalendarDay(\''+d.id+'\')">Supprimer</button>':'Lecture seule')+'</td></tr>').join('')||'<tr><td colspan="5">Aucun jour particulier.</td></tr>';
 }catch(e){console.error(e);body.innerHTML='<tr><td colspan="4">Calendrier indisponible. Vérifiez les permissions.</td></tr>';}
}
document.getElementById('companyCalendarForm')?.addEventListener('submit',async e=>{
 e.preventDefault();if(!ppSupabase||!ppSession||!ppOrganizationId){showToast('Connectez-vous comme administrateur.');return;}if(!ppCanReviewHR()){showToast('Votre rôle ne permet pas de modifier le calendrier.');return;}
 const calendar_date=document.getElementById('calendarDate').value,label=document.getElementById('calendarLabel').value.trim(),day_type=document.getElementById('calendarType').value;
 if(!calendar_date||label.length<2){showToast('Indiquez une date et un libellé valide.');return;}
 try{const {error}=await ppSupabase.from('company_calendar_days').upsert({organization_id:ppOrganizationId,calendar_date,label,day_type,source:'company',created_by:ppSession.user.id},{onConflict:'organization_id,calendar_date'});if(error)throw error;e.target.reset();await loadCompanyCalendar();await loadReportSummaryFromServer(reportRequestId);showToast('Jour ajouté au calendrier.');}
 catch(err){console.error(err);showToast('Enregistrement impossible : '+(err.message||'permissions insuffisantes.'));}
});
async function deleteCompanyCalendarDay(id){
 if(!ppCanReviewHR()){showToast('Votre rôle ne permet pas de modifier le calendrier.');return;}
 if(!confirm('Supprimer ce jour du calendrier ?'))return;
 try{const {error}=await ppSupabase.from('company_calendar_days').delete().eq('id',id);if(error)throw error;await loadCompanyCalendar();await loadReportSummaryFromServer(reportRequestId);showToast('Jour supprimé.');}
 catch(err){console.error(err);showToast('Suppression impossible : vérifiez les droits.');}
}
async function loadReportSummaryFromServer(requestId){
  const setMetric=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
  try{
    const clockParts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Kinshasa',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
    const today=clockParts.year+'-'+clockParts.month+'-'+clockParts.day,nowMinutes=Number(clockParts.hour)*60+Number(clockParts.minute),fromInput=document.getElementById('reportFrom')?.value||'',toInput=document.getElementById('reportTo')?.value||'';
    const startDate=fromInput||today.slice(0,7)+'-01',endDate=toInput||today;
    if(startDate>endDate)throw new Error('La date de début doit précéder la date de fin.');
    const cfg=ppGetSettings(),workingDays=Array.isArray(cfg.workingDays)?cfg.workingDays.map(Number):[];
    const periodLabel=fromInput||toInput?(startDate+' → '+endDate):('Mois en cours : '+startDate+' → '+endDate);
    setMetric('reportPresenceCaption','Sur les journées prévues · '+periodLabel);
    setMetric('reportAbsenceCaption','Journées prévues sans arrivée · '+periodLabel);
    setMetric('reportLeaveCaption','Journées ouvrées couvertes · '+periodLabel);
    setMetric('reportLateCaption','Parmi les arrivées enregistrées · '+periodLabel);
    setMetric('reportRecordCaption','Pointages sur la période · '+periodLabel);
    if(!workingDays.length){
      ['reportPresenceRate','reportAbsenceCount','reportLeaveDays','reportLateRate'].forEach(id=>setMetric(id,'—'));absenceRegisterRows=[];renderAbsenceRegister();
      setMetric('reportPresenceCaption','Configurez les jours de travail dans Paramètres.');
      setMetric('reportAbsenceCaption','Le calcul est désactivé sans calendrier.');
      setMetric('reportLeaveCaption','Le calcul est désactivé sans calendrier.');
      setMetric('reportLateCaption','En attente du calendrier de travail.');
      setMetric('reportRecordCount','—');
      absenceRegisterRows=[];renderAbsenceRegister('Configurez les jours de travail pour afficher le registre.');
      return;
    }
    const dept=document.getElementById('reportDepartment')?.value||'all';
    let employeesList=[],offset=0;
    while(true){
      let q=ppSupabase.from('employees').select('id,full_name,department,created_at,hire_date,exit_date').eq('organization_id',ppOrganizationId).eq('active',true).order('created_at',{ascending:true}).range(offset,offset+499);
      if(dept!=='all')q=q.eq('department',dept);
      const {data,error}=await q;if(error)throw error;
      const batch=data||[];employeesList.push(...batch);if(batch.length<500)break;offset+=500;
      if(requestId!==reportRequestId)return;
    }
    if(requestId!==reportRequestId)return;
    if(!employeesList.length){
      setMetric('reportPresenceRate','0%');setMetric('reportAbsenceCount','0');setMetric('reportLeaveDays','0');setMetric('reportLateRate','0%');setMetric('reportRecordCount','0');absenceRegisterRows=[];renderAbsenceRegister();return;
    }
    const shiftEnd=ppMinutes(cfg.endTime||'16:00')??960;
    let effectiveEndDate=endDate<today?endDate:today;
    if(effectiveEndDate===today&&nowMinutes<shiftEnd){const previous=new Date(Date.parse(today+'T00:00:00Z')-86400000);effectiveEndDate=previous.toISOString().slice(0,10);}
    let leaveRows=[],leaveOffset=0;
    while(true){
      const {data,error}=await ppSupabase.from('leave_requests').select('employee_id,start_date,end_date').eq('organization_id',ppOrganizationId).eq('status','approved').lte('start_date',endDate).gte('end_date',startDate).order('start_date',{ascending:true}).range(leaveOffset,leaveOffset+499);
      if(error)throw error;
      const batch=data||[];leaveRows.push(...batch);if(batch.length<500)break;leaveOffset+=500;
      if(requestId!==reportRequestId)return;
    }
    let justificationRows=[],justificationOffset=0;
    while(true){
      const {data,error}=await ppSupabase.from('absence_justifications').select('employee_id,absence_date,status').eq('organization_id',ppOrganizationId).gte('absence_date',startDate).lte('absence_date',endDate).order('absence_date',{ascending:true}).range(justificationOffset,justificationOffset+499);
      if(error)throw error;
      const batch=data||[];justificationRows.push(...batch);if(batch.length<500)break;justificationOffset+=500;
      if(requestId!==reportRequestId)return;
    }
    const justificationByDay=new Map(justificationRows.map(r=>[r.employee_id+'|'+r.absence_date,r.status]));
    const leaveByEmployee=new Map();
    for(const leave of leaveRows){
      if(!leaveByEmployee.has(leave.employee_id))leaveByEmployee.set(leave.employee_id,[]);
      leaveByEmployee.get(leave.employee_id).push(leave);
    }
    const employeeIds=employeesList.map(e=>e.id),employeeIdSet=new Set(employeeIds),attendanceByDay=new Map();let recordCount=0,attOffset=0;
    while(true){
      const {data,error}=await ppSupabase.from('attendance').select('employee_id,attendance_date,arrival_at').eq('organization_id',ppOrganizationId) .gte('attendance_date',startDate).lte('attendance_date',effectiveEndDate).order('attendance_date',{ascending:true}).range(attOffset,attOffset+499);
      if(error)throw error;
      const batch=data||[];
      for(const row of batch){
        if(!employeeIdSet.has(row.employee_id))continue;
        recordCount++;
        if(row.arrival_at)attendanceByDay.set(row.employee_id+'|'+row.attendance_date,row);
      }
      if(batch.length<500)break;attOffset+=500;
      if(requestId!==reportRequestId)return;
    }
    const {data:calendarRows,error:calendarError}=await ppSupabase.from('company_calendar_days').select('calendar_date,day_type,label').eq('organization_id',ppOrganizationId).gte('calendar_date',startDate).lte('calendar_date',effectiveEndDate);
    if(calendarError)throw calendarError;
    const calendarByDate=new Map((calendarRows||[]).map(day=>[day.calendar_date,day]));
    let expectedDays=0,presentDays=0,absenceDays=0,leaveDays=0,lateDays=0;
    const startMs=Date.parse(startDate+'T00:00:00Z'),endMs=Date.parse(effectiveEndDate+'T00:00:00Z');
    absenceRegisterRows=[];
    for(const emp of employeesList){
      const createdParts=emp.created_at?Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Kinshasa',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(emp.created_at)).map(p=>[p.type,p.value])):null;
      const createdIso=createdParts?createdParts.year+'-'+createdParts.month+'-'+createdParts.day:startDate;
      const employmentStart=emp.hire_date||createdIso;
      const employmentEnd=emp.exit_date||'9999-12-31';
      const empStart=Math.max(startMs,Date.parse(employmentStart+'T00:00:00Z'));
      const empEnd=Math.min(endMs,Date.parse(employmentEnd+'T00:00:00Z'));
      const approved=leaveByEmployee.get(emp.id)||[];
      for(let ms=empStart;ms<=empEnd;ms+=86400000){
        const d=new Date(ms),weekday=d.getUTCDay()===0?7:d.getUTCDay();
        const iso=d.toISOString().slice(0,10);
        const calendarDay=calendarByDate.get(iso);
        const isScheduled=calendarDay?.day_type==='working_exception'||(!calendarDay&&workingDays.includes(weekday));
        if(!isScheduled||calendarDay?.day_type==='holiday'||calendarDay?.day_type==='non_working_exception')continue;
        const onLeave=approved.some(l=>l.start_date<=iso&&l.end_date>=iso);
        if(onLeave){leaveDays++;continue;}
        expectedDays++;
        const attendance=attendanceByDay.get(emp.id+'|'+iso);
        if(attendance?.arrival_at){presentDays++;if(ppAttendanceStatus(attendance.arrival_at)==='late')lateDays++;}
        else{absenceDays++;const justificationStatus=justificationByDay.get(emp.id+'|'+iso);const reviewLabel=justificationStatus==='approved'?'Justifiée':justificationStatus==='pending'?'En attente':justificationStatus==='rejected'?'Refusée':'À vérifier';absenceRegisterRows.push({date:iso,name:emp.full_name||'Employé',department:emp.department||'Autre',reviewLabel});}
      }
    }
    if(requestId!==reportRequestId)return;
    setMetric('reportPresenceRate',expectedDays?Math.round(presentDays/expectedDays*100)+'%':'—');
    setMetric('reportAbsenceCount',String(absenceDays));
    setMetric('reportLeaveDays',String(leaveDays));
    setMetric('reportLateRate',presentDays?Math.round(lateDays/presentDays*100)+'%':'0%');
    setMetric('reportRecordCount',String(recordCount));
    setMetric('reportPresenceCaption',presentDays+' présentées / '+expectedDays+' journées attendues');
    setMetric('reportAbsenceCaption','Journées prévues sans arrivée');
    setMetric('reportLeaveCaption','Journées ouvrées exclues du calcul');
    setMetric('reportLateCaption',lateDays+' retard(s) sur '+presentDays+' arrivée(s)');
    setMetric('reportRecordCaption','Pointages enregistrés sur la période');
    absenceRegisterRows.sort((a,b)=>b.date.localeCompare(a.date)||a.name.localeCompare(b.name,'fr'));
    absencePage=1;renderAbsenceRegister();
  }catch(error){
    if(requestId===reportRequestId){
      console.error('Calcul des indicateurs RH impossible:',error);
      ['reportPresenceRate','reportAbsenceCount','reportLeaveDays','reportLateRate','reportRecordCount'].forEach(id=>setMetric(id,'—'));absenceRegisterRows=[];renderAbsenceRegister('Impossible de calculer les absences. Vérifiez les accès et réessayez.');
      setMetric('reportPresenceCaption',error.message||'Calcul indisponible. Vérifiez les filtres et permissions.');
    }
  }
}
function renderReportRows(rows,start,total,pages){
  const c=document.getElementById('reportRecordCount');if(c)c.textContent=total;
  const body=document.getElementById('reportTable');if(body)body.innerHTML=rows.map(r=>`<tr><td>${escapeHTML(r[0])}</td><td>${escapeHTML(r[1])}</td><td>${escapeHTML(r[2])}</td><td>${escapeHTML(r[3])}</td><td>${escapeHTML(labels[r[4]]||r[4])}</td></tr>`).join('')||'<tr><td colspan="5" style="text-align:center;padding:24px">Aucune donnée pour cette période.</td></tr>';
  const info=document.getElementById('reportPageInfo');if(info)info.textContent=total?'Affichage '+(start+1)+'–'+Math.min(start+rows.length,total)+' sur '+total:'Aucun résultat';
  const prev=document.getElementById('reportPrev'),next=document.getElementById('reportNext');if(prev)prev.disabled=reportPage<=1;if(next)next.disabled=reportPage>=pages;
  const page=document.getElementById('reportPageNumber');if(page)page.textContent='Page '+reportPage+' / '+pages;
}

function renderAbsenceRegister(message=''){
  const body=document.getElementById('absenceRegisterTable');if(!body)return;
  const total=absenceRegisterRows.length,pages=Math.max(1,Math.ceil(total/ABSENCE_PAGE_SIZE));
  absencePage=Math.min(Math.max(1,absencePage),pages);
  const start=(absencePage-1)*ABSENCE_PAGE_SIZE,rows=absenceRegisterRows.slice(start,start+ABSENCE_PAGE_SIZE);
  body.innerHTML=rows.map(r=>'<tr><td>'+escapeHTML(ppDateLabel(r.date))+'</td><td>'+escapeHTML(r.name)+'</td><td>'+escapeHTML(r.department)+'</td><td><span class="absence-review-label">À vérifier</span></td></tr>').join('')||'<tr><td colspan="4" style="text-align:center;padding:22px">'+escapeHTML(message||'Aucune absence à vérifier sur cette période.')+'</td></tr>';
  const totalEl=document.getElementById('absenceRegisterTotal');if(totalEl)totalEl.textContent=String(total);
  const info=document.getElementById('absencePageInfo');if(info)info.textContent=total?'Affichage '+(start+1)+'–'+Math.min(start+rows.length,total)+' sur '+total:'Aucun résultat';
  const prev=document.getElementById('absencePrev'),next=document.getElementById('absenceNext');if(prev)prev.disabled=absencePage<=1;if(next)next.disabled=absencePage>=pages;
  const page=document.getElementById('absencePageNumber');if(page)page.textContent='Page '+absencePage+' / '+pages;
}
function changeAbsencePage(direction){absencePage=Math.max(1,absencePage+direction);renderAbsenceRegister();}

function changeReportPage(direction){reportPage=Math.max(1,reportPage+direction);renderReports();}
async function downloadCSV(){
  const button=document.activeElement?.tagName==='BUTTON'?document.activeElement:null;if(button){button.disabled=true;button.dataset.originalText=button.textContent;button.textContent='Préparation…';}
  try{
    let rows=[];
    if(ppSupabase&&ppOrganizationId&&ppSession){
      const batchSize=500;let offset=0;
      while(true){
        const {data,error}=await buildReportQuery().range(offset,offset+batchSize-1);if(error)throw error;
        const batch=data||[];rows.push(...batch.map(r=>[ppDateLabel(r.attendance_date),r.employees?.full_name||'Employé',ppTime(r.arrival_at),ppTime(r.departure_at),r.arrival_at?ppAttendanceStatus(r.arrival_at):'absent']));
        if(batch.length<batchSize)break;offset+=batchSize;
      }
    }else rows=reportRows();
    if(!rows.length){showToast('Aucune donnée à exporter pour cette période.');return;}
    const data=[['Date','Employé','Arrivée','Départ','Statut'],...rows.map(r=>[...r.slice(0,4),labels[r[4]]||r[4]])];
    const csv='\\ufeff'+data.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\\r\\n');
    const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`presencepro-rapport-${ppLocalDateISO()}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);showToast(rows.length+' lignes exportées.');
  }catch(error){console.error('Export CSV impossible:',error);showToast('Export impossible : '+(error.message||'erreur de chargement'));}
  finally{if(button){button.disabled=false;button.textContent=button.dataset.originalText||'Exporter CSV';delete button.dataset.originalText;}}
}
async function printReport(){
  const w=window.open('','_blank');
  if(!w){showToast('Autorisez les fenêtres pop-up pour imprimer le rapport.');return;}
  w.document.write('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Rapport PrésencePro</title></head><body style="font:14px Arial;padding:24px;color:#182235"><h2>Préparation du rapport…</h2><p>Récupération de toutes les lignes correspondant aux filtres.</p></body></html>');
  try{
    let rows=[];
    if(ppSupabase&&ppOrganizationId&&ppSession){
      const batchSize=500;let offset=0;
      while(true){
        const {data,error}=await buildReportQuery().range(offset,offset+batchSize-1);
        if(error)throw error;
        const batch=data||[];
        rows.push(...batch.map(r=>[ppDateLabel(r.attendance_date),r.employees?.full_name||'Employé',ppTime(r.arrival_at),ppTime(r.departure_at),r.arrival_at?ppAttendanceStatus(r.arrival_at):'absent']));
        if(batch.length<batchSize)break;
        offset+=batchSize;
      }
    }else rows=reportRows();
    if(!rows.length){w.close();showToast('Aucune donnée à imprimer pour cette période.');return;}
    const body=rows.map(r=>'<tr>'+[r[0],r[1],r[2],r[3],labels[r[4]]||r[4]].map(v=>'<td>'+escapeHTML(v)+'</td>').join('')+'</tr>').join('');
    w.document.open();
    w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Rapport PrésencePro</title><style>body{font:14px Arial;padding:24px;color:#182235}h1{margin-bottom:4px}p{color:#536176}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{border:1px solid #ccd3df;padding:9px;text-align:left}th{background:#edf2f7}tr{break-inside:avoid}@media print{body{padding:0}}</style></head><body><h1>PrésencePro RDC — Rapport des présences</h1><p>Généré le ${escapeHTML(new Date().toLocaleString('fr-FR'))} · ${rows.length} ligne(s)</p><table><thead><tr><th>Date</th><th>Employé</th><th>Arrivée</th><th>Départ</th><th>Statut</th></tr></thead><tbody>${body}</tbody></table><script>window.onload=()=>window.print()<\\/script></body></html>`);
    w.document.close();
    showToast(rows.length+' lignes préparées pour impression.');
  }catch(error){
    console.error('Impression du rapport impossible:',error);
    w.close();
    showToast('Impression impossible : '+(error.message||'erreur de chargement'));
  }
}
function updateDate(){
  const now=new Date();
  document.getElementById("currentDate").textContent=now.toLocaleDateString("fr-FR",{weekday:"short",day:"2-digit",month:"short",year:"numeric"});
  const dashboardDate=document.getElementById("dashboardDate");if(dashboardDate)dashboardDate.textContent=now.toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric"}).toUpperCase();
  document.getElementById("attendanceDate").textContent=now.toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
}
function updateClock(){
  document.getElementById("liveClock").textContent=new Date().toLocaleTimeString("fr-FR",{hour12:false});
}
function showToast(message){
  const t=document.getElementById("toast");t.textContent=message;t.classList.add("show");
  clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>t.classList.remove("show"),2800);
}

async function recordAttendance(type){
  const code=document.getElementById("attendanceCode").value.trim().toUpperCase();
  const emp=employees.find(e=>e.code===code);
  if(!emp){showToast("Employé introuvable. Vérifiez le matricule.");return;}
  if(emp.active===false){showToast('Cet employé est désactivé. Réactivez son profil avant le pointage.');return;}
  const time=new Date().toLocaleTimeString("fr-FR",{hour12:false,hour:"2-digit",minute:"2-digit"});
  try{
    if(ppHasSupabase() && ppSession && ppOrganizationId){await ppRecordAttendance(emp,type);}
    else{
      const today=ppDateLabel(ppLocalDateISO());let row=history.find(r=>r[0]===today&&r[1]===emp.name);
      if(type==='arrival'&&row&&row[2]!=='—')throw new Error('L’arrivée est déjà enregistrée aujourd’hui.');
      if(type==='departure'&&(!row||row[2]==='—'))throw new Error('Enregistrez d’abord l’arrivée.');
      if(type==='departure'&&row&&row[3]!=='—')throw new Error('Le départ est déjà enregistré aujourd’hui.');
      if(type==='arrival'){emp.time=time;emp.status=ppAttendanceStatus(new Date(`${ppLocalDateISO()}T${time}:00`).toISOString());if(row){row[2]=time;row[4]=emp.status;}else{row=[today,emp.name,time,'—',emp.status];history.unshift(row);}}
      else{row[3]=time;}
      renderHistory();ppRefreshDashboard();
    }
    showToast(`${type==="arrival"?"Arrivée":"Départ"} enregistrée pour ${emp.name} à ${time}.`);
  }catch(err){showToast('Impossible d’enregistrer le pointage : '+(err.message||'erreur'));}
  document.getElementById("attendanceCode").value="";renderRecent();renderEmployees();renderHistory();
}

document.getElementById("employeeTable").addEventListener("click",e=>{const btn=e.target.closest(".employee-view-btn");if(btn)showEmployeeDetails(btn.dataset.employeeId);});
const employeeDetailsModal=document.getElementById("employeeDetailsModal");
const closeEmployeeDetails=document.getElementById("closeEmployeeDetails");
if(closeEmployeeDetails)closeEmployeeDetails.addEventListener("click",()=>employeeDetailsModal?.classList.remove("open"));
if(employeeDetailsModal)employeeDetailsModal.addEventListener("click",e=>{if(e.target===employeeDetailsModal)employeeDetailsModal.classList.remove("open");});
const modal=document.getElementById("employeeModal");
document.getElementById("addEmployeeBtn").addEventListener("click",()=>{if(!ppCanManageEmployees()){showToast('Votre rôle ne permet pas d’ajouter des employés.');return;}document.getElementById("newCode").value=ppNextEmployeeMatricule();modal.classList.add("open");});
document.getElementById("closeModal").addEventListener("click",()=>modal.classList.remove("open"));
modal.addEventListener("click",e=>{if(e.target===modal)modal.classList.remove("open")});
function ppNextEmployeeMatricule(){
  const numbers=employees.map(emp=>String(emp.code||'').trim().match(/^EMP(\\d+)$/i))
    .filter(Boolean).map(match=>Number(match[1])).filter(Number.isFinite);
  const next=Math.max(0,...numbers)+1;
  return 'EMP'+String(next).padStart(3,'0');
}
document.getElementById("employeeForm").addEventListener("submit",async e=>{
  e.preventDefault();
  if(!ppCanManageEmployees()){showToast('Votre rôle ne permet pas d’ajouter des employés.');return;}
  const name=document.getElementById("newName").value.trim();
  const email=document.getElementById("newEmail").value.trim().toLowerCase();
  const code=ppNextEmployeeMatricule();
  const department=document.getElementById("newDepartment").value;
  document.getElementById("newCode").value=code;
  const photo=document.getElementById("newPhoto").files[0];
  let enrollmentCode=null;
  try{
    if(ppHasSupabase() && ppSession && ppOrganizationId){
      enrollmentCode=await ppCreateEmployee({name,email,code,department,photoFile:photo});
    }else{
      const photoUrl=photo?URL.createObjectURL(photo):"";
      employees.push({id:Date.now(),name,email,code,department,status:"absent",time:"—",initials:name.split(" ").map(x=>x[0]).join("").slice(0,2).toUpperCase(),photo:photoUrl,fingerprint:false,biometricId:null});
    }
    document.getElementById("employeeForm").reset();document.getElementById("photoPreview").innerHTML="<span>Aperçu photo</span>";modal.classList.remove("open");
    renderEmployees();renderRecent();renderBiometric();document.getElementById("totalEmployees").textContent=employees.length;
    if(enrollmentCode){
      showToast(`${name} a été ajouté. L’agent pourra créer son compte avec son e-mail et son matricule.`);
    }else{
      showToast(`${name} a été ajouté en mode démonstration.`);
    }
  }catch(err){showToast('Création impossible : '+(err.message||'erreur'));}

});

document.getElementById("employeeSearch").addEventListener("input",renderEmployees);
document.getElementById("employeeFilter").addEventListener("change",renderEmployees);
document.getElementById("employeeAccountFilter")?.addEventListener("change",renderEmployees);
document.getElementById("historySearch").addEventListener("input",()=>{historyPage=1;renderHistory();});
document.getElementById('historyDate')?.addEventListener('change',()=>{historyPage=1;renderHistory();});
['reportFrom','reportTo','reportDepartment'].forEach(id=>document.getElementById(id)?.addEventListener('change',()=>{reportPage=1;renderReports();}));

// Demandes de congé et d’absence (nécessite la migration SQL V15).
async function submitLeaveRequest(event){
  event.preventDefault();
  if(!ppSupabase||!ppSession){showToast('Connectez votre compte employé pour envoyer une demande.');return;}
  const start=document.getElementById('leaveStart').value,end=document.getElementById('leaveEnd').value,reason=document.getElementById('leaveReason').value.trim(),type=document.getElementById('leaveType').value;
  if(!start||!end||start>end){showToast('Vérifiez les dates de la demande.');return;}
  try{const {data:emp,error:empErr}=await ppSupabase.from('employees').select('id,organization_id').eq('auth_user_id',ppSession.user.id).maybeSingle();if(empErr)throw empErr;if(!emp)throw new Error('Associez d’abord votre compte à un profil employé.');
    const {error}=await ppSupabase.from('leave_requests').insert({organization_id:emp.organization_id,employee_id:emp.id,request_type:type,start_date:start,end_date:end,reason,status:'pending'});if(error)throw error;
    document.getElementById('leaveRequestForm').reset();showToast('Demande envoyée au responsable.');await loadMyLeaveRequests();await loadLeaveRequests();
  }catch(err){showToast('Demande impossible : '+(err.message||'vérifiez la configuration SQL V15.'));}
}
async function loadMyLeaveRequests(){
  const box=document.getElementById('myLeaveRequests');if(!box)return;
  if(!ppSupabase||!ppSession){box.innerHTML='<p class="settings-help">Connectez votre compte employé pour voir vos demandes.</p>';return;}
  try{const {data:emp,error:empErr}=await ppSupabase.from('employees').select('id').eq('auth_user_id',ppSession.user.id).maybeSingle();if(empErr)throw empErr;if(!emp){box.innerHTML='<p class="settings-help">Votre compte n’est pas encore associé à un employé.</p>';return;}
    const {data,error}=await ppSupabase.from('leave_requests').select('id,request_type,start_date,end_date,reason,status,created_at').eq('employee_id',emp.id).order('created_at',{ascending:false}).limit(10);if(error)throw error;
    box.innerHTML=(data||[]).map(r=>`<div class="leave-item"><div><strong>${escapeHTML(r.request_type)}</strong><small>${escapeHTML(r.start_date)} → ${escapeHTML(r.end_date)}</small><small>${escapeHTML(r.reason)}</small></div><span class="leave-status ${escapeHTML(r.status)}">${r.status==='pending'?'En attente':r.status==='approved'?'Approuvée':'Refusée'}</span></div>`).join('')||'<p class="settings-help">Aucune demande pour le moment.</p>';
  }catch(err){box.innerHTML='<p class="settings-help">La fonction congés nécessite la migration SQL V15.</p>';}
}

// Justifications d'absence (après la journée concernée).

/* Messagerie privée agent <-> administration */
let ppAgentConversationId = null;
let ppAdminConversationId = null;
let ppChatRealtimeChannel = null;
let ppChatSubscriptionKey = '';

function ppFormatChatTime(value){
  if(!value)return '';
  return new Date(value).toLocaleString('fr-FR',{timeZone:'Africa/Kinshasa',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
}
function ppRenderChatMessages(targetId,messages,currentUserId){
  const box=document.getElementById(targetId);if(!box)return;
  if(!messages?.length){box.innerHTML='<div class="pp-chat-empty">Aucun message pour le moment. Écrivez votre premier message.</div>';return;}
  box.innerHTML=messages.map(m=>{
    const mine=m.sender_user_id===currentUserId;
    return '<article class="pp-chat-message '+(mine?'mine':'theirs')+'"><div class="pp-chat-bubble"><span class="pp-chat-sender">'+(mine?'Vous':(m.sender_type==='admin'?'Administration':'Agent'))+'</span><p>'+escapeHTML(m.body)+'</p><time>'+escapeHTML(ppFormatChatTime(m.created_at))+'</time></div></article>';
  }).join('');
  box.scrollTop=box.scrollHeight;
}
function ppSubscribeChat(mode,conversationId){
  if(!ppSupabase)return;
  if(ppChatRealtimeChannel){ppSupabase.removeChannel(ppChatRealtimeChannel);ppChatRealtimeChannel=null;}
  ppChatSubscriptionKey=mode+'-'+(conversationId||'org');
  const channel=ppSupabase.channel('pp-private-chat-'+mode+'-'+(conversationId||'org'));
  channel.on('postgres_changes',{event:'*',schema:'public',table:'employee_admin_messages',...(mode==='agent'&&conversationId?{filter:'conversation_id=eq.'+conversationId}:{})},()=>{
    if(mode==='agent')loadAgentChat(false);
    else {loadAdminConversations();if(ppAdminConversationId)loadAdminChat(false);}
  });
  if(mode==='admin')channel.on('postgres_changes',{event:'INSERT',schema:'public',table:'employee_admin_conversations'},()=>loadAdminConversations());
  ppChatRealtimeChannel=channel.subscribe();
}
async function ppEnsureAgentConversation(){
  if(!ppSupabase||!employeePortalUser)throw new Error('Connectez votre compte employé.');
  const {data:emp,error:empError}=await ppSupabase.from('employees').select('id,organization_id,full_name,active').eq('auth_user_id',employeePortalUser.id).maybeSingle();
  if(empError)throw empError;
  if(!emp||emp.active===false)throw new Error('Aucun profil employé actif n’est associé à ce compte.');
  let {data:conversation,error}=await ppSupabase.from('employee_admin_conversations').select('id,status').eq('employee_id',emp.id).maybeSingle();
  if(error)throw error;
  if(!conversation){
    const created=await ppSupabase.from('employee_admin_conversations').insert({organization_id:emp.organization_id,employee_id:emp.id,subject:'Échange avec l’administration'}).select('id,status').single();
    if(created.error&&created.error.code!=='23505')throw created.error;
    if(created.data)conversation=created.data;
    else {
      const retry=await ppSupabase.from('employee_admin_conversations').select('id,status').eq('employee_id',emp.id).single();
      if(retry.error)throw retry.error;conversation=retry.data;
    }
  }
  ppAgentConversationId=conversation.id;
  return conversation;
}
async function loadAgentChat(markRead=true){
  const box=document.getElementById('agentChatMessages');if(!box)return;
  if(!ppSupabase||!employeePortalUser){box.innerHTML='<div class="pp-chat-empty">Connectez votre compte employé pour échanger avec l’administration.</div>';return;}
  try{
    const conversation=await ppEnsureAgentConversation();
    const status=document.getElementById('agentChatStatus');
    if(status)status.textContent=conversation.status==='closed'?'Conversation clôturée':'Conversation ouverte';
    const {data,error}=await ppSupabase.from('employee_admin_messages').select('id,sender_user_id,sender_type,body,created_at,read_at').eq('conversation_id',conversation.id).order('created_at',{ascending:true}).limit(150);
    if(error)throw error;
    ppRenderChatMessages('agentChatMessages',data||[],employeePortalUser.id);
    if(markRead){
      await ppSupabase.from('employee_admin_messages').update({read_at:new Date().toISOString()}).eq('conversation_id',conversation.id).neq('sender_user_id',employeePortalUser.id).is('read_at',null);
    }
    if(ppChatSubscriptionKey!=='agent-'+conversation.id)ppSubscribeChat('agent',conversation.id);
  }catch(err){box.innerHTML='<div class="pp-chat-error">'+escapeHTML(err.message||'Impossible de charger la messagerie.')+'</div>';}
}
async function submitAgentChatMessage(event){
  event.preventDefault();
  const input=document.getElementById('agentChatInput');
  const body=input?.value.trim()||'';
  if(!body||body.length>3000){showToast('Le message doit contenir entre 1 et 3 000 caractères.');return;}
  try{
    const conversation=await ppEnsureAgentConversation();
    const {error}=await ppSupabase.from('employee_admin_messages').insert({conversation_id:conversation.id,sender_user_id:employeePortalUser.id,sender_type:'employee',body});
    if(error)throw error;
    input.value='';await loadAgentChat(false);
  }catch(err){showToast('Envoi impossible : '+(err.message||'vérifiez votre connexion.'));}
}
async function loadAdminConversations(){
  const list=document.getElementById('adminChatConversationList');if(!list)return;
  if(!ppSupabase||!ppSession||!ppCanReviewHR()){list.innerHTML='<p class="settings-help">Connectez-vous avec un compte responsable autorisé.</p>';return;}
  try{
    const {data:conversations,error}=await ppSupabase.from('employee_admin_conversations').select('id,employee_id,subject,status,created_at,employees(full_name,code)').order('created_at',{ascending:false}).limit(150);
    if(error)throw error;
    if(ppChatSubscriptionKey!=='admin-org')ppSubscribeChat('admin',null);
    if(!conversations?.length){list.innerHTML='<div class="pp-chat-empty">Aucun agent n’a encore envoyé de message.</div>';return;}
    const ids=conversations.map(x=>x.id);
    const {data:messages,error:messageError}=await ppSupabase.from('employee_admin_messages').select('conversation_id,body,sender_user_id,sender_type,created_at,read_at').in('conversation_id',ids).order('created_at',{ascending:false}).limit(500);
    if(messageError)throw messageError;
    const latest={},unread={};
    (messages||[]).forEach(m=>{
      if(!latest[m.conversation_id])latest[m.conversation_id]=m;
      if(m.sender_user_id!==ppSession.user.id&&!m.read_at)unread[m.conversation_id]=(unread[m.conversation_id]||0)+1;
    });
    conversations.sort((x,y)=>new Date(latest[y.id]?.created_at||y.created_at)-new Date(latest[x.id]?.created_at||x.created_at));
    list.innerHTML=conversations.map(item=>{
      const employee=item.employees||{},last=latest[item.id],active=item.id===ppAdminConversationId;
      return '<button type="button" class="pp-chat-thread '+(active?'active':'')+'" onclick="ppOpenAdminConversation(\''+item.id+'\')"><span class="pp-chat-thread-main"><strong>'+escapeHTML(employee.full_name||'Agent')+'</strong><small>'+escapeHTML(employee.code||'')+' · '+escapeHTML(item.subject)+'</small><span>'+escapeHTML(last?.body||'Aucun message')+'</span></span>'+(unread[item.id]?'<b class="pp-chat-unread">'+unread[item.id]+'</b>':'')+'</button>';
    }).join('');
    if(ppAdminConversationId&&!conversations.some(x=>x.id===ppAdminConversationId)){ppAdminConversationId=null;document.getElementById('adminChatActiveTitle').textContent='Choisissez une conversation';}
    if(ppChatSubscriptionKey!=='admin-org')ppSubscribeChat('admin',null);
  }catch(err){list.innerHTML='<p class="pp-chat-error">'+escapeHTML(err.message||'Impossible de charger les conversations.')+'</p>';}
}
async function ppOpenAdminConversation(id){
  if(!ppCanReviewHR())return;
  ppAdminConversationId=id;
  const form=document.getElementById('adminChatForm');if(form)form.hidden=false;
  await loadAdminConversations();await loadAdminChat(true);
}
async function loadAdminChat(markRead=true){
  const box=document.getElementById('adminChatMessages');if(!box)return;
  if(!ppAdminConversationId){box.innerHTML='<div class="pp-chat-empty">Sélectionnez un agent pour afficher les messages.</div>';return;}
  try{
    const {data:conversation,error:convError}=await ppSupabase.from('employee_admin_conversations').select('id,employees(full_name,code)').eq('id',ppAdminConversationId).single();
    if(convError)throw convError;
    const employee=conversation.employees||{};
    const title=document.getElementById('adminChatActiveTitle');
    if(title)title.textContent=(employee.full_name||'Agent')+(employee.code?' · '+employee.code:'');
    const {data,error}=await ppSupabase.from('employee_admin_messages').select('id,sender_user_id,sender_type,body,created_at,read_at').eq('conversation_id',ppAdminConversationId).order('created_at',{ascending:true}).limit(150);
    if(error)throw error;
    ppRenderChatMessages('adminChatMessages',data||[],ppSession.user.id);
    if(markRead)await ppSupabase.from('employee_admin_messages').update({read_at:new Date().toISOString()}).eq('conversation_id',ppAdminConversationId).neq('sender_user_id',ppSession.user.id).is('read_at',null);
  }catch(err){box.innerHTML='<div class="pp-chat-error">'+escapeHTML(err.message||'Impossible de charger les messages.')+'</div>';}
}
async function submitAdminChatMessage(event){
  event.preventDefault();
  if(!ppCanReviewHR()||!ppAdminConversationId)return;
  const input=document.getElementById('adminChatInput'),body=input?.value.trim()||'';
  if(!body||body.length>3000){showToast('Le message doit contenir entre 1 et 3 000 caractères.');return;}
  try{
    const {error}=await ppSupabase.from('employee_admin_messages').insert({conversation_id:ppAdminConversationId,sender_user_id:ppSession.user.id,sender_type:'admin',body});
    if(error)throw error;
    input.value='';await loadAdminChat(false);await loadAdminConversations();
  }catch(err){showToast('Réponse impossible : '+(err.message||'vérifiez vos permissions.'));}
}

async function submitAbsenceJustification(event){
  event.preventDefault();
  if(!ppSupabase||!ppSession){showToast('Connectez votre compte employé pour justifier une absence.');return;}
  const date=document.getElementById('justificationDate')?.value||'';
  const reason=document.getElementById('justificationReason')?.value.trim()||'';
  const file=document.getElementById('justificationFile')?.files?.[0]||null;
  const allowedTypes=['application/pdf','image/jpeg','image/png','image/webp'];
  if(!date||reason.length<5){showToast('Choisissez la date et expliquez le motif (5 caractères minimum).');return;}
  if(file&&(!allowedTypes.includes(file.type)||file.size>5*1024*1024)){showToast('Joignez un PDF ou une image JPG, PNG ou WebP de 5 Mo maximum.');return;}
  let uploadedPath=null;
  try{
    const {data:emp,error:empErr}=await ppSupabase.from('employees').select('id,organization_id').eq('auth_user_id',ppSession.user.id).maybeSingle();
    if(empErr)throw empErr;if(!emp)throw new Error('Compte non associé à un profil employé.');
    if(file){
      const ext={ 'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[file.type];
      const nonce=window.crypto?.randomUUID?window.crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).slice(2);
      uploadedPath=emp.organization_id+'/'+emp.id+'/'+date+'/'+nonce+'.'+ext;
      const {error:uploadError}=await ppSupabase.storage.from('absence-justifications').upload(uploadedPath,file,{upsert:false,contentType:file.type,cacheControl:'3600'});
      if(uploadError)throw uploadError;
    }
    const {error}=await ppSupabase.from('absence_justifications').insert({organization_id:emp.organization_id,employee_id:emp.id,absence_date:date,reason,status:'pending',attachment_path:uploadedPath});
    if(error)throw error;
    document.getElementById('absenceJustificationForm').reset();
    showToast('Justification envoyée au responsable.');
    await loadMyAbsenceJustifications();await loadAbsenceJustifications();
  }catch(err){
    if(uploadedPath)await ppSupabase.storage.from('absence-justifications').remove([uploadedPath]).catch(()=>{});
    showToast(err.code==='23505'?'Une justification existe déjà pour cette date.':(err.message||'Envoi impossible.'));
  }
}
async function loadMyAbsenceJustifications(){
  const box=document.getElementById('myAbsenceJustifications');if(!box)return;
  if(!ppSupabase||!ppSession){box.innerHTML='<p class="settings-help">Connectez votre compte employé pour voir vos justifications.</p>';return;}
  try{
    const {data:emp,error:empErr}=await ppSupabase.from('employees').select('id').eq('auth_user_id',ppSession.user.id).maybeSingle();
    if(empErr)throw empErr;if(!emp){box.innerHTML='<p class="settings-help">Votre compte n’est pas associé à un employé.</p>';return;}
    const {data,error}=await ppSupabase.from('absence_justifications').select('id,absence_date,reason,status,admin_comment,created_at,attachment_path').eq('employee_id',emp.id).order('absence_date',{ascending:false}).limit(20);
    if(error)throw error;
    const paths=(data||[]).filter(r=>r.attachment_path).map(r=>r.attachment_path),signed=new Map();
    if(paths.length){const {data:urls,error:urlError}=await ppSupabase.storage.from('absence-justifications').createSignedUrls(paths,300);if(urlError)throw urlError;(urls||[]).forEach(x=>{if(x.path&&x.signedUrl)signed.set(x.path,x.signedUrl);});}
    box.innerHTML=(data||[]).map(r=>'<div class="leave-item"><div><strong>'+escapeHTML(ppDateLabel(r.absence_date))+'</strong><small>'+escapeHTML(r.reason)+'</small>'+(r.attachment_path&&signed.has(r.attachment_path)?'<small><a href="'+escapeHTML(signed.get(r.attachment_path))+'" target="_blank" rel="noopener">Ouvrir ma pièce jointe</a></small>':'')+(r.admin_comment?'<small>Réponse : '+escapeHTML(r.admin_comment)+'</small>':'')+'</div><span class="leave-status '+escapeHTML(r.status)+'">'+(r.status==='pending'?'En attente':r.status==='approved'?'Acceptée':'Refusée')+'</span></div>').join('')||'<p class="settings-help">Aucune justification envoyée.</p>';
  }catch(err){box.innerHTML='<p class="settings-help">Impossible de charger vos justifications.</p>';console.error(err);}
}
async function loadAbsenceJustifications(){
  const body=document.getElementById('absenceJustificationsTable');if(!body)return;
  if(!ppSupabase||!ppSession||!ppOrganizationId){body.innerHTML='<tr><td colspan="7">Connectez un compte responsable.</td></tr>';return;}
  try{
    const {data,error}=await ppSupabase.from('absence_justifications').select('id,employee_id,absence_date,reason,status,created_at,attachment_path').order('created_at',{ascending:false}).limit(100);
    if(error)throw error;
    const ids=[...new Set((data||[]).map(r=>r.employee_id))];let names={};
    if(ids.length){const {data:emps,error:ee}=await ppSupabase.from('employees').select('id,full_name').in('id',ids);if(ee)throw ee;(emps||[]).forEach(e=>names[e.id]=e.full_name);}
    const paths=(data||[]).filter(r=>r.attachment_path).map(r=>r.attachment_path),signed=new Map();
    if(paths.length){const {data:urls,error:urlError}=await ppSupabase.storage.from('absence-justifications').createSignedUrls(paths,300);if(urlError)throw urlError;(urls||[]).forEach(x=>{if(x.path&&x.signedUrl)signed.set(x.path,x.signedUrl);});}
    const canReview=ppCanReviewHR();
    body.innerHTML=(data||[]).map(r=>'<tr><td>'+escapeHTML(names[r.employee_id]||'Employé')+'</td><td>'+escapeHTML(ppDateLabel(r.absence_date))+'</td><td>'+escapeHTML(r.reason)+'</td><td>'+(r.attachment_path&&signed.has(r.attachment_path)?'<a href="'+escapeHTML(signed.get(r.attachment_path))+'" target="_blank" rel="noopener">Ouvrir</a>':'—')+'</td><td><span class="leave-status '+escapeHTML(r.status)+'">'+(r.status==='pending'?'En attente':r.status==='approved'?'Acceptée':'Refusée')+'</span></td><td>'+escapeHTML(ppDateLabel(r.created_at))+'</td><td>'+(r.status==='pending'?(canReview?'<button class="ghost-btn" onclick="decideAbsenceJustification(\''+r.id+'\',\'approved\')">Accepter</button> <button class="ghost-btn" onclick="decideAbsenceJustification(\''+r.id+'\',\'rejected\')">Refuser</button>':'Décision réservée au responsable'):'—')+'</td></tr>').join('')||'<tr><td colspan="7" style="text-align:center;padding:22px">Aucune justification reçue.</td></tr>';
  }catch(err){console.error(err);body.innerHTML='<tr><td colspan="7" style="text-align:center;padding:22px">Impossible de charger les justifications. Vérifiez les droits d’accès.</td></tr>';}
}
async function decideAbsenceJustification(id,status){
  if(!ppSupabase||!ppSession)return;
  if(!ppCanReviewHR()){showToast('Votre rôle ne permet pas de valider les justifications.');return;}
  if(!['approved','rejected'].includes(status))return;
  try{
    const {error}=await ppSupabase.from('absence_justifications').update({status,reviewed_by:ppSession.user.id,reviewed_at:new Date().toISOString()}).eq('id',id).eq('status','pending');
    if(error)throw error;
    showToast(status==='approved'?'Justification acceptée.':'Justification refusée.');
    await loadAbsenceJustifications();await loadReportSummaryFromServer(reportRequestId);await ppRefreshHRAlerts();
  }catch(err){showToast('Décision impossible : vérifiez vos permissions.');console.error(err);}
}
document.getElementById('absenceJustificationForm')?.addEventListener('submit',submitAbsenceJustification);

async function loadLeaveRequests(){
  const body=document.getElementById('leaveRequestsTable');if(!body)return;
  if(!ppSupabase||!ppSession||!ppOrganizationId){body.innerHTML='<tr><td colspan="6" style="text-align:center;padding:24px">Connectez-vous à un compte administrateur relié à une organisation.</td></tr>';return;}
  try{const {data,error}=await ppSupabase.from('leave_requests').select('id,employee_id,request_type,start_date,end_date,reason,status,created_at').order('created_at',{ascending:false}).limit(100);if(error)throw error;const pendingCount=(data||[]).filter(r=>r.status==='pending').length;const nc=document.getElementById('notificationsCount');if(nc){nc.textContent=pendingCount;nc.hidden=pendingCount===0;}
    const ids=[...new Set((data||[]).map(r=>r.employee_id))];let names={};if(ids.length){const {data:emps,error:ee}=await ppSupabase.from('employees').select('id,full_name').in('id',ids);if(ee)throw ee;(emps||[]).forEach(e=>names[e.id]=e.full_name);}
    const canReview=ppCanReviewHR();
    body.innerHTML=(data||[]).map(r=>`<tr><td>${escapeHTML(names[r.employee_id]||'Employé')}</td><td>${escapeHTML(r.request_type)}</td><td>${escapeHTML(r.start_date)} → ${escapeHTML(r.end_date)}</td><td>${escapeHTML(r.reason)}</td><td><span class="leave-status ${escapeHTML(r.status)}">${r.status==='pending'?'En attente':r.status==='approved'?'Approuvée':'Refusée'}</span></td><td>${r.status==='pending'?(canReview?`<button class="ghost-btn" onclick="decideLeaveRequest('${r.id}','approved')">Approuver</button> <button class="ghost-btn" onclick="decideLeaveRequest('${r.id}','rejected')">Refuser</button>`:'Décision réservée au responsable'):'—'}</td></tr>`).join('')||'<tr><td colspan="6" style="text-align:center;padding:24px">Aucune demande.</td></tr>';
  }catch(err){body.innerHTML='<tr><td colspan="6" style="text-align:center;padding:24px">Impossible de charger les demandes. Vérifiez que la migration SQL V15 a été exécutée.</td></tr>';}
}
async function decideLeaveRequest(id,status){if(!ppSupabase||!ppSession)return;if(!ppCanReviewHR()){showToast('Votre rôle ne permet pas de valider les congés.');return;}if(!['approved','rejected'].includes(status))return;try{const {error}=await ppSupabase.from('leave_requests').update({status,reviewed_by:ppSession.user.id,reviewed_at:new Date().toISOString()}).eq('id',id).eq('status','pending');if(error)throw error;showToast(status==='approved'?'Demande approuvée.':'Demande refusée.');await loadLeaveRequests();await ppRefreshHRAlerts();renderReports();}catch(err){showToast('Décision impossible : vérifiez les permissions de votre compte.');}}
document.getElementById('leaveRequestForm')?.addEventListener('submit',submitLeaveRequest);

async function ppLoadOrganizationSettings(){
  if(!ppSupabase||!ppOrganizationId)return;
  try{const {data,error}=await ppSupabase.from('organization_settings').select('organization_name,start_time,end_time,working_days,geofence_enabled,geofence_latitude,geofence_longitude,geofence_radius_meters').eq('organization_id',ppOrganizationId).maybeSingle();if(error)throw error;if(data){const cfg=readAppSettings();cfg.organizationName=data.organization_name||cfg.organizationName;cfg.startTime=data.start_time||cfg.startTime;cfg.endTime=data.end_time||cfg.endTime;cfg.workingDays=Array.isArray(data.working_days)?data.working_days.map(Number):null;cfg.geofenceEnabled=!!data.geofence_enabled;cfg.geofenceLatitude=data.geofence_latitude;cfg.geofenceLongitude=data.geofence_longitude;cfg.geofenceRadiusMeters=data.geofence_radius_meters||150;localStorage.setItem(PP_SETTINGS_KEY,JSON.stringify(cfg));refreshSettingsUI();}}catch(e){console.warn('Paramètres partagés non chargés :',e.message);}
}
function openSubscriptionInfo(){document.getElementById('subscriptionModal')?.classList.add('open');}
function closeSubscriptionInfo(){document.getElementById('subscriptionModal')?.classList.remove('open');}
function openNotifications(){if(document.getElementById('appShell')?.classList.contains('mode-agent')){navigateTo('agentHome');loadMyLeaveRequests();loadMyAbsenceJustifications();return;}navigateTo('leaveRequests');loadLeaveRequests();}

// Paramètres de l’organisation et horaires
const PP_SETTINGS_KEY='presencepro_settings_v1';
function readAppSettings(){try{return JSON.parse(localStorage.getItem(PP_SETTINGS_KEY)||'{}')}catch{return {}}}
function refreshSettingsUI(){
  const cfg=readAppSettings();
  const orgLabel=document.getElementById('settingsOrganizationLabel');if(orgLabel)orgLabel.textContent=cfg.organizationName||'PrésencePro';
  const hoursLabel=document.getElementById('settingsHoursLabel');if(hoursLabel)hoursLabel.textContent=`${cfg.startTime||'08:00'} — ${cfg.endTime||'16:00'}`;
  const orgInput=document.getElementById('settingsOrganizationName');if(orgInput)orgInput.value=cfg.organizationName||'PrésencePro';
  const startInput=document.getElementById('settingsStartTime');if(startInput)startInput.value=cfg.startTime||'08:00';
  const endInput=document.getElementById('settingsEndTime');if(endInput)endInput.value=cfg.endTime||'16:00';
  document.querySelectorAll('input[name="workingDay"]').forEach(input=>{input.checked=Array.isArray(cfg.workingDays)&&cfg.workingDays.includes(Number(input.value));});
  const geoEnabled=document.getElementById('settingsGeofenceEnabled');if(geoEnabled)geoEnabled.checked=!!cfg.geofenceEnabled;
  const geoLat=document.getElementById('settingsGeofenceLatitude');if(geoLat)geoLat.value=cfg.geofenceLatitude??'';
  const geoLon=document.getElementById('settingsGeofenceLongitude');if(geoLon)geoLon.value=cfg.geofenceLongitude??'';
  const geoRadius=document.getElementById('settingsGeofenceRadius');if(geoRadius)geoRadius.value=cfg.geofenceRadiusMeters||150;
}
function ppGetCurrentLocation(){return new Promise((resolve,reject)=>{if(!navigator.geolocation){reject(new Error('La géolocalisation n’est pas disponible sur cet appareil.'));return;}navigator.geolocation.getCurrentPosition(position=>resolve({latitude:position.coords.latitude,longitude:position.coords.longitude,accuracy:position.coords.accuracy}),error=>{const messages={1:'Autorisez la localisation dans les réglages du navigateur.',2:'Position GPS indisponible. Réessayez dans un endroit dégagé.',3:'La localisation prend trop de temps. Réessayez.'};reject(new Error(messages[error.code]||'Impossible de récupérer votre position.'));},{enableHighAccuracy:true,maximumAge:0,timeout:15000});});}
async function setCompanyGeofenceLocation(){const button=document.getElementById('setGeofenceLocationButton');if(button){button.disabled=true;button.textContent='Localisation…';}try{const position=await ppGetCurrentLocation();if(position.accuracy>100)throw new Error('La précision GPS est trop faible ('+Math.round(position.accuracy)+' m). Réessayez à l’extérieur.');document.getElementById('settingsGeofenceLatitude').value=position.latitude.toFixed(6);document.getElementById('settingsGeofenceLongitude').value=position.longitude.toFixed(6);showToast('Position de l’entreprise renseignée (précision ±'+Math.round(position.accuracy)+' m).');}catch(error){showToast(error.message||'Position impossible à récupérer.');}finally{if(button){button.disabled=false;button.textContent='Utiliser ma position actuelle';}}}
function openSettingsModal(tab='organization'){
  if(!ppCanManageOrganizationSettings()){showToast('Les paramètres sont réservés au propriétaire et aux administrateurs.');return;}
  refreshSettingsUI();const modal=document.getElementById('settingsModal');if(!modal)return;
  document.querySelectorAll('[data-settings-panel]').forEach(panel=>panel.hidden=panel.dataset.settingsPanel!==tab);
  document.querySelectorAll('[data-settings-tab]').forEach(btn=>btn.classList.toggle('active',btn.dataset.settingsTab===tab));
  modal.classList.add('open');
}
function closeSettingsModal(){document.getElementById('settingsModal')?.classList.remove('open');}
document.querySelectorAll('[data-settings-open]').forEach(btn=>btn.addEventListener('click',()=>openSettingsModal(btn.dataset.settingsOpen)));
document.querySelectorAll('[data-settings-tab]').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('[data-settings-panel]').forEach(panel=>panel.hidden=panel.dataset.settingsPanel!==btn.dataset.settingsTab);document.querySelectorAll('[data-settings-tab]').forEach(b=>b.classList.toggle('active',b===btn));}));
document.getElementById('closeSettingsModal')?.addEventListener('click',closeSettingsModal);
document.getElementById('settingsModal')?.addEventListener('click',e=>{if(e.target.id==='settingsModal')closeSettingsModal();});
document.getElementById('settingsOrganizationForm')?.addEventListener('submit',async e=>{
  e.preventDefault();if(!ppCanManageOrganizationSettings()){showToast('Votre rôle ne permet pas de modifier l’organisation.');return;}const name=document.getElementById('settingsOrganizationName').value.trim();if(!name)return;
  const cfg=readAppSettings();cfg.organizationName=name;
  if(ppSupabase&&ppSession&&ppOrganizationId){
    const {error}=await ppSupabase.from('organizations').update({name}).eq('id',ppOrganizationId);
    if(error){console.warn('Organisation non synchronisée avec Supabase:',error);localStorage.setItem(PP_SETTINGS_KEY,JSON.stringify(cfg));refreshSettingsUI();showToast('Nom enregistré sur cet appareil. Exécutez la migration SQL V15 pour activer la synchronisation.');closeSettingsModal();return;}
    const current=readAppSettings();const {error:settingsError}=await ppSupabase.from('organization_settings').upsert({organization_id:ppOrganizationId,organization_name:name,start_time:current.startTime||'08:00',end_time:current.endTime||'16:00',geofence_enabled:!!current.geofenceEnabled,geofence_latitude:current.geofenceLatitude??null,geofence_longitude:current.geofenceLongitude??null,geofence_radius_meters:current.geofenceRadiusMeters||150,updated_at:new Date().toISOString()},{onConflict:'organization_id'});if(settingsError)console.warn('Nom non copié dans les paramètres partagés:',settingsError.message);
  }
  localStorage.setItem(PP_SETTINGS_KEY,JSON.stringify(cfg));refreshSettingsUI();showToast('Nom de l’organisation enregistré.');closeSettingsModal();
});
document.getElementById('settingsHoursForm')?.addEventListener('submit',async e=>{
  e.preventDefault();if(!ppCanManageOrganizationSettings()){showToast('Votre rôle ne permet pas de modifier les horaires.');return;}const start=document.getElementById('settingsStartTime').value,end=document.getElementById('settingsEndTime').value;
  if(!start||!end||start>=end){showToast('Choisissez une heure de début antérieure à l’heure de fin.');return;}
   const geofenceEnabled=!!document.getElementById('settingsGeofenceEnabled')?.checked;
   const geofenceLatitude=Number(document.getElementById('settingsGeofenceLatitude')?.value);
   const geofenceLongitude=Number(document.getElementById('settingsGeofenceLongitude')?.value);
   const geofenceRadiusMeters=Number(document.getElementById('settingsGeofenceRadius')?.value||150);
   if(geofenceEnabled&&(document.getElementById('settingsGeofenceLatitude')?.value.trim()===''||document.getElementById('settingsGeofenceLongitude')?.value.trim()===''||!Number.isFinite(geofenceLatitude)||geofenceLatitude < -90||geofenceLatitude>90||!Number.isFinite(geofenceLongitude)||geofenceLongitude < -180||geofenceLongitude>180||!Number.isInteger(geofenceRadiusMeters)||geofenceRadiusMeters<50||geofenceRadiusMeters>1000)){showToast('Renseignez une position GPS valide et un rayon compris entre 50 et 1 000 mètres.');return;}
  const workingDays=[...document.querySelectorAll('input[name="workingDay"]:checked')].map(input=>Number(input.value)).sort((a,b)=>a-b);
  if(!workingDays.length){showToast('Sélectionnez au moins un jour habituel de travail.');return;}
  const cfg=readAppSettings();cfg.startTime=start;cfg.endTime=end;cfg.workingDays=workingDays;cfg.geofenceEnabled=geofenceEnabled;cfg.geofenceLatitude=geofenceEnabled?geofenceLatitude:null;cfg.geofenceLongitude=geofenceEnabled?geofenceLongitude:null;cfg.geofenceRadiusMeters=geofenceRadiusMeters;
  if(ppSupabase&&ppSession&&ppOrganizationId){
    const {error}=await ppSupabase.from('organization_settings').upsert({organization_id:ppOrganizationId,start_time:start,end_time:end,working_days:workingDays,organization_name:cfg.organizationName||'PrésencePro',geofence_enabled:geofenceEnabled,geofence_latitude:geofenceEnabled?geofenceLatitude:null,geofence_longitude:geofenceEnabled?geofenceLongitude:null,geofence_radius_meters:geofenceRadiusMeters,updated_at:new Date().toISOString()},{onConflict:'organization_id'});
    if(error){console.error('Synchronisation du calendrier impossible:',error);showToast('Impossible de synchroniser les horaires et jours. Réessayez.');return;}
  }
  localStorage.setItem(PP_SETTINGS_KEY,JSON.stringify(cfg));refreshSettingsUI();employees.forEach(emp=>{if(emp.time&&emp.time!=='—')emp.status=ppAttendanceStatus(new Date(`${ppLocalDateISO()}T${emp.time}:00`).toISOString());});renderEmployees();renderRecent();renderHistory();ppRefreshDashboard();showToast('Horaires et jours de travail enregistrés.');closeSettingsModal();
});
refreshSettingsUI();

updateDate();updateClock();setInterval(updateClock,1000);renderRecent();renderEmployees();renderHistory();ppRefreshDashboard();


function renderBiometric(){
  const box=document.getElementById("biometricTable"); if(!box)return;
  box.innerHTML=employees.map(e=>`<div class="bio-row">${personHTML(e.name,e.code,e.initials,e.photo)}<div class="bio-state">${(e.nativeBiometric||e.fingerprint)?`<span class="bio-ok">● Biométrie enregistrée</span><small>${e.nativeBiometric?"Tablette / appareil":"Profil démo"}</small>`:`<span class="bio-missing">● À enregistrer</span>`}</div><button class="ghost-btn" onclick="enrollFingerprint(${e.id})">${(e.nativeBiometric||e.fingerprint)?"Réenregistrer":"Enregistrer"}</button></div>`).join("");
}
function enrollFingerprint(id){
  const select=document.getElementById("biometricEmployee");
  if(select){select.value=String(id);}
  registerBiometric();
}

function simulateFingerprint(){
  const verified=employees.find(e=>e.fingerprint); if(!verified){showToast("Aucun profil biométrique enregistré.");return;}
  document.getElementById("fingerprintState").textContent="IDENTITÉ VÉRIFIÉE"; document.getElementById("deviceStatus").textContent=`Empreinte reconnue : ${verified.name}`;
  showToast(`Identité vérifiée : ${verified.name}. Pointage prêt à être enregistré.`); setTimeout(()=>document.getElementById("fingerprintState").textContent="CAPTEUR EN ATTENTE",2500);
}
document.getElementById("newPhoto").addEventListener("change",e=>{const f=e.target.files[0],preview=document.getElementById("photoPreview");if(!preview)return;if(!f){preview.innerHTML="<span>Aperçu photo</span>";return;}if(!f.type.startsWith('image/')){e.target.value='';preview.innerHTML="<span>Fichier image invalide</span>";showToast('Choisissez une photo au format image.');return;}const url=URL.createObjectURL(f);preview.innerHTML=`<img src="${url}" alt="Aperçu de la photo">`;});
renderBiometric();

/* === Biométrie native de l'appareil : WebAuthn / Passkeys === */
const BIO_STORE_KEY = "presencepro_biometric_credentials_v2";
function loadBioStore(){ try{return JSON.parse(localStorage.getItem(BIO_STORE_KEY)||"{}");}catch{return {};}}
function saveBioStore(store){localStorage.setItem(BIO_STORE_KEY,JSON.stringify(store));}
function bytesToB64(bytes){let s="";bytes=new Uint8Array(bytes);for(const b of bytes)s+=String.fromCharCode(b);return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");}
function b64ToBytes(str){str=str.replace(/-/g,"+").replace(/_/g,"/");while(str.length%4)str+="=";const bin=atob(str);return Uint8Array.from(bin,c=>c.charCodeAt(0));}
function randomBytes(n=32){const a=new Uint8Array(n);crypto.getRandomValues(a);return a;}
function webauthnReady(){return window.isSecureContext && !!window.PublicKeyCredential && !!navigator.credentials;}
async function updateBiometricDeviceStatus(){
  const status=document.getElementById("deviceStatus"), small=document.getElementById("deviceStatusSmall"), dot=document.getElementById("deviceDot");
  if(!status)return;
  if(!webauthnReady()){status.textContent="Biométrie native non disponible ici";small.textContent="Ouvrez l’application en HTTPS sur une tablette/téléphone compatible.";return;}
  try{
    const available=await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    status.textContent=available?"Biométrie de l’appareil disponible":"Authentificateur biométrique non détecté";
    small.textContent=available?"Empreinte / Face ID / verrouillage sécurisé compatible":"Activez un verrouillage biométrique sur l’appareil.";
    if(dot)dot.style.background=available?"var(--green)":"var(--orange)";
  }catch{status.textContent="Vérification de l’appareil impossible";}
}
function refreshBiometricEmployeeSelect(){
  const select=document.getElementById("biometricEmployee");if(!select)return;
  select.innerHTML=employees.map(e=>`<option value="${escapeHTML(e.id)}">${escapeHTML(e.name)} — ${escapeHTML(e.code)}</option>`).join("");
}
function refreshBioFlags(){
  const store=loadBioStore();
  employees.forEach(e=>{e.nativeBiometric=!!store[e.id];});
}
function credentialIdForEmployee(id){return loadBioStore()[id]||null;}

async function registerBiometric(){
  const id=document.getElementById("biometricEmployee")?.value;const emp=employees.find(e=>String(e.id)===String(id));if(!emp)return;
  if(!webauthnReady()){showToast("La biométrie nécessite HTTPS et une tablette/téléphone compatible.");return;}
  try{
    const credential=await navigator.credentials.create({publicKey:{
      challenge:randomBytes(32),rp:{name:"PrésencePro RDC",id:location.hostname},
      user:{id:randomBytes(16),name:emp.code,displayName:emp.name},
      pubKeyCredParams:[{type:"public-key",alg:-7},{type:"public-key",alg:-257}],
      authenticatorSelection:{authenticatorAttachment:"platform",residentKey:"required",requireResidentKey:true,userVerification:"required"},
      timeout:60000,attestation:"none"
    }});
    if(!credential)throw new Error("Aucun identifiant biométrique créé.");
    const store=loadBioStore();store[emp.id]=bytesToB64(credential.rawId);saveBioStore(store);if(ppHasSupabase() && ppSession && ppOrganizationId){await ppSaveBiometricCredential(emp,store[emp.id]);}refreshBioFlags();renderBiometric();renderEmployees();
    document.getElementById("fingerprintState").textContent="BIOMÉTRIE ENREGISTRÉE";showToast(`Biométrie de ${emp.name} enregistrée sur cet appareil.`);
  }catch(err){
    console.error(err);showToast(err.name==="NotAllowedError"?"L’enregistrement biométrique a été annulé ou refusé.":"Impossible d’enregistrer la biométrie sur cet appareil.");
  }
}

async function verifyBiometric(){
  if(!webauthnReady()){showToast("La biométrie native nécessite HTTPS et un appareil compatible.");return;}
  try{
    const assertion=await navigator.credentials.get({publicKey:{challenge:randomBytes(32),rpId:location.hostname,userVerification:"required",timeout:60000}});
    if(!assertion)throw new Error("Aucune vérification.");
    const credentialId=bytesToB64(assertion.rawId),store=loadBioStore();
    let entry=Object.entries(store).find(([,value])=>value===credentialId);
    if(!entry && ppHasSupabase() && ppSession && ppOrganizationId){
      const {data}=await ppSupabase.from("biometric_credentials").select("employee_id,credential_id").eq("credential_id",credentialId).maybeSingle();
      if(data)entry=[String(data.employee_id),data.credential_id];
    }
    if(!entry){showToast("Biométrie reconnue, mais aucun profil PrésencePro n’est associé à cet appareil.");return;}
    const emp=employees.find(e=>String(e.id)===String(entry[0]));
    if(!emp){showToast("Profil associé introuvable.");return;}
    const time=new Date().toLocaleTimeString("fr-FR",{hour12:false,hour:"2-digit",minute:"2-digit"});
    if(ppHasSupabase() && ppSession && ppOrganizationId){
      await ppRecordAttendance(emp,'arrival');
    }else{
      emp.time=time;emp.status=time>"08:15"?"late":"present";
      renderRecent();renderEmployees();renderHistory();
    }
    document.getElementById("fingerprintState").textContent="IDENTITÉ VÉRIFIÉE";
    document.getElementById("deviceStatus").textContent=`${emp.name} identifié`;
    document.getElementById("deviceStatusSmall").textContent=`${emp.code} • pointage à ${time}`;
    showToast(`✅ ${emp.name} — arrivée enregistrée à ${time}.`);
    setTimeout(()=>{const s=document.getElementById("fingerprintState");if(s)s.textContent="PRÊT À VÉRIFIER";},3000);
  }catch(err){
    console.error(err);showToast(err.name==="NotAllowedError"?"Vérification biométrique annulée ou refusée.":"La vérification biométrique a échoué.");
  }
}

const oldRenderBiometric=renderBiometric;
renderBiometric=function(){refreshBioFlags();refreshBiometricEmployeeSelect();oldRenderBiometric();};
renderBiometric();updateBiometricDeviceStatus();


/* === Auth UI === */
(function initAuthUI(){
  const form=document.getElementById('authForm'),toggle=document.getElementById('authToggle'),title=document.getElementById('authTitle'),submit=document.getElementById('authSubmit'),fields=document.getElementById('signupFields');
  if(!form)return;let signup=false;
  const logout=document.getElementById('adminLogoutBtn');
  if(logout)logout.addEventListener('click',async()=>{
    if(!ppSupabase){showToast('La connexion Supabase n’est pas disponible.');return;}
    logout.disabled=true;logout.textContent='Déconnexion…';
    try{
      const {error}=await ppSupabase.auth.signOut();
      if(error)throw error;
      ppSession=null;ppUserRole=null;ppOrganizationId=null;employeePortalUser=null;
      const authForm=document.getElementById('authForm');if(authForm)authForm.reset();
      ppSetAuthStatus('');
      backToHome();
      showToast('Déconnexion réussie. Pour revenir à l’administration, saisissez à nouveau votre e-mail et votre mot de passe.');
    }catch(err){
      showToast(err.message||'Impossible de se déconnecter.');
    }finally{
      logout.disabled=false;logout.textContent='↪ Se déconnecter';
    }
  });
  const adminPassword=document.getElementById('authPassword');
  toggle.addEventListener('click',()=>{signup=!signup;title.textContent=signup?'Créer votre espace':'Connexion';submit.textContent=signup?'Créer le compte':'Se connecter';toggle.textContent=signup?'J’ai déjà un compte':'Créer un compte';fields.style.display=signup?'block':'none';if(adminPassword){adminPassword.minLength=signup?12:6;adminPassword.placeholder=signup?'12 caractères minimum':'Votre mot de passe';}});
  form.addEventListener('submit',async e=>{e.preventDefault();if(!ppHasSupabase()){ppSetAuthStatus('Ajoutez d’abord vos identifiants Supabase dans js/supabase-config.js.');return;}
    const email=document.getElementById('authEmail').value.trim(),password=document.getElementById('authPassword').value,name=document.getElementById('authFullName').value.trim(),org=document.getElementById('authOrgName').value.trim();
    try{
      if(signup){
        if(!name||!org){ppSetAuthStatus('Nom et organisation sont obligatoires.');return;}
        if(password.length<12){ppSetAuthStatus('Pour protéger votre compte, choisissez un mot de passe d’au moins 12 caractères.');return;}
        localStorage.setItem('pp_pending_org',JSON.stringify({name,org}));
        const {data,error}=await ppSupabase.auth.signUp({email,password});if(error)throw error;
        if(data.session){ppSession=data.session;await ppBootCloud();await enterAdmin(true);}else ppSetAuthStatus('Compte créé. Vérifiez votre email si la confirmation est activée, puis connectez-vous.');
      }else{const {data,error}=await ppSupabase.auth.signInWithPassword({email,password});if(error)throw error;ppSession=data.session;await ppBootCloud();await enterAdmin(true);}
    }catch(err){ppSetAuthStatus(err.message||'Erreur de connexion.');}
  });
})();

ppInit();

/* === V7 : téléphone personnel + QR entreprise === */
let qrScanner = null;
let employeeAccessMode='login';
function setEmployeeAccessMode(mode){
  employeeAccessMode=mode==='create'?'create':'login';
  const creating=employeeAccessMode==='create';
  const title=document.getElementById('employeeAccessTitle');
  const subtitle=document.getElementById('employeeAccessSubtitle');
  const nameLabel=document.getElementById('employeeAccessNameLabel');
  const nameInput=document.getElementById('employeeAccessName');
  const submit=document.getElementById('employeeAccessSubmit');
  const toggle=document.getElementById('employeeAccessToggle');
  const password=document.getElementById('employeeAccessPassword');
  if(title)title.textContent=creating?'Créer mon compte agent':'Se connecter';
  if(subtitle)subtitle.textContent=creating?'Utilisez l’e-mail et le matricule que l’administrateur a enregistrés pour vous.':'Connectez-vous avec l’adresse e-mail, le mot de passe et le matricule associés à votre profil.';
  if(nameLabel)nameLabel.hidden=!creating;
  if(nameInput)nameInput.required=creating;
  if(submit)submit.textContent=creating?'Créer mon compte':'Se connecter';
  if(toggle)toggle.textContent=creating?'J’ai déjà un compte ? Se connecter':'Pas encore de compte ? Créer mon compte';
  if(password){password.autocomplete=creating?'new-password':'current-password';password.minLength=creating?12:6;password.placeholder=creating?'12 caractères minimum':'Votre mot de passe';}
  const status=document.getElementById('employeeAccessStatus');
  if(status)status.textContent='';
}
function openEmployeeAccess(mode='login'){
  const m=document.getElementById('employeeAccessModal');
  if(m)m.classList.add('open');
  setEmployeeAccessMode(mode);
}
function closeEmployeeAccess(){
  const m=document.getElementById('employeeAccessModal');
  if(m)m.classList.remove('open');
}
async function requestEmployeePasswordReset(){
  const email=document.getElementById('employeeAccessEmail').value.trim().toLowerCase();
  const status=document.getElementById('employeeAccessStatus');
  if(!email){status.textContent='Saisissez d’abord votre adresse e-mail.';document.getElementById('employeeAccessEmail').focus();return;}
  if(!ppHasSupabase()){status.textContent='Supabase n’est pas configuré.';return;}
  const button=document.getElementById('employeeForgotPassword');
  if(button){button.disabled=true;button.textContent='Envoi en cours…';}
  try{
    const {error}=await ppSupabase.auth.resetPasswordForEmail(email,{redirectTo:'https://klm22-ex.github.io/presence-pro/'});
    if(error)throw error;
    status.textContent='Si cette adresse correspond à un compte, un lien de réinitialisation vient d’être envoyé. Vérifiez aussi vos courriers indésirables.';
  }catch(e){status.textContent='Envoi impossible : '+(e.message||'réessayez plus tard.');}
  finally{if(button){button.disabled=false;button.textContent='Mot de passe oublié ?';}}
}
function initEmployeePasswordRecovery(){
  const form=document.getElementById('employeePasswordRecoveryForm');
  const modal=document.getElementById('employeePasswordRecoveryModal');
  if(form)form.addEventListener('submit',async event=>{
    event.preventDefault();
    const password=document.getElementById('employeeNewPassword').value;
    const confirmPassword=document.getElementById('employeeConfirmPassword').value;
    const status=document.getElementById('employeePasswordRecoveryStatus');
    const button=document.getElementById('employeePasswordRecoverySubmit');
    if(password.length<12){status.textContent='Le mot de passe doit contenir au moins 12 caractères.';return;}
    if(password!==confirmPassword){status.textContent='Les deux mots de passe ne correspondent pas.';return;}
    button.disabled=true;button.textContent='Enregistrement…';
    try{
      const {error}=await ppSupabase.auth.updateUser({password});
      if(error)throw error;
      status.textContent='Mot de passe modifié. Vous pouvez maintenant vous connecter.';
      await ppSupabase.auth.signOut();
      ppSession=null;employeePortalUser=null;
      setTimeout(()=>{if(modal)modal.classList.remove('open');openEmployeeAccess('login');},900);
    }catch(e){status.textContent='Modification impossible : '+(e.message||'le lien est peut-être expiré.');}
    finally{button.disabled=false;button.textContent='Enregistrer le nouveau mot de passe';}
  });
  if(ppSupabase){
    ppSupabase.auth.onAuthStateChange((event,session)=>{
      if(event==='PASSWORD_RECOVERY'){
        ppSession=session||null;
        if(modal)modal.classList.add('open');
        const status=document.getElementById('employeePasswordRecoveryStatus');
        if(status)status.textContent='Lien vérifié. Définissez votre nouveau mot de passe.';
      }
    });
  }
}
document.addEventListener('DOMContentLoaded',initEmployeePasswordRecovery);
async function employeeLoginFromApp(){
  const email=document.getElementById('employeeAccessEmail').value.trim().toLowerCase();
  const password=document.getElementById('employeeAccessPassword').value;
  const code=document.getElementById('employeeAccessCode').value.trim().toUpperCase();
  const status=document.getElementById('employeeAccessStatus');
  if(!email||!password||!code){status.textContent='E-mail, mot de passe et matricule sont obligatoires.';return;}
  if(!ppHasSupabase()){status.textContent='Supabase n’est pas configuré.';return;}
  try{
    const {data,error}=await ppSupabase.auth.signInWithPassword({email,password});
    if(error)throw error;
    ppSession=data.session; employeePortalUser=data.user;
    const {error:claimErr}=await ppSupabase.rpc('employee_claim_by_email_and_code',{p_email:email,p_employee_code:code});
    if(claimErr)throw claimErr;
    await loadEmployeeIdentity();
    loadAgentHistory();loadMyLeaveRequests();loadAgentChat();
    status.textContent='✅ E-mail et matricule vérifiés. Profil employé connecté.';
    showToast('Compte agent identifié et connecté.');
    setTimeout(closeEmployeeAccess,700);
  }catch(e){
    await ppSupabase.auth.signOut();
    ppSession=null;employeePortalUser=null;
    status.textContent='Connexion impossible : '+(e.message||'vérifiez votre e-mail, votre matricule et votre mot de passe.');
  }
}
async function employeeCreateFromApp(){
  const name=document.getElementById('employeeAccessName').value.trim();
  const email=document.getElementById('employeeAccessEmail').value.trim().toLowerCase();
  const password=document.getElementById('employeeAccessPassword').value;
  const code=document.getElementById('employeeAccessCode').value.trim().toUpperCase();
  const status=document.getElementById('employeeAccessStatus');
  if(!email||!password||!code){status.textContent='E-mail, mot de passe et matricule sont obligatoires.';return;}
  if(password.length<12){status.textContent='Pour protéger votre compte, choisissez un mot de passe d’au moins 12 caractères.';return;}
  if(!ppHasSupabase()){status.textContent='Supabase n’est pas configuré.';return;}
  try{
    const {data,error}=await ppSupabase.auth.signUp({email,password,options:{data:{full_name:name||null,role:'employee'}}});
    if(error)throw error;
    if(!data.session){
      status.textContent='Compte créé. Consultez votre boîte e-mail et confirmez votre adresse. Revenez ensuite vous connecter avec votre e-mail, votre mot de passe et votre matricule.';
      return;
    }
    ppSession=data.session; employeePortalUser=data.user;
    const {error:claimErr}=await ppSupabase.rpc('employee_claim_by_email_and_code',{p_email:email,p_employee_code:code});
    if(claimErr)throw claimErr;
    await loadEmployeeIdentity();
    loadAgentHistory();loadMyLeaveRequests();loadAgentChat();
    status.textContent='✅ Compte créé : e-mail et matricule vérifiés.';
    showToast('Compte agent créé et profil associé.');
    setTimeout(closeEmployeeAccess,700);
  }catch(e){
    if(ppSession){
      try{await ppSupabase.auth.signOut();}catch{}
      ppSession=null;employeePortalUser=null;
    }
    status.textContent='Création impossible : '+(e.message||'vérifiez les informations fournies par votre administrateur.');
  }
}
(function initEmployeeAccessUI(){
  const form=document.getElementById('employeeAccessForm');
  const toggle=document.getElementById('employeeAccessToggle');
  const forgot=document.getElementById('employeeForgotPassword');
  if(!form||!toggle)return;
  if(forgot)forgot.addEventListener('click',requestEmployeePasswordReset);
  form.addEventListener('submit',e=>{
    e.preventDefault();
    if(employeeAccessMode==='create')employeeCreateFromApp();
    else employeeLoginFromApp();
  });
  toggle.addEventListener('click',()=>setEmployeeAccessMode(employeeAccessMode==='create'?'login':'create'));
  setEmployeeAccessMode('login');
})();

function employeeSignIn(){
  if(!ppHasSupabase()){showToast('Supabase doit être connecté pour le mode employé.');return;}
  const email=prompt('Email du compte employé :');
  if(!email)return;
  const password=prompt('Mot de passe :');
  if(!password)return;
  ppSupabase.auth.signInWithPassword({email:email.trim(),password}).then(async ({data,error})=>{
    if(error)throw error;
    employeePortalUser=data.user;
    await loadEmployeeIdentity();
    loadAgentHistory();
    showToast('Compte employé connecté.');
  }).catch(e=>showToast('Connexion employé impossible : '+(e.message||'erreur')));
}
async function updateAgentAccessState(name=''){
  const actions=document.getElementById('agentAccessActions');
  if(!actions)return;
  if(ppSupabase&&employeePortalUser){
    actions.innerHTML='<span class="agent-connected">✓ Compte connecté'+(name?' : '+escapeHTML(name):'')+'</span><button class="secondary-btn" type="button" onclick="agentSignOut()">↪ Se déconnecter</button>';
  }else{
    actions.innerHTML='<button class="primary-btn" type="button" onclick="openEmployeeAccess(\'create\')">＋ Créer mon compte</button><button class="secondary-btn" type="button" onclick="openEmployeeAccess(\'login\')">🔑 Se connecter</button>';
  }
}
async function loadEmployeeIdentity(){
  const box=document.getElementById('employeeIdentity'),profile=document.getElementById('agentProfileCard'),greeting=document.getElementById('agentGreeting');
  if(!ppSupabase||!employeePortalUser){
    updateAgentAccessState();
    if(box)box.innerHTML='<div class="person-avatar">?</div><div><strong>Non connecté</strong><small>Connectez votre compte employé pour consulter votre profil.</small></div>';
    if(profile)profile.innerHTML='<div class="agent-profile-empty">Vous êtes déconnecté. Connectez-vous pour consulter votre profil et le statut de votre téléphone.</div>';
    if(greeting)greeting.textContent='👋';
    return;
  }
  const {data,error}=await ppSupabase.from('employees').select('id,full_name,code,department,photo_path,active').eq('auth_user_id',employeePortalUser.id).maybeSingle();
  if(error||!data){
    updateAgentAccessState('Compte non associé');
    if(box)box.innerHTML='<div class="person-avatar">?</div><div><strong>Compte non associé</strong><small>Demandez à l’administrateur d’associer votre matricule.</small></div>';
    if(profile)profile.innerHTML='<div class="agent-profile-empty">Aucun profil employé n’est associé à ce compte.</div>';return;
  }
  updateAgentAccessState(data.full_name||'Agent');
  const name=escapeHTML(data.full_name||'Employé'),initials=(data.full_name||'E').split(' ').map(x=>x[0]).join('').slice(0,2).toUpperCase();
  let photoUrl='';if(data.photo_path){try{const {data:photo}=await ppSupabase.storage.from('employee-photos').createSignedUrl(data.photo_path,3600);photoUrl=photo?.signedUrl||'';}catch{}}
  const avatar=photoUrl?'<img src="'+escapeHTML(photoUrl)+'" alt="Photo de profil de '+name+'">':'<span>'+escapeHTML(initials)+'</span>';
  const code=escapeHTML(data.code||'Non renseigné'),department=escapeHTML(data.department||'Non renseigné'),status=data.active===false?'Inactif':'Actif';
  if(box)box.innerHTML='<div class="person-avatar">'+avatar+'</div><div><strong>'+name+'</strong><small>'+code+' • '+department+'</small></div>';
  if(profile)profile.innerHTML='<div class="agent-profile-main"><div class="agent-profile-photo">'+avatar+'</div><div class="agent-profile-name"><strong>'+name+'</strong><span>'+code+'</span></div><span class="agent-status '+(data.active===false?'inactive':'')+'">'+status+'</span></div><div class="agent-profile-details"><div><small>Département</small><strong>'+department+'</strong></div><div><small>Compte</small><strong>Associé à ce téléphone</strong></div></div>';
  if(greeting)greeting.textContent=(data.full_name||'').trim().split(/\s+/)[0]||'👋';
}
async function claimEmployeeAccount(){
  if(!ppHasSupabase()){showToast('Supabase doit être connecté.');return;}
  if(!ppSession){showToast('Connectez-vous d’abord avec le compte de l’employé.');return;}
  const email=prompt('E-mail professionnel enregistré par votre administrateur :');
  if(!email)return;
  const code=prompt('Votre matricule professionnel :');
  if(!code)return;
  try{
    const {data,error}=await ppSupabase.rpc('employee_claim_by_email_and_code',{p_email:email.trim().toLowerCase(),p_employee_code:code.trim().toUpperCase()});
    if(error)throw error;
    showToast('✅ Téléphone associé à votre profil employé.');
    await loadEmployeeIdentity();
    loadAgentHistory();
  }catch(e){showToast('Association impossible : '+(e.message||'code invalide ou déjà utilisé'));}
}

function ppDeviceId(){
  const key='presencepro_device_id';
  let id=localStorage.getItem(key);
  if(!id){id=crypto.randomUUID();localStorage.setItem(key,id);}
  return id;
}
function ppDeviceLabel(){
  const ua=navigator.userAgent||'Navigateur';
  const platform=/Android/i.test(ua)?'Android':/iPhone|iPad/i.test(ua)?'iPhone/iPad':/Windows/i.test(ua)?'Windows':/Mac/i.test(ua)?'Mac':'Appareil web';
  return platform+' • '+(navigator.language||'fr');
}
async function ppEnsureDeviceAuthorized(){
  if(!ppSupabase||!ppSession)throw new Error('Connectez-vous avec votre compte agent.');
  const {data,error}=await ppSupabase.rpc('request_my_employee_device',{p_device_id:ppDeviceId(),p_device_label:ppDeviceLabel()});
  if(error)throw error;
  if(data?.status!=='active')throw new Error('Nouvel appareil en attente : demandez à votre administrateur de l’approuver avant de pointer.');
  return true;
}
async function ppLoadDeviceRequests(employeeId,container){
  if(!container||!ppSupabase||!ppSession||!ppOrganizationId)return;
  try{
    const {data,error}=await ppSupabase.from('employee_devices').select('device_id,device_label,status,requested_at').eq('employee_id',employeeId).eq('status','pending').order('requested_at',{ascending:false});
    if(error)throw error;
    container.innerHTML=(data||[]).length?'<h4>Demandes de changement de téléphone</h4>'+(data||[]).map(d=>'<div class="device-request-row"><span><strong>'+escapeHTML(d.device_label)+'</strong><small>En attente • '+new Date(d.requested_at).toLocaleString('fr-FR')+'</small></span><button type="button" class="primary-btn device-approve-btn" data-device-id="'+escapeHTML(d.device_id)+'">Approuver</button><button type="button" class="ghost-btn device-reject-btn" data-device-id="'+escapeHTML(d.device_id)+'">Refuser</button></div>').join(''):'<p class="employee-edit-note">Aucune demande de changement de téléphone.</p>';
    container.querySelectorAll('.device-approve-btn,.device-reject-btn').forEach(btn=>btn.addEventListener('click',async()=>{
      btn.disabled=true;
      try{
        const approve=btn.classList.contains('device-approve-btn');
        const {error:reviewError}=await ppSupabase.rpc('admin_review_employee_device',{p_employee_id:employeeId,p_device_id:btn.dataset.deviceId,p_approve:approve});
        if(reviewError)throw reviewError;
        showToast(approve?'Nouvel appareil autorisé.':'Demande refusée.');
        await ppLoadDeviceRequests(employeeId,container);
      }catch(e){showToast('Action impossible : '+(e.message||'erreur'));btn.disabled=false;}
    }));
  }catch(e){container.innerHTML='<p class="employee-edit-note">Impossible de charger les demandes : '+escapeHTML(e.message||'erreur')+'</p>';}
}
let organizationDevicesRequest=0;
async function loadOrganizationDevices(){
 const body=document.getElementById('organizationDevicesTable');if(!body)return;
 const set=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
 if(!ppSupabase||!ppSession||!ppOrganizationId){body.innerHTML='<tr><td colspan="6">Connectez-vous avec un compte administrateur.</td></tr>';return;}
 const requestId=++organizationDevicesRequest;
 body.innerHTML='<tr><td colspan="6" style="text-align:center;padding:24px">Chargement du registre…</td></tr>';
 try{
  let devices=[],offset=0;
  while(true){
   const {data,error}=await ppSupabase.from('employee_devices').select('id,employee_id,device_id,device_label,status,requested_at,reviewed_at,last_seen_at').eq('organization_id',ppOrganizationId).order('requested_at',{ascending:false}).range(offset,offset+499);
   if(error)throw error;
   const batch=data||[];devices.push(...batch);
   if(batch.length<500)break;
   offset+=500;
   if(requestId!==organizationDevicesRequest)return;
  }
  if(requestId!==organizationDevicesRequest)return;
  const employeeIds=[...new Set(devices.map(d=>d.employee_id))];let names=new Map();
  for(let i=0;i<employeeIds.length;i+=500){
   const {data,error}=await ppSupabase.from('employees').select('id,full_name,code').in('id',employeeIds.slice(i,i+500)).eq('organization_id',ppOrganizationId);
   if(error)throw error;
   (data||[]).forEach(e=>names.set(e.id,e));
  }
  if(requestId!==organizationDevicesRequest)return;
  const count=status=>devices.filter(d=>d.status===status).length;
  set('deviceActiveCount',String(count('active')));
  set('devicePendingCount',String(count('pending')));
  set('deviceRevokedCount',String(count('revoked')));
  set('deviceRegisterCaption',devices.length+' appareil(s) enregistré(s) · '+count('pending')+' demande(s) en attente');
  const statusLabel={active:'Autorisé',pending:'En attente',rejected:'Refusé',revoked:'Révoqué'};
  body.innerHTML=devices.map(d=>{
   const employee=names.get(d.employee_id);
   const status=d.status||'unknown';
   const date=d.requested_at?new Date(d.requested_at).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'—';
   const last=d.last_seen_at?new Date(d.last_seen_at).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'Jamais';
   const canReview=['owner','admin'].includes(ppUserRole);
   const actions=status==='pending'?(canReview?'<button type="button" class="primary-btn device-global-approve" data-employee-id="'+escapeHTML(d.employee_id)+'" data-device-id="'+escapeHTML(d.device_id)+'">Autoriser</button> <button type="button" class="ghost-btn device-global-reject" data-employee-id="'+escapeHTML(d.employee_id)+'" data-device-id="'+escapeHTML(d.device_id)+'">Refuser</button>':'<span class="device-current-label">Décision réservée à l’administrateur</span>'):status==='active'?'<span class="device-current-label">Téléphone actuel</span>':'—';
   return '<tr><td><strong>'+escapeHTML(employee?.full_name||'Employé')+'</strong><small class="device-employee-code">'+escapeHTML(employee?.code||'')+'</small></td><td>'+escapeHTML(d.device_label||'Appareil web')+'</td><td><span class="device-status '+escapeHTML(status)+'">'+escapeHTML(statusLabel[status]||'Inconnu')+'</span></td><td>'+escapeHTML(date)+'</td><td>'+escapeHTML(last)+'</td><td>'+actions+'</td></tr>';
  }).join('')||'<tr><td colspan="6" style="text-align:center;padding:24px">Aucun appareil enregistré pour le moment.</td></tr>';
  body.querySelectorAll('.device-global-approve,.device-global-reject').forEach(button=>button.addEventListener('click',async()=>{
   button.disabled=true;
   const approve=button.classList.contains('device-global-approve');
   const employeeId=button.dataset.employeeId,deviceId=button.dataset.deviceId;
   try{
    const {error}=await ppSupabase.rpc('admin_review_employee_device',{p_employee_id:employeeId,p_device_id:deviceId,p_approve:approve});
    if(error)throw error;
    showToast(approve?'Téléphone autorisé. L’ancien appareil actif a été révoqué.':'Demande de téléphone refusée.');
    await loadOrganizationDevices();
    await ppRefreshHRAlerts();
   }catch(error){showToast('Décision impossible : '+(error.message||'vérifiez vos droits.'));button.disabled=false;}
  }));
 }catch(error){
  console.error('Registre des appareils indisponible:',error);
  body.innerHTML='<tr><td colspan="6" style="text-align:center;padding:24px">Impossible de charger les appareils. Vérifiez les droits administrateur.</td></tr>';
  set('deviceRegisterCaption','Registre temporairement indisponible.');
  ['deviceActiveCount','devicePendingCount','deviceRevokedCount'].forEach(id=>set(id,'—'));
 }
}
let securityEventsRequest=0;
async function loadSecurityEvents(){
 const body=document.getElementById('securityEventsTable');if(!body)return;
 const set=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
 if(!ppSupabase||!ppSession||!ppOrganizationId||!['owner','admin','manager'].includes(ppUserRole)){
  body.innerHTML='<tr><td colspan="5">Accès réservé aux responsables de l’organisation.</td></tr>';return;
 }
 const requestId=++securityEventsRequest;
 body.innerHTML='<tr><td colspan="5" style="text-align:center;padding:24px">Chargement du journal…</td></tr>';
 try{
  const {data,error}=await ppSupabase.from('security_events')
   .select('id,employee_id,event_type,severity,message,metadata,created_at')
   .eq('organization_id',ppOrganizationId).order('created_at',{ascending:false}).range(0,99);
  if(error)throw error;
  if(requestId!==securityEventsRequest)return;
  const ids=[...new Set((data||[]).map(e=>e.employee_id).filter(Boolean))];
  let names=new Map();
  if(ids.length){
   const {data:emps,error:empError}=await ppSupabase.from('employees')
    .select('id,full_name,code').eq('organization_id',ppOrganizationId).in('id',ids);
   if(empError)throw empError;
   (emps||[]).forEach(e=>names.set(e.id,e));
  }
  if(requestId!==securityEventsRequest)return;
  const labels={
   attendance_arrival:'Arrivée enregistrée',attendance_departure:'Départ enregistré',
   repeat_scan_blocked:'Pointage supplémentaire bloqué',invalid_qr_scan:'QR invalide ou expiré',
   unauthorized_device_scan:'Appareil non autorisé',device_approved:'Téléphone autorisé',
   device_rejected:'Changement de téléphone refusé',outside_geofence:'Pointage hors du périmètre'
  };
  const severity={info:'Information',warning:'À surveiller',high:'Critique'};
  set('securityEventsCaption',(data||[]).length+' événement(s) récent(s) · 100 maximum affichés');
  set('securityHighCount',String((data||[]).filter(e=>e.severity==='high').length));
  set('securityWarningCount',String((data||[]).filter(e=>e.severity==='warning').length));
  set('securityInfoCount',String((data||[]).filter(e=>e.severity==='info').length));
  body.innerHTML=(data||[]).map(e=>{
   const emp=names.get(e.employee_id);
   const when=e.created_at?new Date(e.created_at).toLocaleString('fr-FR',{timeZone:'Africa/Kinshasa',dateStyle:'short',timeStyle:'short'}):'—';
   const sev=e.severity||'info';
   return '<tr><td>'+escapeHTML(when)+'</td><td><strong>'+escapeHTML(emp?.full_name||'—')+'</strong><small class="device-employee-code">'+escapeHTML(emp?.code||'')+'</small></td><td>'+escapeHTML(labels[e.event_type]||e.event_type)+'</td><td><span class="security-severity '+escapeHTML(sev)+'">'+escapeHTML(severity[sev]||sev)+'</span></td><td>'+escapeHTML(e.message||'—')+'</td></tr>';
  }).join('')||'<tr><td colspan="5" style="text-align:center;padding:24px">Aucun événement de sécurité enregistré.</td></tr>';
 }catch(error){
  console.error('Journal de sécurité indisponible:',error);
  body.innerHTML='<tr><td colspan="5" style="text-align:center;padding:24px">Impossible de charger le journal. Vérifiez les droits du compte et la migration SQL.</td></tr>';
  set('securityEventsCaption','Journal temporairement indisponible.');
 }
}
function setKioskFeedback(kind,title,detail){
  const box=document.getElementById('kioskResult');if(!box)return;
  box.className='kiosk-result '+kind;
  const icon=kind==='success'?'✓':kind==='error'?'!':kind==='loading'?'…':'⌁';
  box.innerHTML='<span class="kiosk-icon" aria-hidden="true">'+icon+'</span><div><strong>'+escapeHTML(title)+'</strong><small>'+escapeHTML(detail||'')+'</small></div>';
}
async function startQrScan(){
  if(typeof Html5Qrcode==='undefined'){setKioskFeedback('error','Scanner indisponible','Actualisez la page puis réessayez.');showToast('Le module de scan QR n’est pas chargé.');return;}
  if(!ppSession){setKioskFeedback('error','Connexion nécessaire','Connectez votre compte employé avant de scanner.');showToast('Connectez d’abord votre compte employé.');return;}
  const button=document.getElementById('startQrBtn');
  if(button){button.disabled=true;button.textContent='Ouverture de la caméra…';}
  setKioskFeedback('loading','Préparation du scan','Autorisez l’accès à la caméra si votre téléphone le demande.');
  try{
    if(qrScanner){try{await qrScanner.stop();}catch{}qrScanner=null;}
    qrScanner=new Html5Qrcode('qrReader');
    await qrScanner.start({facingMode:'environment'},{fps:10,qrbox:{width:220,height:220}},async text=>{
      if(qrScanner){try{await qrScanner.stop();}catch{}qrScanner=null;}
      if(button){button.disabled=false;button.textContent='↻ Scanner à nouveau';}
      await handleCompanyQr(text);
    });
    setKioskFeedback('loading','Caméra active','Placez le QR de votre entreprise dans le cadre.');
    if(button)button.textContent='Caméra activée — cadrer le QR';
  }catch(e){
    qrScanner=null;
    if(button){button.disabled=false;button.textContent='Réessayer le scan';}
    setKioskFeedback('error','Caméra inaccessible','Vérifiez l’autorisation caméra et utilisez le site en HTTPS.');
    showToast('Impossible d’ouvrir la caméra. Vérifiez l’autorisation caméra et utilisez HTTPS.');
  }
}
let qrScanProcessing=false;
async function handleCompanyQr(text){
  if(qrScanProcessing)return;
  qrScanProcessing=true;
  try{
    await ppProcessCompanyQr(text);
  }catch(error){
    console.error('Pointage QR impossible:',error);
    setKioskFeedback('error','Pointage non confirmé',error?.message||'Vérifiez votre connexion puis réessayez.');
    showToast(error?.message||'Pointage impossible. Réessayez.');
  }finally{
    qrScanProcessing=false;
  }
}
async function ppProcessCompanyQr(text){
  setKioskFeedback('loading','Vérification du QR','Contrôle de sa validité et de votre compte…');
  let payload;try{payload=JSON.parse(text);}catch{setKioskFeedback('error','QR non reconnu','Ce code ne correspond pas à un QR PrésencePro.');showToast('QR PrésencePro non reconnu.');return;}
  if(payload.type!=='presencepro-company'||!payload.organization_id||!payload.token){setKioskFeedback('error','QR invalide','Le code est incomplet ou n’est pas un QR quotidien.');showToast('QR du jour invalide ou incomplet.');return;}
  if(!ppSupabase||!ppSession){setKioskFeedback('error','Connexion nécessaire','Connectez votre compte employé sur ce téléphone.');showToast('Connectez d’abord votre compte employé sur ce téléphone.');return;}
  try{await ppEnsureDeviceAuthorized();}catch(deviceError){setKioskFeedback('error','Téléphone non autorisé',deviceError.message||'Demandez l’approbation de votre administrateur.');showToast(deviceError.message||'Appareil non autorisé.');return;}
  const {data:emp,error}=await ppSupabase.from('employees').select('id,full_name,code').eq('organization_id',payload.organization_id).eq('auth_user_id',ppSession.user.id).maybeSingle();
  if(error){setKioskFeedback('error','Vérification impossible','Un problème est survenu lors de la vérification de votre profil.');showToast(error.message||'Erreur de vérification du profil.');return;}
  if(!emp){setKioskFeedback('error','Profil non associé','Demandez à votre administrateur d’associer votre compte à votre fiche employé.');showToast('Aucun employé associé à ce compte dans cette entreprise.');return;}
  let latitude=null,longitude=null,accuracy=null;
  const {data:geofenceRequired,error:geoError}=await ppSupabase.rpc('get_my_geofence_requirement',{p_organization_id:payload.organization_id});
  if(geoError){setKioskFeedback('error','Vérification impossible','Impossible de lire les règles de présence de l’entreprise.');showToast(geoError.message||'Paramètres de présence indisponibles.');return;}
  if(geofenceRequired){
    setKioskFeedback('loading','Vérification de la présence','Autorisez une position GPS ponctuelle pour confirmer que vous êtes sur le site.');
    try{const position=await ppGetCurrentLocation();latitude=position.latitude;longitude=position.longitude;accuracy=position.accuracy;if(accuracy>100)throw new Error('Précision GPS insuffisante ('+Math.round(accuracy)+' m). Réessayez à l’extérieur.');}
    catch(locationError){setKioskFeedback('error','Localisation nécessaire',locationError.message||'Activez la localisation puis réessayez.');showToast(locationError.message||'Localisation nécessaire.');return;}
  }
  const {data:result,error:recordError}=await ppSupabase.rpc('record_my_attendance_with_qr',{p_organization_id:payload.organization_id,p_token:payload.token,p_device_id:ppDeviceId(),p_latitude:latitude,p_longitude:longitude,p_accuracy_meters:accuracy});
  if(recordError){
    const msg=(recordError.message||'').toLowerCase();
    const expired=msg.includes('token')||msg.includes('qr')||msg.includes('expired')||msg.includes('expire');
    setKioskFeedback('error',expired?'QR expiré ou invalide':'Pointage non enregistré',expired?'Demandez le QR quotidien actuel à votre administrateur.':'Vérifiez votre connexion puis réessayez.');
    showToast(recordError.message||'Pointage impossible.');return;
  }
  if(result?.action==='blocked'){
    const detail=result.message||'Cette tentative a été bloquée et enregistrée dans le journal de sécurité.';
    setKioskFeedback('error','Pointage bloqué',detail);
    const retry=document.getElementById('startQrBtn');if(retry){retry.disabled=false;retry.textContent='Scanner à nouveau';}
    showToast(detail);
    return;
  }
  const action=result?.action==='arrival'?'Arrivée':'Départ';
  const timestamp=action==='Arrivée'?result?.arrival_at:result?.departure_at;
  const time=timestamp?new Date(timestamp).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}):new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
  const name=result?.employee_name||emp.full_name;
  setKioskFeedback('success',action+' enregistrée avec succès',name+' • '+time+' • Pointage confirmé par le serveur.');
  const btn=document.getElementById('startQrBtn');if(btn){btn.disabled=false;btn.textContent='Scanner à nouveau';}
  showToast(action+' enregistrée pour '+name+'.');
  await loadAgentHistory();await loadMyLeaveRequests();
}
let companyQrRefreshTimer=null;
let companyQrRefreshBusy=false;
let companyQrActive=false;
function ppScheduleCompanyQrRefresh(delay=50000){
  if(companyQrRefreshTimer)clearTimeout(companyQrRefreshTimer);
  companyQrRefreshTimer=setTimeout(()=>{
    const box=document.getElementById('companyQr');
    const section=box?.closest('.page-section');
    if(!companyQrActive||!section?.classList.contains('active'))return;
    if(document.visibilityState==='hidden'){ppScheduleCompanyQrRefresh(10000);return;}
    showCompanyQr(true);
  },delay);
}
async function showCompanyQr(silent=false){
  const box=document.getElementById('companyQr'); if(!box)return;
  if(!ppSupabase||!ppSession||!ppOrganizationId||!['owner','admin'].includes(ppUserRole)){if(!silent)showToast('Accès refusé : connectez-vous avec un compte administrateur autorisé.');return;}
  if(typeof QRCode==='undefined'){if(!silent)showToast('Le générateur QR n’est pas chargé. Actualisez la page puis réessayez.');return;}
  if(companyQrRefreshBusy)return;
  companyQrRefreshBusy=true;
  if(!silent)box.textContent='Génération du QR sécurisé…';
  try{
    const {data,error}=await ppSupabase.rpc('get_daily_company_qr',{p_organization_id:ppOrganizationId});
    if(error)throw error;
    const payload={type:'presencepro-company',organization_id:data.organization_id,token:data.token,version:2};
    box.innerHTML='';
    new QRCode(box,{text:JSON.stringify(payload),width:200,height:200,correctLevel:QRCode.CorrectLevel.M});
    const expiry=new Date(data.expires_at).toLocaleTimeString('fr-FR',{timeZone:'Africa/Kinshasa',hour:'2-digit',minute:'2-digit',second:'2-digit'});
    const label=document.createElement('small');
    label.textContent='QR renouvelé automatiquement • expire à '+expiry+' (Kinshasa)';
    box.appendChild(label);
    companyQrActive=true;
    ppScheduleCompanyQrRefresh(50000);
    if(!silent)showToast('QR sécurisé prêt. Renouvellement automatique toutes les 50 secondes.');
  }catch(e){
    box.innerHTML='';
    if(!silent)showToast(e.message||'Impossible de générer le QR du jour.');
    const label=document.createElement('small');
    label.textContent='Actualisation du QR impossible. Réessayez dans quelques instants.';
    box.appendChild(label);
    ppScheduleCompanyQrRefresh(10000);
  }finally{
    companyQrRefreshBusy=false;
  }
}
async function verifyEmployeeBiometric(){
  if(!webauthnReady()){showToast('Biométrie native indisponible : utilisez HTTPS et un appareil compatible.');return;}
  try{await navigator.credentials.get({publicKey:{challenge:randomBytes(32),rpId:location.hostname,userVerification:'required',timeout:60000}});showToast('✅ Appareil vérifié. Vous pouvez scanner le QR de l’entreprise.');}
  catch(e){showToast('Vérification biométrique annulée ou refusée.');}
}
const _navigateTo=navigateTo;
navigateTo=function(id){_navigateTo(id);if(id==='kiosk'){loadEmployeeIdentity();if(companyQrActive&&['owner','admin'].includes(ppUserRole))showCompanyQr(true);}};


/* Progressive Web App: installable shell, online-only attendance data. */
function ppUpdateNetworkStatus(){
  const banner=document.getElementById('networkStatus');
  if(!banner)return;
  const offline=!navigator.onLine;
  banner.hidden=!offline;
  banner.textContent=offline
    ? 'Vous êtes hors ligne. Les données et le pointage nécessitent une connexion Internet. Ne tentez pas d’enregistrer une présence avant le retour de la connexion.'
    : '';
}
function ppRegisterPWA(){
  ppUpdateNetworkStatus();
  window.addEventListener('online',ppUpdateNetworkStatus);
  window.addEventListener('offline',ppUpdateNetworkStatus);
  if('serviceWorker' in navigator && location.protocol==='https:'){
    window.addEventListener('load',()=>{
      navigator.serviceWorker.register('./service-worker.js')
        .catch(error=>console.warn('Installation PWA indisponible :',error));
    },{once:true});
  }
}
ppRegisterPWA();


/* === Matrix intro: runs once per browser tab session before the role selector === */
function ppRunMatrixIntro(){
  const overlay=document.getElementById('matrixIntro');
  const canvas=document.getElementById('matrixCanvas');
  const brand=document.getElementById('matrixBrand');
  if(!overlay||!canvas||!brand)return;
  let alreadySeen=false;
  try{alreadySeen=sessionStorage.getItem('pp_matrix_intro_seen')==='1';}catch{}
  if(alreadySeen){overlay.remove();return;}
  try{sessionStorage.setItem('pp_matrix_intro_seen','1');}catch{}
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const ctx=canvas.getContext('2d');
  let raf=0,columns=0,drops=[],width=0,height=0,dpr=1;
  const chars='01アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモ';
  function resize(){
    width=window.innerWidth;height=window.innerHeight;dpr=Math.min(window.devicePixelRatio||1,1.5);
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);columns=Math.ceil(width/16);drops=Array.from({length:columns},()=>Math.random()*-height/16);
    ctx.fillStyle='#030711';ctx.fillRect(0,0,width,height);
  }
  let started=performance.now(),brandShown=false;
  function frame(now){
    const elapsed=now-started;
    ctx.fillStyle='rgba(3,7,17,0.105)';ctx.fillRect(0,0,width,height);
    ctx.font='14px monospace';ctx.textAlign='center';
    for(let i=0;i<columns;i++){
      const y=drops[i]*16;const ch=chars[Math.floor(Math.random()*chars.length)];
      ctx.fillStyle=Math.random()>.965?'#dbeafe':'#3b82f6';
      ctx.shadowColor='#2563eb';ctx.shadowBlur=6;ctx.fillText(ch,i*16,y);
      ctx.shadowBlur=0;
      if(y>height&&Math.random()>.975)drops[i]=Math.random()*-25;
      drops[i]+=.72+Math.random()*.55;
    }
    if(elapsed>2600&&!brandShown){brandShown=true;brand.classList.add('is-visible');}
    if(elapsed<(reduced?900:4400)){raf=requestAnimationFrame(frame);}
    else{
      if(!brandShown)brand.classList.add('is-visible');
      setTimeout(()=>{overlay.classList.add('is-leaving');setTimeout(()=>overlay.remove(),700);},reduced?450:650);
    }
  }
  resize();window.addEventListener('resize',resize,{passive:true});
  if(reduced){
    brand.classList.add('is-visible');
    setTimeout(()=>{overlay.classList.add('is-leaving');setTimeout(()=>overlay.remove(),250);},650);
    return;
  }
  raf=requestAnimationFrame(frame);
  window.addEventListener('pagehide',()=>cancelAnimationFrame(raf),{once:true});
}
document.addEventListener('DOMContentLoaded',ppRunMatrixIntro,{once:true});
