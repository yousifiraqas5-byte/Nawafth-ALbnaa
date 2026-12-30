/* plan3d.js — خريطة المستشفى ثلاثي الأبعاد من مخططات المعماري (الأرضي من DWG، الأول من PDF).
 * التخزين: وثيقة لكل طابق hospital_models/{ground|first} { v, s } حيث s نص JSON (k: مفتاح الطابق، والأرضي بدونه):
 *   r: [[ [[الرقم, الاسم], ...], المساحة م², 1 إذا طابقت المكتوبة, المحيط سم, فراغات... ]]، w: الحيطان، f: صناديق FHC، v: وحدات VRF
 * الإنارة: hospital_models/{الطابق}_lights { v, s } وs نص JSON { l: [[النوع, x, y, الزاوية, 0|1 عادية|2 طوارئ, الدائرة, رقمها]] } بالسنتيمتر، وLK أنواعها.
 *   العاطل: hospital_models/{الطابق}_lights_state { m: { "النوع_x_y": { d: التاريخ, by } أو 0 إذا رجعت تشتغل } } ويكتبها المدير بس.
 * بيانات المخطط بالقاعدة بس، وما تنحفظ بملفات الموقع لأن مستودع GitHub مكشوف.
 * three.js ينزل أول مرة ينفتح القسم، مو ويا الموقع. */
(function (root) {
    "use strict";
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js", ready = null, floor = "ground", cache = {};
    var FLOORS = { ground: "الطابق الأرضي", first: "الطابق الأول" };
    var HTML = '<div class="p3-top"><select id="p3fl" aria-label="الطابق"></select><select id="p3dep" aria-label="القسم"></select><input id="p3q" type="search" dir="ltr" placeholder="رقم الغرفة" aria-label="ابحث برقم الغرفة" autocomplete="off"></div>' +
        '<canvas id="p3c" role="img" aria-label="خريطة المستشفى"></canvas>' +
        '<div class="p3-bot"><div class="p3-card" aria-live="polite"><b id="p3n"></b><span id="p3s">اضغط على أي غرفة حتى يطلع رقمها واسمها ومساحتها</span><div class="p3-lt" id="p3lt" hidden><button type="button" id="p3lx"></button><button type="button" id="p3lo"></button></div></div>' +
        '<div class="p3-row"><button type="button" id="p3bt">Top View</button><button type="button" id="p3bw" aria-pressed="true">الحيطان</button><button type="button" id="p3bf" aria-pressed="false">الحريق</button><button type="button" id="p3bv" aria-pressed="false">VRF</button><button type="button" id="p3bc" aria-pressed="false">السقف</button><button type="button" id="p3bl" aria-pressed="false">الإنارة</button></div></div>';

    function note(t, again) {
        var b = document.getElementById("plan3dContent"); if (!b) return;
        b.innerHTML = '<div class="p3-msg"><p></p></div>'; b.querySelector("p").textContent = t;
        if (again) { var k = document.createElement("button"); k.type = "button"; k.textContent = "إعادة المحاولة"; k.onclick = start; b.firstChild.appendChild(k); }
    }
    function three() {
        if (root.THREE) return Promise.resolve();
        return new Promise(function (ok, no) { var s = document.createElement("script"); s.src = "vendor/three.r128.min.js"; s.onload = ok; s.onerror = function () { s.remove(); no(new Error("three")); }; document.body.appendChild(s); });
    }
    async function data(k) {
        if (cache[k]) return cache[k];
        var fs = await import(FS_URL), db = root.firebaseDb || root.getFirestoreDB();
        var d = await fs.getDoc(fs.doc(db, "hospital_models", k));
        if (!d.exists()) throw new Error("empty");
        return (cache[k] = JSON.parse(d.data().s));
    }
    // أنواع الإنارة حسب مفتاح رموز المخطط: [الاسم، الطول، العرض بالمتر، c دائرية، w على الحائط]
    var LK = [["سبوت مربع 60×60 LED، 33 واط", .6, .6], ["سبوت مربع 60×60 لوفر LED، 37 واط", .6, .6], ["إنارة غرف نظيفة 60×60 IP65، 69 واط", .6, .6], ["إنارة صالة عمليات IP65، 120 واط", 1.2, .3], ["إنارة سطحية LED، 34 واط", 1, .15], ["إنارة سطحية ضد الماء IP65، 27 واط", 1.2, .15], ["إنارة سطحية ضد الماء IP65، 50 واط", 1.2, .15], ["سبوت دائري LED، 19 واط", .24, .24, "c"], ["سبوت دائري ضد الماء IP44، 14 واط", .22, .22, "c"], ["سبوت دائري ببطارية، 19 واط", .24, .24, "c"], ["إنارة سطحية دائرية ضد الماء IP65، 18 واط", .3, .3, "c"], ["إنارة حائط ضد الماء، 9 واط", .25, .15, "w"], ["إنارة حائط IP54", .5, .12, "w"], ["وحدة رأس السرير BHU", 1.7, .2, "w"], ["إنارة ليلية لغرفة المريض", .2, .2, "w"], ["إنارة حائط خارجية IP66، شعاع واحد", .3, .3, "w"], ["إنارة حائط خارجية IP66، شعاعين، 15 واط", .3, .3, "w"], ["إنارة طوارئ (بطارية مركزية)", .3, .3], ["علامة مخرج EXIT، 4 واط", .4, .18]];
    var lights = {};
    async function lightData(k) {
        if (lights[k]) return lights[k];
        var fs = await import(FS_URL), db = root.firebaseDb || root.getFirestoreDB(), x = await Promise.all([fs.getDoc(fs.doc(db, "hospital_models", k + "_lights")), fs.getDoc(fs.doc(db, "hospital_models", k + "_lights_state"))]);
        if (!x[0].exists()) throw new Error("empty");
        return (lights[k] = { l: JSON.parse(x[0].data().s).l, m: (x[1].exists() && x[1].data().m) || {} });
    }
    async function saveLight(k, id, v) {
        var fs = await import(FS_URL), m = {}; m[id] = v;
        await fs.setDoc(fs.doc(root.firebaseDb || root.getFirestoreDB(), "hospital_models", k + "_lights_state"), { m: m, at: Date.now() }, { merge: true });
        lights[k].m[id] = v;
    }
    function isAdmin() { return typeof root.permIsAdmin === "function" && root.permIsAdmin(); }
    // يرجع النص إذا كان ملف خريطة صحيح وحجمه يناسب وثيقة وحدة (أقل من 1 ميگا)، وإلا يرمي سبب الرفض
    function checkFile(t, k) {
        var d; try { d = JSON.parse(t); } catch (e) { throw new Error("هذا مو ملف الخريطة."); }
        if (!d || !Array.isArray(d.r) || !d.r.length || !Array.isArray(d.w) || !Array.isArray(d.f) || !Array.isArray(d.v)) throw new Error("هذا مو ملف الخريطة.");
        if (k && (d.k || "ground") !== k) throw new Error("هذا ملف " + (FLOORS[d.k || "ground"] || "طابق ثاني") + "، والمطلوب ملف " + FLOORS[k] + ".");
        if (unescape(encodeURIComponent(t)).length > 1000000) throw new Error("الملف أكبر من المسموح.");
        return t;
    }
    // للمدير فقط، أول مرة: رفع بيانات المخطط من جهازه للقاعدة مباشرة
    function importBox() {
        var k = floor;
        note("خريطة " + FLOORS[k] + " ما مرفوعة بعد. اختار ملفها حتى تنحفظ بقاعدة البيانات."); backBtn();
        var m = document.querySelector("#plan3dContent .p3-msg"), l = document.createElement("label"), i = document.createElement("input"), er = document.createElement("p");
        l.className = "p3-file"; l.textContent = "اختيار ملف الخريطة"; i.type = "file"; er.setAttribute("role", "alert"); l.appendChild(i); m.appendChild(l); m.appendChild(er);
        i.onchange = async function () {
            if (!i.files[0]) return;
            er.textContent = "يتم الرفع…"; i.disabled = true;
            try {
                var t = checkFile(await i.files[0].text(), k), fs = await import(FS_URL);
                await fs.setDoc(fs.doc(root.firebaseDb || root.getFirestoreDB(), "hospital_models", k), { v: 1, s: t, at: Date.now() });
                start();
            } catch (e) { console.error("plan3d import", e); i.disabled = false; i.value = ""; er.textContent = e && e.code === "permission-denied" ? "القاعدة رفضت الحفظ. القواعد الجديدة لازم تنشر أول." : e && e.code ? "تعذر الرفع. تأكد من الإنترنت." : e.message; }
        };
    }
    // الطابق ما مرفوع: زر يرجع للأرضي حتى ما ينحصر المستخدم بصفحة فارغة
    function backBtn() {
        var m = document.querySelector("#plan3dContent .p3-msg"); if (!m || floor === "ground") return;
        var k = document.createElement("button"); k.type = "button"; k.textContent = "رجوع للطابق الأرضي"; k.onclick = function () { setFloor("ground"); }; m.appendChild(k);
    }
    function setFloor(k) { floor = k; ready = null; return start(); }
    function start() {
        if (ready) return ready;
        var k = floor;
        note("يتم تجهيز " + FLOORS[k] + "…");
        ready = Promise.all([data(k), three()]).then(function (x) {
            if (k !== floor) return;
            document.getElementById("plan3dContent").innerHTML = HTML; build(x[0], k);
        }).catch(function (e) {
            if (k !== floor) return;
            ready = null; console.error("plan3d", e);
            if (e && e.code === "permission-denied") note("حسابك ما عنده صلاحية على خريطة المستشفى. راجع المدير.");
            else if (e && e.message === "webgl") note("جهازك ما يدعم عرض الخرائط ثلاثية الأبعاد. جرب متصفح ثاني.");
            else if (e && e.message === "empty") { if (isAdmin()) importBox(); else { note("خريطة " + FLOORS[k] + " ما انرفعت بعد."); backBtn(); } }
            else note("تعذر تحميل الخريطة. تأكد من الإنترنت.", true);
        });
        return ready;
    }
    root.plan3dCheckFile = checkFile;
    // الخريطة داخل «ابنية المستشفى». من ليست له صلاحية الأبنية يفتحه من الرئيسية ويرجع إليها.
    function inBuildings() { return !root.permCan || root.permCan("buildings", "view"); }
    root.plan3dBack = function () {
        if (!inBuildings()) return root.goHome();
        var f = document.getElementById("hbFloors");
        if (f && f.children.length) showPage("hospitalBuildingsPage"); else root.openHospitalBuildings();
    };
    root.openPlan3d = function () {
        var b = document.getElementById("plan3dBack"); if (b) b.textContent = inBuildings() ? "→ ابنية المستشفى" : "→ الرئيسية";
        showPage("plan3dPage"); return start();
    };

    function build(D, FK) {
    const $=i=>document.getElementById('p3'+i),cv=$('c'),W=()=>cv.clientWidth||1,HH=()=>cv.clientHeight||1;
    const DEP={'01':['الردهات الجراحية','#e9b48f'],'02':['ردهات الأطفال','#f3d27a'],'03':['ردهات النسائية والتوليد','#eeb0c4'],'04':['العناية المركزة ICU','#e58f7b'],'05':['عناية القلب CCU','#d98b98'],'06':['عناية الأطفال المركزة PICU','#a9cfe0'],'10':['صالات العمليات','#8fc7bd'],'11':['جراحة اليوم الواحد','#79b3a9'],'12':['الولادة وحديثي الولادة','#d6a8d8'],'13':['عناية حديثي الولادة NICU','#a9a1d9'],'19':['التعقيم المركزي','#b9c98a'],'07':['الطوارئ','#e58f7b'],'07A':['مراقبة الطوارئ','#f0b3a0'],'08':['العيادات الخارجية','#8fbfd9'],'14':['الأشعة','#a9a1d9'],'14A':['القسطرة','#8d83cc'],'17':['التأهيل الطبي','#9ccfae'],'18':['الصيدلية','#7fc3a4'],'20':['المطبخ المركزي وطعام الموظفين','#f2c879'],'21':['المكوى','#a7d3d8'],'22A':['إدارة المستشفى','#d9b8a3'],'22':['الإدارة','#d9b8a3'],'23':['السجلات الطبية','#cdbb8c'],'24':['المشرحة','#b5b9c4'],'25':['التنظيف','#bcd6b0'],'26':['الورش','#c7a98a'],'27':['المخازن المركزية','#d8c39a'],'28':['المدخل الرئيسي','#e6d59a'],'31':['معالجة النفايات الطبية','#b7a9a0'],'32':['الطاقة والكهروميكانيك','#c2a3b8'],'33':['سكن الموظفين رجال','#c9d1a8'],'34':['سكن الموظفات نساء','#e3b9cb'],'C':['الممرات','#f3f1ea'],'S':['الأدراج','#9fb0af'],'L':['المصاعد','#6f8a88'],'X':['بلا رقم بالمخطط','#dfe4e3']};
    const dk=l=>{if(!l.length)return'X';const n=l[0][0];if(/^07\.A/.test(n))return'07A';if(/^14\.?A/.test(n))return'14A';if(/^22\.?A/.test(n))return'22A';const m=n.match(/^(C|S|L|\d+)/);return m&&DEP[m[1]]?m[1]:'X';};
    let r;try{r=new THREE.WebGLRenderer({canvas:cv,antialias:true,powerPreference:'high-performance'});}catch(e){throw new Error('webgl');}
    r.setPixelRatio(Math.min(devicePixelRatio||1,2));r.setClearColor(0xe8edec);
    const sc=new THREE.Scene();sc.fog=new THREE.Fog(0xe8edec,420,900);
    const cam=new THREE.PerspectiveCamera(42,1,1,1500);
    sc.add(new THREE.HemisphereLight(0xffffff,0xb4c0bd,.68));const sun=new THREE.DirectionalLight(0xfff4e2,.42);sun.position.set(-80,160,90);sc.add(sun);
    const G=new THREE.Mesh(new THREE.PlaneGeometry(900,900),new THREE.MeshLambertMaterial({color:0xdbe3e0}));G.rotation.x=-Math.PI/2;G.position.y=-.12;sc.add(G);
    const shp=(a,C)=>{const s=new C();for(let i=0;i<a.length;i+=2)i?s.lineTo(a[i]/100,a[i+1]/100):s.moveTo(a[0]/100,a[1]/100);s.closePath&&s.closePath();return s;};
    const rooms=[],rg=new THREE.Group();sc.add(rg);
    D.r.forEach(o=>{const k=dk(o[0]),sh=shp(o[3],THREE.Shape);o.slice(4).forEach(h=>sh.holes.push(shp(h,THREE.Path)));const g=new THREE.ShapeGeometry(sh);g.rotateX(-Math.PI/2);
    const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({color:DEP[k][1],side:THREE.DoubleSide}));m.userData={l:o[0],a:o[1],ok:o[2],k};g.computeBoundingBox();rg.add(m);rooms.push(m);});
    const H=3,wg=new THREE.Group();sc.add(wg);const wm=[new THREE.MeshLambertMaterial({color:0x4a5f5d}),new THREE.MeshLambertMaterial({color:0xf7f7f2})];
    D.w.forEach(w=>{const s=shp(w[0],THREE.Shape);w.slice(1).forEach(h=>s.holes.push(shp(h,THREE.Path)));const g=new THREE.ExtrudeGeometry(s,{depth:H,bevelEnabled:false});g.rotateX(-Math.PI/2);wg.add(new THREE.Mesh(g,wm));});
    const picks=[],fg=new THREE.Group(),vg=new THREE.Group();fg.visible=vg.visible=false;sc.add(fg);sc.add(vg);
    D.f.forEach(p=>{const m=new THREE.Mesh(new THREE.BoxGeometry(.9,1.1,.9),new THREE.MeshLambertMaterial({color:0xd3271f}));m.position.set(p[0]/100,H+.5,-p[1]/100);m.userData={t:'صندوق خرطوم حريق FHC',d:'مكانه من رمز FHC بالمخطط'};fg.add(m);picks.push(m);
    const l=new THREE.Mesh(new THREE.CylinderGeometry(.07,.07,H,8),m.material);l.position.set(p[0]/100,H/2,-p[1]/100);fg.add(l);});
    D.v.forEach(p=>{const m=new THREE.Mesh(new THREE.BoxGeometry(1.1,.35,1.1),new THREE.MeshLambertMaterial({color:0x1f6fd1}));m.position.set(p[0]/100,H+.3,-p[1]/100);m.userData={t:'وحدة داخلية هيتاشي',d:p[2]};vg.add(m);picks.push(m);});
    // السقف: لوح رصاصي شفاف قليلاً فوق كل غرفة، والإنارة عليه: المشتغلة بيضاء والعاطلة سوداء
    const cg=new THREE.Group(),lg=new THREE.Group();cg.visible=lg.visible=false;sc.add(cg);sc.add(lg);
    const mkCeil=()=>{if(cg.children.length)return;const m=new THREE.MeshLambertMaterial({color:0x7d8f8c,side:THREE.DoubleSide,transparent:true,opacity:.8}),e=new THREE.LineBasicMaterial({color:0x4a5f5d});rooms.forEach(q=>{const c=new THREE.Mesh(q.geometry,m);c.position.y=H+.03;cg.add(c);});
    const p=[];D.r.forEach(o=>o.slice(3).forEach(a=>{for(let i=0;i<a.length;i+=2){const j=(i+2)%a.length;p.push(a[i]/100,H+.05,-a[i+1]/100,a[j]/100,H+.05,-a[j+1]/100);}}));const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));cg.add(new THREE.LineSegments(g,e));};
    let LD=null,LM=[],LP=[],ls=-1;const lid=q=>q[0]+'_'+q[1]+'_'+q[2],off=q=>LD.m[lid(q)]||0,WHITE=new THREE.Color(0xffffff),BLACK=new THREE.Color(0x000000);
    const ring=new THREE.Mesh(new THREE.TorusGeometry(.9,.13,8,28),new THREE.MeshBasicMaterial({color:0xe07a1f}));ring.rotation.x=Math.PI/2;ring.visible=false;lg.add(ring);
    const put=i=>{const q=LD.l[i],k=LK[q[0]],P=LP[i],o=new THREE.Object3D(),z=off(q)?1.7:1.3;o.position.set(q[1]/100,P.y,-q[2]/100);o.rotation.y=q[3]*Math.PI/180;o.scale.set(k[1]*z,1,k[2]*z);o.updateMatrix();P.m.setMatrixAt(P.i,o.matrix);P.m.setColorAt(P.i,off(q)?BLACK:WHITE);P.m.instanceMatrix.needsUpdate=true;P.m.instanceColor.needsUpdate=true;};
    const mkLights=()=>{const n=[0,0],c=q=>LK[q[0]][3]==='c'?1:0;LD.l.forEach(q=>n[c(q)]++);LM=[new THREE.BoxGeometry(1,.14,1),new THREE.CylinderGeometry(.6,.6,.14,18)].map((g,i)=>{const m=new THREE.InstancedMesh(g,new THREE.MeshBasicMaterial({color:0xffffff}),Math.max(1,n[i]));m.frustumCulled=false;lg.add(m);return m;});
    const u=[0,0];LD.l.forEach((q,i)=>{const t=c(q);LP[i]={m:LM[t],i:u[t]++,y:H+.12};put(i);});};
    const inside=(p,x,y)=>{let c=false;for(let i=0,j=p.length-2;i<p.length;j=i,i+=2)if((p[i+1]>y)!==(p[j+1]>y)&&x<(p[j]-p[i])*(y-p[i+1])/(p[j+1]-p[i+1])+p[i])c=!c;return c;};
    const roomOf=q=>D.r.filter(o=>inside(o[3],q[1],q[2])&&!o.slice(4).some(h=>inside(h,q[1],q[2]))).sort((a,b)=>a[1]-b[1])[0];
    const bad=()=>LD.l.map((q,i)=>i).filter(i=>off(LD.l[i]));
    const lightSum=()=>{const n=bad().length;$('n').textContent='إنارة '+FLOORS[FK];$('s').textContent=LD.l.length.toLocaleString('en')+' إنارة'+(n?'، '+n+' عاطلة':'، ماكو عاطل مؤشر')+'. اضغط على أي إنارة';$('lt').hidden=!n;$('lx').hidden=true;$('lo').hidden=!n;$('lo').textContent='عرض العاطلة ('+n+')';};
    const lsel=i=>{ls=i;ring.visible=i>=0;if(i<0){dirty=true;return;}const q=LD.l[i],o=roomOf(q),x=off(q),n=bad().length;ring.position.set(q[1]/100,H+.2,-q[2]/100);
    $('n').textContent=LK[q[0]][0];$('s').textContent='';const R=o&&o[0].length?o[0][0]:null;[x?'عاطلة من '+x.d.split('-').reverse().join('/')+(x.by?'، أشّرها '+x.by:''):'تشتغل',R?R.filter(Boolean).join(' '):'',q[4]?'الدائرة '+(q[4]===2?'EL':'E')+q[5]+'.'+q[6]:''].filter(Boolean).forEach((t,j)=>{if(j)$('s').append(' · ');const d=document.createElement('bdi');d.textContent=t;$('s').append(d);});
    const ad=isAdmin();$('lx').hidden=!ad;$('lx').textContent=x?'رجعت تشتغل':'أشّرها عاطلة';$('lo').hidden=!n;$('lo').textContent='عرض العاطلة ('+n+')';$('lt').hidden=!ad&&!n;dirty=true;};
    $('lx').onclick=async()=>{const i=ls;if(i<0)return;const q=LD.l[i],b=$('lx'),was=off(q),d=new Date(),z=n=>String(n).padStart(2,'0');let by=(root.permDisplayName&&root.permDisplayName())||'';if(root.permPersonName)by=root.permPersonName(by);b.disabled=true;b.textContent='يتم الحفظ…';
    try{await saveLight(FK,lid(q),was?0:{d:d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate()),by});put(i);try{root.ActivityLog.log('plan3d','edit',(was?'إنارة رجعت تشتغل: ':'إنارة عاطلة: ')+$('n').textContent+' '+((roomOf(q)||[[]])[0][0]||[''])[0]);}catch(e){}if(ls===i)lsel(i);}
    catch(e){console.error('light save',e);b.textContent='ما انحفظ، حاول مرة ثانية';dirty=true;}b.disabled=false;};
    let nx=-1;$('lo').onclick=()=>{const l=bad();if(!l.length)return;nx=(nx+1)%l.length;const q=LD.l[l[nx]];pick(null);lsel(l[nx]);goal.x=q[1]/100;goal.z=-q[2]/100;goal.d=Math.min(goal.d,34);dirty=true;};
    const nearLight=(x,y)=>{const q=cv.getBoundingClientRect(),v=new THREE.Vector3();let b=-1,m=22;LD.l.forEach((p,i)=>{v.set(p[1]/100,H+.12,-p[2]/100).project(cam);if(v.z>1)return;const d=Math.hypot((v.x+1)/2*q.width+q.left-x,(1-v.y)/2*q.height+q.top-y);if(d<m){m=d;b=i;}});return b;};
    const box=new THREE.Box3();rooms.forEach(m=>box.union(m.geometry.boundingBox));
    const T=new THREE.Vector3(),goal={x:0,z:0,d:300,a:-.35,t:.85},cur={};let top=false,dirty=true;
    const fit=(b,o)=>{const A=goal.a,s=Math.sin(A),c=Math.cos(A);let u0=1e9,u1=-1e9,v0=1e9,v1=-1e9;[[b.min.x,b.min.z],[b.min.x,b.max.z],[b.max.x,b.min.z],[b.max.x,b.max.z]].forEach(p=>{const u=p[0]*c-p[1]*s,v=p[0]*s+p[1]*c;u0=Math.min(u0,u);u1=Math.max(u1,u);v0=Math.min(v0,v);v1=Math.max(v1,v);});
    const f=Math.tan(cam.fov*Math.PI/360)*2,k=Math.sin(goal.t),ho=HH()-(o?0:190),hv=(v1-v0)*k*HH()/Math.max(300,ho)/f,hw=(u1-u0)*1.12/(f*cam.aspect);goal.d=Math.max(24,Math.min(560,Math.max(hv,hw)*1.08+(v1-v0)*.18*Math.cos(goal.t)));
    const m=(u0+u1)/2,n=(v0+v1)/2+(W()<HH()?goal.d*.055:0);goal.x=m*c+n*s;goal.z=-m*s+n*c;dirty=true;};
    const base=()=>{goal.a=W()<HH()?Math.PI/2-.12:-.3;};
    function home(){top=false;$('bt').textContent='Top View';base();goal.t=.95;fit(box);}
    function size(){r.setSize(W(),HH(),false);cam.aspect=W()/HH();cam.updateProjectionMatrix();dirty=true;}
    let sel=null;
    function pick(m){if(sel)sel.material.emissive.setHex(0);sel=m;if(!m){$('n').textContent=FLOORS[FK];$('s').textContent='اضغط على أي غرفة حتى يطلع رقمها واسمها ومساحتها';dirty=true;return;}
    m.material.emissive.setHex(0x9a4a00);const u=m.userData;$('lt').hidden=true;
    if(u.t){$('n').textContent=u.t;$('s').textContent=u.d;}else{const N=$('n');N.textContent='';const d=document.createElement('bdi');d.textContent=u.l.length?u.l.map(x=>x[0]+(x[1]?'  '+x[1]:'')).join(' / '):'مساحة بلا رقم بالمخطط';N.appendChild(d);
    $('s').textContent=(u.k!=='X'?DEP[u.k][0]+' · ':'')+u.a.toLocaleString('en')+' م²'+(u.ok?' · مطابقة للمخطط':' · محسوبة من الرسم');}dirty=true;}
    const fl=$('fl');Object.keys(FLOORS).forEach(k=>fl.add(new Option(FLOORS[k],k,false,k===FK)));fl.onchange=()=>setFloor(fl.value);$('n').textContent=FLOORS[FK];if(!D.v.length)$('bv').hidden=true;
    const ds=$('dep'),cnt={};rooms.forEach(m=>{cnt[m.userData.k]=(cnt[m.userData.k]||0)+1;});
    ds.add(new Option('كل الأقسام',''));Object.keys(DEP).filter(k=>cnt[k]&&k!=='X').forEach(k=>ds.add(new Option(DEP[k][0]+' ('+cnt[k]+')',k)));
    ds.onchange=()=>{const k=ds.value;pick(null);rooms.forEach(m=>{const on=!k||m.userData.k===k;m.material.color.set(on?DEP[m.userData.k][1]:'#e6ebea');});if(!k){home();return;}
    const b=new THREE.Box3();rooms.forEach(m=>{if(m.userData.k===k)b.union(m.geometry.boundingBox);});{const h=(b.max.z-b.min.z)>(b.max.x-b.min.x),p=W()<HH();goal.a=(h===p?0:Math.PI/2)-.12;}fit(b);$('n').textContent=DEP[k][0];$('s').textContent=cnt[k]+' مساحة بالمخطط';dirty=true;};
    $('q').oninput=e=>{const v=e.target.value.trim().toLowerCase().replace(/[٠-٩]/g,c=>'٠١٢٣٤٥٦٧٨٩'.indexOf(c));if(v.length<3)return;const m=rooms.find(m=>m.userData.l.some(x=>x[0].toLowerCase()===v))||rooms.find(m=>m.userData.l.some(x=>x[0].toLowerCase().startsWith(v)||(x[1]||'').toLowerCase().includes(v)));if(m){pick(m);const b=m.geometry.boundingBox.clone().expandByScalar(9);fit(b);}else{pick(null);$('n').textContent='ما لگيت هذا الرقم';$('s').textContent='اكتب الرقم مثل ما موجود بالمخطط، مثلاً '+(FK==='first'?'02.02.1':'07.A.02');}};
    $('q').onkeydown=e=>{if(e.key==='Enter')e.target.blur();};
    const tg=(b,g)=>{$(b).onclick=()=>{g.visible=!g.visible;$(b).setAttribute('aria-pressed',g.visible);dirty=true;};};tg('bw',wg);tg('bf',fg);tg('bv',vg);
    const vis=(b,g,v)=>{g.visible=v;$(b).setAttribute('aria-pressed',v);dirty=true;};$('bc').onclick=()=>{mkCeil();vis('bc',cg,!cg.visible);};
    if(FK!=='ground')$('bc').hidden=$('bl').hidden=true;
    $('bl').onclick=async()=>{if(lg.visible){vis('bl',lg,false);lsel(-1);$('lt').hidden=true;pick(null);return;}const b=$('bl');b.disabled=true;
    try{LD=await lightData(FK);if(!cv.isConnected)return;if(!LM.length)mkLights();mkCeil();pick(null);vis('bc',cg,true);vis('bl',lg,true);lightSum();}
    catch(e){console.error('lights',e);$('n').textContent='تعذر تحميل الإنارة';$('s').textContent=e&&e.message==='empty'?'بيانات الإنارة ما مرفوعة بعد.':'تأكد من الإنترنت وحاول مرة ثانية.';}b.disabled=false;};
    // المسقط: عدل، والطابق كله بنص المساحة الفارغة بين الشريط العلوي والبطاقة السفلية
    const plan=()=>{const p=W()<HH(),q=cv.getBoundingClientRect(),y0=cv.parentNode.querySelector('.p3-top').getBoundingClientRect().bottom-q.top+10,y1=cv.parentNode.querySelector('.p3-bot').getBoundingClientRect().top-q.top-10,X=box.max.x-box.min.x,Z=box.max.z-box.min.z,f=Math.tan(cam.fov*Math.PI/360)*2;
    goal.a=p?Math.PI/2:0;goal.d=Math.max(24,Math.min(560,Math.max((p?X:Z)*HH()/Math.max(120,y1-y0)/f,(p?Z:X)*1.05/(f*cam.aspect))+3));const o=((y0+y1)/2-HH()/2)*goal.d*f/HH();goal.x=(box.min.x+box.max.x)/2-(p?o:0);goal.z=(box.min.z+box.max.z)/2-(p?0:o);};
    $('bt').onclick=()=>{top=!top;goal.t=top?1.5605:.85;if(top){plan();Object.assign(cur,goal);}$('bt').textContent=top?'مايل':'Top View';dirty=true;};
    const P=new Map();let mv=0,pd=0,pm=null,pa=0;
    const pan=(dx,dy)=>{const k=goal.d*Math.tan(cam.fov*Math.PI/360)*2/HH(),s=Math.sin(goal.a),c=Math.cos(goal.a);dy/=Math.max(.35,Math.sin(goal.t));goal.x-=(dx*c+dy*s)*k;goal.z-=(-dx*s+dy*c)*k;hold();};
    // الحركة مثل الأوتوكاد: الدعبلة تقرّب على مكان الماوس، ضغطها يسحب، Shift معها يدوّر، وضغطتان تعرضان الكل
    const hold=()=>{goal.x=Math.max(box.min.x-60,Math.min(box.max.x+60,goal.x));goal.z=Math.max(box.min.z-60,Math.min(box.max.z+60,goal.z));};
    // نقطة الأرض تحت المؤشر حسب الوضع النهائي للكاميرا (لا وضع الحركة الجارية). null قرب الأفق
    const at=(x,y)=>{const q=cv.getBoundingClientRect(),f=Math.tan(cam.fov*Math.PI/360),u=((x-q.left)/q.width*2-1)*f*q.width/q.height,v=(1-(y-q.top)/q.height*2)*f,s=Math.sin(goal.a),c=Math.cos(goal.a),S=Math.sin(goal.t),C=Math.cos(goal.t),dy=v*C-S;if(dy>-.05)return null;
    const k=S*goal.d/-dy,w=C*goal.d-k*(C+v*S);return k>goal.d*4?null:{x:goal.x+k*u*c+w*s,z:goal.z-k*u*s+w*c};};
    const zoom=(n,x,y)=>{n=Math.max(6,Math.min(560,n));const p=at(x,y),k=n/goal.d;if(p){goal.x=p.x+(goal.x-p.x)*k;goal.z=p.z+(goal.z-p.z)*k;hold();}goal.d=n;dirty=true;};
    const drag=(x0,y0,x1,y1)=>{const p=at(x0,y0),q=at(x1,y1);if(p&&q){goal.x+=p.x-q.x;goal.z+=p.z-q.z;hold();}else pan(x1-x0,y1-y0);cur.x=goal.x;cur.z=goal.z;cur.d=goal.d;dirty=true;};
    cv.onpointerdown=e=>{P.set(e.pointerId,[e.clientX,e.clientY]);cv.setPointerCapture(e.pointerId);if(P.size===1)mv=0;else mv=99;pd=0;};
    cv.onpointermove=e=>{const o=P.get(e.pointerId);if(!o)return;const dx=e.clientX-o[0],dy=e.clientY-o[1];P.set(e.pointerId,[e.clientX,e.clientY]);mv+=Math.abs(dx)+Math.abs(dy);
    if(P.size===1){if(mv>6||e.buttons&4){if(e.buttons&4?!e.shiftKey:e.shiftKey||e.buttons&2)drag(o[0],o[1],e.clientX,e.clientY);else{goal.a-=dx*.006;if(!top)goal.t=Math.max(.18,Math.min(1.5,goal.t+dy*.005));}}}
    else{const v=[...P.values()],a=v[0],b=v[1],d=Math.hypot(a[0]-b[0],a[1]-b[1]),m=[(a[0]+b[0])/2,(a[1]+b[1])/2],g=Math.atan2(b[1]-a[1],b[0]-a[0]);if(pd){drag(pm[0],pm[1],m[0],m[1]);zoom(goal.d*pd/d,m[0],m[1]);let q=g-pa;if(q>3)q-=6.283;if(q<-3)q+=6.283;goal.a+=q;}pd=d;pm=m;pa=g;}dirty=true;};
    const rc=new THREE.Raycaster();
    const end=e=>{if(P.size===1&&mv<8&&e.type==='pointerup'&&!e.button){const li=lg.visible?nearLight(e.clientX,e.clientY):-1;if(li>=0){pick(null);lsel(li);P.delete(e.pointerId);pd=0;return;}if(lg.visible)lsel(-1);const q=cv.getBoundingClientRect();rc.setFromCamera(new THREE.Vector2((e.clientX-q.left)/q.width*2-1,1-(e.clientY-q.top)/q.height*2),cam);const h=rc.intersectObjects(picks.filter(p=>p.parent.visible),false)[0]||rc.intersectObjects(rooms,false)[0];pick(h?h.object:null);if(!h&&lg.visible)lightSum();}P.delete(e.pointerId);pd=0;};
    cv.onpointerup=end;cv.onpointercancel=end;cv.oncontextmenu=e=>e.preventDefault();
    cv.addEventListener('wheel',e=>{e.preventDefault();const n=Math.max(-240,Math.min(240,e.deltaY*(e.deltaMode?33:1)));zoom(goal.d*Math.exp(n*.0018),e.clientX,e.clientY);},{passive:false});
    let mid=0;cv.addEventListener('mousedown',e=>{if(e.button!==1)return;e.preventDefault();if(e.timeStamp-mid<350){fit(box);mid=0;}else mid=e.timeStamp;});cv.addEventListener('auxclick',e=>e.preventDefault());
    window.addEventListener('resize',()=>{if(cv.offsetParent)size();});size();home();Object.assign(cur,goal);
    const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
    (function loop(){if(!cv.isConnected){r.dispose();if(r.forceContextLoss)r.forceContextLoss();return;}requestAnimationFrame(loop);if(!cv.offsetParent)return;let go=dirty;for(const k in goal){const d=goal[k]-cur[k];if(Math.abs(d)>1e-3){cur[k]+=still?d:d*.2;go=true;}else cur[k]=goal[k];}
    if(!go)return;dirty=false;const h=Math.cos(cur.t)*cur.d;cam.position.set(cur.x+Math.sin(cur.a)*h,Math.sin(cur.t)*cur.d,cur.z+Math.cos(cur.a)*h);T.set(cur.x,0,cur.z);cam.lookAt(T);r.render(sc,cam);})();
    }
})(window);
