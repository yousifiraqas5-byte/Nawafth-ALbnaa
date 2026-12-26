// اختبار القراءة المشتركة بين الأجهزة وعدم اختفاء الإشعارات الخاصة
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const s=fs.readFileSync(require('path').join(__dirname,'..','script.js'),'utf8');
const fn=n=>{const m=s.match(new RegExp('^(async )?function '+n+'\\([\\s\\S]*?^}','m'));assert(m,n);return m[0]};
let code=`let notificationsRaw=[],notificationsCache=[],notificationsUnsubscribe=null,localNotifiedIds=new Set(),currentUser={uid:'u1'};
let notifMainRaw=[],notifPrivRaw=[],notifFirstMain=true,notifRemoteSeen=0,notifSeenUnsub=null,notifSeenUid='';const NOTIF_LIMIT=100;
function renderNotifications(){} function showToast(t){T.push(t)} function notifVisible(d){return !d.hide} function getFirestoreDB(){return {}}
`+['notifSeenKey','notifGetSeen','notifMarkSeen','notifMs','refreshNotificationsView','updateNotificationBadge','ingestNotifications','getNotifications','startNotifSeenListener'].map(fn).join('\n').replace(/import\("[^"]+"\)/g,'FS()');
const ls={},badge={style:{}},page={offsetParent:null};let snapCb,writes=0;
const mk=ms=>({seconds:ms/1000});
const ctx={T:[],console,Date,Promise,Infinity,localStorage:{getItem:k=>ls[k]??null,setItem:(k,v)=>ls[k]=v},document:{getElementById:i=>i==='notificationBadge'?badge:page},
 FS:async()=>({doc:()=>0,onSnapshot:(d,cb)=>{snapCb=cb;return()=>{}}}),window:{}};
ctx.window.NotifCenter={toastAllowed:()=>true,markRead(ms){writes++;if(writes>20)throw Error('loop');Promise.resolve().then(()=>snapCb&&snapCb({exists:()=>true,data:()=>({seen:ms})}))}};
vm.createContext(ctx);vm.runInContext(code,ctx);const r=c=>vm.runInContext(c,ctx);
(async()=>{const now=Date.now();ctx.A={id:'a',createdAt:mk(now-5000)};ctx.B={id:'b',createdAt:mk(now-1000)};ctx.P={id:'p',createdAt:mk(now-3000)};
r('notifMainRaw=[A,B];notifPrivRaw=[P];notificationsUnsubscribe=()=>{};ingestNotifications(true);notifFirstMain=false');
assert.equal(badge.textContent,3);
r('startNotifSeenListener({uid:"u1"})');await new Promise(z=>setTimeout(z,5));
snapCb({exists:()=>true,data:()=>({seen:now-4000})});assert.equal(badge.textContent,2,'read on other device');
await r('getNotifications()');assert.equal(r('notificationsCache.length'),3,'private kept');
page.offsetParent={};ctx.F={id:'f',createdAt:mk(now+60000)};r('notifMainRaw=[F,A,B];ingestNotifications(false)');await new Promise(z=>setTimeout(z,20));
assert.equal(writes,1,'single write even with slow clock');assert.equal(badge.textContent,0);page.offsetParent=null;r('updateNotificationBadge()');assert.equal(badge.textContent,0);
console.log('all ok')})().catch(e=>{console.error(e);process.exit(1)});
