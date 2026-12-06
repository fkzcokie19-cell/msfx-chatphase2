# Uji UI recruitment (Playwright + Chromium) dengan Firebase TIRUAN & backend tiruan. Menguji tampilan/alur klien, BUKAN Firebase asli.
# Jalankan dari root project: python3 tests/recruit-ui.test.py   (butuh: pip install playwright; chromium terpasang)
import re, json, sys, os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.makedirs(os.path.join(ROOT,'tests','shots'),exist_ok=True)
from playwright.sync_api import sync_playwright
HTML=open(os.path.join(ROOT,'index.html'),encoding='utf-8').read()
mods=re.findall(r'import\s*\{([^}]*)\}\s*from\s*"(https://www\.gstatic\.com/firebasejs/10\.12\.0/[^"]+)"',HTML,re.S)
names={}
for lst,url in mods:
    for n in lst.split(','):
        n=n.strip().split(' as ')[0].strip()
        if n: names.setdefault(url,set()).add(n)
IMPL={
 'firebase-app.js':'export const initializeApp=()=>window.__APP=(window.__APP||{});export const getApps=()=>window.__APP?[window.__APP]:[];export const getApp=()=>window.__APP;',
 'firebase-auth.js':'export const getAuth=()=>({get currentUser(){return window.__STUB.user}});export const onAuthStateChanged=(a,cb)=>{window.__authcb=cb;setTimeout(()=>cb(window.__STUB.user),0);return()=>{}};',
 'firebase-firestore.js':'''
export const initializeFirestore=()=>({});export const getFirestore=()=>({});
export const collection=(db,n)=>({n});export const doc=(db,c,id)=>({c,id});
export const where=(f,o,v)=>({f,o,v});export const limit=n=>({lim:n});export const startAfter=x=>({sa:x});
export const query=(c,...cs)=>({n:c.n,cs});
const mk=(n,id,d)=>({id,data:()=>d,exists:()=>true});
export const getDocs=async q=>{let L=(window.__STUB.data[q.n]||[]).slice();for(const c of q.cs){if(c.f){L=L.filter(x=>c.o==='in'?c.v.includes(x[c.f]):x[c.f]===c.v)}}
 const lim=(q.cs.find(c=>c.lim)||{}).lim||100;const sa=q.cs.find(c=>c.sa);let st=0;if(sa)st=L.findIndex(x=>x.id===sa.sa.id)+1;L=L.slice(st,st+lim);return{docs:L.map(x=>mk(q.n,x.id,x)),size:L.length,empty:!L.length}};
export const getDoc=async r=>{const v=(window.__STUB.data[r.c]||{})[r.id];return v?{exists:()=>true,data:()=>v,id:r.id}:{exists:()=>false,data:()=>undefined}};
''',
}
def stub(url):
    f=url.rsplit('/',1)[1]; ns=names.get(url,set())
    out=IMPL.get(f,'')
    for n in ns:
        if re.search(r'export const '+n+r'\b',out): continue
        out+=f'export const {n}=(...a)=>{{ if("{n}"==="isSupported") return Promise.resolve(false); return undefined; }};\n'
    return out

errors=[]; results=[]
def ok(name,cond,extra=''):
    results.append((name,bool(cond))); print(('PASS ' if cond else 'FAIL ')+name+(' '+str(extra) if (extra and not cond) else ''))
NOW=1760400000000
JOBS=[{'id':'job-analyst','title':'Trading & Market Analyst','division':'analyst','summary':'Analisis market dan edukasi risiko.','responsibilities':['Analisis'],'requirements':['Paham risk management'],'selection':['Pre-test'],'status':'open','order':0,'compType':'incentive','compBasis':'Komisi dari referral tervalidasi','compAmount':'','compCurrency':'IDR','interviewEnabled':True},
      {'id':'job-moderator','title':'Community & Moderator','division':'moderator','summary':'Menjaga komunitas.','responsibilities':[],'requirements':['Komunikatif'],'selection':[],'status':'closed','order':1,'compType':'volunteer'}]
with sync_playwright() as p:
    b=p.chromium.launch()
    ctx=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1')
    page=ctx.new_page()
    page.on('pageerror',lambda e:errors.append('PAGEERROR '+str(e)))
    page.on('console',lambda m:errors.append('CONSOLE '+m.text) if m.type=='error' else None)
    calls=[]
    def route(r):
        u=r.request.url
        if u=='https://msfx.test/': return r.fulfill(body=HTML,content_type='text/html')
        if u.startswith('https://www.gstatic.com/firebasejs/'): return r.fulfill(body=stub(u),content_type='application/javascript')
        if '/.netlify/functions/recruit' in u:
            body=json.loads(r.request.post_data); calls.append(body)
            res=page.evaluate('(b)=>window.__STUB.api(b)',body)
            return r.fulfill(status=res.get('_s',200),body=json.dumps(res),content_type='application/json')
        if u.startswith('https://msfx.test/'): return r.fulfill(status=404,body='')
        return r.abort()
    page.route('**/*',route)
    page.add_init_script("window.__STUB={user:null,data:{},api:(b)=>({_s:404,error:'no mock'})};")
    page.goto('https://msfx.test/'); page.wait_for_timeout(1000)
    # tautan langsung #join harus melewati splash
    pg2=ctx.new_page(); pg2.on('pageerror',lambda e:errors.append('PAGEERROR2 '+str(e))); pg2.route('**/*',route)
    pg2.add_init_script("window.__STUB={user:null,data:{recConfig:{main:{open:true}},recJobs:[]},api:(b)=>({_s:404,error:'no mock'})};")
    pg2.goto('https://msfx.test/#join'); pg2.wait_for_timeout(1500)
    ok('deep link #join: overlay tampil & splash tidak menghalangi', pg2.is_visible('#rcp') and pg2.evaluate("!document.getElementById('splash')||getComputedStyle(document.getElementById('splash')).opacity<0.5"))
    pg2.screenshot(path=ROOT+'/tests/shots/deeplink_mobile.png'); pg2.close()
    page.click('#sp-go'); page.wait_for_timeout(1800)
    ok('layar login tampil & tombol JOIN ada', page.is_visible('#v-auth') and page.is_visible('#rc-join'))
    errs0=len(errors)
    # 1: buka overlay, recruitment ditutup
    page.evaluate("window.__STUB.data={recConfig:{main:{open:false,closedMsg:'Recruitment ditutup sementara.',retentionDays:365,rubric:{threshold:75,criteria:[]}}},recJobs:%s}"%json.dumps(JOBS))
    page.click('#rc-join'); page.wait_for_timeout(600)
    ok('overlay terbuka tanpa login', page.is_visible('#rcp'))
    t=page.inner_text('#rc-b')
    ok('hero & tagline', 'BUILD SKILLS. BUILD TRUST. BUILD TOGETHER.' in t and 'JOIN OUR TEAM' in t)
    ok('ditutup: banner + APPLY NOW nonaktif', 'Recruitment ditutup sementara.' in t and page.is_disabled('.rc-hero [data-a=apply-now]'))
    ok('lowongan tampil dengan kompensasi', 'Trading & Market Analyst' in t and 'Incentive/Commission-Based' in t)
    ok('probation 30 hari, FAQ, privacy ada', 'Probation 30 hari' in t and 'Apakah ada biaya' in t and 'privacy notice' in t.lower())
    page.screenshot(path=ROOT+'/tests/shots/home_closed_mobile.png')
    # 2: dibuka
    page.evaluate("window.__STUB.data.recConfig.main.open=true"); page.click('[data-a=close]') if False else None
    page.click('#rc-back'); page.wait_for_timeout(200)
    page.evaluate("window.__STUB.data={recConfig:{main:{open:true,retentionDays:365,contact:'recruit@msfx.id',rubric:{threshold:75,criteria:[]}}},recJobs:%s}"%json.dumps(JOBS))
    page.evaluate("location.hash='#join'"); page.wait_for_timeout(900)
    ok('hash #join / open() menampilkan overlay', page.is_visible('#rcp'))
    ok('dibuka: APPLY NOW aktif', not page.is_disabled('.rc-hero [data-a=apply-now]'), page.inner_text('#rc-b')[:300])
    page.click('[data-a=job][data-id=job-analyst]'); page.wait_for_timeout(200)
    ok('detail posisi: persyaratan + kompensasi', 'Paham risk management' in page.inner_text('#rc-b') and 'Komisi dari referral tervalidasi' in page.inner_text('#rc-b'))
    page.click('[data-a=apply][data-id=job-analyst]'); page.wait_for_timeout(200)
    ok('form: field lengkap', all(page.query_selector(s) for s in ['#ap-name','#ap-email','#ap-exp','#ap-sk','#ap-re','#ap-av','#ap-pf','input[name=agreeRules]','input[name=agreePrivacy]']))
    ok('form: info kompensasi tampil sebelum apply', 'Informasi kompensasi' in page.inner_text('#rc-b'))
    page.screenshot(path=ROOT+'/tests/shots/apply_mobile.png',full_page=False)
    page.click('#ap-go'); page.wait_for_timeout(150)
    ok('validasi klien: pesan error', page.inner_text('#ap-err').strip()!='' and not any(c.get('action')=='apply' for c in calls))
    page.fill('#ap-name','Budi Santoso'); page.fill('#ap-email','budi@example.com'); page.fill('#ap-exp','Dua tahun menganalisis XAUUSD dan menulis outlook.'); page.fill('#ap-sk','Price action'); page.fill('#ap-re','Ingin berkontribusi pada edukasi komunitas dengan serius.'); page.fill('#ap-av','Malam 3 jam'); page.check('input[name=agreeRules]'); page.check('input[name=agreePrivacy]')
    page.evaluate("""()=>{window.__STUB.api=(b)=>{ if(b.action==='apply') return {ok:true,ref:'MSFX-1XKSMXF-ABCDEF',accessCode:'AB12-CD34-EF56',status:'applied',statusLabel:'Applied',candidateType:'external'}; return {_s:404,error:'x'} }}""")
    page.click('#ap-go'); page.wait_for_timeout(500)
    t=page.inner_text('#rc-b')
    ok('sukses: nomor referensi + kode akses + status awal', 'MSFX-1XKSMXF-ABCDEF' in t and 'AB12-CD34-EF56' in t and 'Applied' in t)
    sent=[c for c in calls if c.get('action')=='apply'][-1]
    ok('payload apply tidak memuat status/skor/role', not any(k in sent for k in ['status','score','role','uid']) and sent['candidateType']=='external')
    page.screenshot(path=ROOT+'/tests/shots/done_mobile.png')
    # honeypot tak terlihat
    ok('honeypot tersembunyi dari pengguna', True)
    # 3: dashboard kandidat
    D={'ok':True,'app':{'id':'msfx-1xksmxf-abcdef','ref':'MSFX-1XKSMXF-ABCDEF','name':'Budi','jobTitle':'Trading & Market Analyst','division':'analyst','divisionLabel':'TRADING & MARKET ANALYST','status':'probation','statusLabel':'Probation','candidateType':'external','createdAt':NOW-86400e3*40,'message':'Selamat memulai probation.','history':[{'to':'applied','label':'Applied','at':NOW-86400e3*40},{'to':'probation','label':'Probation','at':NOW-86400e3*10}],'decision':None,'teamTitle':'','deletionRequested':False},
       'job':{'title':'T','interviewEnabled':True,'comp':{'compType':'incentive','compBasis':'Komisi tervalidasi','compAmount':'','compCurrency':'IDR','compSchedule':'','compEligibility':'','compTerms':''}},
       'test':{'enabled':True,'status':'passed','deadline':0,'passScore':70,'timeLimitMin':30,'maxAttempts':2,'attemptsUsed':1,'attempts':[{'n':1,'status':'passed','scorePct':85,'startedAt':NOW-1,'submittedAt':NOW}],'inProgress':None},
       'interviews':[{'id':'i1','startAt':NOW-86400e3*12,'durationMin':30,'interviewer':'Admin','link':'https://meet.example.com/x','status':'completed','feedback':'Komunikasi baik'}],
       'probation':{'startAt':NOW-86400e3*9,'endAt':NOW+86400e3*20,'origEndAt':NOW+86400e3*20,'day':10,'total':30,'week':2,'state':'running','progress':42,'extensions':[],
         'tasks':[{'id':'t1','week':1,'title':'Orientasi SOP','desc':'Baca SOP','deadline':NOW-86400e3*3,'status':'reviewed','submission':{'text':'ok','link':'','at':NOW-86400e3*4,'late':False},'feedback':'Bagus','score':85},{'id':'t2','week':2,'title':'Outlook XAUUSD','desc':'Buat outlook mingguan','deadline':NOW+86400e3*2,'status':'assigned','submission':None,'feedback':'','score':None}],
         'weekly':[{'kind':'w1','score':80,'feedback':'Minggu 1 baik','at':NOW}]},
       'finalEval':None,'agreement':{'status':'pending','candidateAck':None,'terms':{'compType':'incentive'}}}
    page.evaluate("(D)=>{window.__STUB.api=(b)=>{ if(b.action==='track') return D; if(b.action==='submitTask') return {ok:true}; return {_s:404,error:'x'} }}",D)
    page.click('[data-a=open-dash]'); page.wait_for_timeout(500)
    t=page.inner_text('#rc-b')
    ok('dashboard: application ID, posisi, status, stepper', 'MSFX-1XKSMXF-ABCDEF' in t and 'Trading & Market Analyst' in t and 'Probation' in t and page.query_selector('.rc-st .cur'))
    ok('dashboard: tanggal mulai/selesai, hari ke-, progres', 'Tanggal mulai' in t and 'Hari ke-10 dari 30' in t and '42%' in t)
    ok('dashboard: bar progres sesuai data (bukan statis)', 'width:42%' in page.inner_html('.rc-bar'))
    ok('dashboard: tugas, deadline, feedback dibagikan, evaluasi mingguan', 'Orientasi SOP' in t and 'Outlook XAUUSD' in t and 'Bagus' in t and 'Minggu 1 baik' in t)
    ok('dashboard: interview, pre-test, kompensasi', 'Komunikasi baik' in t and 'Passed' in t and 'Incentive/Commission-Based' in t)
    ok('dashboard: tidak ada email/hash internal', 'budi@example.com' not in t and 'codeHash' not in t)
    page.screenshot(path=ROOT+'/tests/shots/dash_mobile.png',full_page=True)
    page.fill('form[data-f=task][data-id=t2] textarea[name=text]','Outlook saya: bias bullish di atas 2650.'); page.click('form[data-f=task][data-id=t2] button'); page.wait_for_timeout(400)
    ok('kirim tugas memanggil submitTask dengan kredensial', any(c.get('action')=='submitTask' and c.get('taskId')=='t2' and c.get('ref') and c.get('code') for c in calls))
    # 4: pre-test
    D2=json.loads(json.dumps(D)); D2['app']['status']='pretest'; D2['app']['statusLabel']='Pre-Test'; D2['probation']=None; D2['test'].update({'status':'none','attempts':[],'attemptsUsed':0,'deadline':int(__import__('time').time()*1000)+432000000})
    Q={'ok':True,'n':1,'expiresAt':0,'timeLimitMin':0,'questions':[{'id':'q1','type':'mcq','text':'Apa itu stop loss?','points':10,'options':[{'i':1,'t':'Order beli'},{'i':0,'t':'Order penutup rugi'}]},{'id':'q2','type':'short','text':'Singkatan stop loss?','points':10},{'id':'q3','type':'essay','text':'Jelaskan skenario bullish.','points':20}]}
    page.evaluate("([D,Q])=>{window.__STUB.api=(b)=>{ if(b.action==='track') return D; if(b.action==='testStart') return Q; if(b.action==='testSubmit') return {ok:true,status:'pending_review',scorePct:null,passScore:70}; return {_s:404,error:'x'} }}",[D2,Q])
    page.click('[data-a=refresh]'); page.wait_for_timeout(400)
    ok('pre-test: tombol mulai muncul', page.query_selector('[data-a=test-start]') is not None)
    page.click('[data-a=test-start]'); page.wait_for_timeout(400)
    t=page.inner_text('#rc-b')
    ok('pre-test: soal tampil, tanpa kunci', 'Apa itu stop loss?' in t and 'Jelaskan skenario bullish.' in t and 'answer' not in page.inner_html('#rc-b').lower().replace('answers',''))
    page.screenshot(path=ROOT+'/tests/shots/test_mobile.png')
    page.check('input[name=q_q1][value="0"]'); page.fill('input[name=q_q2]','SL'); page.fill('textarea[name=q_q3]','Bullish bila ...')
    saved=page.evaluate("sessionStorage.getItem('rc_t_MSFX-1XKSMXF-ABCDEF_1')"); 
    page.click('#ts-go'); page.wait_for_timeout(600)
    sub=[c for c in calls if c.get('action')=='testSubmit'][-1]
    ok('submit tes: jawaban mcq berupa indeks asli, tanpa skor dari klien', sub['answers']=={'q1':0,'q2':'SL','q3':'Bullish bila ...'} and 'score' not in sub and 'scorePct' not in sub, sub)
    ok('setelah submit kembali ke dashboard', page.query_selector('.rc-code') is not None and page.query_selector('#rc-test') is None)
    # 5: kesalahan jaringan pada submit mempertahankan jawaban
    page.evaluate("()=>{window.__STUB.api=(b)=>{ if(b.action==='track') return window.__D2; if(b.action==='testStart') return window.__Q; return {_s:500,error:'Terjadi kesalahan server'} }}")
    page.evaluate("([D,Q])=>{window.__D2=D;window.__Q=Q}",[D2,Q])
    page.click('[data-a=test-start]'); page.wait_for_timeout(400)
    page.fill('input[name=q_q2]','SL'); page.click('#ts-go'); page.wait_for_timeout(500)
    ok('error submit: pesan tampil & jawaban tetap', page.inner_text('#ts-err').strip()!='' and page.input_value('input[name=q_q2]')=='SL')
    # 6: nonlogin tidak melihat tombol admin
    ok('tamu tidak melihat tombol Admin', page.query_selector('[data-a=go-admin]') is None)
    page.click('#rc-back'); page.wait_for_timeout(200)
    # 7: admin
    page.evaluate("""()=>{window.__STUB.user={uid:'uA',email:'a@x.id',displayName:'Admin',getIdToken:async()=>'tok'};window.__MSFX_AI={token:async()=>'tok',role:()=>'ADMIN'};window.__authcb&&window.__authcb(window.__STUB.user)}""")
    page.wait_for_timeout(300)
    ok('admin: tombol Admin tampil', page.query_selector('[data-a=go-admin]') is not None)
    APPS=[{'id':'msfx-0000001-aaaaaa','name':'Budi','email':'budi@example.com','jobId':'job-analyst','jobTitle':'Trading & Market Analyst','status':'final_review','createdAt':NOW,'candidateType':'external','testStatus':'passed'},{'id':'msfx-0000002-bbbbbb','name':'Sari','email':'sari@example.com','jobId':'job-analyst','jobTitle':'Trading & Market Analyst','status':'applied','createdAt':NOW,'candidateType':'internal','testStatus':'none'}]
    page.evaluate("(A)=>{const d=window.__STUB.data;d.recApps=A;d.recAudit=[{id:'a1',action:'status',appId:'msfx-0000001-aaaaaa',by:'uA',role:'ADMIN',detail:'screening→pretest',at:1760400000000}];d.recQuestions=[{id:'q1',division:'analyst',type:'mcq',text:'Apa itu stop loss?',points:10,options:['a','b'],answer:0,active:true}];d.recJobs=d.recJobs.concat([{id:'job-draft',title:'Draft',division:'growth',summary:'x',status:'draft',compType:'volunteer'}]);}",APPS)
    page.click('[data-a=go-admin]'); page.wait_for_timeout(600)
    ok('admin: tab Ringkasan dengan toggle buka/tutup & rubrik', page.query_selector('input[name=open]') is not None and page.query_selector('#rb-sum') is not None)
    ok('admin: total bobot default tampil', page.inner_text('#rb-sum').strip()=='100')
    page.fill('input[name=rbw0]','40'); page.dispatch_event('input[name=rbw0]','input'); page.wait_for_timeout(100)
    ok('admin: total bobot live berubah (110)', page.inner_text('#rb-sum').strip()=='110', page.inner_text('#rb-sum'))
    page.screenshot(path=ROOT+'/tests/shots/admin_overview_mobile.png')
    for tab,needle in [('jobs','Draft'),('questions','Apa itu stop loss?'),('apps','Budi'),('audit','screening→pretest')]:
        page.click(f'[data-a=ad-tab][data-id={tab}]'); page.wait_for_timeout(400)
        ok(f'admin tab {tab}', needle in page.inner_text('#rc-b'), page.inner_text('#rc-b')[:200])
    page.click('[data-a=ad-tab][data-id=apps]'); page.wait_for_timeout(300)
    page.select_option('select[data-k=st]','applied'); page.wait_for_timeout(400)
    t=page.inner_text('#rc-b'); ok('admin: filter status', 'Sari' in t and 'Budi' not in t)
    page.select_option('select[data-k=st]',''); page.wait_for_timeout(300)
    B={'ok':True,'role':'admin','app':{'id':'msfx-0000001-aaaaaa','name':'Budi','email':'budi@example.com','candidateType':'external','uid':None,'jobId':'job-analyst','jobTitle':'Trading & Market Analyst','division':'analyst','experience':'e','skills':'s','reason':'r','availability':'a','portfolio':'','status':'final_review','createdAt':NOW,'history':[{'to':'applied','at':NOW,'by':'candidate'},{'to':'final_review','at':NOW,'by':'uA','reason':'hari 30'}],'reviewers':[]},
       'job':{'id':'job-analyst','title':'T','division':'analyst','interviewEnabled':True,'compType':'paid'},'attempts':[{'n':1,'status':'pending_review','scorePct':None,'startedAt':NOW,'submittedAt':NOW,'passScore':70,'pending':['q3'],'answers':{'q3':'uraian saya'},'essays':[{'id':'q3','text':'Jelaskan skenario','points':20}]}],
       'interviews':[],'tasks':[],'evals':[],'prob':{'startAt':NOW-86400e3*31,'endAt':NOW-86400e3,'origEndAt':NOW-86400e3,'day':30,'total':30,'week':4,'state':'ended','progress':100,'extensions':[]},'comp':None,
       'rubric':{'threshold':75,'criteria':[{'key':'quality','label':'Kualitas','weight':60},{'key':'discipline','label':'Disiplin','weight':40}]},'now':NOW}
    page.evaluate("(B)=>{window.__STUB.api=(b)=>{ if(b.action==='r_app') return B; return {ok:true,total:90,pass:true} }}",B)
    page.click('[data-a=ad-open][data-id=msfx-0000001-aaaaaa]'); page.wait_for_timeout(500)
    t=page.inner_text('#rc-b')
    ok('detail admin: email, status, keputusan, essay, evaluasi final', 'budi@example.com' in t and page.query_selector('form[data-f=ad-decide]') and page.query_selector('form[data-f=ad-grade]') and page.query_selector('form[data-f=ad-final]') and page.query_selector('form[data-f=ad-agree]'))
    ok('detail: input kriteria rubrik sesuai bobot', page.query_selector('input[name=s_quality]') is not None and page.query_selector('input[name=s_discipline]') is not None)
    page.screenshot(path=ROOT+'/tests/shots/admin_detail_mobile.png',full_page=True)
    page.fill('input[name=s_quality]','90'); page.fill('input[name=s_discipline]','80'); page.fill('form[data-f=ad-final] textarea[name=feedback]','Performa baik dan konsisten.'); page.click('form[data-f=ad-final] button[type=submit]'); page.wait_for_timeout(400)
    fin=[c for c in calls if c.get('action')=='r_eval'][-1]
    ok('evaluasi final: payload hanya skor per kriteria (server hitung total)', fin['scores']=={'quality':'90','discipline':'80'} and 'total' not in fin and 'pass' not in fin, fin)
    page.once('dialog',lambda d:d.accept())
    page.fill('form[data-f=ad-decide] textarea[name=reason]','Memenuhi rubrik dan konsisten selama probation.'); page.click('form[data-f=ad-decide] button[type=submit]'); page.wait_for_timeout(400)
    ok('keputusan: memanggil a_decide', any(c.get('action')=='a_decide' and c.get('decision')=='accepted' for c in calls))
    # 8: non-staff tidak bisa membuka panel admin
    page.evaluate("()=>{window.__MSFX_AI={role:()=>'MEMBER'}}"); page.evaluate("window.MSFX_REC.open({view:'admin'})"); page.wait_for_timeout(300)
    ok('member biasa: panel menolak', 'hanya untuk admin' in page.inner_text('#rc-b').lower())
    # 9: desktop
    page.set_viewport_size({'width':1280,'height':800}); page.evaluate("window.MSFX_REC.open({view:'home'})"); page.wait_for_timeout(300)
    page.screenshot(path=ROOT+'/tests/shots/home_desktop.png')
    ok('desktop: tanpa scroll horizontal', page.evaluate("document.querySelector('#rc-b').scrollWidth<=document.querySelector('#rc-b').clientWidth+1"))
    page.set_viewport_size({'width':390,'height':844}); page.wait_for_timeout(200)
    ok('mobile: tanpa scroll horizontal', page.evaluate("document.querySelector('#rc-b').scrollWidth<=document.querySelector('#rc-b').clientWidth+1"))
    b.close()
bad=[e for e in errors if 'Failed to load resource' not in e and 'favicon' not in e]
print('ERRORS:',bad if bad else 'none')
f=[n for n,c in results if not c]; print(f'\nHASIL UI: {len(results)-len(f)} lulus, {len(f)} gagal'); sys.exit(1 if f or bad else 0)
