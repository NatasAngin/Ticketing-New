const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff",...headers}});
const COOKIE="bai_it_session",enc=new TextEncoder();
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const randomHex=(n=32)=>hex(crypto.getRandomValues(new Uint8Array(n)));
const digest=async s=>hex(await crypto.subtle.digest("SHA-256",enc.encode(s)));
const PASSWORD_ITERATIONS=100000;
async function passHash(password,salt){const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);return hex(await crypto.subtle.deriveBits({name:"PBKDF2",salt:Uint8Array.from(salt.match(/.{2}/g),x=>parseInt(x,16)),iterations:PASSWORD_ITERATIONS,hash:"SHA-256"},key,256))}
const cookie=(token,age=604800)=>COOKIE+"="+encodeURIComponent(token)+"; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age="+age;
const getCookie=r=>{const s=r.headers.get("Cookie")||"",m=s.split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="));return m?decodeURIComponent(m.slice(COOKIE.length+1)):""};
async function body(r){try{const x=await r.json();return x&&typeof x==="object"&&!Array.isArray(x)?x:null}catch{return null}}
const validUser=s=>typeof s==="string"&&/^[a-zA-Z0-9._-]{3,80}$/.test(s.trim());
const roleIn=r=>({superadmin:"super_admin",administrator:"admin",user:"user"})[r]||null;
const roleOut=r=>({super_admin:"superadmin",admin:"administrator",user:"user"})[r]||"user";
const publicUser=u=>({id:u.id,name:u.full_name,username:u.username,role:roleOut(u.role),active:!!u.is_active,createdAt:u.created_at});
async function session(r,env){const t=getCookie(r);if(!t)return null;return env.DB.prepare("SELECT u.id,u.full_name AS name,u.username,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') AND u.is_active=1").bind(await digest(t)).first()}
async function newSession(id,env){const t=randomHex();await env.DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now','+7 days'))").bind(crypto.randomUUID(),id,await digest(t)).run();return t}
async function loginAttemptState(env,username,ipHash){const row=await env.DB.prepare("SELECT window_started_at,attempts,blocked_until FROM auth_login_attempts WHERE username_key=? AND ip_hash=?").bind(username,ipHash).first();if(row?.blocked_until&&Date.parse(row.blocked_until)>Date.now())return{blocked:true,until:row.blocked_until};return{blocked:false,row}}
async function recordFailedLogin(env,username,ipHash,row){const now=Date.now(),fresh=!row||now-Date.parse(row.window_started_at)>15*60*1000,attempts=fresh?1:Number(row.attempts)+1,started=fresh?new Date(now).toISOString():row.window_started_at,blocked=attempts>=5?new Date(now+15*60*1000).toISOString():null;await env.DB.prepare("INSERT INTO auth_login_attempts(username_key,ip_hash,window_started_at,attempts,blocked_until) VALUES(?,?,?,?,?) ON CONFLICT(username_key,ip_hash) DO UPDATE SET window_started_at=excluded.window_started_at,attempts=excluded.attempts,blocked_until=excluded.blocked_until").bind(username,ipHash,started,attempts,blocked).run();return blocked}

const admin=u=>!!u&&["super_admin","admin"].includes(u.role);
const superAdmin=u=>!!u&&u.role==="super_admin";
async function audit(env,actor,action,type,id,metadata={}){await env.DB.prepare("INSERT INTO audit_logs(id,actor_user_id,action,resource_type,resource_id,metadata) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),actor||null,action,type,id||null,JSON.stringify(metadata)).run()}
async function api(r,env){
 if(new URL(r.url).pathname==="/api/recovery/super-admin"&&r.method==="POST"){
  const configured=env.SUPER_ADMIN_RECOVERY_TOKEN;
  const supplied=r.headers.get("x-recovery-token")||"";
  if(!configured||supplied.length<16||supplied.length!==configured.length){
   return json({ok:false,error:"Pemulihan tidak diaktifkan atau token tidak valid."},403);
  }
  const a=await crypto.subtle.digest("SHA-256",enc.encode(supplied));
  const b=await crypto.subtle.digest("SHA-256",enc.encode(configured));
  const x=new Uint8Array(a),y=new Uint8Array(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];
  if(diff!==0)return json({ok:false,error:"Pemulihan tidak diaktifkan atau token tidak valid."},403);
  const d=await body(r),password=d?.password;
  if(typeof password!=="string"||password.length<12)return json({ok:false,error:"Password baru minimal 12 karakter."},400);
  const target=await env.DB.prepare("SELECT id FROM users WHERE role='super_admin' AND is_active=1 ORDER BY created_at LIMIT 1").first();
  if(!target)return json({ok:false,error:"Akun Administrator aktif dengan role Super Admin tidak ditemukan."},404);
  const salt=randomHex(16),hash=salt+":"+await passHash(password,salt);
  const claim=await env.DB.prepare("INSERT OR IGNORE INTO app_settings(setting_key,setting_value,updated_at) VALUES('super_admin_recovery_used','1',strftime('%Y-%m-%dT%H:%M:%fZ','now'))").run();
  if(!(claim.meta?.changes>0))return json({ok:false,error:"Token pemulihan ini sudah pernah digunakan."},409);
  await env.DB.prepare("UPDATE users SET password_hash=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(hash,target.id).run();
  await env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(target.id).run();
  await audit(env,target.id,"password_recovery","user",target.id,{method:"one_time_recovery"});
  return json({ok:true,message:"Password Super Admin berhasil diperbarui. Semua sesi lama telah diakhiri."});
 }

 const u=new URL(r.url),p=u.pathname,m=r.method;
 if(p.startsWith("/api/")&&["POST","PUT","PATCH","DELETE"].includes(m)){const origin=r.headers.get("Origin");if(origin&&new URL(origin).host!==u.host)return json({ok:false,error:"Origin tidak diizinkan."},403)}
 if(p==="/api/health"&&m==="GET"){try{const q=await env.DB.prepare("SELECT 1 AS ok").first(),s=await env.DB.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('users','tickets','sessions','ticket_comments','ticket_attachments','ticket_events','app_settings','audit_logs','ticket_hold_periods','auth_login_attempts')").first();const ready=q?.ok===1&&s?.n===10;return json({ok:ready,service:"BAI IT Support API",worker:true,database:q?.ok===1,schema_ready:s?.n===10,checked_at:new Date().toISOString()},ready?200:503)}catch(e){return json({ok:false,worker:true,database:false,error:"Database unavailable."},503)}}
 if(p==="/api/auth/status"&&m==="GET"){const q=await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role='super_admin' AND is_active=1").first();return json({ok:true,setup_required:!q?.n})}
 if(p==="/api/auth/setup"&&m==="POST"){
  const d=await body(r);
  if(!d||typeof d.fullName!=="string"||!d.fullName.trim()||!validUser(d.username)||typeof d.password!=="string"||d.password.length<12)return json({ok:false,error:"Nama, username valid, dan password minimal 12 karakter wajib diisi."},400);
  const exists=await env.DB.prepare("SELECT id FROM users WHERE role='super_admin' AND is_active=1 LIMIT 1").first();
  if(exists)return json({ok:false,error:"Super Admin sudah terdaftar. Silakan login."},409);
  const salt=randomHex(16),hash=await passHash(d.password,salt),id=crypto.randomUUID(),username=d.username.trim().toLowerCase(),fullName=d.fullName.trim();
  try{await env.DB.prepare("INSERT INTO users(id,full_name,username,password_hash,role) VALUES(?,?,?,?, 'super_admin')").bind(id,fullName,username,salt+":"+hash).run()}
  catch(e){
   console.error("Super Admin setup insert failed:",e);
   const duplicate=await env.DB.prepare("SELECT id FROM users WHERE username=? COLLATE NOCASE").bind(username).first().catch(()=>null);
   if(duplicate)return json({ok:false,error:"Username sudah digunakan. Silakan gunakan username lain."},409);
   return json({ok:false,error:"Akun Super Admin gagal disimpan ke database. Silakan coba kembali."},500);
  }
  let t;
  try{t=await newSession(id,env)}
  catch(e){console.error("Super Admin session creation failed:",e);return json({ok:false,error:"Akun Super Admin sudah berhasil dibuat, tetapi sesi login gagal dibuat. Silakan kembali ke halaman login dan masuk menggunakan akun tersebut."},500)}
  try{await audit(env,id,"create","user",id,{role:"super_admin"})}
  catch(e){console.error("Super Admin audit event failed:",e)}
  return json({ok:true,user:{id,name:fullName,username,role:"superadmin"}},201,{"set-cookie":cookie(t)});
 }
 if(p==="/api/auth/login"&&m==="POST"){const d=await body(r);if(!d||!validUser(d.username)||typeof d.password!=="string")return json({ok:false,error:"Username dan password wajib diisi."},400);const username=d.username.trim().toLowerCase(),ipHash=await digest(r.headers.get("CF-Connecting-IP")||"unknown"),state=await loginAttemptState(env,username,ipHash);if(state.blocked)return json({ok:false,error:"Terlalu banyak percobaan login. Coba kembali dalam 15 menit."},429);const a=await env.DB.prepare("SELECT id,full_name AS name,username,role,password_hash FROM users WHERE username=? COLLATE NOCASE AND is_active=1").bind(username).first();if(!a||!a.password_hash?.includes(":")){await recordFailedLogin(env,username,ipHash,state.row);return json({ok:false,error:"Username atau password salah."},401)}const [salt,want]=a.password_hash.split(":");if(await passHash(d.password,salt)!==want){const blocked=await recordFailedLogin(env,username,ipHash,state.row);return json({ok:false,error:blocked?"Terlalu banyak percobaan login. Coba kembali dalam 15 menit.":"Username atau password salah."},blocked?429:401)}await env.DB.prepare("DELETE FROM auth_login_attempts WHERE username_key=? AND ip_hash=?").bind(username,ipHash).run();const t=await newSession(a.id,env);await audit(env,a.id,"login","session",null);return json({ok:true,user:{id:a.id,name:a.name,username:a.username,role:roleOut(a.role)}},200,{"set-cookie":cookie(t)})}
 if(p==="/api/auth/me"&&m==="GET"){const a=await session(r,env);return a?json({ok:true,user:{...a,role:roleOut(a.role)}}):json({ok:false,error:"Sesi tidak ditemukan atau telah berakhir."},401)}
 if(p==="/api/auth/logout"&&m==="POST"){const t=getCookie(r);if(t)await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await digest(t)).run();return json({ok:true},200,{"set-cookie":cookie("",0)})}
 const current=await session(r,env);

 if(p.startsWith("/api/assets/")){
  if(!current)return json({ok:false,error:"Login diperlukan untuk mengakses Asset Management."},401);
  // Asset Management is available to authenticated IT Support users, including the IT User role.
  const clean=(v,n=240)=>String(v??"").trim().slice(0,n);
  const validDate=v=>!v||/^\d{4}-\d{2}-\d{2}$/.test(v);
  if(p==="/api/assets/meta"&&m==="GET"){
   const [c,l]=await Promise.all([env.DB.prepare("SELECT id,name,code FROM asset_categories ORDER BY name").all(),env.DB.prepare("SELECT id,name,site FROM asset_locations ORDER BY name").all()]);
   return json({ok:true,categories:c.results||[],locations:l.results||[]});
  }
  if(p==="/api/assets/summary"&&m==="GET"){
   const [total,available,assigned,maintenance,damaged,lost,retired,categories,recent]=await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n FROM asset_items").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM asset_items WHERE LOWER(TRIM(status))='available'").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM asset_items WHERE LOWER(TRIM(status))='assigned'").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM asset_items WHERE LOWER(TRIM(status))='maintenance'").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM asset_items WHERE LOWER(TRIM(status))='damaged'").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM asset_items WHERE LOWER(TRIM(status))='lost'").first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM asset_items WHERE LOWER(TRIM(status))='retired'").first(),
    env.DB.prepare("SELECT c.name,COUNT(a.id) AS total FROM asset_categories c LEFT JOIN asset_items a ON a.category_id=c.id GROUP BY c.id ORDER BY total DESC,c.name").all(),
    env.DB.prepare("SELECT h.event_type,h.created_at,a.asset_code,a.asset_name FROM asset_history h JOIN asset_items a ON a.id=h.asset_id ORDER BY h.created_at DESC LIMIT 8").all()
   ]);
   return json({ok:true,total:total.n,available:available.n,assigned:assigned.n,maintenance:maintenance.n,damaged:damaged.n,lost:lost.n,retired:retired.n,categories:categories.results||[],recent:recent.results||[]});
  }
  if(p==="/api/assets/items"&&m==="GET"){
   const q=await env.DB.prepare("SELECT a.*,c.name AS category_name,l.name AS location_name,COALESCE(NULLIF(a.holder_name,''),e.full_name) AS employee_name,e.employee_no,e.department,e.position FROM asset_items a JOIN asset_categories c ON c.id=a.category_id LEFT JOIN asset_locations l ON l.id=a.location_id LEFT JOIN asset_employees e ON e.id=a.employee_id ORDER BY a.created_at DESC").all();
   return json({ok:true,items:q.results||[]});
  }

  if(p==="/api/assets/import"&&m==="POST"){
   const d=await body(r),items=d?.items;
   if(!Array.isArray(items)||!items.length||items.length>500)return json({ok:false,error:"Pilih 1 sampai 500 baris aset yang valid."},400);
   const cats=await env.DB.prepare("SELECT id,code FROM asset_categories").all(),locs=await env.DB.prepare("SELECT id FROM asset_locations").all();
   const catMap=new Map((cats.results||[]).map(x=>[x.id,x])),locSet=new Set((locs.results||[]).map(x=>x.id));
   const statuses=["Available","Assigned","Maintenance","Damaged","Lost","Returned","Retired"],conditions=["New","Good","Fair","Damaged"],serials=new Set();
   for(let i=0;i<items.length;i++){const x=items[i]||{},sn=clean(x.serialNumber,120).toLowerCase();if(!clean(x.assetName,120)||!catMap.has(clean(x.categoryId,80))||!statuses.includes(x.status)||!conditions.includes(x.condition||"Good")||!validDate(x.acquisitionDate)||x.locationId&&!locSet.has(x.locationId))return json({ok:false,error:"Data baris "+(i+1)+" tidak valid. Periksa kategori, nama, lokasi, tanggal, status, dan kondisi."},400);const normalizedSN=sn.normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g,"");if(normalizedSN&&serials.has(normalizedSN))return json({ok:false,error:"Serial Number berulang di file import: "+sn+". Tidak ada data yang diimport."},409);if(normalizedSN)serials.add(normalizedSN)}
   if(serials.size){const existing=await env.DB.prepare("SELECT serial_number FROM asset_items WHERE serial_number IS NOT NULL AND trim(serial_number)!=''").all();const used=new Set((existing.results||[]).map(x=>String(x.serial_number||"").normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g,"")).filter(Boolean));for(const sn of serials)if(used.has(sn))return json({ok:false,error:"Serial Number sudah terdaftar: "+sn+". Tidak ada data yang diimport."},409)}
   const counters=new Map(),statements=[],created=[];
   for(const x of items){const categoryId=clean(x.categoryId,80),cat=catMap.get(categoryId);let seq=counters.get(categoryId);if(!seq){seq=await env.DB.prepare("INSERT INTO asset_code_sequences(category_id,prefix,last_number) VALUES(?,?,1) ON CONFLICT(category_id) DO UPDATE SET last_number=last_number+1 RETURNING prefix,last_number").bind(categoryId,cat.code).first();counters.set(categoryId,seq)}else{seq=await env.DB.prepare("UPDATE asset_code_sequences SET last_number=last_number+1 WHERE category_id=? RETURNING prefix,last_number").bind(categoryId).first();counters.set(categoryId,seq)}
    const assetCode="BAI-IT-"+seq.prefix+"-"+String(seq.last_number).padStart(4,"0"),assetId=crypto.randomUUID(),holderName=clean(x.holderName,120),status=x.status||(holderName?"Assigned":"Available");
    statements.push(env.DB.prepare("INSERT INTO asset_items(id,asset_code,category_id,asset_name,brand,model,serial_number,specification,acquisition_date,acquisition_value,location_id,employee_id,holder_name,status,condition,notes,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(assetId,assetCode,categoryId,clean(x.assetName,120),clean(x.brand,80),clean(x.model,120),clean(x.serialNumber,120)||null,clean(x.specification,2000),x.acquisitionDate||null,null,x.locationId||null,null,holderName,status,x.condition||"Good",clean(x.notes,2000),current.id));
    statements.push(env.DB.prepare("INSERT INTO asset_history(id,asset_id,actor_user_id,event_type,event_data) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),assetId,current.id,"Asset imported",JSON.stringify({assetCode,source:"Excel import"})));created.push(assetCode);
   }
   try{await env.DB.batch(statements)}catch(e){console.error("Asset import failed:",e);return json({ok:false,error:"Import gagal disimpan. Periksa Serial Number atau struktur database. Tidak ada data yang sengaja ditimpa."},409)}
   await audit(env,current.id,"import","asset",null,{count:created.length});
   return json({ok:true,imported:created.length,assetCodes:created,message:created.length+" aset berhasil diimport."},201);
  }
  if(p==="/api/assets/items"&&m==="POST"){
   const d=await body(r),assetName=clean(d?.assetName,120),categoryId=clean(d?.categoryId,80),handover=d?.handover,holderName=clean(d?.holderName,120),status=clean(d?.status,20)||(handover||holderName?"Assigned":"Available"),condition=clean(d?.condition,20)||"Good";
   if(!assetName||!categoryId)return json({ok:false,error:"Kategori dan nama perangkat wajib diisi."},400);
   if(!["Available","Assigned","Maintenance","Damaged","Lost","Returned","Retired"].includes(status)||![ "New","Good","Fair","Damaged"].includes(condition)||!validDate(d.acquisitionDate))return json({ok:false,error:"Status, kondisi, atau tanggal aset tidak valid."},400);
   if(handover&&(!clean(handover.fullName,120)||!clean(handover.employeeNo,50)||!clean(handover.handedOverBy,120)||!["Renewal","Additional","New MS","Project"].includes(handover.referenceType)||!/^\\d{4}-\\d{2}-\\d{2}$/.test(handover.handoverDate||"")))return json({ok:false,error:"Lengkapi nama, NIK, reference, tanggal, dan pihak penyerah untuk BAST."},400);
   const cat=await env.DB.prepare("SELECT id,code FROM asset_categories WHERE id=?").bind(categoryId).first();if(!cat)return json({ok:false,error:"Kategori aset tidak ditemukan."},400);
   let sequence;try{sequence=await env.DB.prepare("INSERT INTO asset_code_sequences(category_id,prefix,last_number) VALUES(?,?,1) ON CONFLICT(category_id) DO UPDATE SET last_number=last_number+1 RETURNING prefix,last_number").bind(categoryId,cat.code).first()}catch(e){console.error("Asset code sequence failed:",e);return json({ok:false,error:"Penomoran aset otomatis belum siap. Periksa migrasi database."},500)}
   const assetCode="BAI-IT-"+sequence.prefix+"-"+String(sequence.last_number).padStart(4,"0"),assetId=crypto.randomUUID();
   let handoverId=null,handoverNo=null,employeeId=null;
   const statements=[env.DB.prepare("INSERT INTO asset_items(id,asset_code,category_id,asset_name,brand,model,serial_number,specification,acquisition_date,acquisition_value,location_id,employee_id,holder_name,status,condition,notes,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(assetId,assetCode,categoryId,assetName,clean(d.brand,80),clean(d.model,120),clean(d.serialNumber,120)||null,clean(d.specification,2000),d.acquisitionDate||null,null,d.locationId||null,employeeId,holderName,status,condition,clean(d.notes,2000),current.id)];
   statements.push(env.DB.prepare("INSERT INTO asset_history(id,asset_id,actor_user_id,event_type,event_data) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),assetId,current.id,"Asset registered",JSON.stringify({assetCode})));
   if(handover){
    const employeeNo=clean(handover.employeeNo,50),fullName=clean(handover.fullName,120),position=clean(handover.position,120),department=clean(handover.department,120);
    const existing=await env.DB.prepare("SELECT id FROM asset_employees WHERE employee_no=? COLLATE NOCASE").bind(employeeNo).first();employeeId=existing?.id||crypto.randomUUID();
    const day=handover.handoverDate.replaceAll("-",""),count=await env.DB.prepare("SELECT COUNT(*) AS n FROM asset_handovers WHERE handover_date=?").bind(handover.handoverDate).first();handoverNo="BAI-BAST-"+day+"-"+String((count.n||0)+1).padStart(3,"0");handoverId=crypto.randomUUID();
    statements.push(existing?env.DB.prepare("UPDATE asset_employees SET full_name=?,position=?,department=?,is_active=1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(fullName,position,department,employeeId):env.DB.prepare("INSERT INTO asset_employees(id,employee_no,full_name,position,department) VALUES(?,?,?,?,?)").bind(employeeId,employeeNo,fullName,position,department));
    statements.push(env.DB.prepare("INSERT INTO asset_handovers(id,handover_no,reference_type,employee_id,handed_over_by,acknowledged_by,handover_date,notes,created_by) VALUES(?,?,?,?,?,?,?,?,?)").bind(handoverId,handoverNo,handover.referenceType,employeeId,clean(handover.handedOverBy,120),clean(handover.acknowledgedBy,120),handover.handoverDate,clean(handover.handoverNotes,2000),current.id));
    statements.push(env.DB.prepare("INSERT INTO asset_handover_items(id,handover_id,asset_id,accessories,condition_at_handover) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),handoverId,assetId,clean(handover.accessories,1000),condition));
    statements.push(env.DB.prepare("UPDATE asset_items SET employee_id=?,status='Assigned',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(employeeId,assetId));
    statements.push(env.DB.prepare("INSERT INTO asset_history(id,asset_id,actor_user_id,event_type,event_data) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),assetId,current.id,"Asset handed over",JSON.stringify({handoverNo,employeeId})));
   }
   try{await env.DB.batch(statements)}catch(e){console.error("Asset registration transaction failed:",e);return json({ok:false,error:"Aset/BAST gagal disimpan. Periksa Serial Number atau data penerima."},409)}
   await audit(env,current.id,handover?"create_asset_and_handover":"create","asset",assetId,{assetCode,handoverNo});
   return json({ok:true,id:assetId,assetCode,handoverId,handoverNo},201);
  }
  const itemMatch=p.match(/^\/api\/assets\/items\/([a-f0-9-]+)$/i);
  if(itemMatch&&m==="PUT"){
   const id=itemMatch[1],d=await body(r),assetName=clean(d?.assetName,120),categoryId=clean(d?.categoryId,80),holderName=clean(d?.holderName,120),status=clean(d?.status,20)||(holderName?"Assigned":"Available"),condition=clean(d?.condition,20),employeeId=null;
   if(!assetName||!categoryId||!["Available","Assigned","Maintenance","Damaged","Lost","Returned","Retired"].includes(status)||!["New","Good","Fair","Damaged"].includes(condition)||!validDate(d.acquisitionDate))return json({ok:false,error:"Data aset tidak valid."},400);
   const existing=await env.DB.prepare("SELECT id,status,employee_id,asset_code,category_id FROM asset_items WHERE id=?").bind(id).first();if(!existing)return json({ok:false,error:"Aset tidak ditemukan."},404);
   const category=await env.DB.prepare("SELECT id,code FROM asset_categories WHERE id=?").bind(categoryId).first();if(!category)return json({ok:false,error:"Kategori aset tidak ditemukan."},400);
   let assetCode=existing.asset_code;
   const expectedPrefix="BAI-IT-"+category.code+"-";
   if(!String(existing.asset_code||"").startsWith(expectedPrefix)){try{const seq=await env.DB.prepare("INSERT INTO asset_code_sequences(category_id,prefix,last_number) VALUES(?,?,1) ON CONFLICT(category_id) DO UPDATE SET last_number=last_number+1 RETURNING prefix,last_number").bind(categoryId,category.code).first();assetCode=expectedPrefix+String(seq.last_number).padStart(4,"0");}catch(e){console.error("Asset category code reconciliation failed:",e);return json({ok:false,error:"Kode aset tidak cocok dengan kategori dan penomoran ulang gagal. Periksa urutan kode aset."},500)}}
   try{await env.DB.prepare("UPDATE asset_items SET asset_code=?,category_id=?,asset_name=?,brand=?,model=?,serial_number=?,specification=?,acquisition_date=?,location_id=?,employee_id=?,holder_name=?,status=?,condition=?,notes=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(assetCode,categoryId,assetName,clean(d.brand,80),clean(d.model,120),clean(d.serialNumber,120)||null,clean(d.specification,2000),d.acquisitionDate||null,d.locationId||null,employeeId,holderName,status,condition,clean(d.notes,2000),id).run()}
   catch(e){return json({ok:false,error:"Perubahan gagal. Periksa Asset ID dan Serial Number agar tidak duplikat."},409)}
   await env.DB.prepare("INSERT INTO asset_history(id,asset_id,actor_user_id,event_type,event_data) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),id,current.id,"Asset updated",JSON.stringify({status,condition,categoryId,previousCategoryId:existing.category_id})).run();await audit(env,current.id,"update","asset",id,{status,condition,categoryId,previousCategoryId:existing.category_id});return json({ok:true});
  }
  if(p==="/api/assets/employees"&&m==="GET"){
   const q=await env.DB.prepare("SELECT e.*,l.name AS location_name FROM asset_employees e LEFT JOIN asset_locations l ON l.id=e.location_id ORDER BY e.full_name COLLATE NOCASE").all();return json({ok:true,employees:q.results||[]});
  }
  if(p==="/api/assets/employees"&&m==="POST"){
   const d=await body(r),employeeNo=clean(d?.employeeNo,50),fullName=clean(d?.fullName,120);
   if(!employeeNo||!fullName)return json({ok:false,error:"NIK dan nama lengkap wajib diisi."},400);
   const id=crypto.randomUUID();try{await env.DB.prepare("INSERT INTO asset_employees(id,employee_no,full_name,position,department,email,location_id) VALUES(?,?,?,?,?,?,?)").bind(id,employeeNo,fullName,clean(d.position,120),clean(d.department,120),clean(d.email,160),d.locationId||null).run()}catch(e){return json({ok:false,error:"Karyawan gagal disimpan. NIK mungkin sudah terdaftar."},409)}
   await audit(env,current.id,"create","asset_employee",id,{employeeNo});return json({ok:true,id},201);
  }
  const handoverDeleteMatch=p.match(/^\/api\/assets\/handovers\/([a-f0-9-]+)$/i);
  if(handoverDeleteMatch&&m==="DELETE"){
   const id=decodeURIComponent(handoverDeleteMatch[1]);
   const target=await env.DB.prepare("SELECT id,handover_no,created_by FROM asset_handovers WHERE id=?").bind(id).first();
   if(!target)return json({ok:false,error:"Dokumen BAST tidak ditemukan."},404);
   if(target.created_by!==current.id&&!admin(current))return json({ok:false,error:"Hanya pembuat dokumen atau administrator yang dapat menghapus BAST ini."},403);
   try{
    await env.DB.batch([
     env.DB.prepare("DELETE FROM asset_handover_items WHERE handover_id=?").bind(id),
     env.DB.prepare("DELETE FROM asset_handovers WHERE id=?").bind(id)
    ]);
   }catch(e){console.error("BAST delete failed:",e);return json({ok:false,error:"BAST gagal dihapus: "+String(e?.message||e).slice(0,180)},409)}
   await audit(env,current.id,"delete","asset_handover",id,{handoverNo:target.handover_no});
   return json({ok:true,deleted:id});
  }
  if(p==="/api/assets/handovers"&&m==="GET"){
   const q=await env.DB.prepare("SELECT h.*,e.full_name AS employee_name,e.employee_no,e.position AS employee_position,e.department AS employee_department FROM asset_handovers h JOIN asset_employees e ON e.id=h.employee_id ORDER BY h.created_at DESC LIMIT 300").all();
   const handovers=[];for(const h of q.results||[]){const z=await env.DB.prepare("SELECT i.accessories,i.condition_at_handover,a.id AS asset_id,a.asset_code,a.asset_name,a.brand,a.model,a.serial_number,a.specification,c.name AS category_name FROM asset_handover_items i JOIN asset_items a ON a.id=i.asset_id JOIN asset_categories c ON c.id=a.category_id WHERE i.handover_id=?").bind(h.id).all();handovers.push({...h,items:z.results||[],assets:(z.results||[]).map(a=>a.asset_code).join(", ")})}
   return json({ok:true,handovers});
  }
  if(p==="/api/assets/handovers"&&m==="POST"){
   const d=await body(r),employeeNo=clean(d?.employeeNo,50),fullName=clean(d?.fullName,120),position=clean(d?.position,120),department=clean(d?.department,120),assetId=clean(d?.assetId,80),referenceType=clean(d?.referenceType,20),handoverDate=clean(d?.handoverDate,10);
   if(!employeeNo||!fullName||!assetId||!["Renewal","Additional","New MS","Project"].includes(referenceType)||!/^\d{4}-\d{2}-\d{2}$/.test(handoverDate)||!clean(d.handedOverBy,120))return json({ok:false,error:"Lengkapi nama, NIK, aset, reference, tanggal, dan pihak penyerah."},400);
   const asset=await env.DB.prepare("SELECT id,status,asset_code FROM asset_items WHERE id=?").bind(assetId).first();
   if(!asset)return json({ok:false,error:"Aset tidak ditemukan."},404);
   const existingEmployee=await env.DB.prepare("SELECT id FROM asset_employees WHERE employee_no=? COLLATE NOCASE").bind(employeeNo).first(),employeeId=existingEmployee?.id||crypto.randomUUID();
   const day=handoverDate.replaceAll("-","");const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM asset_handovers WHERE handover_date=?").bind(handoverDate).first();const handoverNo="BAI-BAST-"+day+"-"+String((count.n||0)+1).padStart(3,"0"),id=crypto.randomUUID(),itemId=crypto.randomUUID();
   try{await env.DB.batch([
    existingEmployee
      ? env.DB.prepare("UPDATE asset_employees SET full_name=?,position=?,department=?,is_active=1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(fullName,position,department,employeeId)
      : env.DB.prepare("INSERT INTO asset_employees(id,employee_no,full_name,position,department) VALUES(?,?,?,?,?)").bind(employeeId,employeeNo,fullName,position,department),
    env.DB.prepare("INSERT INTO asset_handovers(id,handover_no,reference_type,employee_id,handed_over_by,acknowledged_by,handover_date,notes,created_by) VALUES(?,?,?,?,?,?,?,?,?)").bind(id,handoverNo,referenceType,employeeId,clean(d.handedOverBy,120),clean(d.acknowledgedBy,120),handoverDate,clean(d.notes,2000),current.id),
    env.DB.prepare("INSERT INTO asset_handover_items(id,handover_id,asset_id,accessories,condition_at_handover) VALUES(?,?,?,?,?)").bind(itemId,id,assetId,clean(d.accessories,1000),"Good"),
    env.DB.prepare("UPDATE asset_items SET status=CASE WHEN status IN ('Available','Returned') THEN 'Assigned' ELSE status END,employee_id=CASE WHEN status IN ('Available','Returned','Assigned') THEN ? ELSE employee_id END,holder_name=CASE WHEN status IN ('Available','Returned','Assigned') THEN ? ELSE holder_name END,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(employeeId,fullName,assetId),
    env.DB.prepare("INSERT INTO asset_history(id,asset_id,actor_user_id,event_type,event_data) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),assetId,current.id,"Asset handed over",JSON.stringify({handoverNo,employeeId}))
   ])}catch(e){console.error("BAST save transaction failed:",e);return json({ok:false,error:"BAST gagal disimpan: "+String(e?.message||e).slice(0,240)},409)}
   await audit(env,current.id,"create","asset_handover",id,{handoverNo,assetCode:asset.asset_code});
   const savedAsset=await env.DB.prepare("SELECT a.id AS asset_id,a.asset_code,a.asset_name,a.brand,a.model,a.serial_number,a.specification,c.name AS category_name FROM asset_items a JOIN asset_categories c ON c.id=a.category_id WHERE a.id=?").bind(assetId).first();
   return json({ok:true,id,handoverNo,handover:{id,handover_no:handoverNo,employee_name:fullName,employee_no:employeeNo,employee_position:position,employee_department:department,handover_date:handoverDate,handed_over_by:clean(d.handedOverBy,120),acknowledged_by:clean(d.acknowledgedBy,120),notes:clean(d.notes,2000),items:[{...savedAsset,accessories:clean(d.accessories,1000),condition_at_handover:"Good"}]}},201);
  }
  if(p==="/api/assets/returns"&&m==="GET"){
   const q=await env.DB.prepare("SELECT r.*,a.asset_code,a.asset_name,a.model,a.serial_number,e.full_name AS employee_name,e.employee_no,e.position,e.department FROM asset_returns r JOIN asset_items a ON a.id=r.asset_id LEFT JOIN asset_employees e ON e.id=r.employee_id ORDER BY r.created_at DESC LIMIT 300").all();
   return json({ok:true,returns:q.results||[]});
  }
  if(p==="/api/assets/returns"&&m==="POST"){
   const d=await body(r),assetId=clean(d?.assetId,80),condition=clean(d?.condition,20),returnDate=clean(d?.returnDate,10),receivedBy=clean(d?.receivedBy,120);
   if(!assetId||!["New","Good","Fair","Damaged"].includes(condition)||!/^\\d{4}-\\d{2}-\\d{2}$/.test(returnDate)||!receivedBy)return json({ok:false,error:"Lengkapi aset, kondisi, tanggal, dan pihak penerima IT."},400);
   const asset=await env.DB.prepare("SELECT id,employee_id,status,asset_code FROM asset_items WHERE id=?").bind(assetId).first();if(!asset||asset.status!=="Assigned"||!asset.employee_id)return json({ok:false,error:"Aset tidak sedang berstatus Assigned."},409);
   const returnId=crypto.randomUUID(),notes=clean(d.notes,2000),accessories=clean(d.accessoriesReturned,1000),ack=clean(d.acknowledgedBy,120);
   await env.DB.batch([
    env.DB.prepare("INSERT INTO asset_returns(id,asset_id,employee_id,return_date,condition_on_return,accessories_returned,notes,received_by,acknowledged_by,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(returnId,assetId,asset.employee_id,returnDate,condition,accessories,notes,receivedBy,ack,current.id),
    env.DB.prepare("UPDATE asset_items SET status=?,condition=?,employee_id=NULL,holder_name=NULL,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='Assigned'").bind(condition==="Damaged"?"Damaged":"Available",condition,assetId),
    env.DB.prepare("INSERT INTO asset_history(id,asset_id,actor_user_id,event_type,event_data) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),assetId,current.id,"Asset returned",JSON.stringify({condition,notes,accessories,returnId}))
   ]);
   await audit(env,current.id,"return","asset",assetId,{condition,returnId});return json({ok:true,id:returnId},201);
  }
  return json({ok:false,error:"Endpoint Asset Management tidak ditemukan."},404);
 }

 if(p==="/api/accounts"&&m==="GET"){if(!admin(current))return json({ok:false,error:"Akses administrator diperlukan."},403);const q=await env.DB.prepare("SELECT id,full_name,username,role,is_active,created_at FROM users ORDER BY full_name COLLATE NOCASE").all();return json({ok:true,accounts:(q.results||[]).map(publicUser)})}
 if(p==="/api/accounts"&&m==="POST"){if(!admin(current))return json({ok:false,error:"Akses administrator diperlukan."},403);const d=await body(r),role=roleIn(d?.role);if(!d||typeof d.fullName!=="string"||!d.fullName.trim()||!validUser(d.username)||typeof d.password!=="string"||d.password.length<8||!role)return json({ok:false,error:"Data akun tidak valid. Password minimal 8 karakter."},400);if(role==="super_admin"&&!superAdmin(current))return json({ok:false,error:"Hanya Super Admin yang dapat membuat Super Admin."},403);const salt=randomHex(16),hash=await passHash(d.password,salt),id=crypto.randomUUID();try{await env.DB.prepare("INSERT INTO users(id,full_name,username,password_hash,role) VALUES(?,?,?,?,?)").bind(id,d.fullName.trim(),d.username.trim().toLowerCase(),salt+":"+hash,role).run()}catch{return json({ok:false,error:"Username sudah digunakan atau data tidak valid."},409)}await audit(env,current.id,"create","user",id,{role});const row=await env.DB.prepare("SELECT id,full_name,username,role,is_active,created_at FROM users WHERE id=?").bind(id).first();return json({ok:true,account:publicUser(row)},201)}
 const match=p.match(/^\/api\/accounts\/([a-f0-9-]+)$/i);
 if(match&&m==="PUT"){if(!admin(current))return json({ok:false,error:"Akses administrator diperlukan."},403);const id=match[1],d=await body(r),target=await env.DB.prepare("SELECT id,role,is_active FROM users WHERE id=?").bind(id).first();if(!target)return json({ok:false,error:"Akun tidak ditemukan."},404);const role=roleIn(d?.role);if(!d||typeof d.fullName!=="string"||!d.fullName.trim()||!validUser(d.username)||!role)return json({ok:false,error:"Data akun tidak valid."},400);if((target.role==="super_admin"||role==="super_admin"||target.role==="admin"&&role!=="admin")&&!superAdmin(current))return json({ok:false,error:"Perubahan akun ini hanya dapat dilakukan Super Admin."},403);if(id===current.id&&role!==target.role)return json({ok:false,error:"Role akun yang sedang digunakan tidak dapat diubah."},400);if(target.role==="super_admin"&&role!=="super_admin"){const n=await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role='super_admin' AND is_active=1").first();if(n.n<=1)return json({ok:false,error:"Super Admin aktif terakhir tidak dapat diturunkan."},409)}const updates=["UPDATE users SET full_name=?,username=?,role=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?"];const args=[d.fullName.trim(),d.username.trim().toLowerCase(),role,id];if(d.password){if(typeof d.password!=="string"||d.password.length<8)return json({ok:false,error:"Password minimal 8 karakter."},400);const salt=randomHex(16);args.splice(3,0,salt+":"+await passHash(d.password,salt));updates[0]="UPDATE users SET full_name=?,username=?,role=?,password_hash=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?"}try{await env.DB.prepare(updates[0]).bind(...args).run()}catch{return json({ok:false,error:"Username sudah digunakan atau data tidak valid."},409)}if(d.password&&id!==current.id)await env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(id).run();await audit(env,current.id,"update","user",id,{role});const row=await env.DB.prepare("SELECT id,full_name,username,role,is_active,created_at FROM users WHERE id=?").bind(id).first();return json({ok:true,account:publicUser(row)})}
 if(match&&m==="PATCH"){if(!admin(current))return json({ok:false,error:"Akses administrator diperlukan."},403);const id=match[1],d=await body(r),target=await env.DB.prepare("SELECT id,role,is_active FROM users WHERE id=?").bind(id).first();if(!target)return json({ok:false,error:"Akun tidak ditemukan."},404);if(id===current.id)return json({ok:false,error:"Akun yang sedang digunakan tidak dapat dinonaktifkan."},400);if((target.role==="super_admin"||target.role==="admin")&&!superAdmin(current))return json({ok:false,error:"Hanya Super Admin yang dapat mengubah akun ini."},403);if(typeof d?.active!=="boolean")return json({ok:false,error:"Status akun tidak valid."},400);if(!d.active&&target.role==="super_admin"){const n=await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role='super_admin' AND is_active=1").first();if(n.n<=1)return json({ok:false,error:"Super Admin aktif terakhir tidak dapat dinonaktifkan."},409)}await env.DB.prepare("UPDATE users SET is_active=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(d.active?1:0,id).run();if(!d.active)await env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(id).run();await audit(env,current.id,d.active?"activate":"deactivate","user",id);return json({ok:true})}
 if(match&&m==="DELETE"){if(!admin(current))return json({ok:false,error:"Akses administrator diperlukan."},403);const id=match[1],target=await env.DB.prepare("SELECT id,role,is_active FROM users WHERE id=?").bind(id).first();if(!target)return json({ok:false,error:"Akun tidak ditemukan."},404);if(id===current.id)return json({ok:false,error:"Akun yang sedang digunakan tidak dapat dihapus."},400);if((target.role==="super_admin"||target.role==="admin")&&!superAdmin(current))return json({ok:false,error:"Hanya Super Admin yang dapat menghapus akun ini."},403);if(target.role==="super_admin"){const n=await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role='super_admin' AND is_active=1").first();if(target.is_active&&n.n<=1)return json({ok:false,error:"Super Admin aktif terakhir tidak dapat dihapus."},409)}await env.DB.prepare("UPDATE users SET is_active=0,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(id).run();await env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(id).run();await audit(env,current.id,"delete","user",id);return json({ok:true})}
 const commentsRoute=p.match(/^\/api\/tickets\/([^/]+)\/comments$/);
 if(commentsRoute&&["GET","POST"].includes(m)){
  if(!current)return json({ok:false,error:"Login diperlukan."},401);
  const ticketId=decodeURIComponent(commentsRoute[1]),ticket=await env.DB.prepare("SELECT id,owner_id FROM tickets WHERE id=?").bind(ticketId).first();
  if(!ticket)return json({ok:false,error:"Tiket tidak ditemukan."},404);
  if(!admin(current)&&ticket.owner_id!==current.id)return json({ok:false,error:"Akses diskusi tiket ditolak."},403);
  if(m==="GET"){
   const q=await env.DB.prepare("SELECT c.id,c.ticket_id,c.user_id,u.full_name AS author_name,u.role AS author_role,c.body,c.reply_to,c.created_at FROM ticket_comments c LEFT JOIN users u ON u.id=c.user_id WHERE c.ticket_id=? ORDER BY c.created_at,c.id").bind(ticketId).all();
   const messages=[];for(const c of q.results||[]){const a=await env.DB.prepare("SELECT id,file_name,content_type,size_bytes FROM ticket_attachments WHERE comment_id=? ORDER BY created_at").bind(c.id).all();messages.push({id:c.id,ticketId:c.ticket_id,authorId:c.user_id,authorName:c.author_name||"Akun tidak tersedia",authorRole:roleOut(c.author_role),text:c.body,replyTo:c.reply_to,attachments:(a.results||[]).map(x=>({id:x.id,name:x.file_name,type:x.content_type,size:x.size_bytes})),createdAt:c.created_at})}
   return json({ok:true,messages});
  }
  const d=await body(r),text=typeof d?.text==="string"?d.text.trim():"",id=typeof d?.id==="string"&&/^[a-f0-9-]{36}$/i.test(d.id)?d.id:crypto.randomUUID();
  if(!text||text.length>5000)return json({ok:false,error:"Pesan wajib diisi dan maksimal 5.000 karakter."},400);
  if(d.replyTo){const reply=await env.DB.prepare("SELECT id FROM ticket_comments WHERE id=? AND ticket_id=?").bind(d.replyTo,ticketId).first();if(!reply)return json({ok:false,error:"Pesan yang dibalas tidak ditemukan."},400)}
  try{await env.DB.prepare("INSERT INTO ticket_comments(id,ticket_id,user_id,body,reply_to) VALUES(?,?,?,?,?)").bind(id,ticketId,current.id,text,d.replyTo||null).run()}catch{return json({ok:false,error:"Pesan gagal disimpan. Muat ulang diskusi dan coba kembali."},409)}
  await env.DB.prepare("INSERT INTO ticket_events(id,ticket_id,actor_user_id,event_type,event_data) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),ticketId,current.id,"comment_created",JSON.stringify({commentId:id,replyTo:d.replyTo||null})).run();
  return json({ok:true,message:{id,ticketId,authorId:current.id,authorName:current.name,authorRole:roleOut(current.role),text,replyTo:d.replyTo||null,attachments:[],createdAt:new Date().toISOString()}},201);
 }
 if(p==="/api/data"&&m==="GET"){
  if(!current)return json({ok:false,error:"Login diperlukan."},401);
  const query=admin(current)
   ?"SELECT t.*,h.started_at AS hold_started_at,h.ended_at AS hold_ended_at FROM tickets t LEFT JOIN ticket_hold_periods h ON h.ticket_id=t.id ORDER BY t.created_at DESC,h.started_at ASC"
   :"SELECT t.*,h.started_at AS hold_started_at,h.ended_at AS hold_ended_at FROM tickets t LEFT JOIN ticket_hold_periods h ON h.ticket_id=t.id WHERE t.owner_id=? ORDER BY t.created_at DESC,h.started_at ASC";
  const q=admin(current)?await env.DB.prepare(query).all():await env.DB.prepare(query).bind(current.id).all();
  const byId=new Map();
  for(const row of q.results||[]){
   let ticket=byId.get(row.id);
   if(!ticket){
    ticket={id:row.id,title:row.title,requester:row.requester,department:row.department,category:row.category,priority:row.priority,status:row.status,pic:row.pic,ownerId:row.owner_id,assignedAccountId:row.assigned_user_id,assignmentMode:row.assignment_mode,assignedBy:row.assigned_by,assignedAt:row.assigned_at,sla:row.sla_hours,notes:row.description,rejectionReason:row.rejection_reason,holdReason:row.hold_reason,created:row.created_at,resolved:row.resolved_at,rejectedAt:row.rejected_at,holdPeriods:[]};
    byId.set(row.id,ticket);
   }
   if(row.hold_started_at)ticket.holdPeriods.push({start:row.hold_started_at,end:row.hold_ended_at});
  }
  const tickets=[...byId.values()];
  const settings=await env.DB.prepare("SELECT setting_key,setting_value FROM app_settings").all(),values={};
  for(const x of settings.results||[]){try{values[x.setting_key]=JSON.parse(x.setting_value)}catch{values[x.setting_key]=x.setting_value}}
  return json({ok:true,tickets,categories:values.categories||["Support","Network & Security"],pics:values.pics||[],target:Number(values.target)||95,demo:!!values.demo});
 }
 if(p==="/api/data"&&m==="PUT"){
  if(!current)return json({ok:false,error:"Login diperlukan."},401);
  const d=await body(r);if(!d||!Array.isArray(d.tickets)||d.tickets.length>500)return json({ok:false,error:"Data tiket tidak valid atau melebihi batas 500 tiket per sinkronisasi."},400);
  const isAdmin=admin(current),validStatus=["Baru","Diproses","Hold","Selesai","Ditolak"],validPriority=["Critical","High","Medium","Low"];
  for(const t of d.tickets){
   if(!t||typeof t.id!=="string"||!t.id||typeof t.title!=="string"||!t.title.trim()||!validPriority.includes(t.priority)||!validStatus.includes(t.status))return json({ok:false,error:"Terdapat tiket dengan data wajib tidak valid."},400);
   if(!isAdmin&&t.ownerId&&t.ownerId!==current.id)return json({ok:false,error:"User hanya dapat membuat tiket miliknya sendiri."},403);
   const existing=await env.DB.prepare("SELECT owner_id,status FROM tickets WHERE id=?").bind(t.id).first();
   if(existing&&(!isAdmin&&existing.owner_id!==current.id))return json({ok:false,error:"Akses tiket ditolak."},403);
   if(existing&&!isAdmin)continue;
   if(!existing&&!isAdmin&&t.status!=="Baru")return json({ok:false,error:"User hanya dapat membuat tiket baru."},403);
   const owner=isAdmin?(t.ownerId||current.id):current.id,assigned=isAdmin?(t.assignedAccountId||null):null;
   await env.DB.prepare("INSERT INTO tickets(id,title,requester,department,category,priority,status,pic,owner_id,assigned_user_id,sla_hours,description,rejection_reason,hold_reason,created_at,resolved_at,rejected_at,assignment_mode,assigned_by,assigned_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'),?,?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(id) DO UPDATE SET title=excluded.title,requester=excluded.requester,department=excluded.department,category=excluded.category,priority=excluded.priority,status=excluded.status,pic=excluded.pic,owner_id=excluded.owner_id,assigned_user_id=excluded.assigned_user_id,sla_hours=excluded.sla_hours,description=excluded.description,rejection_reason=excluded.rejection_reason,hold_reason=excluded.hold_reason,resolved_at=excluded.resolved_at,rejected_at=excluded.rejected_at,assignment_mode=excluded.assignment_mode,assigned_by=excluded.assigned_by,assigned_at=excluded.assigned_at,updated_at=excluded.updated_at")
    .bind(t.id,t.title.trim(),String(t.requester||""),String(t.department||""),String(t.category||""),t.priority,isAdmin?t.status:"Baru",String(t.pic||""),owner,assigned,Number(t.sla)||24,String(t.notes||""),String(t.rejectionReason||""),String(t.holdReason||""),t.resolved||null,isAdmin?(t.rejectedAt||null):null,isAdmin?(t.assignmentMode||"legacy"):"auto",isAdmin?(t.assignedBy||null):null,isAdmin?(t.assignedAt||null):null).run();
   if(!existing)await env.DB.prepare("INSERT INTO ticket_events(id,ticket_id,actor_user_id,event_type,event_data) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),t.id,current.id,"ticket_created",JSON.stringify({status:isAdmin?t.status:"Baru"})).run();
   else if(isAdmin&&existing.status!==t.status)await env.DB.prepare("INSERT INTO ticket_events(id,ticket_id,actor_user_id,event_type,event_data) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),t.id,current.id,"status_changed",JSON.stringify({from:existing.status,to:t.status})).run();
   await env.DB.prepare("DELETE FROM ticket_hold_periods WHERE ticket_id=?").bind(t.id).run();
   if(isAdmin&&Array.isArray(t.holdPeriods))for(const period of t.holdPeriods.slice(0,100)){if(!period?.start)continue;await env.DB.prepare("INSERT INTO ticket_hold_periods(id,ticket_id,started_at,ended_at) VALUES(?,?,?,?)").bind(crypto.randomUUID(),t.id,period.start,period.end||null).run()}
  }
  if(isAdmin){
   const oldTarget=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='target'").first();
   const targetValue=superAdmin(current)?Math.max(1,Math.min(100,Number(d.target)||95)):(oldTarget?JSON.parse(oldTarget.setting_value):95);
   const entries=[["categories",Array.isArray(d.categories)?d.categories:[]],["pics",Array.isArray(d.pics)?d.pics:[]],["target",targetValue],["demo",!!d.demo]];
   for(const [key,value] of entries)await env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES(?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=excluded.updated_at").bind(key,JSON.stringify(value)).run();
  }
  return json({ok:true,saved:d.tickets.length});
 }

 if(p==="/api/tbm"&&(m==="GET"||m==="POST"||m==="DELETE")){
  if(!current)return json({ok:false,error:"Login diperlukan."},401);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS it_toolbox_meetings (id TEXT PRIMARY KEY, meeting_date TEXT NOT NULL UNIQUE, topic TEXT NOT NULL DEFAULT '', issues TEXT NOT NULL DEFAULT '', work_plan TEXT NOT NULL DEFAULT '', risks TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', actions TEXT NOT NULL DEFAULT '', attendees TEXT NOT NULL DEFAULT '[]', source_ticket_ids TEXT NOT NULL DEFAULT '[]', created_by TEXT NOT NULL, updated_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))").run();
  if(m==="GET"){
   const q=await env.DB.prepare("SELECT * FROM it_toolbox_meetings ORDER BY meeting_date DESC LIMIT 240").all();
   const setting=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='tbm_holidays'").first();
   return json({ok:true,meetings:(q.results||[]).map(x=>({...x,attendees:JSON.parse(x.attendees||"[]"),sourceTicketIds:JSON.parse(x.source_ticket_ids||"[]")})),holidays:setting?JSON.parse(setting.setting_value):[]});
  }
  if(m==="DELETE"){
   const id=new URL(r.url).searchParams.get("id");if(!id)return json({ok:false,error:"ID laporan wajib diisi."},400);
   const row=await env.DB.prepare("SELECT created_by FROM it_toolbox_meetings WHERE id=?").bind(id).first();if(!row)return json({ok:false,error:"Laporan tidak ditemukan."},404);
   if(!admin(current)&&row.created_by!==current.id)return json({ok:false,error:"Tidak memiliki akses menghapus laporan ini."},403);
   await env.DB.prepare("DELETE FROM it_toolbox_meetings WHERE id=?").bind(id).run();await audit(env,current.id,"delete","it_toolbox_meeting",id);return json({ok:true});
  }
  const d=await body(r),date=String(d?.meetingDate||"");const parsed=/^\d{4}-\d{2}-\d{2}$/.test(date)?new Date(date+"T12:00:00Z"):null;
  if(!parsed||Number.isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return json({ok:false,error:"Tanggal meeting tidak valid."},400);
  const day=parsed.getUTCDay();if(day===0||day===6)return json({ok:false,error:"Toolbox Meeting hanya dijadwalkan Senin sampai Jumat."},400);
  const setting=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='tbm_holidays'").first(),holidays=setting?JSON.parse(setting.setting_value):[];
  if(holidays.includes(date))return json({ok:false,error:"Tanggal tersebut ditandai sebagai hari libur."},400);
  const clean=(v,n)=>String(v||"").trim().slice(0,n);
  const topic=clean(d.topic,180);if(!topic)return json({ok:false,error:"Topik meeting wajib diisi."},400);
  const id=clean(d.id,80)||crypto.randomUUID();
  const existing=await env.DB.prepare("SELECT id,created_by FROM it_toolbox_meetings WHERE meeting_date=?").bind(date).first();
  if(existing&&!admin(current)&&existing.created_by!==current.id)return json({ok:false,error:"Laporan tanggal ini sudah dibuat oleh anggota lain."},409);
  const attendees=Array.isArray(d.attendees)?d.attendees.map(x=>clean(x,80)).filter(Boolean).slice(0,50):[];
  const ticketIds=Array.isArray(d.sourceTicketIds)?d.sourceTicketIds.map(x=>clean(x,80)).slice(0,50):[];
  await env.DB.prepare("INSERT INTO it_toolbox_meetings(id,meeting_date,topic,issues,work_plan,risks,summary,actions,attendees,source_ticket_ids,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(meeting_date) DO UPDATE SET topic=excluded.topic,issues=excluded.issues,work_plan=excluded.work_plan,risks=excluded.risks,summary=excluded.summary,actions=excluded.actions,attendees=excluded.attendees,source_ticket_ids=excluded.source_ticket_ids,updated_by=excluded.updated_by,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')")
   .bind(existing?.id||id,date,topic,clean(d.issues,5000),clean(d.workPlan,5000),clean(d.risks,5000),clean(d.summary,5000),clean(d.actions,5000),JSON.stringify(attendees),JSON.stringify(ticketIds),existing?.created_by||current.id,current.id).run();
  await audit(env,current.id,existing?"update":"create","it_toolbox_meeting",existing?.id||id,{meetingDate:date});
  return json({ok:true,message:"Rekap Toolbox Meeting tersimpan.",id:existing?.id||id},existing?200:201);
 }

 if(p==="/api/tbm/actions"&&["GET","POST","PATCH"].includes(m)){
  if(!current)return json({ok:false,error:"Login diperlukan."},401);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS it_toolbox_actions (id TEXT PRIMARY KEY, meeting_date TEXT NOT NULL, title TEXT NOT NULL, owner TEXT NOT NULL DEFAULT '', due_date TEXT, priority TEXT NOT NULL DEFAULT 'Medium', status TEXT NOT NULL DEFAULT 'Open', created_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))").run();
  if(m==="GET"){const q=await env.DB.prepare("SELECT * FROM it_toolbox_actions ORDER BY CASE status WHEN 'Open' THEN 0 WHEN 'In Progress' THEN 1 ELSE 2 END,COALESCE(due_date,meeting_date),created_at DESC LIMIT 500").all();return json({ok:true,actions:q.results||[]})}
  const d=await body(r),clean=(v,n)=>String(v||"").trim().slice(0,n);
  if(m==="POST"){
   const title=clean(d.title,240),meetingDate=clean(d.meetingDate,10),owner=clean(d.owner,100),due=clean(d.dueDate,10),priority=["Low","Medium","High","Critical"].includes(d.priority)?d.priority:"Medium";
   if(!title||!/^\d{4}-\d{2}-\d{2}$/.test(meetingDate))return json({ok:false,error:"Judul tugas dan tanggal meeting wajib valid."},400);
   if(due&&!/^\d{4}-\d{2}-\d{2}$/.test(due))return json({ok:false,error:"Tanggal target tidak valid."},400);
   const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO it_toolbox_actions(id,meeting_date,title,owner,due_date,priority,status,created_by) VALUES(?,?,?,?,?,?,'Open',?)").bind(id,meetingDate,title,owner,due||null,priority,current.id).run();await audit(env,current.id,"create","it_toolbox_action",id,{meetingDate});return json({ok:true,id},201);
  }
  const id=clean(d.id,80),status=clean(d.status,20);if(!id||!["Open","In Progress","Completed"].includes(status))return json({ok:false,error:"Status tindak lanjut tidak valid."},400);
  const result=await env.DB.prepare("UPDATE it_toolbox_actions SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(status,id).run();if(!result.meta?.changes)return json({ok:false,error:"Tindak lanjut tidak ditemukan."},404);await audit(env,current.id,"update","it_toolbox_action",id,{status});return json({ok:true});
 }

 if(p==="/api/tbm/holidays"&&m==="PUT"){
  if(!admin(current))return json({ok:false,error:"Hanya Administrator yang dapat mengelola kalender libur."},403);
  const d=await body(r);if(!Array.isArray(d?.dates)||d.dates.length>100)return json({ok:false,error:"Daftar tanggal libur tidak valid."},400);
  const dates=[...new Set(d.dates.filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x)))].sort();
  await env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES('tbm_holidays',?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=excluded.updated_at").bind(JSON.stringify(dates)).run();
  return json({ok:true,holidays:dates});
 }

 const ticketMatch=p.match(/^\/api\/tickets\/([^/]+)$/);
 if(ticketMatch&&m==="DELETE"){if(!admin(current))return json({ok:false,error:"Hanya administrator yang dapat menghapus tiket."},403);const id=decodeURIComponent(ticketMatch[1]);await audit(env,current.id,"delete","ticket",id);const result=await env.DB.prepare("DELETE FROM tickets WHERE id=?").bind(id).run();return json({ok:true,deleted:result.meta?.changes||0})}
 if(p.startsWith("/api/"))return json({ok:false,error:"Endpoint API belum tersedia."},404);
 return env.ASSETS.fetch(r)
}
export default {async fetch(request,env){try{return await api(request,env)}catch(e){const requestId=crypto.randomUUID();console.error("Unhandled Worker request error:",{requestId,path:new URL(request.url).pathname,method:request.method,error:e?.stack||String(e)});return json({ok:false,error:"Terjadi kesalahan pada layanan.",requestId},500)}}};
