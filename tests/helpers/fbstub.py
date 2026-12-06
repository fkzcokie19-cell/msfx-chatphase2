# Firebase TIRUAN untuk uji browser: index.html ASLI dimuat di Chromium, modul gstatic Firebase diganti stub (tanpa jaringan, tanpa Firestore nyata).
# Dipakai tests/store-ui.test.py. Pola sama dengan tests/aip-room.test.py. Hanya untuk menguji sisi KLIEN; bukan Firebase sungguhan.
import re, os
WRITES = ['setDoc', 'updateDoc', 'addDoc', 'deleteDoc', 'runTransaction', 'writeBatch']

def names_of(html):
    names = {}
    for lst, url in re.findall(r'import\s*\{([^}]*)\}\s*from\s*"(https://www\.gstatic\.com/firebasejs/10\.12\.0/[^"]+)"', html, re.S):
        for n in lst.split(','):
            n = n.strip().split(' as ')[0].strip()
            if n: names.setdefault(url.split('/')[-1], set()).add(n)
    return names

def module(names, file):
    ex = names.get(file, set()); L = []
    base = '''const S=()=>window.__STUB;const snap=(docs=[])=>({docs,size:docs.length,empty:!docs.length,forEach:f=>docs.forEach(f),docChanges:()=>[]});
const W=n=>async(...a)=>{S().writes.push(n);return {id:'x'}};const R=n=>(...a)=>({n,a});'''
    if file == 'firebase-app.js': L = ['export const initializeApp=()=>({});', 'export const getApps=()=>[{}];', 'export const getApp=()=>({});']
    elif file == 'firebase-auth.js':
        L = ['export const getAuth=()=>({get currentUser(){return window.__STUB.user}});',
             'export const onAuthStateChanged=(a,cb)=>{window.__authcb=cb;setTimeout(()=>cb(window.__STUB.user),30);return()=>{}};']
        for n in ex - {'getAuth', 'onAuthStateChanged'}: L.append(f'export const {n}=async()=>({{user:window.__STUB.user}});')
    elif file == 'firebase-firestore.js':
        for n in ex:
            if n in WRITES: L.append(f'export const {n}=W("{n}");')
            elif n == 'getDocs': L.append('export const getDocs=async()=>snap();')
            elif n == 'getDoc': L.append('export const getDoc=async r=>r.c==="profiles"?{exists:()=>true,id:r.id,data:()=>({name:window.__STUB.name||"TraderPro",role:window.__STUB.role,status:"active"})}:{exists:()=>false,id:r.id,data:()=>undefined};')
            elif n == 'getCountFromServer': L.append('export const getCountFromServer=async()=>({data:()=>({count:0})});')
            elif n == 'onSnapshot': L.append('export const onSnapshot=()=>()=>{};')
            elif n == 'doc': L.append('export const doc=(db,c,id)=>({c,id,n:c});')
            elif n == 'collection': L.append('export const collection=(db,c)=>({n:c});')
            elif n == 'serverTimestamp': L.append('export const serverTimestamp=()=>({__ts:1});')
            elif n == 'Timestamp': L.append('export class Timestamp{static fromMillis(m){const t=new Timestamp();t.m=m;return t}static now(){return Timestamp.fromMillis(Date.now())}toMillis(){return this.m}}')
            elif n in ('initializeFirestore', 'getFirestore'): L.append(f'export const {n}=()=>({{}});')
            else: L.append(f'export const {n}=R("{n}");')
    elif file == 'firebase-messaging.js':
        L = ['export const getMessaging=()=>({});', 'export const getToken=async()=>"";', 'export const isSupported=async()=>false;']
    elif file == 'firebase-storage.js':
        # Storage TIRUAN: unggahan dicatat di window.__STUB.uploads (path, ukuran, tipe); getDownloadURL mengembalikan URL berbentuk firebasestorage.googleapis.com (disajikan tes dari rute Playwright).
        # __STUB.upFail = kode galat (mis. "storage/unauthorized") -> uploadBytes gagal; __STUB.dlFail = true -> getDownloadURL gagal.
        L = ['export const getStorage=()=>({});', 'export const ref=(s,p)=>({p});',
             'export const uploadBytes=async(r,b,m)=>{const S=window.__STUB;if(S.upFail){const e=new Error("x");e.code=S.upFail;throw e}(S.uploads=S.uploads||[]).push({p:r.p,size:b.size,type:(m&&m.contentType)||b.type});return {}};',
             'export const getDownloadURL=async r=>{const S=window.__STUB;(S.dls=S.dls||[]).push(r.p);if(S.dlFail){const e=new Error("x");e.code="storage/object-not-found";throw e}return "https://firebasestorage.googleapis.com/v0/b/test/o/"+encodeURIComponent(r.p)+"?alt=media&token=t"};',
             'export const deleteObject=async r=>{(window.__STUB.deletes=window.__STUB.deletes||[]).push(r.p);return {}};']
    return base + '\n'.join(L)

def init_script(uid, role, name='TraderPro'):
    """ID token diambil dari server uji (/__tok) -> token yang DIKENAL identitytoolkit tiruan, sehingga handler backend ASLI memverifikasinya."""
    import json
    return ("try{sessionStorage.setItem('msfx_splash','1')}catch(e){};window.__STUB={writes:[],role:%s,name:%s,user:{uid:%s,displayName:%s,email:'t@x.id',emailVerified:true,getIdToken:async(f)=>(await fetch('/__tok?force='+(f?1:0)+'&uid='+encodeURIComponent(%s))).text()}};"
            % (json.dumps(role), json.dumps(name), json.dumps(uid), json.dumps(name), json.dumps(uid)))
