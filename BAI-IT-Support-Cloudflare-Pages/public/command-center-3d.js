(()=>{
 let instance=null;
 function init(){
  const host=document.getElementById("cc-world"),canvas=document.getElementById("cc-3d-canvas");
  if(!host||!canvas)return;
  if(!window.THREE){
   let status=host.querySelector(".cc-3d-loading");
   if(!status){status=document.createElement("div");status.className="cc-3d-loading";status.textContent="Memuat engine 3D...";host.appendChild(status);}
   if(!window.__baiThreeLoading){
    window.__baiThreeLoading=true;
    const loader=document.createElement("script");
    loader.src="https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js";
    loader.onload=()=>{window.__baiThreeLoading=false;status.remove();init();};
    loader.onerror=()=>{window.__baiThreeLoading=false;status.textContent="Engine 3D gagal dimuat. Periksa koneksi internet atau akses CDN, lalu muat ulang halaman.";};
    document.head.appendChild(loader);
   }
   return;
  }
  if(instance&&instance.canvas===canvas){instance.resize();return;}
  const T=window.THREE;
  const showError=(err)=>{let panel=host.querySelector(".cc-3d-loading");if(!panel){panel=document.createElement("div");panel.className="cc-3d-loading";host.appendChild(panel);}panel.textContent="3D tidak dapat dirender: "+(err?.message||String(err));console.error("BAI 3D:",err);};
  try {
  const scene=new T.Scene();scene.background=new T.Color(0x263f5c);scene.fog=new T.Fog(0x263f5c,20,38);
  const camera=new T.PerspectiveCamera(42,1,.1,100);
  let theta=Math.PI/4,phi=1.02,distance=15,drag=false,lastX=0,lastY=0;
  const target=new T.Vector3(0,1.15,0);
  function placeCamera(){phi=Math.max(.35,Math.min(1.42,phi));distance=Math.max(7,Math.min(24,distance));camera.position.set(target.x+distance*Math.sin(phi)*Math.sin(theta),target.y+distance*Math.cos(phi),target.z+distance*Math.sin(phi)*Math.cos(theta));camera.lookAt(target)}
  placeCamera();
  let renderer;
  try{renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});}
  catch(e){host.innerHTML='<div class="cc-3d-fallback">Browser tidak mendukung WebGL. Coba aktifkan akselerasi hardware pada browser.</div>';return;}
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.6));renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.outputEncoding=T.sRGBEncoding;
  const mat=(color,rough=.72,metal=0)=>new T.MeshStandardMaterial({color,roughness:rough,metalness:metal});
  const floorMat=mat(0x9a7958),wallMat=mat(0x233a55),trimMat=mat(0x536b82),wood=mat(0xb98e62),woodDark=mat(0x684b37),black=mat(0x101a27,.35,.25),screen=mat(0x071a2a,.3,.2),blue=mat(0x365b91),teal=mat(0x268a82),amber=mat(0xc17c3c),skin1=mat(0xb97856),skin2=mat(0x8e5b43),skin3=mat(0xd5a477),green=mat(0x3a9b70);
  function box(w,h,d,x,y,z,m,cast=true){const o=new T.Mesh(new T.BoxGeometry(w,h,d),m);o.position.set(x,y,z);o.castShadow=cast;o.receiveShadow=true;scene.add(o);return o}
  function cyl(rt,rb,h,x,y,z,m,n=16){const o=new T.Mesh(new T.CylinderGeometry(rt,rb,h,n),m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;scene.add(o);return o}
  function sphere(r,x,y,z,m){const o=new T.Mesh(new T.SphereGeometry(r,18,14),m);o.position.set(x,y,z);o.castShadow=true;scene.add(o);return o}
  function labelTexture(title,sub,color="#70e8df"){
   const cv=document.createElement("canvas");cv.width=512;cv.height=256;const cx=cv.getContext("2d");cx.fillStyle="#071525";cx.fillRect(0,0,512,256);cx.strokeStyle="#24506a";cx.lineWidth=8;cx.strokeRect(8,8,496,240);cx.fillStyle=color;cx.font="bold 35px Segoe UI";cx.fillText(title,28,83);cx.fillStyle="#a8c4da";cx.font="22px Segoe UI";cx.fillText(sub,28,133);cx.fillStyle="#48d9ae";for(let k=0;k<4;k++)cx.fillRect(28,174+k*13,100+Math.random()*280,6);const tex=new T.CanvasTexture(cv);tex.encoding=T.sRGBEncoding;return new T.MeshBasicMaterial({map:tex});
  }
  scene.add(new T.HemisphereLight(0xbad8ff,0x453323,1.25));
  const key=new T.DirectionalLight(0xffe1b2,2.1);key.position.set(-5,10,7);key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.camera.left=-12;key.shadow.camera.right=12;key.shadow.camera.top=12;key.shadow.camera.bottom=-12;scene.add(key);
  const fill=new T.PointLight(0x48cfe0,30,15);fill.position.set(4,5,-1);scene.add(fill);
  // Room shell and tiled floor
  box(16,.35,13,0,-.2,0,floorMat,false);box(16,5,.28,0,2.3,-6.35,wallMat,false);box(.28,5,13,-8,2.3,0,wallMat,false);
  box(16,.15,.18,0,4.85,-6.18,trimMat,false);box(.18,.15,13,-7.82,4.85,0,trimMat,false);
  const grid=new T.GridHelper(16,24,0x65819b,0x526b80);grid.position.y=-.015;scene.add(grid);
  // Windows and back-wall BAI sign
  box(4.1,2.6,.08,-4.6,2.75,-6.15,trimMat,false);box(3.85,2.35,.06,-4.6,2.75,-6.08,mat(0x315878,.3,.2),false);
  box(.07,2.3,.04,-4.6,2.75,-6.0,trimMat,false);box(3.8,.07,.04,-4.6,2.75,-6.0,trimMat,false);
  const sign=box(2.6,1.05,.1,.5,3.4,-6.12,mat(0x12263b),false);sign.material=labelTexture("BAI IT SUPPORT","PT BORNEO ALUMINA INDONESIA","#ffb64d");
  const wallMonitor=box(2.5,1.55,.12,5.1,2.8,-6.1,black,false);const wm=box(2.27,1.32,.04,5.1,2.8,-6.0,screen,false);wm.material=labelTexture("NETWORK OPS","SYSTEM MONITORING");
  // desks, computers and staff
  const staff=[];
  function makeDesk(x,z,team,personMat,bodyMat){
   box(3.1,.18,1.55,x,.95,z,wood);for(const dx of [-1.35,1.35])for(const dz of [-.62,.62])box(.13,.92,.13,x+dx,.45,z+dz,woodDark);
   box(1.45,.11,.12,x,.42,z+.62,woodDark);
   box(1.12,.85,.13,x,.95+1.0,z-.48,black);const mon=box(1.0,.68,.035,x,1.95,z-.395,screen,false);mon.material=labelTexture(team,"LIVE SERVICE DESK");
   box(.16,.38,.16,x,1.45,z-.46,black);box(1.35,.06,.7,x,.13,z+.35,woodDark);
   // seated 3D operator
   const px=x+.25,pz=z+.45;
   const head=sphere(.24,px,1.9,pz-.1,personMat);
   cyl(.25,.35,.66,px,1.35,pz,bodyMat);
   const arm1=cyl(.09,.1,.58,px-.32,1.48,pz-.25,bodyMat);arm1.rotation.z=-.6;
   const arm2=cyl(.09,.1,.58,px+.32,1.48,pz-.25,bodyMat);arm2.rotation.z=.6;
   cyl(.095,.12,.7,px-.16,.72,pz+.06,mat(0x263b56)).rotation.z=.08;
   cyl(.095,.12,.7,px+.16,.72,pz+.06,mat(0x263b56)).rotation.z=-.08;
   // chair
   cyl(.42,.42,.12,px,.68,pz+.72,black,20);box(.12,.8,.12,px,.32,pz+.98,black);box(.82,.1,.13,px,.58,pz+1.0,black);
   staff.push({head,arm1,arm2,phase:staff.length*1.7});
  }
  makeDesk(-4,-1.5,"IT SERVICE",skin1,blue);makeDesk(0,-.9,"NETWORK OPS",skin2,teal);makeDesk(4,-1.5,"ASSET SUPPORT",skin3,amber);
  // meeting table and chairs
  cyl(1.35,1.35,.2,0,.9,3.0,wood,32);cyl(.16,.22,.85,0,.42,3.0,woodDark);
  for(let k=0;k<5;k++){const ang=k*Math.PI*2/5;const x=Math.cos(ang)*2,z=3+Math.sin(ang)*2;cyl(.42,.42,.12,x,.48,z,blue,16);box(.12,.75,.12,x,.12,z,black)}
  box(.65,.12,.42,0,1.08,3,black);box(.58,.03,.35,0,1.16,3,screen,false).material=labelTexture("BAI","MEETING ROOM");
  // Plants with real geometry
  for(const x of [-6.8,6.8]){cyl(.38,.48,.65,x,.32,3.6,woodDark);for(let k=0;k<7;k++){const leaf=sphere(.16,x+Math.sin(k)*.28,1.0+(k%3)*.18,3.6+Math.cos(k)*.25,green);leaf.scale.set(.65,1.8,.55);leaf.rotation.z=(k-3)*.18}}
  // Ceiling light bars
  for(const x of [-4,0,4]){box(2.2,.08,.25,x,4.65,-1,mat(0xffe4a8,.25),false);const lamp=new T.PointLight(0xffdda0,9,6);lamp.position.set(x,4.2,-1);scene.add(lamp)}
  // Ambient decorative floor marks
  const ring=new T.Mesh(new T.TorusGeometry(1.7,.025,8,64),mat(0x36b9c5,.35,.5));ring.rotation.x=Math.PI/2;ring.position.set(0,.02,0);scene.add(ring);
  const particles=new T.Points(new T.BufferGeometry(),new T.PointsMaterial({color:0x6aa9c9,size:.035,transparent:true,opacity:.55}));
  const pts=[];for(let i=0;i<100;i++)pts.push((Math.random()-.5)*15,Math.random()*4.5-0.2,(Math.random()-.5)*11);particles.geometry.setAttribute("position",new T.Float32BufferAttribute(pts,3));scene.add(particles);
  const resize=()=>{const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false)};
  const down=e=>{drag=true;lastX=e.clientX;lastY=e.clientY;canvas.setPointerCapture?.(e.pointerId)};
  const move=e=>{if(!drag)return;theta-=(e.clientX-lastX)*.008;phi+=(e.clientY-lastY)*.006;lastX=e.clientX;lastY=e.clientY;placeCamera()};
  const up=()=>drag=false;
  canvas.addEventListener("pointerdown",down);canvas.addEventListener("pointermove",move);canvas.addEventListener("pointerup",up);canvas.addEventListener("pointercancel",up);
  canvas.addEventListener("wheel",e=>{e.preventDefault();distance+=e.deltaY*.012;placeCamera()},{passive:false});
  document.getElementById("cc-3d-reset")?.addEventListener("click",()=>{theta=Math.PI/4;phi=1.02;distance=15;placeCamera()});
  const ro=window.ResizeObserver?new ResizeObserver(resize):null;if(ro)ro.observe(host);else window.addEventListener("resize",resize);
  resize();
  let raf=0;const clock=new T.Clock();
  function animate(){raf=requestAnimationFrame(animate);const t=clock.getElapsedTime();staff.forEach(s=>{s.arm1.rotation.z=-.6+Math.sin(t*1.4+s.phase)*.08;s.arm2.rotation.z=.6-Math.sin(t*1.4+s.phase)*.08;s.head.rotation.y=Math.sin(t*.55+s.phase)*.08});particles.rotation.y=t*.012;renderer.render(scene,camera)}
  animate();
  renderer.render(scene,camera);
  instance={canvas,resize,dispose(){cancelAnimationFrame(raf);ro?.disconnect();renderer.dispose();canvas.removeEventListener("pointerdown",down);canvas.removeEventListener("pointermove",move);canvas.removeEventListener("pointerup",up)}};
  } catch(err) { showError(err); }
 }
 window.initializeCommandCenter3D=init;
 // Observe panel visibility so the renderer starts only after the hidden dashboard panel is displayed.
 const startWhenVisible=()=>{
  const host=document.getElementById("cc-world"),panel=document.getElementById("command3d-panel");
  if(!host||!panel||panel.classList.contains("hidden"))return;
  requestAnimationFrame(()=>setTimeout(()=>init(),80));
 };
 const panel=document.getElementById("command3d-panel");
 if(panel&&window.MutationObserver){new MutationObserver(startWhenVisible).observe(panel,{attributes:true,attributeFilter:["class","style"]});}
 document.addEventListener("DOMContentLoaded",startWhenVisible);
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"){if(instance)instance.resize();else startWhenVisible();}});
})();