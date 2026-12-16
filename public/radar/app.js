'use strict';
(() => {
  const C = window.BeyspotCore, $ = id => document.getElementById(id);
  const esc = C.escapeHtml, clean = C.clean;
  const config = window.BEYSPOT_CONFIG || {}, TOKYO = [35.6895, 139.6917];
  const DEMO_KEY = 'beybe-radar-demo-v1', CONFIG_KEY = 'beyspot-connection-1';
  const SPOTS_KEY = 'beybe-radar-saved-places-v1';
  const STADIUM_OPTIONS = {
    unset: '未設定',
    owned: '持っている',
    not_owned: '持っていない',
    store: '店舗のものを使う'
  };
  const EVENT_STADIUM={unset:'未設定',bring:'主催者が持参',store:'会場のものを使う',wanted:'持参できる人を募集'};
  const cache = {};
  const storage = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? cache[key] ?? fallback; } catch (_) { return cache[key] ?? fallback; } },
    set(key, value) { cache[key] = value; try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {} }
  };
  const dateYMD = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
  const fmtDate = d => new Intl.DateTimeFormat('ja-JP', {month:'numeric',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(d));
  const timeText = d => new Date(d).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'});
  const iso = () => new Date().toISOString();
  const uid = () => window.crypto?.randomUUID?.() || 'demo-'+Math.random().toString(36).slice(2);
  const initial = name => Array.from(clean(name) || '?')[0];
  // 特別なマップ表示（#番号で指定）
  // #9501のマップの立ちキャラ：12/17〜12/23は7種の衣装をクリスマス感が強まる順に1日ずつ、12/24 0時〜12/25 5時はソリが画面を飛び（地図上の立ちキャラは消す）、12/25 5時からヒイラギのサンタ
  const isEve=()=>{const j=new Date(Date.now()+9*36e5),m=j.getUTCMonth()+1,d=j.getUTCDate(),h=j.getUTCHours();return m===12&&(d===24||(d===25&&h<5));}; // ソリが飛ぶ時間（12/24 0時〜12/25 5時）
  const xmasSprite=()=>{const j=new Date(Date.now()+9*36e5),m=j.getUTCMonth()+1,d=j.getUTCDate();if(isEve())return 13;
    if(m!==12||d<17||d>25)return null;
    return d===25?12:[4,8,9,7,2,3,1][d-17];};
  const xmasPath=n=>n?`assets/xmas/x${String(n).padStart(2,'0')}.webp`:null;
  const SPECIAL={'9501':{get sprite(){return xmasPath(xmasSprite())||'assets/sprite-9501.webp';},get flying(){return isEve();},avatar:'assets/avatar-9501.webp'}};
  // イブの夜：ソリのサンタが、見ている画面をビューンと横切る（地図の場所とは関係ない演出。約9秒ごと）
  function startSleigh(){const box=state.map.getContainer(),el=document.createElement('button');el.type='button';el.className='sleigh-fly';el.setAttribute('aria-label','サンタ');
    el.innerHTML='<img src="assets/xmas/x13.webp" alt="">';el.hidden=true;box.appendChild(el);L.DomEvent.disableClickPropagation(el);
    el.addEventListener('click',()=>notify('メリークリスマス！ サンタが配達中です'));
    const CYC=9000,FLY=5200;let pass=-1,y0=.3,dir=1;
    const tick=()=>{requestAnimationFrame(tick);const on=isEve();el.hidden=!on;if(!on)return;
      const now=Date.now(),n=Math.floor(now/CYC),t=(now%CYC)/FLY;
      if(n!==pass){pass=n;dir=n%2?1:-1;y0=.32+((n*37)%28)/100;}
      if(t>1){el.style.opacity=0;return;}
      const W=box.clientWidth,H=box.clientHeight,w=150,x=dir<0?W+20-(W+w+40)*t:-w-20+(W+w+40)*t,y=H*y0+Math.sin(t*Math.PI*3)*22-t*40;
      el.style.opacity=1;el.style.transform=`translate(${x}px,${y}px)`;el.firstChild.style.transform=dir>0?'scaleX(-1)':'';};
    requestAnimationFrame(tick);}
  const specialOf=id=>SPECIAL[state.profiles.find(x=>x.id===id)?.tag||''];
  // 立ちキャラへのコマンド（タップした人の画面だけで動く）
  const ACTS={curry:{label:'カレーをたべさせる',frames:['assets/act/act-curry1.webp','assets/act/act-curry2.webp'],says:['もぐもぐ','うまい！']},beer:{label:'ビールをのませる',frames:['assets/act/act-beer1.webp','assets/act/act-beer2.webp'],says:['ごくごく','ぷはー！']},ramen:{label:'ラーメンをすすらせる',frames:['assets/act/act-ramen1.webp','assets/act/act-ramen2.webp'],says:['ずるずる','うまっ！']}};
  Object.values(ACTS).forEach(a=>a.frames.forEach(f=>{const i=new Image();i.src=f;}));
  const actsHTML=(id,lat,lng)=>{const sp=specialOf(id);if(!sp||sp.flying)return '';return `<div class="sprite-acts"><div class="sprite-acts-head">コマンド</div>${Object.entries(ACTS).map(([k,a])=>`<button class="sprite-act" data-action="sprite-act" data-k="${k}" data-lat="${lat}" data-lng="${lng}">${a.label.replace(/を/,'を<br>')}</button>`).join('')}<a class="sprite-follow" href="https://x.com/getup117" target="_blank" rel="noopener">Xをフォロー<span aria-hidden="true">↗</span></a></div>`;};
  function playAct(k){const a=ACTS[k];if(!a)return;const pins=[...document.querySelectorAll('.leaflet-marker-icon .sprite-pin')].filter(el=>el.offsetParent);if(!pins.length)return;
    pins.forEach(img=>{clearInterval(img._actT);clearTimeout(img._actE);img._orig=img._orig||img.getAttribute('src');const box=img.parentElement;box.querySelector('.act-say')?.remove();const say=document.createElement('span');say.className='act-say';say.textContent=a.says[0];box.appendChild(say);
      let n=0;img.classList.add('is-acting');img.src=a.frames[0];img._actT=setInterval(()=>{n++;img.src=a.frames[n%2];if(n===4)say.textContent=a.says[1];},380);
      img._actE=setTimeout(()=>{clearInterval(img._actT);img.src=img._orig;img._orig=null;img.classList.remove('is-acting');say.remove();},3400);});}
  // 立ちキャラが、ほかのピンや吹き出しと重なったら空いている横へ歩いてよける（元の場所には足あと）。空きがなければ丸アイコンになる
  const WALK=[1,2,3,4].map(n=>`assets/walk/walk${n}.webp`);WALK.forEach(f=>{const i=new Image();i.src=f;});
  const STAND='assets/sprite-9501.webp';
  function avoidSprites(){
    if(!state.mapReady)return;const box=state.map.getContainer(),B=box.getBoundingClientRect();
    const sprites=[...box.querySelectorAll('.leaflet-marker-icon .sprite-pin')].filter(img=>!img.closest('.sprite-away'));
    sprites.forEach(img=>{
      const root=img.closest('.leaflet-marker-icon');if(!root)return;
      let mover=img.parentElement.classList.contains('sprite-mover')?img.parentElement:null;
      if(!mover){mover=document.createElement('span');mover.className='sprite-mover';img.before(mover);mover.appendChild(img);const foot=document.createElement('span');foot.className='sprite-foot';foot.setAttribute('aria-hidden','true');root.appendChild(foot);mover._dx=0;mover._dy=0;}
      if(img.classList.contains('is-acting'))return;
      // 元の位置での見た目の範囲（今ずれている分をもどして計算）
      const r=img.getBoundingClientRect(),cur={x:mover._dx||0,y:mover._dy||0},base={l:r.left-cur.x+6,t:r.top-cur.y+4,r:r.right-cur.x-6,b:r.bottom-cur.y-2};
      const obs=[];
      box.querySelectorAll('.leaflet-marker-icon').forEach(el=>{
        if(el===root||el.closest('.sprite-away')||el.offsetParent===null)return;
        const parts=el.querySelectorAll('.spot-pin,.spot-today');(parts.length?[...parts]:[el]).forEach(n=>{const q=n.getBoundingClientRect();if(q.width&&q.height)obs.push(q);});
      });
      const hit=(dx,dy)=>obs.some(q=>base.l+dx<q.right+3&&base.r+dx>q.left-3&&base.t+dy<q.bottom+3&&base.b+dy>q.top-3);
      const inside=(dx,dy)=>base.l+dx>B.left+4&&base.r+dx<B.right-4&&base.t+dy>B.top+4&&base.b+dy<B.bottom-4;
      let pick=null;
      if(!hit(0,0))pick=[0,0];
      else{const cands=[];[34,52,72,96,124].forEach(d=>{cands.push([-d,0],[d,0]);});[[-52,-26],[52,-26],[-52,26],[52,26],[0,-58],[-96,-30],[96,-30]].forEach(c=>cands.push(c));
        // 今いる側を優先（行ったり来たりしないように）
        cands.sort((a,b)=>(Math.sign(b[0])===Math.sign(cur.x)&&cur.x?1:0)-(Math.sign(a[0])===Math.sign(cur.x)&&cur.x?1:0));
        pick=cands.find(([dx,dy])=>!hit(dx,dy)&&inside(dx,dy))||null;}
      root.classList.toggle('sprite-crowded',!pick);
      if(!pick){if(!img._crowd){clearInterval(img._walkT);clearTimeout(img._walkE);img.classList.remove('is-walking','face-left');img._crowd=img.getAttribute('src');img.src=SPECIAL['9501'].avatar;mover.style.transitionDuration='0ms';mover.style.transform='';mover._dx=mover._dy=0;root.classList.remove('sprite-shifted');}return;}
      if(img._crowd){img.src=img._crowd;img._crowd=null;}
      const [dx,dy]=pick;root.classList.toggle('sprite-shifted',!!(dx||dy));
      if(dx===cur.x&&dy===cur.y)return;
      walkTo(img,mover,dx,dy);
    });
  }
  function walkTo(img,mover,dx,dy){
    const dist=Math.hypot(dx-(mover._dx||0),dy-(mover._dy||0)),ms=Math.max(350,Math.min(1400,dist*12)),left=dx<(mover._dx||0);
    mover._dx=dx;mover._dy=dy;clearInterval(img._walkT);clearTimeout(img._walkE);
    const canWalk=(img.getAttribute('src')||'').includes(STAND)||WALK.some(f=>(img.getAttribute('src')||'').includes(f));
    mover.style.transitionDuration=ms+'ms';mover.style.transform=`translate(${dx}px,${dy}px)`;
    if(!canWalk)return; // クリスマス衣装の日は歩かずにすべる
    let n=0;img.classList.add('is-walking');img.classList.toggle('face-left',left);img.src=WALK[0];
    img._walkT=setInterval(()=>{n++;img.src=WALK[n%4];},140);
    img._walkE=setTimeout(()=>{clearInterval(img._walkT);img.src=STAND;img.classList.remove('is-walking','face-left');},ms);
  }
  let avoidT=0;const queueAvoid=()=>{clearTimeout(avoidT);avoidT=setTimeout(avoidSprites,160);};
  const avatarUrl=id=>{const p=state.profiles.find(x=>x.id===id);const base=(window.BEYSPOT_CONFIG||{}).supabaseUrl;if(p&&p.avatar_ver&&base)return `${base}/storage/v1/object/public/avatars/${id}.webp?v=${p.avatar_ver}`;const sp=specialOf(id);return sp?sp.avatar:'';};
  const avatarHTML=(id,cls='avatar')=>{const u=avatarUrl(id);return u?`<span class="${cls} has-img"><img src="${u}" alt="" loading="lazy" decoding="async"></span>`:`<span class="${cls}">${esc(initial(nameFor(id)))}</span>`;};
  const ago = d => { const minutes = Math.max(0, Math.floor((Date.now()-Date.parse(d))/60000)); return minutes < 1 ? 'たった今' : minutes+'分前'; };
  function at(day, hour) { const d=new Date(); d.setDate(d.getDate()+day); d.setHours(hour,0,0,0); return d.toISOString(); }
  function seedDemo() {
    return {
      profiles: [
        {id:'sample1',display_name:'カイ',battle_ready:true,stadium_status:'owned'},
        {id:'sample2',display_name:'コマ好き',stadium_status:'not_owned'},
        {id:'sample3',display_name:'Xブレーダー',stadium_status:'store'},
        {id:'demo-me',display_name:'あなた',stadium_status:'unset'}
      ],
      positions: [
        {user_id:'sample1',lat:35.6998,lng:139.7709,precision:'exact'},
        {user_id:'sample2',lat:35.697,lng:139.7021,precision:'exact'},
        {user_id:'sample3',lat:35.662,lng:139.6654,precision:'exact'}
      ].map(p=>({...p,updated_at:iso(),expires_at:new Date(Date.now()+3600000).toISOString()})),
      events: [
        {id:'sample-event-today-'+dateYMD(new Date()),user_id:'sample2',title:'初心者歓迎のフリーバトル',place_name:'新宿駅東口周辺（架空の会場）',lat:35.6914,lng:139.7018,starts_at:at(0,18),ends_at:at(0,24),stadium_plan:'store',details:'初対戦の方も気軽にどうぞ。※試用版の架空の予定です。'},
        {id:'sample-event-1',user_id:'sample1',title:'秋葉原でフリーバトル',place_name:'秋葉原駅周辺',lat:35.6984,lng:139.7731,starts_at:at(1,18),ends_at:at(1,20),details:'初心者歓迎！ 気軽に対戦しましょう。※試用版の架空の予定です。'},
        {id:'sample-event-2',user_id:'sample3',title:'週末ベイ交流会',place_name:'新宿駅周辺',lat:35.6903,lng:139.7005,starts_at:at(3,14),ends_at:at(3,17),details:'対戦相手募集中。※試用版の架空の予定です。'}
      ], rsvps: []
    };
  }
  function readDemo() {
    const saved=storage.get(DEMO_KEY,null);
    if (!saved || !['profiles','positions','events','rsvps'].every(k=>Array.isArray(saved[k]))) return seedDemo();
    const fresh=seedDemo();
    for (const profile of fresh.profiles) {
      const index = saved.profiles.findIndex(existing => existing.id === profile.id);
      if (index < 0) saved.profiles.push(profile);
      else saved.profiles[index] = { ...profile, ...saved.profiles[index] };
    }
    saved.positions=saved.positions.filter(p=>p.user_id==='demo-me').concat(fresh.positions);
    const alive=saved.events.filter(e=>!e.id.startsWith('sample-event-') || Date.parse(e.ends_at)>Date.now());
    for(const sample of fresh.events){
      const family=sample.id+'-';
      if(alive.some(e=>e.id===sample.id || e.id.startsWith(family)))continue;
      // Legacy samples keep their IDs and dates. A replacement is a new meeting.
      if(!sample.id.includes('today') && saved.events.length)
        sample.id=family+dateYMD(new Date(sample.starts_at));
      alive.push(sample);
    }
    saved.events=alive;
    const ids=new Set(alive.map(e=>e.id));
    saved.rsvps=saved.rsvps.filter(r=>ids.has(r.event_id));
    return saved;
  }
  let demo=readDemo(), savedConnection=storage.get(CONFIG_KEY,null);
  const state = {
    mode:'demo', tab:'now', filter:'all', listQueries:{now:'',plans:''}, sb:null, user:null, authSub:null,
    profiles:[], positions:[], events:[], rsvps:[], map:null, mapReady:false, markers:[],
    pickMode:null, draft:null, chosen:null, share:null, geowatch:null, expiry:null,
    stopFailed:false, loading:false, error:'', status:'', connected:false, refreshTimer:null,
    request:0, revision:0, lastHits:[], searchAt:0, searchCache:{}, searchRequest:0,
    renderKey:'', sheetCollapsed:false, previousFocus:null, confirmResolve:null,
    lastPosition:0, lastPush:0, freshRequest:false, selected:null, selectedMarker:null,
    mapSearchRequest:0, mapHits:[], tileLoaded:0, tileErrors:0, selectedEventId:null,
    areas:[], battles:[], traces:[], visits:[], visitsReady:false, bspots:[], bspotsReady:false, bspotsSample:false, bspotShow:{free:true,paid:true,paused:true,gone:false}, power:[], slots:[], powerResults:[], powerReady:false, bspotEdits:[], doneMatches:[], titles:null, rankArea:'', extras:false, battleDraft:null, seenBumped:false, knownRequests:null
  };
  const shares=C.createShareQueue();
  const selfId=()=>state.mode==='demo'?'demo-me':state.user?.id;
  const logged=()=>state.mode==='demo'||!!state.user;
  const nameFor=id=>state.profiles.find(p=>p.id===id)?.display_name||'ブレーダー';
  const selfName=()=>nameFor(selfId());
  // ---- 出没エリア・対戦記録（2026-11-20） ----
  const AREA_MAX=3, AREA_STALE_MS=30*86400000, REQUEST_DAYS=14;
  const tagFor=id=>state.profiles.find(p=>p.id===id)?.tag||'';
  const fullName=id=>nameFor(id)+(tagFor(id)?'#'+tagFor(id):'');
  // ---- 称号（2026-12-03） ----
  const T=window.BeyTitles;
  const earnedOf=id=>state.titles?.earned.get(id)||new Set();
  const wornTitle=id=>{const k=state.profiles.find(p=>p.id===id)?.title;return k&&T?.BY[k]&&earnedOf(id).has(k)?T.BY[k]:null;};
  // カードに出す称号：本人が選んだもの。選んでいなければ持っている中で一番レアなもの（同じならリストの後ろ＝むずかしいほう）
  const cardTitle=id=>{const w=wornTitle(id);if(w)return w;if(!T?.LIST)return null;const got=earnedOf(id);let best=null,bi=-1;T.LIST.forEach((t,i)=>{if(!got.has(t.key))return;const sc=(t.rare?1000:0)+i;if(sc>bi){bi=sc;best=t;}});return best;};
  const titleChip=(id,cls='title-chip')=>{const t=wornTitle(id);return t?`<span class="${cls}${t.rare?' is-rare':''}">${esc(t.name)}</span>`:'';};
  const meters=(a,b)=>{const R=6371000,r=x=>x*Math.PI/180,dLat=r(b.lat-a.lat),dLng=r(b.lng-a.lng);const h=Math.sin(dLat/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.sqrt(h));};
  const RESULT_TEXT={win:'勝ち',lose:'負け',draw:'引き分け'};
  const flipResult=r=>r==='win'?'lose':r==='lose'?'win':'draw';
  // 自分から見た結果に直す（相手が登録した記録は勝ち負けとスコアを入れかえる）
  function battleView(b,me=selfId()){
    const mineSide=b.reporter===me;
    return {result:mineSide?b.result:flipResult(b.result),my:mineSide?b.my_score:b.their_score,their:mineSide?b.their_score:b.my_score,
      other:mineSide?b.opponent:b.reporter,otherName:b.status==='memo'?b.opponent_name:fullName(mineSide?b.opponent:b.reporter)};
  }
  function recordOf(userId){
    const r={win:0,lose:0,draw:0};
    for(const b of state.battles){if(b.status!=='confirmed'||(b.reporter!==userId&&b.opponent!==userId))continue;r[battleView(b,userId).result]++;}
    r.total=r.win+r.lose+r.draw;return r;
  }
  const recordText=r=>`${r.win}勝${r.lose}敗${r.draw?r.draw+'分':''}`;
  const scoreText=v=>(v.my??'')!==''&&v.my!==null&&v.their!==null&&v.their!==undefined?` ${v.my}-${v.their}`:'';
  const myAreas=()=>state.areas.filter(a=>a.user_id===selfId());
  // 同じ場所を自分の出没エリアにするボタン（名前と位置をそのまま引きつぐ）
  function copyAreaBtn(name,lat,lng){if(!(state.extras&&state.mode==='live')||!C.validPoint({lat,lng}))return '';const p={lat:Number(lat),lng:Number(lng)};if(selfId()&&myAreas().some(a=>meters(a,p)<SPOT_JOIN_M))return '';return `<button class="tiny-btn" data-action="area-copy" data-name="${esc(name||'')}" data-lat="${p.lat}" data-lng="${p.lng}">自分も出没エリアにする</button>`;}
  const areaStale=a=>Date.now()-Date.parse(a.seen_at||a.created_at)>AREA_STALE_MS;
  const incomingRequests=()=>state.battles.filter(b=>b.status==='pending'&&b.opponent===selfId()&&Date.now()-Date.parse(b.created_at)<REQUEST_DAYS*86400000);
  const myBattles=()=>state.battles.filter(b=>b.reporter===selfId()||(b.opponent===selfId()&&b.status==='confirmed')).sort((a,b)=>b.played_at.localeCompare(a.played_at));
  // ===== 戦闘力 =====
  const POWER_DESC='戦闘力は、対戦結果から見た今の強さの目安。格上に勝つと大きく上がり、格上に負けても下がるのは少しです。';
  const SAME_DAY_MSG='今日はこの相手との戦闘力対象戦を登録済みです。戦績には残ります';
  const powerOf=id=>state.power.find(p=>p.user_id===id);
  const pubPower=id=>{const s=powerOf(id);return s&&s.calibrated?s:null;};
  const isResting=s=>!!s&&!!s.last_rated_at&&Date.now()-Date.parse(s.last_rated_at)>90*864e5;
  const todayJST=()=>new Date(Date.now()+9*3600e3).toISOString().slice(0,10);
  const slotToday=other=>state.slots.some(x=>x.day===todayJST()&&(x.a===other||x.b===other));
  const winGain=(me,opp)=>Math.min(opp,Math.round(24*(1-1/(1+10**((opp-me)/400)))));
  const powerVal=id=>powerOf(id)?.rating??1500;
  function powerShort(id){
    if(!state.powerReady)return '';const s=powerOf(id);
    return `戦闘力 ${powerVal(id)}${isResting(s)?'・休止中':''}`;
  }
  function chanceHTML(other){
    if(!state.powerReady||!state.user||other===selfId())return '';
    if(slotToday(other))return '';
    const mine=powerVal(selfId()),best=powerOf(selfId())?.best??null,after=mine+winGain(mine,powerVal(other));
    return `<div class="power-chance">勝てば <b>${after}</b>${best!=null&&after>best?' <span class="best-chance">自己最高更新のチャンス！</span>':''}</div>`;
  }
  function rivalHTML(other){
    if(!state.extras||!state.user||other===selfId()||state.mode!=='live')return '';
    const me=selfId();let w=0,l=0,d=0;
    for(const b of state.battles){if(b.status!=='confirmed')continue;if(!((b.reporter===me&&b.opponent===other)||(b.reporter===other&&b.opponent===me)))continue;const r=battleView(b).result;if(r==='win')w++;else if(r==='lose')l++;else d++;}
    if(!w&&!l&&!d)return '<div class="rival-line">まだ対戦していないブレーダー</div>';
    return `<div class="rival-line">あなたは${w}勝${l}敗${d?d+'分':''}</div>`;
  }
  function rankList(){
    const known=new Set(state.profiles.map(p=>p.id));
    const list=state.power.filter(s=>(s.calibrated||s.joined)&&!isResting(s)&&known.has(s.user_id)).sort((a,b)=>b.rating-a.rating);
    let rank=0,prev=null;list.forEach((s,i)=>{if(s.rating!==prev){rank=i+1;prev=s.rating;}s.rank=rank;});return list;
  }
  function powerAccountHTML(){
    if(!state.powerReady||state.mode!=='live')return '';
    const s=powerOf(selfId());
    const head=!state.user?'':`戦闘力 <b>${powerVal(selfId())}</b>${s?.best!=null?`｜自己最高 ${s.best}`:''}${isResting(s)?' <span class="pill">休止中</span>':''}`;
    const all=rankList(),areas=state.user?myAreas():[],area=areas.find(a=>a.id===state.rankArea);
    const list=area?all.filter(r=>state.areas.some(a=>a.user_id===r.user_id&&meters(a,area)<1500)):all;
    const rows=list.slice(0,50).map(r=>`<button type="button" class="rank-row${r.user_id===selfId()?' is-me':''}" data-action="open-player" data-id="${esc(r.user_id)}"><span class="rank-no">${area?'全体':''}${r.rank}位</span>${avatarHTML(r.user_id,'rank-av')}<span class="rank-name"><span class="rank-nm">${esc(fullName(r.user_id))}</span>${titleChip(r.user_id,'rank-title')}</span><span class="rank-power">${r.rating}</span></button>`).join('');
    const inRank=!!s&&(s.calibrated||s.joined);
    const joinBtn=state.user&&!inRank?'<button class="btn primary wide" style="margin-top:12px" data-action="join-ranking">ランキングに参加</button>':'';
    return `${head?`<div class="setting-card"><div class="section-title">あなたの戦闘力</div><p class="power-head">${head}</p>${joinBtn}</div>`:''}<div class="setting-card">
      <div class="rank-top"><strong>順位</strong>${areas.length?`<select id="rankArea" aria-label="順位の絞り込み"><option value="">全体</option>${areas.map(a=>`<option value="${esc(a.id)}"${a.id===state.rankArea?' selected':''}>${esc(a.name)}によくいる人</option>`).join('')}</select>`:''}</div>
      <div class="rank-list">${rows||'<p class="hint">まだ順位に載っている人はいません。</p>'}</div></div>`;
  }
  // 対戦結果の演出（自分の分だけ・一度だけ）
  const seenKey=()=>'beyradar-power-seen-'+selfId();
  function checkPowerResults(){
    if(!state.powerReady||!state.user)return;
    const raw=storage.get(seenKey(),null),seen=new Set(Array.isArray(raw)?raw:[]);
    const fresh=state.powerResults.filter(r=>!seen.has(r.battle_id)&&Date.now()-Date.parse(r.confirmed_at)<14*864e5);
    state.powerResults.forEach(r=>seen.add(r.battle_id));storage.set(seenKey(),[...seen].slice(-500));
    if(raw===null)return; // 初回は過去分を出さない
    for(const r of fresh.slice().reverse()){
      const name=nameFor(r.opponent);
      if(r.won)queuePower(r.upset?'格上撃破！':'勝利！',`戦闘力 ${r.before} → <b class="power-big">${r.after}</b>${r.new_best?'<div class="best-new">自己最高更新！</div>':''}`);
      else queuePower(`今回は${esc(name)}さんの勝利`,`<details class="power-detail"><summary>対戦の詳細</summary>戦闘力 ${r.before} → ${r.after}（−${r.before-r.after}）</details>`);
    }
  }
  const powerQueue=[];
  function queuePower(title,body){powerQueue.push({title,body});if(!$('powerOverlay').classList.contains('open'))nextPower();}
  function nextPower(){const q=powerQueue.shift();if(!q){closeModal('power');return;}$('powerTitle').innerHTML=q.title;$('powerBody').innerHTML=q.body;openModal('power');}
  function profileBadges(userId) {
    const profile = state.profiles.find(person => person.id === userId) || {};
    const stadium = STADIUM_OPTIONS[profile.stadium_status] || STADIUM_OPTIONS.unset;
    const worn = cardTitle(userId);
    const rec=state.extras?recordOf(userId):{total:0};
    const pw=powerShort(userId);
    return `<div class="profile-badges">${pw?`<span class="profile-badge power-badge">${esc(pw)}</span>`:''}${rec.total?`<span class="profile-badge record-badge">戦績 ${recordText(rec)}</span>`:''}${profile.battle_ready?'<span class="profile-badge ready-badge">対戦歓迎</span>':''}${state.extras&&state.mode==='live'?`<button type="button" class="profile-badge player-link" data-action="open-player" data-id="${esc(userId)}">プロフィール ›</button>`:''}<span class="profile-badge stadium-badge">スタジアム · ${esc(stadium)}</span>${worn?`<span class="profile-badge rank-badge title-badge-line${worn.rare?' is-rare':''}">称号 · ${esc(worn.name)}</span>`:''}</div>`;
  }
  function profileOptions(options, selectedValue) {
    return Object.entries(options).map(([value, label]) =>
      `<option value="${value}"${value === selectedValue ? ' selected' : ''}>${esc(label)}</option>`
    ).join('');
  }
  function participantInfo(event) {
    const participants = attendees(event);
    if (participants.length < 2) return '';
    return `<details class="participant-details" data-event-participants="${esc(event.id)}"><summary>参加者の情報を見る（${participants.length}人）</summary><div class="participant-list">${participants.map(userId => `<div class="participant"><strong>${esc(nameFor(userId))}${userId === event.user_id ? '（主催）' : ''}</strong>${profileBadges(userId)}</div>`).join('')}</div></details>`;
  }
  const isMobile=()=>window.matchMedia('(max-width:800px)').matches;
  const savedSpots=()=>{const places=storage.get(SPOTS_KEY+':'+selfId(),[]);return Array.isArray(places)?places.filter(C.validPoint):[];};
  const placeKey=p=>Number(p.lat).toFixed(5)+','+Number(p.lng).toFixed(5);
  const viewing=()=>logged()||(state.mode==='live'&&!!state.sb);
  const activePeople=()=>viewing()?state.positions.filter(p=>C.validShare(p)):[];
  const activeEvents=()=>viewing()?state.events.filter(e=>Date.parse(e.ends_at)>Date.now()&&matchVisible(e)).sort((a,b)=>a.starts_at.localeCompare(b.starts_at)):[];
  const attendees=event=>[...new Set([event.user_id,...(event.mode==='match'&&event.partner&&!event.cancelled_at?[event.partner]:[]),...state.rsvps.filter(r=>r.event_id===event.id).map(r=>r.user_id)])];
  // ポップアップが開いているときは、通知をポップアップのすぐ上に出す（重ならない位置）
  function placeToast(){const t=$('toast'),m=document.querySelector('.modaloverlay.open .modal');
    if(m){const top=m.parentElement.getBoundingClientRect().top+m.offsetTop;if(top<140){t.style.bottom='auto';t.style.top='calc(env(safe-area-inset-top,0px) + 16px)';}else{t.style.top='auto';t.style.bottom=(innerHeight-top+12)+'px';}}else{t.style.top='';t.style.bottom='';}}
  function notify(message) {
    placeToast();$('toast').textContent=message; $('toast').classList.add('show');
    clearTimeout(state.toastTimer); state.toastTimer=setTimeout(()=>$('toast').classList.remove('show'),4200);
  }
  function sourceDemo() {
    state.profiles=demo.profiles.slice(); state.positions=demo.positions.slice();
    state.events=demo.events.slice(); state.rsvps=demo.rsvps.slice();
  }
  let demoLockDb;
  function lockDatabase(){
    if(!demoLockDb)demoLockDb=new Promise((resolve,reject)=>{
      const request=indexedDB.open('beybe-radar-write-lock',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('writes');
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    return demoLockDb;
  }
  async function updateDemo(change){
    function write(){
      const latest=readDemo();
      change(latest);
      storage.set(DEMO_KEY,latest);
      demo=latest;
      sourceDemo();
    }
    if(navigator.locks?.request)await navigator.locks.request(DEMO_KEY,write);
    else if(window.indexedDB){
      const db=await lockDatabase();
      await new Promise((resolve,reject)=>{
        const tx=db.transaction('writes','readwrite');
        tx.objectStore('writes').get(DEMO_KEY).onsuccess=()=>{
          try{write();}catch(error){tx.abort();reject(error);}
        };
        tx.oncomplete=resolve;
        tx.onabort=()=>reject(tx.error||Error('保存を完了できませんでした'));
      });
    }else write();
    render();
  }
  function setStatus(message='', bad=false) {
    state.error=bad?message:''; state.status=bad?'':message;
    const el=$('connectionStatus'); el.textContent=message;
    el.classList.toggle('bad',bad); el.hidden=!message;
  }
  // 地図：Mapboxのライトを「B 紺」の配色に塗りかえて使う（読めないときだけ、これまでのCARTOの地図）
  const MB_STYLE='mapbox://styles/mapbox/light-v11';
  const MB_PAL={land:'#e8ecee',water:'#c6d4dc',green:'#dbe4df',building:'#dbe1e5',road:'#ffffff',major:'#f6f8f9',edge:'#cdd5da',text:'#2f4a57',halo:'#f2f5f6'};
  function recolorMap(m,C){
    for(const l of m.getStyle().layers){const id=l.id,t=l.type;try{
      if(t==='background')m.setPaintProperty(id,'background-color',C.land);
      else if(t==='fill'&&/water/.test(id))m.setPaintProperty(id,'fill-color',C.water);
      else if(t==='line'&&/water/.test(id))m.setPaintProperty(id,'line-color',C.water);
      else if(t==='fill'&&/park|landuse|landcover|pitch|grass|wood|national/.test(id))m.setPaintProperty(id,'fill-color',C.green);
      else if(t==='fill'&&/building/.test(id))m.setPaintProperty(id,'fill-color',C.building);
      else if(t==='line'&&/road|street|bridge|tunnel/.test(id))m.setPaintProperty(id,'line-color',/case|outline/.test(id)?C.edge:/motorway|trunk|primary/.test(id)?C.major:C.road);
      else if(t==='symbol'){m.setPaintProperty(id,'text-color',C.text);m.setPaintProperty(id,'text-halo-color',C.halo);}
    }catch(e){}}
  }
  const loadJS=src=>new Promise((ok,ng)=>{const t=document.createElement('script');t.src=src;t.onload=ok;t.onerror=ng;document.head.appendChild(t);});
  async function addMapbox(){
    const v='v3.10.0';if(!document.querySelector('link[data-mb]')){const l=document.createElement('link');l.rel='stylesheet';l.href=`https://api.mapbox.com/mapbox-gl-js/${v}/mapbox-gl.css`;l.dataset.mb='1';document.head.appendChild(l);}
    if(!window.mapboxgl)await loadJS(`https://api.mapbox.com/mapbox-gl-js/${v}/mapbox-gl.js`);
    if(!L.mapboxGL)await loadJS('vendor/leaflet-mapbox-gl.js');
    if(!window.mapboxgl||!L.mapboxGL)throw Error('mapbox');
    const gl=L.mapboxGL({accessToken:config.mapboxToken,style:MB_STYLE,language:'ja',pitch:0}).addTo(state.map);
    const m=gl.getMapboxMap();let ok=false;m.on('style.load',()=>recolorMap(m,MB_PAL));m.on('load',()=>{ok=true;state.tileLoaded++;$('mapLoadStatus').hidden=true;});
    await new Promise((res,rej)=>{const t=setTimeout(()=>{if(!ok){state.map.removeLayer(gl);rej(Error('mapbox timeout'));}else res();},9000);m.once('load',()=>{clearTimeout(t);res();});});m.on('error',e=>console.warn('mapbox',e&&e.error));
    {const lc=L.control({position:'bottomleft'});lc.onAdd=()=>{const d=L.DomUtil.create('div','mapboxgl-ctrl mb-logo');d.innerHTML='<a class="mapboxgl-ctrl-logo" href="https://www.mapbox.com/" target="_blank" rel="noopener" aria-label="Mapbox logo"></a>';return d;};lc.addTo(state.map);}
    state.map.attributionControl.addAttribution('&copy; <a href="https://www.mapbox.com/about/maps/">Mapbox</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
  }
  function initMap() {
    if (!window.L) { $('mapFallback').classList.add('show'); return; }
    state.map=L.map('map',{zoomControl:false}).setView(TOKYO,12);startSleigh();
    // たまり場の吹き出しは、地図を引いているときほど小さくする
    {const zc=()=>{const z=state.map.getZoom(),el=state.map.getContainer();el.classList.toggle('zoom-far',z<=10);el.classList.toggle('zoom-mid',z>10&&z<=12);};state.map.on('zoomend',zc);zc();state.map.on('zoomend moveend',queueAvoid);}
    if(config.mapboxToken){addMapbox().catch(()=>{addCarto();});}else addCarto();
    function addCarto(){
    const carto=!!config.cartoKey;
    const tiles=L.tileLayer(carto?'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key='+encodeURIComponent(config.cartoKey):(config.tileUrl||'https://tile.openstreetmap.org/{z}/{x}/{y}.png'), {
      attribution:carto?'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>':(config.tileAttribution||'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'),maxNativeZoom:carto?20:18,maxZoom:20
    }).addTo(state.map);
    tiles.on('tileload',()=>{state.tileLoaded++;$('mapLoadStatus').hidden=true;});
    tiles.on('tileerror',()=>{if(++state.tileErrors>=4&&!state.tileLoaded&&!state.tileFallback){state.tileFallback=true;state.tileErrors=0;tiles.setUrl('https://tile.openstreetmap.org/{z}/{x}/{y}.png');tiles.options.maxNativeZoom=19;state.map.attributionControl.addAttribution('&copy; OpenStreetMap');return;}if(state.tileErrors>=4&&!state.tileLoaded){$('mapLoadStatus').textContent='地図を読み込めません。インターネット接続を確認してください。';$('mapLoadStatus').hidden=false;}});
    }
    L.control.zoom({position:'topright'}).addTo(state.map);
    // スマホ：タップでは何もしない／ダブルタップで拡大／長押しでピン（地図アプリと同じ操作）
    {const box=state.map.getContainer();let t=null,lastTouch=0,prev=null,noDbl=0;
      const onUI=e=>e.target.closest('.leaflet-marker-icon,.leaflet-control,.leaflet-popup,.leaflet-interactive:not(.area-circle)');
      const pin=e=>{const ll=state.map.mouseEventToLatLng(e);chooseMapPoint({lat:ll.lat,lng:ll.lng},false);};
      box.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse')return;
        if(t){clearTimeout(t.timer);t.multi=true;return;}
        {const own=e.target.closest('[data-own]');if(own&&e.isPrimary&&!state.pickMode){const key=own.getAttribute('data-own');
          t={id:e.pointerId,x:e.clientX,y:e.clientY,t:Date.now(),own:true};
          t.timer=setTimeout(()=>{if(!t||t.multi)return;t.held=true;state.heldAt=Date.now();navigator.vibrate?.(15);editOwn(key);},500);return;}}
        if(onUI(e))return;
        t={id:e.pointerId,x:e.clientX,y:e.clientY,t:Date.now(),multi:!e.isPrimary,onArea:!!e.target.closest('.area-circle')};
        const ev={clientX:e.clientX,clientY:e.clientY};
        t.timer=setTimeout(()=>{if(!t||t.multi)return;t.held=true;state.heldAt=Date.now();navigator.vibrate?.(15);pin(ev);},500);});
      box.addEventListener('pointermove',e=>{if(t&&e.pointerId===t.id&&Math.hypot(e.clientX-t.x,e.clientY-t.y)>10){clearTimeout(t.timer);t.moved=true;}});
      const end=e=>{const s=t;if(!s||e.pointerId!==s.id)return;clearTimeout(s.timer);t=null;lastTouch=Date.now();
        if(s.own||e.type!=='pointerup'||s.multi||s.moved||s.held||Date.now()-s.t>450)return;
        if(s.onArea)return;
        if(state.pickMode){pin(e);return;}
        const now=Date.now();
        if(prev&&now-prev.t<320&&Math.hypot(e.clientX-prev.x,e.clientY-prev.y)<40){clearTimeout(prev.timer);prev=null;noDbl=now;
          state.map.setZoomAround(state.map.mouseEventToContainerPoint(e),state.map.getZoom()+1);return;}
        prev={t:now,x:e.clientX,y:e.clientY,timer:setTimeout(()=>{prev=null;if(state.selected||!$('mapInfo').hidden)closePlace();},330)};};
      box.addEventListener('pointerup',end);box.addEventListener('pointercancel',end);
      box.addEventListener('dblclick',e=>{if(Date.now()-noDbl<700)e.stopPropagation();},true);
      box.addEventListener('contextmenu',e=>{if(Date.now()-lastTouch<1500||e.pointerType==='touch')e.preventDefault();},true);
      state.map.on('click',e=>{if(Date.now()-lastTouch<800)return;chooseMapPoint({lat:e.latlng.lat,lng:e.latlng.lng},false);});}
    state.mapReady=true;
  }
  function radarScan(pt,showList){
    if(!state.mapReady||!pt)return;
    document.querySelector('.radar-scan')?.remove();hideRadar();
    const wrap=document.querySelector('.map-wrap'),c=state.map.latLngToContainerPoint([pt.lat,pt.lng]);
    const R=Math.round(Math.min(160,wrap.clientWidth*0.42)),T=1400,me=selfId(),hits=new Map();
    const cands=activePeople().filter(p=>p.user_id!==me).map(p=>({id:p.user_id,lat:p.lat,lng:p.lng,kind:'now'})).concat(state.extras?state.areas.filter(a=>a.user_id!==me&&C.validPoint(a)).map(a=>({id:a.user_id,lat:a.lat,lng:a.lng,kind:'area',place:a.name})):[]);
    const el=document.createElement('div');el.className='radar-scan';el.style.cssText=`left:${c.x-R}px;top:${c.y-R}px;width:${R*2}px;height:${R*2}px`;
    let blips='';
    cands.forEach(p=>{const q=state.map.latLngToContainerPoint([p.lat,p.lng]),dx=q.x-c.x,dy=q.y-c.y;if(Math.hypot(dx,dy)>R*0.92)return;
      const d=meters(pt,p),old=hits.get(p.id);if(!old||d<old.d)hits.set(p.id,{...p,d});
      const ang=(Math.atan2(dx,-dy)*180/Math.PI+360)%360;blips+=`<img class="scan-blip" src="assets/scan-blip.png" alt="" style="left:${R+dx}px;top:${R+dy}px;animation-delay:${Math.round(ang/360*T)}ms">`;});
    el.innerHTML=`<img class="scan-bg" src="assets/scan-radar.jpg" alt=""><div class="scan-sweep"></div>${blips}`;
    const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(!reduce)wrap.appendChild(el);
    setTimeout(()=>{el.classList.add('done');setTimeout(()=>el.remove(),500);
      if(!showList){return;}
      const list=[...hits.values()].sort((a,b)=>a.d-b.d).slice(0,6),dist=d=>d>=1000?(d/1000).toFixed(1)+'km':Math.round(d/10)*10+'m';
      $('radarList').innerHTML=list.length?list.map(h=>`<button class="radar-row" data-action="go-point" data-lat="${h.lat}" data-lng="${h.lng}"><span class="radar-dot${h.kind==='area'?' is-area':''}"></span><span class="radar-name">${esc(fullName(h.id))}</span><span class="radar-dist">${dist(h.d)}${h.kind==='area'?'・出没エリア':''}${powerShort(h.id)?'・'+esc(powerShort(h.id)):''}</span></button>`).join(''):'<p class="hint">近くには誰もいないみたい。地図を縮小してもう一度探してみて。</p>';
      $('radarCount').textContent=list.length?`${hits.size}人`:'0人';
      $('radarResult').hidden=false;document.body.classList.add('radar-open');},reduce?0:T+250);
  }
  function pinIntoView(){if(!state.selected||!state.mapReady)return;const pt=state.map.latLngToContainerPoint([state.selected.lat,state.selected.lng]),limit=state.map.getSize().y-$('selectedPlace').offsetHeight-60;if(pt.y>limit)state.map.panBy([0,pt.y-limit],{animate:true});}
  function goMyLocation(){
    if(!navigator.geolocation||!window.isSecureContext){notify('この開き方では現在地を使えません');return;}
    navigator.geolocation.getCurrentPosition(p=>{const ll=[p.coords.latitude,p.coords.longitude];if(!state.mapReady)return;
      if(!state.meDot){state.meDot=L.circleMarker(ll,{radius:8,weight:3,color:'#fff',fillColor:'#1a73e8',fillOpacity:1,interactive:false}).addTo(state.map);state.meHalo=L.circle(ll,{radius:p.coords.accuracy||30,weight:0,fillColor:'#1a73e8',fillOpacity:.12,interactive:false}).addTo(state.map);state.meDot.bindTooltip('自分にだけ表示',{permanent:true,direction:'top',offset:[0,-10],className:'me-only-tip'});}
      else{state.meDot.setLatLng(ll);state.meHalo.setLatLng(ll).setRadius(p.coords.accuracy||30);}
      if(isMobile())setSheet(true);state.map.flyTo(ll,Math.max(state.map.getZoom(),16),{duration:.5});notify('この位置情報（青い点）は、あなたにしか見えません。');},
      ()=>notify('現在地を取得できません。位置情報の許可を確認してください'),{enableHighAccuracy:true,timeout:15000,maximumAge:10000});
  }
  function hideRadar(){$('radarResult').hidden=true;document.body.classList.remove('radar-open');}
  function ping(ctx,t,f){const o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';o.frequency.setValueAtTime(f,t);o.frequency.exponentialRampToValueAtTime(f*1.5,t+0.08);g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(0.25,t+0.01);g.gain.exponentialRampToValueAtTime(0.0001,t+0.35);o.connect(g).connect(ctx.destination);o.start(t);o.stop(t+0.4);}
  function radarHere(){
    if(!state.mapReady)return;closePlace();hideRadar();if(isMobile())setSheet(true);
    const ll=state.map.getCenter(),pt={lat:ll.lat,lng:ll.lng},me=selfId(),T=1800,now=Date.now();
    // 一番近くの人（いまいる人・出没エリア）が入るところまで範囲を広げる
    const pool=activePeople().filter(p=>p.user_id!==me).concat(state.extras?state.areas.filter(a=>a.user_id!==me&&C.validPoint(a)):[]);
    const nearest=pool.reduce((m,o)=>{const d=meters(pt,o);return !m||d<m.d?{lat:o.lat,lng:o.lng,d}:m;},null);
    const STEPS=[500,1000,2000,5000,10000,20000,50000,100000,300000,1000000,3000000];
    const RANGE=nearest?(STEPS.find(r=>r>=nearest.d*1.15)||STEPS[STEPS.length-1]):2000;
    let ctx=null;try{ctx=new (window.AudioContext||window.webkitAudioContext)();}catch{}
    const near=new Map(),add=(o)=>{const d=meters(pt,o);if(d>RANGE)return;const old=near.get(o.key);if(!old||d<old.d)near.set(o.key,{...o,d});};
    activePeople().filter(p=>p.user_id!==me).forEach(p=>add({key:'n'+p.user_id,id:p.user_id,lat:p.lat,lng:p.lng,kind:'now'}));
    (state.extras?state.areas:[]).filter(a=>a.user_id!==me&&C.validPoint(a)).forEach(a=>add({key:'a'+a.user_id,id:a.user_id,lat:a.lat,lng:a.lng,kind:'area'}));
    const nowIds=new Set([...near.values()].filter(h=>h.kind==='now').map(h=>h.id));
    (state.traces||[]).filter(t=>t.user_id!==me&&!nowIds.has(t.user_id)).forEach(t=>add({key:'t'+t.user_id,id:t.user_id,lat:t.lat,lng:t.lng,kind:'trace',at:Date.parse(t.seen_at)}));
    const hits=[...near.values()],S=Math.min(window.innerWidth-36,380),Rpx=S/2-14;
    const lab=d=>d>=1000?(d/1000).toFixed(1)+'km':Math.round(d/10)*10+'m';
    const blips=hits.map(h=>{const dx=meters(pt,{lat:pt.lat,lng:h.lng})*(h.lng<pt.lng?-1:1),dy=meters(pt,{lat:h.lat,lng:pt.lng})*(h.lat<pt.lat?1:-1);
      const x=S/2+dx/RANGE*Rpx,y=S/2+dy/RANGE*Rpx,ang=(Math.atan2(dx,-dy)*180/Math.PI+360)%360;h.delay=ang/360*T;
      return `<div class="big-blip k-${h.kind}" style="left:${x}px;top:${y}px;animation-delay:${Math.round(h.delay)}ms">${h.kind==='trace'?'':`<span>${esc(nameFor(h.id))}</span>`}</div>`;}).join('');
    const ov=document.createElement('div');ov.className='radar-overlay';
    ov.innerHTML=`<div class="big-radar" style="width:${S}px;height:${S}px"><img src="assets/scan-radar.jpg" alt=""><div class="big-sweep"></div><span class="big-center"></span>${blips}<span class="big-range">${RANGE>=1000?RANGE/1000+'km':RANGE+'m'}</span></div>`;
    document.body.appendChild(ov);
    if(ctx)hits.forEach(h=>ping(ctx,ctx.currentTime+0.15+h.delay/1000,h.kind==='trace'?700:h.kind==='area'?900:1200));
    if(!hits.length&&ctx)ping(ctx,ctx.currentTime+T/1000,500);
    setTimeout(()=>{ov.classList.add('done');setTimeout(()=>{ov.remove();ctx?.close?.();},450);showRadarResult(hits,now);
      if(nearest)requestAnimationFrame(()=>{const sz=state.map.getSize(),bottom=($('radarResult').hidden?0:$('radarResult').offsetHeight)+40,b=L.latLng(pt.lat,pt.lng).toBounds(nearest.d*2.4+60);
        const z=state.map.getBoundsZoom(b,false,L.point(40,40+bottom));if(z<state.map.getZoom()){state.map.setView([pt.lat,pt.lng],z,{animate:false});if(isMobile())state.map.panBy([0,bottom/2],{animate:false});}});},T+700);
  }
  function showRadarResult(hits,now){
    const live=hits.filter(h=>h.kind!=='trace').sort((a,b)=>a.d-b.d),tr=hits.filter(h=>h.kind==='trace');
    const ago=t=>{const m=Math.max(1,Math.round((now-t)/60000));return m<60?`${m}分前`:m<1440?`${Math.round(m/60)}時間前`:`${Math.round(m/1440)}日前`;};
    const lab=d=>d>=1000?(d/1000).toFixed(1)+'km':Math.round(d/10)*10+'m';
    let html=live.slice(0,6).map(h=>`<button class="radar-row" data-action="go-point" data-lat="${h.lat}" data-lng="${h.lng}"><span class="radar-dot${h.kind==='area'?' is-area':''}"></span><span class="radar-name">${esc(fullName(h.id))}</span><span class="radar-dist">${lab(h.d)}${h.kind==='area'?'・出没エリア':''}</span></button>`).join('');
    if(tr.length){const far=Math.max(...tr.map(h=>h.d)),last=Math.max(...tr.map(h=>h.at));html+=`<div class="radar-trace"><span class="radar-dot is-trace"></span><span>半径${lab(Math.max(500,Math.ceil(far/500)*500))}以内に、${tr.length}人の気配（最後は${ago(last)}）</span></div>`;}
    $('radarList').innerHTML=html||'<p class="hint">近くには誰もいないみたい。</p>';
    $('radarCount').textContent=live.length?`${live.length}人`:'';
    $('radarResult').hidden=false;document.body.classList.add('radar-open');
  }

  function chooseMapPoint(place, move) {
    const forEvent=state.pickMode==='event', forArea=state.pickMode==='area';
    endPick();
    if(forArea){openArea({lat:place.lat,lng:place.lng,name:place.name||''});return;}
    if (!forEvent) {selectPlace(place,move);return;}
    state.draft={...state.draft,lat:place.lat,lng:place.lng,place:venueName(state.draft.place,place.name),autoPlace:place.name||''};
    $('mapSearchResults').hidden=true;
    $('mapSearch').blur();
    restoreEvent();
  }
  function markerOptions(kind, label, mine=false,ready=false,uid=null) {
    const event=kind==='event',av=!event&&uid?avatarUrl(uid):'',sp=!event&&uid?specialOf(uid):null;
    const now=kind==='person'?'<span class="now-tag" aria-hidden="true">いまいる</span>':'';
    if(event&&uid){const a=avatarUrl(uid);return {icon:L.divIcon({className:'radar-hit event-hit',html:`<span class="event-pin" aria-hidden="true"><span class="event-face${a?' has-img':''}">${a?`<img src="${a}" alt="">`:esc(initial(nameFor(uid)))}</span></span>`,iconSize:[40,48],iconAnchor:[20,46],popupAnchor:[0,-42]}),title:label,alt:label};}
    if(sp)return {icon:L.divIcon({className:'radar-hit sprite-hit'+(sp.flying?' sprite-away':''),html:`${now}<img class="sprite-pin" src="${sp.sprite}"${sp.wide?' style="width:96px"':''} alt="" aria-hidden="true">`,iconSize:sp.wide?[96,54]:[44,54],iconAnchor:sp.wide?[48,52]:[22,52],popupAnchor:[0,-48]}),title:label,alt:label};
    const icon=L.divIcon({
      className:'radar-hit',
      html:`${now}<span aria-hidden="true" class="${event?'battle-pin':'radar-blip'}${mine?' is-mine':''}${ready?' is-ready':''}${av?' has-img':''}">${av?`<img src="${av}" alt="">`:''}</span>`,
      iconSize:[44,44],iconAnchor:event?[22,40]:[22,22],popupAnchor:[0,-17]
    });
    return {icon,title:label,alt:label};
  }
  function labelMarker(marker,label) {
    marker.getElement()?.setAttribute('aria-label',label);
  }
  // たまり場：出没エリアが2人以上重なる場所（同じ店名、または150m以内）を1つにまとめる
  const SPOT_JOIN_M=150,SPOT_NEAR_M=250,SPOT_TRACE_M=500;
  const normPlace=t=>String(t||'').replace(/[\s　()（）・]/g,'').toLowerCase();
  // 顔アイコンを吹き出しの中に重ねて並べる（たまり場・参加者のいる出没予定で共通）
  function facePile(faces,more){
    const n=faces.length+(more?1:0),PILE={1:[[0,0]],2:[[-12,0],[12,0]],3:[[-24,0],[0,0],[24,0]],4:[[-12,-11],[12,-11],[-12,11],[12,11]],5:[[-24,-11],[0,-11],[24,-11],[-12,11],[12,11]],6:[[-24,-11],[0,-11],[24,-11],[-24,11],[0,11],[24,11]]}[n],BOX={1:[60,54],2:[80,56],3:[104,56],4:[82,76],5:[106,78],6:[106,78]}[n];
    const pile=faces.map((id,k)=>`<span class="spot-slot" style="left:${BOX[0]/2+PILE[k][0]-17}px;top:${BOX[1]/2+PILE[k][1]-17}px;z-index:${10+k}">${avatarChip(id)}</span>`).join('')+(more?`<span class="spot-slot" style="left:${BOX[0]/2+PILE[5][0]-17}px;top:${BOX[1]/2+PILE[5][1]-17}px;z-index:16"><span class="spot-face spot-plus">+${more}</span></span>`:'');
    return {pile,BOX};
  }
  function spotList(){
    const list=state.extras?state.areas.filter(C.validPoint):[];
    const parent=list.map((_,i)=>i),find=i=>parent[i]===i?i:(parent[i]=find(parent[i]));
    for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
      const a=list[i],b=list[j],same=normPlace(a.name)&&normPlace(a.name)===normPlace(b.name)&&meters(a,b)<3000;
      if(same||meters(a,b)<SPOT_JOIN_M)parent[find(i)]=find(j);
    }
    const groups={};list.forEach((a,i)=>(groups[find(i)]=groups[find(i)]||[]).push(a));
    return Object.values(groups).map(g=>{
      const users=[...new Set(g.map(a=>a.user_id))];if(users.length<2)return null;
      const lat=g.reduce((t,a)=>t+a.lat,0)/g.length,lng=g.reduce((t,a)=>t+a.lng,0)/g.length;
      const count={};g.forEach(a=>{const n=String(a.name||'').trim();if(n)count[n]=(count[n]||0)+1;});
      const name=Object.keys(count).sort((x,y)=>count[y]-count[x]||x.length-y.length)[0]||'たまり場';
      const ids=g.map(a=>a.id).sort();
      return {key:'s'+ids[0],name,lat,lng,areas:g,users,fresh:g.some(a=>!areaStale(a))};
    }).filter(Boolean).sort((a,b)=>b.users.length-a.users.length);
  }
  const dayLabel=(ymd,i)=>{const d=new Date(ymd+'T00:00:00+09:00');return i===0?'今日':i===1?'明日':'日月火水木金土'[d.getDay()];};
  const nextDays=()=>Array.from({length:7},(_,i)=>new Date(Date.now()+9*3600e3+i*864e5).toISOString().slice(0,10));
  function spotVisits(sp){return state.visits.filter(v=>meters(v,sp)<SPOT_NEAR_M);}
  function avatarChip(id){const av=avatarUrl(id);return `<span class="spot-face${av?' has-img':''}" title="${esc(fullName(id))}">${av?`<img src="${av}" alt="">`:esc(initial(nameFor(id)))}</span>`;}
  function areaPop(a){const stale=areaStale(a),mine=a.user_id===selfId();return `<div class="popup-title">${esc(fullName(a.user_id))}${mine?'（あなた）':''}の出没エリア</div><div><strong>${esc(a.name)}</strong></div>${a.when_text?`<div>よくいる：${esc(a.when_text)}</div>`:''}${stale?'<div class="popup-muted">最近は来ていないかも</div>':''}${profileBadges(a.user_id)}${rivalHTML(a.user_id)}${chanceHTML(a.user_id)}${actsHTML(a.user_id,a.lat,a.lng)}${mine?`<button class="tiny-btn edit-own" data-action="edit-area" data-id="${esc(a.id)}">編集</button>`:copyAreaBtn(a.name,a.lat,a.lng)}`;}
  function spotPop(sp){
    const me=selfId(),days=nextDays(),vis=spotVisits(sp),now=activePeople().filter(p=>C.validPoint(p)&&meters(p,sp)<SPOT_NEAR_M).map(p=>p.user_id);
    const evs=activeEvents().filter(e=>C.validPoint(e)&&meters(e,sp)<SPOT_NEAR_M&&Date.parse(e.starts_at)<Date.now()+7*864e5);
    const recent=[...new Set((state.traces||[]).filter(t=>meters(t,sp)<SPOT_TRACE_M&&!now.includes(t.user_id)).map(t=>t.user_id))];
    const regulars=sp.users.slice().sort((a,b)=>(b===me)-(a===me));
    let h=`<div class="popup-title">${esc(sp.name)}</div><div class="spot-sub">たまり場・常連 ${sp.users.length}人</div>`;
    h+=`<div class="spot-faces">${regulars.map(id=>{const a=sp.areas.find(x=>x.user_id===id);return a?`<button type="button" class="spot-face-btn" data-action="spot-member" data-id="${esc(a.id)}" aria-label="${esc(fullName(id))}の出没エリア">${avatarChip(id)}</button>`:avatarChip(id);}).join('')}</div><div class="spot-names">${regulars.map(id=>esc(nameFor(id))+(id===me?'（あなた）':'')).join('、')}</div>`;
    if(now.length)h+=`<div class="spot-row"><strong>いまいる</strong> ${now.map(id=>esc(nameFor(id))).join('、')}</div>`;
    const plan=days.map((d,i)=>{const who=[...new Set(vis.filter(v=>v.day===d).map(v=>v.user_id))];return who.length?`<div class="spot-row"><strong>${dayLabel(d,i)}</strong> ${who.map(id=>esc(nameFor(id))).join('、')} が行くかも</div>`:'';}).join('');
    const evh=evs.map(e=>`<div class="spot-row"><strong>${esc(shortWhen(e))}</strong> ${esc(e.title)}（${esc(nameFor(e.user_id))}）</div>`).join('');
    h+=plan||evh?`<div class="spot-sec">今週</div>${plan}${evh}`:`<div class="spot-sec">今週</div><div class="popup-muted">まだ誰も予定を入れていません</div>`;
    if(recent.length)h+=`<div class="spot-sec">最近このへんに来た</div><div class="spot-row">${recent.slice(0,8).map(id=>esc(nameFor(id))).join('、')}</div>`;
    if(state.visitsReady){
      h+=`<div class="spot-sec">行くかも</div><div class="spot-days">${days.map((d,i)=>{const on=vis.some(v=>v.user_id===me&&v.day===d);return `<button class="spot-day${on?' on':''}" data-action="spot-go" data-id="${esc(sp.key)}" data-day="${d}" aria-pressed="${on}">${dayLabel(d,i)}</button>`;}).join('')}</div>`;
    }
    {const base=sp.areas.find(a=>a.name===sp.name)||sp.areas[0];const btn=copyAreaBtn(sp.name,base.lat,base.lng);if(btn)h+=`<div class="bspot-actions">${btn}</div>`;}
    return h;
  }
  async function toggleSpotVisit(key,day){
    const sp=spotList().find(x=>x.key===key);if(!sp||!state.sb)return;
    const mine=spotVisits(sp).filter(v=>v.user_id===selfId()&&v.day===day);
    const q=mine.length?state.sb.from('spot_visits').delete().in('id',mine.map(v=>v.id)).eq('user_id',selfId()):state.sb.from('spot_visits').insert({lat:sp.lat,lng:sp.lng,place_name:sp.name.slice(0,80),day});
    const {error}=await q;if(error)throw Error('保存できませんでした');
    await loadLive();notify(mine.length?'取り消しました':'「行くかも」を入れました');
  }
  // フリバスペース：スタジアムがあって遊べる場所（人とは切り離した場所の情報）
  const BSPOT_SAMPLE=()=>{const d=n=>new Date(Date.now()-n*864e5).toISOString();return [
    {id:'sample1',name:'（サンプル）ヤマダデンキLABI 渋谷店',lat:35.6606,lng:139.6976,equipment:'fixture',paid:false,price_note:'',status:'paused',paused_until:'2026-12-26',status_note:'クリスマス催事のため',confirmed_at:d(0)},
    {id:'sample2',name:'（サンプル）ボドゲカフェ 下北沢',lat:35.6616,lng:139.6680,equipment:'stadium',paid:true,price_note:'1時間500円',status:'open',confirmed_at:d(12)},
    {id:'sample3',name:'（サンプル）おもちゃ屋 池袋',lat:35.7300,lng:139.7110,equipment:'stadium',paid:false,price_note:'',status:'open',confirmed_at:d(40)},
    {id:'sample4',name:'（サンプル）閉店したホビーショップ',lat:35.6950,lng:139.7000,equipment:'stadium',paid:false,price_note:'',status:'gone',confirmed_at:d(5)}];};
  const TEMP_SAMPLE=()=>{const h=n=>new Date(Date.now()+n*3600e3).toISOString();return [
    {id:'tsample1',name:'（サンプル）荒川交流会',lat:35.7365,lng:139.7830,equipment:'stadium',paid:false,price_note:'',status:'open',memo:'スタジアム4台。初心者歓迎',starts_at:h(-1),ends_at:h(2)},
    {id:'tsample2',name:'（サンプル）夜のフリバ会 新宿',lat:35.6930,lng:139.7030,equipment:'stadium',paid:true,price_note:'参加費300円',status:'open',starts_at:h(4),ends_at:h(7)}];};
  const EQUIP={fixture:'公式什器あり',stadium:'スタジアムのみ'};
  const daysAgo=t=>{const d=Math.floor((Date.now()-Date.parse(t))/864e5);return d<=0?'今日':d===1?'昨日':`${d}日前`;};
  // 休止の「いつまで」を過ぎたら遊べる扱いに戻す（カードに未確認と出す）
  const bstatus=b=>b.status==='gone'?'gone':b.status==='paused'&&!(b.paused_until&&b.paused_until<todayJST())?'paused':'open';
  // 期間限定フリバ（2026-12-03）：ends_at があれば期間限定。地図に出すのは開催中だけ
  const isTemp=b=>!!b.ends_at,tempLive=b=>isTemp(b)&&Date.parse(b.starts_at)<=Date.now()&&Date.now()<Date.parse(b.ends_at),tempDone=b=>isTemp(b)&&Date.parse(b.ends_at)<=Date.now();
  const hm=t=>{const d=new Date(Date.parse(t)+9*3600e3);return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2,'0')}`;};
  const tDay=t=>{const ymd=new Date(Date.parse(t)+9*3600e3).toISOString().slice(0,10),td=todayJST(),tm=new Date(Date.now()+33*3600e3).toISOString().slice(0,10);if(ymd===td)return '今日';if(ymd===tm)return '明日';const d=new Date(ymd+'T00:00:00+09:00');return `${d.getMonth()+1}/${d.getDate()}（${'日月火水木金土'[d.getDay()]}）`;};
  const leftText=b=>{const m=Math.max(1,Math.round((Date.parse(b.ends_at)-Date.now())/6e4));return m<60?`あと${m}分`:`あと${Math.floor(m/60)}時間${m%60>=30?'半':''}`;};
  const soonText=b=>`${tDay(b.starts_at).replace(/（.）$/,'')} ${hm(b.starts_at)}〜`;
  const tempRange=b=>`${tDay(b.starts_at)} ${hm(b.starts_at)}〜${hm(b.ends_at)}`;
  const shownBspots=()=>state.bspots.filter(b=>{if(!C.validPoint(b)||!state.bspotShow[b.paid?'paid':'free'])return false;if(isTemp(b))return !tempDone(b);const st=bstatus(b);return st==='open'||state.bspotShow[st];});
  const SAFE_URL=/^https?:\/\/[^\s<>"']+$/i;
  const mdText=ymd=>{const d=new Date(ymd+'T00:00:00+09:00');return `${d.getMonth()+1}/${d.getDate()}`;};
  function bspotPop(b){
    const near=spotList().filter(sp=>meters(sp,b)<300);
    const st=bstatus(b);
    let h=`<div class="bspot-kicker">${isTemp(b)?'期間限定フリバ':'フリバスペース'}</div><div class="popup-title">${esc(b.name)}</div>`;
    if(isTemp(b))h+=`<div class="bspot-temp-time">${esc(tempRange(b))}${tempLive(b)?`<span>${leftText(b)}</span>`:tempDone(b)?'':'<span class="is-soon">これから</span>'}</div>`;
    if(st==='paused')h+=`<div class="bspot-status is-paused">休止中${b.paused_until?`（〜${mdText(b.paused_until)}）`:''}${b.status_note?`　${esc(b.status_note)}`:''}</div>`;
    else if(st==='gone')h+=`<div class="bspot-status is-gone">過去にあった場所（なくなった）</div>`;
    else if(b.status==='paused')h+=`<div class="bspot-status">休止は${mdText(b.paused_until)}まで。再開しているかも（未確認）</div>`;
    h+=`<div class="bspot-tags"><span class="bspot-tag ${b.equipment==='fixture'?'is-fixture':''}">${EQUIP[b.equipment]||''}</span><span class="bspot-tag${b.paid?' is-paidtag':''}">${b.paid?'有料':'無料'}${b.paid&&b.price_note?'・'+esc(b.price_note):''}</span></div>`;
    if(b.memo)h+=`<div class="bspot-memo">${esc(b.memo)}</div>`;
    if(b.confirmed_at&&!isTemp(b))h+=`<div class="popup-muted">最終確認：${daysAgo(b.confirmed_at)}</div>`;
    if(near.length)h+=`<div class="spot-sec">近くのたまり場</div>${near.map(sp=>`<div class="spot-row"><span class="spot-faces-inline">${sp.users.slice(0,5).map(avatarChip).join('')}</span> ${esc(sp.name)}・常連${sp.users.length}人</div>`).join('')}`;
    h+=`<div class="bspot-actions">${b.url&&SAFE_URL.test(b.url)?`<a class="tiny-btn bspot-site" href="${esc(b.url)}" target="_blank" rel="noopener noreferrer">公式サイト ↗</a>`:''}${tempDone(b)?'':`<button class="tiny-btn" data-action="bspot-event" data-id="${esc(b.id)}">ここに出没予定</button>`}${isTemp(b)?'':copyAreaBtn(b.name,b.lat,b.lng)}<button class="tiny-btn linklike" data-action="bspot-edit" data-id="${esc(b.id)}">情報を直す</button></div>`;
    if(state.bspotsSample)h+=`<div class="popup-muted">試作のサンプル表示です</div>`;
    return h;
  }
  function openBspot(b){
    if(state.bspotsSample)throw Error('試作のサンプル表示中です（DBの準備後に登録できます）');
    if(!state.bspotsReady)throw Error('まだ準備中です');
    if(!state.user)throw Error('ニックネームではじめると登録できます');
    state.bspotDraft={id:b.id||'',lat:Number(b.lat),lng:Number(b.lng)};
    $('bspotName').value=b.name&&!/^(地図で選んだ場所|現在地|選んだ場所)$/.test(b.name)?b.name:'';
    document.querySelector(`input[name="bspotEquip"][value="${b.equipment||'stadium'}"]`).checked=true;
    document.querySelector(`input[name="bspotPaid"][value="${b.paid?'paid':'free'}"]`).checked=true;
    $('bspotNote').value=b.price_note||'';$('bspotUrl').value=b.url||'';$('bspotMemo').value=b.memo||'';$('bspotNoteField').hidden=!b.paid;
    {const tmp=isTemp(b),newOne=!b.id;$('bspotTermField').hidden=!newOne;document.querySelector(`input[name="bspotTerm"][value="${tmp?'temp':'always'}"]`).checked=true;$('bspotTempFields').hidden=!tmp;
      const st=tmp?b.starts_at:new Date(Math.ceil((Date.now()+5*6e4)/18e5)*18e5).toISOString(),j=new Date(Date.parse(st)+9*3600e3).toISOString();
      $('bspotTempDate').value=j.slice(0,10);$('bspotTempDate').min=todayJST();$('bspotTempTime').value=j.slice(11,16);$('bspotTempHours').value=tmp?String(Math.round((Date.parse(b.ends_at)-Date.parse(b.starts_at))/36e5)||3):'3';}
    {const stv=b.status||'open';document.querySelector(`input[name="bspotStatus"][value="${stv}"]`).checked=true;$('bspotStatusField').hidden=!b.id;$('bspotPauseFields').hidden=stv!=='paused';$('bspotUntil').value=b.paused_until||'';$('bspotReason').value=b.status==='paused'?(b.status_note||''):'';$('bspotSame').hidden=!b.id;$('bspotDelete').hidden=!b.id;}
    if(isTemp(b))$('bspotStatusField').hidden=true;$('bspotDialogTitle').textContent=b.id?'フリバスペースの情報を直す':'フリバスペースを登録';$('bspotSave').textContent=b.id?'保存する':'登録する';
    closePlace();openModal('bspot');
  }
  async function saveBspot(){
    const d=state.bspotDraft;if(!d)return;
    const name=clean($('bspotName').value),equipment=document.querySelector('input[name="bspotEquip"]:checked')?.value,paid=document.querySelector('input[name="bspotPaid"]:checked')?.value==='paid',note=paid?clean($('bspotNote').value):'';
    if(!name)throw Error('場所の名前を入れてください');if(name.length>60||note.length>40)throw Error('入力できる文字数を超えています');
    const status=d.id?(document.querySelector('input[name="bspotStatus"]:checked')?.value||'open'):'open',until=status==='paused'?($('bspotUntil').value||null):null,reason=status==='paused'?clean($('bspotReason').value):'';
    if(reason.length>40)throw Error('理由は40文字までです');
    const memo=clean($('bspotMemo').value);if(memo.length>60)throw Error('メモは60文字までです');
    const url=clean($('bspotUrl').value);if(url&&(!SAFE_URL.test(url)||url.length>300))throw Error('公式サイトは https:// から始まるアドレスを入れてください');
    const rec={name,equipment,paid,price_note:note,status,paused_until:until,status_note:reason,url,memo};
    const old=d.id?state.bspots.find(x=>x.id===d.id):null,temp=d.id?isTemp(old||{}):document.querySelector('input[name="bspotTerm"]:checked')?.value==='temp';
    if(temp){if(!state.bspotTempReady)throw Error('期間限定はまだ準備中です');
      const date=$('bspotTempDate').value,time=$('bspotTempTime').value,hours=Number($('bspotTempHours').value)||3;if(!date||!time)throw Error('日にちと開始時刻を選んでください');
      const s0=Date.parse(`${date}T${time}:00+09:00`),e0=s0+hours*36e5;if(!Number.isFinite(s0))throw Error('日時を正しく選んでください');
      if(e0<=Date.now())throw Error('終わる時刻が過ぎています');
      rec.starts_at=new Date(s0).toISOString();rec.ends_at=new Date(e0).toISOString();rec.status='open';rec.paused_until=null;rec.status_note='';}
    const q=d.id?state.sb.from('battle_spots').update(rec).eq('id',d.id):state.sb.from('battle_spots').insert({...rec,lat:d.lat,lng:d.lng}).select('id');
    const {data:ins,error}=await q;if(error)throw Error('登録できませんでした');
    closeModal('bspot');state.bspotDraft=null;await loadLive();const nbId=!d.id&&temp?ins?.[0]?.id:null;notify(d.id?(status==='gone'?'過去にあった場所に移しました':'情報を直しました'):temp?'期間限定フリバを登録しました':'フリバスペースを登録しました');
    // 期間限定を新しく登録したら、続けて出没予定も登録できるように（2026-12-03）
    if(nbId){const nb=state.bspots.find(x=>x.id===nbId);if(nb&&!tempDone(nb)&&await askConfirm(`「${nb.name}」に行くことを、みんなに知らせられます。`,'ここに出没予定を登録しますか？','出没予定を登録','あとで'))eventAtBspot(nb);}
  }


  function renderMap() {
    const people=activePeople(), events=activeEvents();
    $('mapPeople').textContent=`いまいる ${people.length}人`;
    $('mapPlans').textContent=`出没予定 ${events.length}件`;
    if(state.sheetCollapsed)updateSheetLabel();
    if(state.selectedEventId)renderMapEvent(events.find(event=>event.id===state.selectedEventId));
    if (!state.mapReady) return;
    const areas=state.extras?state.areas.filter(C.validPoint):[];
    {const ok=state.bspotsReady||state.bspotsSample,on=ok&&state.mapLayer==='bspots',bc=$('mapBspots');document.body.classList.toggle('bspot-mode',on);const mb=document.querySelector('.bspot-mode-btn');if(mb){mb.hidden=!ok;mb.classList.toggle('active',on);mb.setAttribute('aria-pressed',String(on));}if(bc){bc.textContent=`フリバスペース ${shownBspots().length}件`;bc.parentElement.hidden=!on;$('bspotFilter').hidden=!on;document.querySelectorAll('.bspot-k').forEach(b=>{const v=!!state.bspotShow[b.dataset.k];b.classList.toggle('active',v);b.setAttribute('aria-pressed',String(v));});}}
    if($('mapAreas')){$('mapAreas').textContent=`出没エリア ${areas.length}件`;$('mapAreas').parentElement.hidden=!state.extras;}
    const L_=state.mapLayer||'';document.querySelectorAll('[data-action="map-layer"]').forEach(b=>{const on=b.dataset.layer===L_;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
    const show=k=>!L_||L_===k;
    const spots=spotList(),inSpot=new Set(spots.flatMap(sp=>sp.areas.map(a=>a.id)));
    const data=JSON.stringify([people,events,areas,state.visits.length,shownBspots(),state.profiles,selfId(),state.battles.map(b=>b.id+b.status).join(),state.power.map(p=>p.user_id+p.rating+p.best+p.calibrated).join(),state.slots.length,L_]);
    if (data===state.markerKey) return; state.markerKey=data;
    state.markers.forEach(m=>m.remove()); state.markers=[];state.popByKey={};
    (state.mapLayer==='bspots'?shownBspots():shownBspots().filter(tempLive)).forEach(b=>{
      const soon=isTemp(b)&&!tempLive(b),fx=b.equipment==='fixture',label=`${isTemp(b)?(soon?'期間限定フリバ（予定）':'期間限定フリバ'):'フリバスペース'}：${b.name}（${EQUIP[b.equipment]}・${b.paid?'有料':'無料'}）`;
      const m=L.marker([b.lat,b.lng],{icon:L.divIcon({className:'bspot-hit',html:`<span class="bspot-pin ${b.paid?'is-paid':'is-free'}${bstatus(b)!=='open'?' is-'+bstatus(b):''}${soon?' is-soon':''}" aria-hidden="true">${bstatus(b)==='paused'?'<i class="bspot-mark">休</i>':bstatus(b)==='gone'?'<i class="bspot-mark is-x">×</i>':''}<span class="battle-pin"></span>${b.paid?'<i class="bspot-yen">¥</i>':''}${isTemp(b)?(soon?`<i class="bspot-left is-soon">${esc(soonText(b))}</i>`:`<i class="bspot-left">${leftText(b)}</i>`):''}</span>`,iconSize:[40,46],iconAnchor:[20,44],popupAnchor:[0,-40]}),title:label,alt:label,zIndexOffset:-100}).addTo(state.map);
      labelMarker(m,label);state.popByKey['b'+b.id]=bspotPop(b);
      m.on('click',()=>{if(Date.now()-(state.heldAt||0)<900)return;if(state.pickMode){chooseMapPoint({lat:b.lat,lng:b.lng,name:b.name},false);return;}state.popByKey['b'+b.id]=bspotPop(b);showInfo(state.popByKey['b'+b.id],b.lat,b.lng,'b'+b.id);});
      state.markers.push(m);
    });
    (show('areas')?spots:[]).forEach(sp=>{
      const mine=sp.users.includes(selfId()),label=`たまり場：${sp.name}（常連${sp.users.length}人）`,faces=sp.users.slice().sort((a,b)=>(b===selfId())-(a===selfId())).slice(0,sp.users.length>6?5:6),more=sp.users.length-faces.length;
            const going=spotVisits(sp).filter(v=>v.day===todayJST()).length;
      const planned=spotVisits(sp).length>0||activeEvents().some(e=>C.validPoint(e)&&meters(e,sp)<SPOT_NEAR_M&&Date.parse(e.starts_at)<Date.now()+7*864e5);
      // 人数ごとの重ね方（中心からのずれ）と吹き出しの大きさ。人数が増えるほど吹き出しも大きくなる
      const {pile,BOX}=facePile(faces,more);
      const w=BOX[0]+12,hh=(going?22:0)+BOX[1]+22;
      const m=L.marker([sp.lat,sp.lng],{icon:L.divIcon({className:'spot-hit',html:`<span class="spot-wrap">${going?`<span class="spot-today">今日${going}人</span>`:''}<span class="spot-pin${planned?'':' is-quiet'}${mine?' is-mine':''}" style="width:${BOX[0]}px;height:${BOX[1]}px" aria-hidden="true">${pile}</span></span>`,iconSize:[w,hh],iconAnchor:[w/2,hh],popupAnchor:[0,-hh]}),title:label,alt:label,zIndexOffset:-200}).addTo(state.map);
      labelMarker(m,label);
      const open=()=>{if(Date.now()-(state.heldAt||0)<900)return;if(state.pickMode){chooseMapPoint({lat:sp.lat,lng:sp.lng,name:sp.name},false);return;}state.popByKey[sp.key]=spotPop(sp);showInfo(state.popByKey[sp.key],sp.lat,sp.lng,sp.key);};
      state.popByKey[sp.key]=spotPop(sp);m.on('click',open);state.markers.push(m);
    });
    (show('areas')?areas.filter(a=>!inSpot.has(a.id)):[]).forEach(a=>{
      const stale=areaStale(a),mine=a.user_id===selfId(),label=`出没エリア：${a.name}（${nameFor(a.user_id)}）`;
      const circle=L.circle([a.lat,a.lng],{radius:160,color:mine?'#152a34':'#7a5cff',weight:2,dashArray:'5 6',opacity:stale?.35:.8,fillColor:'#7a5cff',fillOpacity:stale?.05:.14,interactive:true,bubblingMouseEvents:false,className:'area-circle'}).addTo(state.map);
      const m=L.marker([a.lat,a.lng],{icon:L.divIcon({className:'area-hit'+(specialOf(a.user_id)?.flying?' sprite-away':''),html:`${specialOf(a.user_id)?`<img class="sprite-pin" src="${specialOf(a.user_id).sprite}"${specialOf(a.user_id).wide?' style="width:96px"':''} alt="" aria-hidden="true">`:`<span class="area-dot${stale?' is-stale':''}${mine?' is-mine':''}${avatarUrl(a.user_id)?' has-img':''}" aria-hidden="true">${avatarUrl(a.user_id)?`<img src="${avatarUrl(a.user_id)}" alt="">`:esc(initial(nameFor(a.user_id)))}</span>`}`,iconSize:specialOf(a.user_id)?(specialOf(a.user_id).wide?[96,54]:[44,54]):[30,30],iconAnchor:specialOf(a.user_id)?(specialOf(a.user_id).wide?[48,46]:[22,46]):[15,15],popupAnchor:[0,-12]}),title:label,alt:label,zIndexOffset:-500}).addTo(state.map);
      const pop=areaPop(a);
      labelMarker(m,label);if(mine)m.getElement()?.setAttribute('data-own','area:'+a.id);
      const openA=()=>{if(Date.now()-(state.heldAt||0)<900)return;if(state.pickMode){chooseMapPoint({lat:a.lat,lng:a.lng,name:a.name},false);return;}showInfo(pop,a.lat,a.lng,'a'+a.id);};state.popByKey['a'+a.id]=pop;
      m.on('click',openA);circle.on('click',openA);
      // 立ちキャラの人が「いまここにいる」間は、出没エリアのキャラを出さない（2人にならないように）
      if(specialOf(a.user_id)&&activePeople().some(p=>p.user_id===a.user_id)){m.remove();state.markers.push(circle);}else state.markers.push(circle,m);
    });
    (show('now')?people:[]).forEach(p=>{
      if(!C.validPoint(p))return;
      const ready=!!state.profiles.find(profile=>profile.id===p.user_id)?.battle_ready;
      const label='現在地：'+nameFor(p.user_id)+(ready?'（対戦歓迎）':'');
      const pop=`<div class="popup-title">${esc(nameFor(p.user_id))}${p.user_id===selfId()?'（あなた）':''}</div>${profileBadges(p.user_id)}${rivalHTML(p.user_id)}<div>${p.precision==='approx'?'約500mの概略位置':p.kind==='checkin'?'選んだ地点':'詳細位置'}を共有中</div><div class="popup-muted">${esc(ago(p.updated_at))}更新</div>${chanceHTML(p.user_id)}${actsHTML(p.user_id,p.lat,p.lng)}${p.user_id===selfId()?'<button class="tiny-btn edit-own" data-action="edit-now">編集</button>':''}`;
      state.popByKey['p'+p.user_id]=pop;
      const m=L.marker([p.lat,p.lng],{...markerOptions('person',label,p.user_id===selfId(),ready,p.user_id),zIndexOffset:800}).addTo(state.map);
      labelMarker(m,label);
      if(p.user_id===selfId())m.getElement()?.setAttribute('data-own','now');
      m.on('click',()=>{
        if(Date.now()-(state.heldAt||0)<900)return;
        if(state.pickMode){chooseMapPoint(p,false);return;}
        if(isMobile())setSheet(true);showInfo(pop,p.lat,p.lng,'p'+p.user_id);
      });
      state.markers.push(m);
    });
    // 出没予定：同じ場所（50m以内）の予定は1つの吹き出しにまとめる。参加者がいれば顔を並べる（主催者が先頭）
    const evGroups=[];(show('plans')?events:[]).filter(C.validPoint).sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)).forEach(ev=>{const g=evGroups.find(g=>meters(g[0],ev)<50);g?g.push(ev):evGroups.push([ev]);});
    evGroups.forEach(group=>{
      const ev=group[0],multi=group.length>1;
      const who=[...new Set(group.flatMap(attendees))];
      const label=multi?`出没予定：${ev.place_name||ev.title}（${group.length}件）`:'出没予定：'+ev.title;let opts;
      if(who.length>1||multi){const faces=who.slice(0,who.length>6?5:6),more=who.length-faces.length,{pile,BOX}=facePile(faces,more),w=Math.max(BOX[0],96)+12,hh=22+BOX[1]+22;
        const chip=esc(shortWhen(ev))+(multi?` ほか${group.length-1}件`:'');
        opts={icon:L.divIcon({className:'spot-hit ev-hit',html:`<span class="spot-wrap is-ev"><span class="spot-today">${chip}</span><span class="spot-pin is-event${who.includes(selfId())?' is-mine':''}" style="width:${BOX[0]}px;height:${BOX[1]}px" aria-hidden="true">${pile}</span></span>`,iconSize:[w,hh],iconAnchor:[w/2,hh],popupAnchor:[0,-hh*.6]}),title:label+`（${who.length}人）`,alt:label,zIndexOffset:-150};}
      else opts=markerOptions('event',label,false,false,ev.user_id);
      const m=L.marker([ev.lat,ev.lng],opts).addTo(state.map);
      labelMarker(m,label);if(!multi&&ev.user_id===selfId())m.getElement()?.setAttribute('data-own','event:'+ev.id);
      m.on('click',()=>{
        if(Date.now()-(state.heldAt||0)<900)return;
        if(state.pickMode){chooseMapPoint({lat:ev.lat,lng:ev.lng,name:ev.place_name},false);return;}
        if(!multi){openMapEvent(ev);return;}
        // 同じ場所に複数の予定：時間順に並べて選んでもらう
        const h=`<div class="popup-title">${esc(ev.place_name||'この場所')}の出没予定</div><div class="spot-sub">${group.length}件</div>`+group.map(e=>{const ids=attendees(e);return `<button type="button" class="ev-choice" data-action="go-event" data-id="${esc(e.id)}"><span class="spot-faces-inline">${ids.slice(0,5).map(avatarChip).join('')}</span><span class="ev-choice-text"><strong>${esc(shortWhen(e))}</strong> ${esc(e.title)}<span class="popup-muted">（${esc(nameFor(e.user_id))}${ids.length>1?`・${ids.length}人`:''}）</span></span></button>`;}).join('');
        showInfo(h,ev.lat,ev.lng,'eg'+ev.id);
      });
      state.markers.push(m);
    });
    queueAvoid();
  }
  function preserveFields() {
    const panel=$('panelContent'), key=state.mode+':'+(selfId()||'')+':'+state.tab+':'+(state.profiles.some(p=>p.id===selfId())?'p':'-');
    if (state.renderKey!==key) { state.renderKey=key; panel.scrollTop=0; return null; }
    const fields=[...panel.querySelectorAll('input,select,textarea')].map(el=>({id:el.id,value:el.value,checked:el.checked}));
    const hint=$('restoreHint');const hintSaved=hint&&!hint.hidden?hint.textContent:'';
    const active=panel.contains(document.activeElement)?document.activeElement:null;
    const expandedParticipants = [...panel.querySelectorAll('[data-event-participants][open]')].map(detail => detail.dataset.eventParticipants);
    return {fields,hintSaved,active:active?.id,start:active?.selectionStart,end:active?.selectionEnd,scroll:panel.scrollTop,expandedParticipants};
  }
  function restoreFields(saved) {
    if(!saved)return;
    saved.fields.forEach(({id,value,checked})=>{const el=$(id);if(!el)return;if(el.type==='checkbox'||el.type==='radio')el.checked=checked;else el.value=value;});
    if(saved.hintSaved&&$('restoreHint')){$('restoreHint').textContent=saved.hintSaved;$('restoreHint').hidden=false;}
    $('panelContent').querySelectorAll('[data-event-participants]').forEach(detail => {
      detail.open = saved.expandedParticipants.includes(detail.dataset.eventParticipants);
    });
    $('panelContent').scrollTop=saved.scroll;
    const el=$(saved.active); if(el){el.focus({preventScroll:true});try{el.setSelectionRange(saved.start,saved.end);}catch(_){}}
  }
  function render() {
    if(state.mode==='demo')sourceDemo();
    const saved=preserveFields();
    $('modeBadge').textContent=state.mode==='demo'?'試用版':'ライブ';
    $('modeBadge').classList.toggle('live',state.mode==='live');
    $('mapTypeBadge').textContent=state.mode==='demo'?'架空のサンプルデータ':logged()?'登録ユーザーの情報':'見るだけモード';
    document.querySelectorAll('button[data-tab]').forEach(el=>{el.classList.toggle('active',el.dataset.tab===state.tab);el.setAttribute('aria-current',el.dataset.tab===state.tab?'page':'false');});
    $('panelTitle').textContent=state.tab==='now'?'いま、誰がいる？':state.tab==='plans'?'いつ、どこに集まる？':state.tab==='battle'?'対戦':'マイページ';
    $('panelDesc').textContent=state.tab==='now'?'近くのブレーダーを見つけよう。':state.tab==='plans'?'対戦の予定を立てて、集まろう。':state.tab==='battle'?'戦闘力と順位':'プロフィールと現在地共有の設定';
    $('filterBar').hidden=state.tab==='account'||state.tab==='battle'||!viewing();
    $('planFilters').hidden=state.tab!=='plans';
    const query=state.listQueries[state.tab]||'';
    if($('listSearch').value!==query)$('listSearch').value=query;
    const listLabel=state.tab==='now'?'ブレーダー名で検索':'場所・名前・予定を検索';
    $('listSearch').placeholder=listLabel;
    $('listSearch').setAttribute('aria-label',listLabel);
    document.querySelectorAll('[data-filter]').forEach(el=>{el.classList.toggle('active',el.dataset.filter===state.filter);el.setAttribute('aria-pressed',String(el.dataset.filter===state.filter));});
    $('panelContent').innerHTML=!logged()&&(state.tab==='account'||!viewing())?loginWall():(!logged()?viewBanner():'')+(state.tab==='account'?nudgeHTML():'')+(state.tab==='now'?renderNow():state.tab==='plans'?renderPlans():state.tab==='battle'?renderBattle():renderAccount());
    document.body.dataset.tab=state.tab;
    if(document.body.dataset.lastTab!==state.tab){document.body.dataset.lastTab=state.tab;document.body.classList.remove('scrolled-down');}
    {const m=$('mainAction');if(state.tab==='now'){m.dataset.action='new-event';m.textContent='＋ 出没予定を登録';m.className='btn primary wide';}else if(state.tab==='battle'){m.dataset.action='new-battle';m.textContent='＋ 対戦を記録';m.className='btn primary wide';}else{m.dataset.action='new-event';m.textContent='＋ 出没予定を登録';m.className='btn primary wide';}}
    {const n=state.extras&&state.user?incomingRequests().length:0;document.querySelectorAll('[data-tab="battle"]').forEach(el=>{el.classList.toggle('has-count',n>0);el.dataset.count=n>9?'9+':String(n);});}
    restoreFields(saved); renderMap(); refreshInfo(); updateShareIndicator();
  }
  const REPORT_HIDE_AT = 3;
  const isAdmin = () => state.mode === 'live' && !!state.profiles.find(p => p.id === selfId())?.is_admin;
  const reportCount = (type, id) => new Set((state.reports||[]).filter(r => r.target_type === type && r.target_id === String(id)).map(r => r.reporter)).size;
  const reportedByMe = (type, id) => (state.reports||[]).some(r => r.target_type === type && r.target_id === String(id) && r.reporter === selfId()) || !!(state.localReports||{})[type + ':' + id];
  function reportTools(type, id, ownerId) {
    if (ownerId === selfId()) return '';
    const mine = reportedByMe(type, id)
      ? '<span class="report-done">通報済み</span>'
      : `<button class="tiny-btn report-btn" data-action="report" data-type="${type}" data-id="${esc(id)}">通報</button>`;
    if (!isAdmin()) return mine;
    const n = reportCount(type, id);
    return `${n ? `<span class="report-badge">⚠ 通報${n}件${n >= REPORT_HIDE_AT ? '・非表示中' : ''}</span>` : ''}${mine}<button class="tiny-btn report-btn" data-action="admin-delete-${type}" data-id="${esc(id)}">管理削除</button>`;
  }
  function renderNow() {
    const people = activePeople().filter(person => nameFor(person.user_id).toLowerCase().includes(state.listQueries.now.toLowerCase()));
    const sample = state.mode === 'demo' ? '<div class="notice demo-notice">試用版です。表示中の人・予定は架空で、操作はこのブラウザにだけ保存されます。</div>' : '';
    const cards = people.map(person => `
      <div class="card person-card">
        <div class="person-top">
          ${avatarHTML(person.user_id)}
          <div class="person-name">
            <strong>${esc(nameFor(person.user_id))}${tagFor(person.user_id)?`<span class="name-tag">#${esc(tagFor(person.user_id))}</span>`:''}${person.user_id === selfId() ? '（あなた）' : ''}</strong>
            <div class="person-sub">${esc(ago(person.updated_at))}更新・${person.precision === 'approx' ? '約500m表示' : person.kind === 'checkin' ? '地点を指定' : '詳細表示'}</div>
          </div>
          <span class="pill">共有中</span>
        </div>
        ${profileBadges(person.user_id)}
        <div class="card-buttons"><button class="tiny-btn" data-action="go-person" data-id="${esc(person.user_id)}">地図で見る</button>${state.extras&&state.user&&person.user_id!==selfId()?`<button class="tiny-btn" data-action="new-battle" data-id="${esc(person.user_id)}">対戦を記録</button>`:''}${reportTools('user', person.user_id, person.user_id)}</div>
      </div>`).join('');
    const empty = `<div class="empty">${state.listQueries.now ? '該当するブレーダーはいません。' : '現在地を共有している人はまだいません。'}</div>`;
    return `${sample}
      <div class="statstrip"><div class="stat"><b>${activePeople().length}</b><span>現在地を共有中</span></div><div class="stat"><b>${activeEvents().length}</b><span>これからの出没予定</span></div></div>
      <div class="section-title">いまいるブレーダー <span class="count">${people.length}</span></div>
      ${cards || empty}
      ${areaListHTML()}
`;
  }

  function areaListHTML(){
    if(!state.extras)return '';
    const q=state.listQueries.now.toLowerCase();
    const list=state.areas.filter(a=>[a.name,a.when_text,fullName(a.user_id)].join(' ').toLowerCase().includes(q)).sort((a,b)=>areaStale(a)-areaStale(b)||b.seen_at.localeCompare(a.seen_at));
    const cards=list.slice(0,60).map(a=>`<div class="card area-card${areaStale(a)?' is-stale':''}"><div class="person-top">${avatarHTML(a.user_id,'avatar area-avatar')}<div class="person-name"><strong>${esc(a.name)}</strong><div class="person-sub">${esc(fullName(a.user_id))}${a.user_id===selfId()?'（あなた）':''}${a.when_text?' ・ '+esc(a.when_text):''}${areaStale(a)?' ・ 最近は来ていないかも':''}</div></div><span class="pill area-pill">出没エリア</span></div><div class="card-buttons"><button class="tiny-btn" data-action="go-area" data-id="${esc(a.id)}">地図で見る</button>${a.user_id!==selfId()&&logged()?`<button class="tiny-btn" data-action="new-battle" data-id="${esc(a.user_id)}">対戦を記録</button>`:''}</div></div>`).join('');
    return `<div class="section-title">出没エリア <span class="count">${list.length}</span></div>${cards||`<div class="empty">${q?'該当する出没エリアはありません。':'まだありません。'}</div>`}`;
  }
  function filteredEvents() {
    const q=state.listQueries.plans.toLowerCase(), today=dateYMD(new Date());
    return activeEvents().filter(ev=>{
      if(state.filter==='mine'&&ev.user_id!==selfId())return false;
      if(state.filter==='joined'&&!attendees(ev).includes(selfId()))return false;
      if(state.filter==='today'&&!(dateYMD(new Date(ev.starts_at))<=today&&dateYMD(new Date(ev.ends_at))>=today))return false;
      return [ev.title,ev.place_name,ev.details,nameFor(ev.user_id)].join(' ').toLowerCase().includes(q);
    });
  }
  // ===== あと1人で開催 =====
  const isMatch=e=>e.mode==='match';
  const matchState=e=>e.cancelled_at?'cancelled':e.partner?'matched':Date.parse(e.starts_at)<=Date.now()?'closed':'open';
  const involved=e=>e.user_id===selfId()||e.partner===selfId();
  function matchVisible(e){
    if(!isMatch(e))return true;const st=matchState(e),me=selfId();
    if(st==='cancelled')return e.partner===me;
    if(st==='closed')return e.user_id===me;
    return true;
  }
  function shortWhen(e){const d=new Date(e.starts_at),days=(d-Date.now())/864e5,hm=timeText(d);return `${days>6?`${d.getMonth()+1}/${d.getDate()} `:''}${'日月火水木金土'[d.getDay()]}曜 ${hm}`;}
  function matchLine(e){
    const st=matchState(e),head=`${shortWhen(e)}｜${e.place_name}`;
    if(st==='cancelled')return `<div class="match-line is-off">中止　${esc(head)}</div>`;
    if(st==='matched'&&involved(e))return `<div class="match-line is-done">対戦成立！　${esc(head)}</div><div class="match-sub">相手：${esc(fullName(e.user_id===selfId()?e.partner:e.user_id))}</div>`;
    if(st==='matched')return `<div class="match-line">${esc(head)}　<span class="pill">成立済み</span></div>`;
    if(st==='closed')return `<div class="match-line is-off">${esc(head)}　締め切りました</div>`;
    return `<div class="match-line">${esc(head)}　<b>あと1人で開催</b></div>${e.dropped_partner===selfId()?'<div class="match-sub">日時・場所が変わったため、前の約束は取り消されました</div>':''}${e.user_id===selfId()?'<div class="match-sub">相手を募集中</div>':''}`;
  }
  function matchActions(e){
    const st=matchState(e),me=selfId(),id=esc(e.id);
    if(e.user_id===me){
      if(st==='open'||st==='matched')return `<button class="tiny-btn" data-action="edit-event" data-id="${id}">編集</button><button class="tiny-btn" data-action="cancel-match" data-id="${id}">募集を取り消す</button>`;
      return `<button class="tiny-btn" data-action="delete-event" data-id="${id}">削除</button>`;
    }
    if(st==='open')return `<button class="tiny-btn joined" data-action="join-match" data-id="${id}">自分も行ける</button>`;
    if(st==='matched'&&e.partner===me&&Date.parse(e.starts_at)>Date.now())return `<button class="tiny-btn" data-action="leave-match" data-id="${id}">辞退する</button>`;
    return '';
  }
  async function joinMatch(id){const {error}=await state.sb.rpc('join_match',{event_id:id});await loadLive();if(error)throw Error(/成立/.test(error.message)?'この募集は成立しました':error.message);}
  async function leaveMatch(id){if(!await askConfirm('辞退すると、この募集は再開されます。','辞退しますか？','辞退する'))return;const {error}=await state.sb.rpc('leave_match',{event_id:id});if(error)throw Error('辞退できませんでした');await loadLive();notify('辞退しました');}
  async function cancelMatch(id){const e=state.events.find(x=>x.id===id);if(!await askConfirm(e?.partner?'成立している相手の画面には「中止」と表示されます。':'この募集を終了します。','募集を取り消しますか？','取り消す'))return;const {error}=await state.sb.rpc('cancel_match',{event_id:id});if(error)throw Error('取り消せませんでした');await loadLive();notify('募集を取り消しました');}
  function checkMatches(){
    if(!state.user)return;const key='beyradar-match-seen-'+selfId(),seen=new Set(storage.get(key,[])||[]);
    const fresh=state.events.filter(e=>isMatch(e)&&e.partner&&!e.cancelled_at&&involved(e)&&!seen.has(e.id+e.matched_at));
    if(!fresh.length)return;fresh.forEach(e=>seen.add(e.id+e.matched_at));storage.set(key,[...seen].slice(-200));
    const e=fresh[0];notify(`対戦成立！　${shortWhen(e)}｜${e.place_name}`);
    if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)document.querySelectorAll('.radar-btn,.search-logo').forEach(el=>{el.classList.remove('blip-flash');void el.offsetWidth;el.classList.add('blip-flash');setTimeout(()=>el.classList.remove('blip-flash'),1600);});
  }
  function tempPlansHTML(){
    const list=state.bspots.filter(b=>isTemp(b)&&!tempDone(b)&&C.validPoint(b)).sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at));
    if(!list.length)return '';
    return `<div class="section-title">期間限定フリバ</div>${list.map(b=>`<button type="button" class="card temp-card" data-action="temp-go" data-id="${esc(b.id)}"><span class="temp-pin ${b.paid?'is-paid':'is-free'}"></span><span class="temp-copy"><span class="card-headline">${esc(b.name)}</span><span class="card-detail">${esc(tempRange(b))}・${b.paid?'有料':'無料'}</span></span><span class="temp-state${tempLive(b)?' is-live':''}">${tempLive(b)?leftText(b):'これから'}</span></button>`).join('')}`;
  }
  function renderPlans() {
    const events = filteredEvents();
    const cards = events.map(event => {
      const mine = event.user_id === selfId();
      const joined = state.rsvps.some(rsvp => rsvp.event_id === event.id && rsvp.user_id === selfId());
      const status = isMatch(event) ? ({open:'募集中',matched:'成立',cancelled:'中止',closed:'締め切り'})[matchState(event)] : Date.parse(event.starts_at) <= Date.now() ? '開催中' : mine ? '自分の予定' : '出没予定';
      const actions = isMatch(event) ? matchActions(event) : mine
        ? `<button class="tiny-btn" data-action="edit-event" data-id="${esc(event.id)}">編集</button><button class="tiny-btn" data-action="delete-event" data-id="${esc(event.id)}">削除</button>`
        : `<button class="tiny-btn ${joined ? 'joined' : ''}" data-action="rsvp" data-id="${esc(event.id)}">${joined ? '✓ 参加予定' : '参加する'}</button>`;
      return `<article class="card event-card">
        <div class="event-top">
          <div class="event-copy">
            <div class="card-headline">${esc(event.title)}</div>
            ${isMatch(event)?matchLine(event):`<div class="card-detail">${esc(eventTimeRange(event))}</div>
            <div class="card-detail">⌖ ${esc(event.place_name)}</div>`}
          </div>
          <span class="pill plan">${status}</span>
        </div>
        <p class="event-stadium">${esc(stadiumText(event))}</p>
        ${event.details ? `<p class="card-note">${esc(event.details)}</p>` : ''}
        <div class="host-profile"><p class="event-owner">主催：${esc(nameFor(event.user_id))}</p>${profileBadges(event.user_id)}</div>
        <div class="event-foot">
          <div class="event-owner">${isMatch(event)?'相手がいれば行く':`参加 ${attendees(event).length}人`}</div>
          <div class="event-actions"><button class="tiny-btn" data-action="go-event" data-id="${esc(event.id)}">地図</button>${actions}${reportTools('event', event.id, event.user_id)}</div>
        </div>
        ${participantInfo(event)}
      </article>`;
    }).join('');
    const empty = '<div class="empty">予定はありません。</div>';
    return `${tempPlansHTML()}<div class="section-title">これからの出没予定 <span class="count">${events.length}</span></div>${cards || empty}`;
  }
  function viewBanner(){return `<div class="notice view-notice">見るだけモードです。<button class="linklike" data-action="go-account">ニックネームではじめる</button></div>`;}
  function loginWall() {
    return `<div class="setting-card form-col"><h2 class="login-heading">ニックネームではじめる</h2><p class="hint">メール登録は不要です。</p><form id="startForm" class="form-col"><div class="field"><label for="startNick">ニックネーム</label><input type="text" id="startNick" required maxlength="32" placeholder="例：しょうた" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></div><label class="agree"><input type="checkbox" id="startAgree" required><span>18歳以上です。会うのは公園やお店など人のいる場所にし、危ないことはしません。トラブルは自己責任とし、運営は責任を負わないことに同意します。</span></label><button class="btn teal wide" type="submit">はじめる</button></form><p class="help">この端末のブラウザに記録されます。</p></div>
    <div class="setting-card form-col"><h2 class="login-heading">IDと合言葉で戻る</h2><form id="restoreForm" class="form-col"><div class="field"><label for="restoreId">ID（4ケタの番号）</label><input type="text" id="restoreId" required maxlength="6" inputmode="numeric" placeholder="例：1234" autocomplete="off"></div><div class="field"><label for="restoreWord">合言葉（ひらがな）</label><input type="text" id="restoreWord" required maxlength="12" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"><button type="button" class="linklike restore-hint-btn" data-action="show-hint">ヒントを見る</button><p id="restoreHint" class="help" hidden></p></div><button class="btn dark wide" type="submit">戻る</button></form></div>`;
  }
  const nudgeKey=()=>'beyradar-nudge-closed-'+selfId();
  function nudgeHTML(){
    if(state.mode!=='live'||!state.user||hasRecovery()||storage.get(nudgeKey(),false))return '';
    return `<div class="setting-card nudge"><button type="button" class="nudge-x" data-action="nudge-close" aria-label="閉じる">×</button>
      <strong class="nudge-title">合言葉を設定しておこう</strong>
      <p class="nudge-text">ブラウザのデータが消えても、IDと合言葉で戻れます。<b>IDの番号と合言葉は、メモかスクショで残しておいてね。</b></p>
      <p class="nudge-id">あなたのID：<b>#${esc(tagFor(selfId()))}</b></p>
      <button type="button" class="btn primary wide" data-action="nudge-go">合言葉を設定する</button></div>`;
  }
  function computeTitles(){
    if(!T||!state.extras){state.titles=null;return;}
    const rl=state.powerReady?rankList():[];
    state.titles=T.compute({battles:state.battles,profiles:state.profiles,events:state.doneMatches,bspotEdits:state.bspotEdits,rankIds:rl.map(r=>r.user_id),rankList:rl});
  }
  const titleSeenKey=()=>'beyradar-titles-seen-'+selfId();
  function checkNewTitles(){
    if(!state.user||!state.titles)return;
    const raw=storage.get(titleSeenKey(),null),seen=new Set(Array.isArray(raw)?raw:[]),now=[...earnedOf(selfId())];
    storage.set(titleSeenKey(),now);
    if(raw===null)return; // 初回は今ある分を出さない
    for(const k of now)if(!seen.has(k)&&!T.BY[k].live)queuePower('称号を手に入れた！',`<div class="title-get${T.BY[k].rare?' is-rare':''}">${esc(T.BY[k].name)}</div><div class="title-get-cond">${esc(T.BY[k].cond)}</div><button class="btn dark wide" style="margin-top:14px" data-action="wear-title" data-key="${k}">名前の横に付ける</button>`);
  }
  function titlesHTML(){
    if(!T||!state.titles||state.mode!=='live'||!state.user)return '';
    const me=selfId(),got=earnedOf(me),pr=state.titles.progress.get(me)||{},worn=wornTitle(me);
    const row=t=>{const has=got.has(t.key),on=worn?.key===t.key,n=pr[t.key];
      const bar=!has&&t.goal&&n?`<span class="title-prog">${Math.min(n,t.goal)}/${t.goal}</span>`:'';
      return `<${has?'button type="button"':'div'} class="title-row${has?' is-got':''}${on?' is-on':''}${t.rare?' is-rare':''}"${has?` data-action="${on?'unwear-title':'wear-title'}" data-key="${t.key}"`:''}><span class="title-name">${has?esc(t.name):'？？？'}${t.rare?'<span class="title-rare">レア</span>':''}</span><span class="title-cond">${esc(t.cond)}</span>${bar}${on?'<span class="title-on">付けている</span>':''}</${has?'button':'div'}>`;};
    const gotList=T.LIST.filter(t=>got.has(t.key)),rest=T.LIST.filter(t=>!got.has(t.key)&&!t.hidden);
    return `<details class="setting-card title-box"${state.titlesOpen?' open':''}><summary class="title-sum"><span>称号 ${gotList.length}/${T.LIST.filter(t=>!t.hidden||got.has(t.key)).length}</span><span class="title-sum-now">${worn?esc(worn.name):''}</span></summary>
      ${gotList.length?`<div class="title-list">${gotList.map(row).join('')}</div>`:'<p class="hint">まだありません。対戦すると自動でもらえます。</p>'}
      <div class="title-sub">まだの称号</div><div class="title-list">${rest.map(row).join('')}</div></details>`;
  }
  async function wearTitle(key){
    if(!state.user||!state.sb)throw Error('ログインしてください');
    if(key&&!earnedOf(selfId()).has(key))throw Error('まだ持っていない称号です');
    const {error}=await state.sb.from('profiles').update({title:key||null}).eq('id',selfId());
    if(error)throw Error(/title/.test(error.message)?'称号はまだ準備中です':'保存できませんでした');
    await loadLive();notify(key?`「${T.BY[key].name}」を名前の横に付けました`:'称号を外しました');
  }
  // ---- プレイヤーのプロフィール（2026-12-03） ----
  const ymdw=t=>{const d=new Date(t);return `${d.getMonth()+1}/${d.getDate()}（${'日月火水木金土'[d.getDay()]}）`;};
  function playerHTML(id){
    const me=selfId(),isMe=id===me,rec=recordOf(id),rank=state.powerReady?rankList().find(r=>r.user_id===id):null,worn=wornTitle(id),got=T?T.LIST.filter(t=>earnedOf(id).has(t.key)):[];
    const vs=!isMe&&state.user?state.battles.filter(b=>b.status==='confirmed'&&((b.reporter===me&&b.opponent===id)||(b.reporter===id&&b.opponent===me))).sort((a,b)=>String(b.confirmed_at||b.played_at).localeCompare(String(a.confirmed_at||a.played_at))):[];
    let vsHTML='';
    if(vs.length){const res=vs.map(b=>battleView(b,me).result),w=res.filter(r=>r==='win').length,l=res.filter(r=>r==='lose').length;
      const lead=w>l?'<span class="h2h-lead is-up">あなたが勝ち越し</span>':w<l?'<span class="h2h-lead">相手が勝ち越し</span>':'<span class="h2h-lead">五分</span>';
      const row=b=>{const r=battleView(b,me).result,pr=state.powerResults.find(x=>x.battle_id===b.id);return `<div class="h2h-row"><span>${ymdw(b.played_at)}</span><span class="h2h-res r-${r}">${RESULT_TEXT[r]}</span><span class="h2h-pw">${pr?`${pr.before}→${pr.after}`:''}</span></div>`;};
      vsHTML=`<div class="setting-card"><div class="pl-label">あなたとの対戦</div><div class="h2h-score">${w}勝${l}敗${lead}</div>
        <div class="h2h-bar"><span style="flex:${w||0.0001}"></span><span style="flex:${l||0.0001}"></span></div>
        <div class="h2h-recent">最近${res.slice(0,5).map(r=>`<span class="h2h-dot r-${r}">${r==='win'?'勝':r==='lose'?'負':'分'}</span>`).join('')}</div>
        <div class="h2h-list">${vs.slice(0,3).map(row).join('')}</div>${vs.length>3?`<details class="h2h-more"><summary>全${vs.length}戦を見る</summary><div class="h2h-list">${vs.slice(3).map(row).join('')}</div></details>`:''}</div>`;}
    else if(!isMe&&state.user)vsHTML='<div class="setting-card"><div class="pl-label">あなたとの対戦</div><p class="hint">まだ対戦していません。</p></div>';
    const areas=state.areas.filter(a=>a.user_id===id);
    return `<div class="pl-head"><div class="pl-top"><button type="button" class="pl-back" data-action="close-player" aria-label="閉じる">×</button></div>
      <div class="pl-id">${avatarHTML(id,'pl-av')}<div class="pl-name"><div><strong>${esc(nameFor(id))}</strong> <span class="pl-tag">${tagFor(id)?'#'+esc(tagFor(id)):''}</span>${isMe?' <span class="pl-tag">（あなた）</span>':''}</div>${worn?`<span class="title-chip${worn.rare?' is-rare':''}">${esc(worn.name)}</span>`:''}</div></div>
      <div class="pl-stats"><div><span>戦闘力</span><b>${state.powerReady?powerVal(id):'-'}</b></div><div><span>順位</span><b>${rank?rank.rank+'位':'-'}</b></div><div><span>戦績</span><b class="sm">${recordText(rec)}</b></div></div></div>
      <div class="pl-body">${vsHTML}
      <div class="setting-card"><div class="pl-label">称号 <span>${got.length}/${T?T.LIST.filter(x=>!x.hidden||got.includes(x)).length:0}</span></div>${got.length?`<div class="pl-titles">${got.map(t=>`<span class="title-chip${t.rare?' is-rare':''}">${esc(t.name)}</span>`).join('')}</div>`:'<p class="hint">まだありません。</p>'}</div>
      ${areas.length?`<div class="setting-card"><div class="pl-label">よくいる場所</div>${areas.map(a=>`<button type="button" class="pl-area" data-action="player-area" data-id="${esc(a.id)}"><span class="pl-dot"></span><span>${esc(a.name)}</span><span class="pl-when">${esc(a.when_text||'')}</span></button>`).join('')}</div>`:''}
      ${!isMe&&logged()?`<button class="btn primary wide" data-action="player-battle" data-id="${esc(id)}">対戦を記録</button>`:''}</div>`;
  }
  function openPlayer(id){if(!id||!state.profiles.some(p=>p.id===id)){notify('このブレーダーは見つかりませんでした');return;}state.playerId=id;$('playerBody').innerHTML=playerHTML(id);openModal('player');$('playerBody').scrollTop=0;}
  // ---- データ消去（2026-12-03） ----
  async function deleteAccount(){
    if(!state.user||!state.sb)throw Error('ログインしてください');
    if(!await askConfirm('プロフィール、対戦記録、戦闘力、称号、出没エリア、出没予定がすべて消えます。対戦記録は相手の戦績からも消えます。登録したフリバスペースは、みんなの情報として残ります。','データを消去しますか？','消去する'))return;
    if(!await askConfirm('消したデータは元に戻せません。同じIDにも戻れません。','本当に消去しますか？','完全に消す'))return;
    await stopShare(true);
    await state.sb.storage.from('avatars').remove([selfId()+'.webp']).catch(()=>{});
    const {error}=await state.sb.rpc('delete_my_account');
    if(error)throw Error(/delete_my_account/.test(error.message)?'データ消去はまだ準備中です':'消去できませんでした。少し時間をおいて試してください');
    const id=selfId();try{Object.keys(localStorage).filter(k=>k.includes(id)).forEach(k=>localStorage.removeItem(k));}catch(e){}
    await state.sb.auth.signOut().catch(()=>{});state.user=null;state.tab='account';render();notify('データを消去しました');
  }
  function renderAccount() {
    const mine=activePeople().find(p=>p.user_id===selfId()), sharing=!!state.share||!!mine;
    const profile = state.profiles.find(person => person.id === selfId()) || {};
    return `${state.mode==='demo'?'<div class="notice demo-notice">試用版では、位置や予定はこのブラウザ内にだけ保存されます。ほかの人には共有されません。</div>':''}
      <div class="setting-card">
        <div class="section-title">プロフィール <span class="tag">${state.mode==='demo'?'試用版':'ログイン中'}</span></div>
        ${state.mode==='live'?`<div class="avatar-edit">${avatarHTML(selfId(),'avatar-big')}<div class="avatar-btns"><label class="btn outline avatar-pick">画像を選ぶ<input type="file" id="avatarFile" accept="image/*" hidden></label>${state.profiles.find(x=>x.id===selfId())?.avatar_ver?'<button type="button" class="linklike" data-action="avatar-remove">画像を外す</button>':''}</div></div>`:''}
        <form id="profileForm" class="form-col">
          <div class="field"><label for="nickField">ニックネーム${tagFor(selfId())?` <span class="my-tag">#${esc(tagFor(selfId()))}</span>`:''}</label><input id="nickField" maxlength="32" required value="${esc(selfName())}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></div>
          <details class="profile-more" id="profileMore"${state.profileMoreOpen?' open':''}><summary>対戦歓迎・スタジアム</summary><div class="form-col profile-more-body">
          <div class="field"><label for="battleReady">対戦歓迎の表示</label><select id="battleReady">${profileOptions({no:'表示しない',yes:'対戦歓迎'},profile.battle_ready?'yes':'no')}</select></div>
          <div class="field"><label for="stadiumStatus">スタジアム</label><select id="stadiumStatus">${profileOptions(STADIUM_OPTIONS, profile.stadium_status || 'unset')}</select></div></div></details>
          <button class="btn dark wide" type="submit">プロフィールを保存</button>
        </form>
      </div>
      ${recoveryHTML()}
      ${areaAccountHTML()}
      <div class="setting-card"><strong>保存した場所</strong><div class="saved-places">${savedSpots().map((p,i)=>`<button class="saved-place" data-action="open-saved" data-index="${i}"><span>☆</span><span>${esc(p.name)}</span><span>地図</span></button>`).join('')||'<p class="hint">まだありません。</p>'}</div></div>
      ${titlesHTML()}
      <div class="setting-card share-card ${sharing?'is-on':'is-off'}"><button type="button" class="share-switch" role="switch" aria-checked="${sharing}" data-action="${sharing?'stop-share':'ask-share'}"><span class="sw-text"><strong class="danger-title"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20z" fill="currentColor"/><path d="M12 10v4.5M12 17.2v.1" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>位置の共有</strong><span class="sw-state">${sharing?'オン：現在地が全員に公開中':'オフ：誰にも見えていません'}</span></span><span class="sw-track" aria-hidden="true"><span class="sw-label">${sharing?'ON':'OFF'}</span><span class="sw-knob"></span></span></button>${sharing?'':'<p class="danger-note">オンにすると、現在地が世界中に公開されます。</p>'}
      ${sharing?`<div class="share-active" id="shareStatus"></div>${state.stopFailed?'<button class="btn outline wide" style="margin-top:12px" data-action="stop-share">公開停止をもう一度試す</button>':''}`:''}
      </div>
      ${state.mode==='demo'?'<button class="btn outline wide" data-action="reset-demo">試用データを最初に戻す</button>':'<button class="btn outline wide" data-action="logout">ログアウト</button><button type="button" class="linklike erase-link" data-action="delete-account">データを消去する</button>'}`;
  }
  const RECOVERY_DOMAIN='users.beybe-radar.app';
  const toHira=v=>clean(v).normalize('NFKC').replace(/[\u30a1-\u30f6]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60)).replace(/\s/g,'');
  const recoveryPass=w=>w.length>=6?'bey-'+w:'bey-'+w+'-beyradar';
  const recoveryEmail=id=>`u-${id}@${RECOVERY_DOMAIN}`;
  const hasRecovery=()=>!!state.user&&!state.user.is_anonymous&&String(state.user.email||'').endsWith('@'+RECOVERY_DOMAIN);
  function recoveryHTML(){
    if(state.mode!=='live'||!state.user)return '';
    const id=`#${tagFor(selfId())}`,done=hasRecovery(),open=!done||state.recoveryEdit;
    return `<div class="setting-card"><div class="section-title">引き継ぎ <span class="tag">${done?'設定済み':'未設定'}</span></div>
      <p class="recovery-id">ID：<b>${esc(id)}</b></p>
      <p class="recovery-memo">IDと合言葉はメモしておいてね</p>
      ${open?`<form id="recoveryForm" class="form-col" style="margin-top:10px"><div class="field"><label for="recoveryWord">合言葉（ひらがな）</label><input type="text" id="recoveryWord" required maxlength="12" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></div><div class="field"><label for="recoveryHint">ヒント（任意）</label><input type="text" id="recoveryHint" maxlength="30" autocomplete="off"></div><button class="btn dark wide" type="submit">${done?'合言葉を変更':'合言葉を設定'}</button></form>`:`<button class="btn outline wide" style="margin-top:10px" data-action="edit-recovery">合言葉を変更</button>`}
</div>`;
  }
  async function saveRecovery(){
    const w=toHira($('recoveryWord').value),hint=clean($('recoveryHint').value).slice(0,30);
    if(!/^[\u3041-\u3096ー]{1,12}$/.test(w))throw Error('合言葉はひらがなで入れてください');
    if(hint&&toHira(hint).includes(w))throw Error('ヒントに合言葉そのものは入れないでください');
    const sb=state.sb;
    if(!hasRecovery()){const {error}=await sb.auth.updateUser({email:recoveryEmail(selfId())});if(error)throw Error('設定できませんでした（'+error.message+'）');}
    const {data,error}=await sb.auth.updateUser({password:recoveryPass(w)});if(error)throw Error('設定できませんでした（'+error.message+'）');
    if(data?.user)state.user=data.user;
    const r=await sb.rpc('set_recovery_hint',{p_hint:hint});if(r.error)throw Error('ヒントを保存できませんでした');
    state.recoveryEdit=false;render();notify('合言葉を設定しました。IDと一緒に覚えておいてね');
  }
  async function findRecovery(){
    const m=clean($('restoreId').value).normalize('NFKC').replace(/^#/,'').match(/^(\d{4})$/);if(!m)throw Error('IDは4ケタの番号で入れてください');
    if(!state.sb)throw Error('接続を確認してください');
    const {data,error}=await state.sb.rpc('find_recovery',{p_tag:m[1]});if(error)throw Error('確認できませんでした。少し時間をおいて試してください');
    const rows=(data||[]).filter(r=>r.ready);if(!rows.length)throw Error('このIDでは合言葉が設定されていません');return rows;
  }
  async function showHint(){const rows=await findRecovery();const el=$('restoreHint');el.textContent=rows[0].hint?`ヒント：${rows[0].hint}`:'ヒントは設定されていません';el.hidden=false;}
  async function restoreAccount(){
    const rows=await findRecovery(),w=toHira($('restoreWord').value);
    for(const r of rows){const {error}=await state.sb.auth.signInWithPassword({email:recoveryEmail(r.user_id),password:recoveryPass(w)});if(!error){notify('おかえりなさい！');return;}}
    throw Error('IDか合言葉がちがうみたい');
  }
  function battleAccountHTML(){
    if(!state.extras||state.mode!=='live'||!state.user)return '';
    const reqs=incomingRequests(), rec=recordOf(selfId()), list=myBattles().slice(0,30);
    const reqHTML=reqs.length?`<div class="setting-card request-card"><div class="section-title">承認待ちの対戦 <span class="count">${reqs.length}</span></div>${reqs.map(b=>{const v=battleView(b);return `<div class="battle-row"><div><strong>${esc(fullName(b.reporter))}</strong> との対戦<div class="person-sub">あなたの${esc(RESULT_TEXT[v.result])} ・ ${esc(fmtDate(b.played_at))}</div></div><div class="battle-actions"><button class="tiny-btn joined" data-action="confirm-battle" data-id="${esc(b.id)}">OK</button><button class="tiny-btn" data-action="reject-battle" data-id="${esc(b.id)}">ちがう</button></div></div>`;}).join('')}</div>`:'';
    const rows=list.map(b=>{const v=battleView(b),st=b.status==='confirmed'?'確定':b.status==='memo'?'メモ':'承認待ち';return `<div class="battle-row"><div><span class="result-chip r-${v.result}">${esc(RESULT_TEXT[v.result])}</span> ${b.status==='memo'?`<strong>vs ${esc(v.otherName)}</strong>`:`<button type="button" class="linklike vs-link" data-action="open-player" data-id="${esc(v.other)}">vs ${esc(v.otherName)}</button>`}<div class="person-sub">${esc(fmtDate(b.played_at))}${(()=>{const r=state.powerResults.find(x=>x.battle_id===b.id);return r?` ・ 戦闘力 ${r.before}→${r.after}`:'';})()}</div></div><div class="battle-actions"><span class="pill status-${b.status}">${st}</span>${b.reporter===selfId()&&!(b.status==='confirmed'&&b.rated)?`<button class="tiny-btn" data-action="delete-battle" data-id="${esc(b.id)}" aria-label="この記録を消す">消す</button>`:''}</div></div>`;}).join('');
    state._reqHTML=reqHTML;
    return `<div class="setting-card"><div class="section-title">対戦記録 <span class="tag">戦績 ${recordText(rec)}</span></div>${rows?`<div class="battle-list">${rows}</div>`:'<p class="hint">まだ記録がありません。</p>'}</div>`;
  }
  async function makeAvatar(file){
    const bmp=await new Promise((ok,ng)=>{const u=URL.createObjectURL(file),im=new Image();im.onload=()=>{ok(im);};im.onerror=()=>ng(Error('画像を読み込めませんでした'));im.src=u;});
    const S=128,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d');
    const w=bmp.naturalWidth,h=bmp.naturalHeight,m=Math.min(w,h);g.imageSmoothingQuality='high';
    g.drawImage(bmp,(w-m)/2,(h-m)/2,m,m,0,0,S,S);URL.revokeObjectURL(bmp.src);
    let b=await new Promise(r=>c.toBlob(r,'image/webp',0.72));
    if(!b||b.type!=='image/webp')b=await new Promise(r=>c.toBlob(r,'image/jpeg',0.8));
    return b;
  }
  async function uploadAvatar(file){
    if(!state.user||!state.sb)throw Error('ログインしてください');
    const blob=await makeAvatar(file);if(!blob||blob.size>50000)throw Error('画像を小さくできませんでした');
    const path=selfId()+'.webp';
    const up=await state.sb.storage.from('avatars').upload(path,blob,{upsert:true,contentType:blob.type,cacheControl:'31536000'});
    if(up.error)throw Error('画像を保存できませんでした');
    const {error}=await state.sb.from('profiles').update({avatar_ver:Date.now()}).eq('id',selfId());if(error)throw Error('画像を保存できませんでした');
    await loadLive();notify('アイコンを設定しました');
  }
  async function removeAvatar(){
    await state.sb.storage.from('avatars').remove([selfId()+'.webp']);
    const {error}=await state.sb.from('profiles').update({avatar_ver:null}).eq('id',selfId());if(error)throw Error('外せませんでした');
    await loadLive();notify('アイコンを外しました');
  }
  function renderBattle(){
    if(state.mode!=='live')return '<div class="empty">対戦はライブ版で使えます。</div>';
    const records=battleAccountHTML(),req=state.user?(state._reqHTML||''):'';
    return `${req}${powerAccountHTML()}${records}`;
  }
  function areaAccountHTML(){
    if(!state.extras||state.mode!=='live')return '';
    const list=myAreas();
    return `<div class="setting-card"><div class="section-title">出没エリア <span class="count">${list.length}/${AREA_MAX}</span></div>${list.map(a=>`<div class="battle-row"><div><strong>${esc(a.name)}</strong><div class="person-sub">${a.when_text?'よくいる：'+esc(a.when_text):'曜日・時間帯は未設定'}</div></div><div class="battle-actions"><button class="tiny-btn" data-action="go-area" data-id="${esc(a.id)}">地図</button><button class="tiny-btn" data-action="edit-area" data-id="${esc(a.id)}">編集</button><button class="tiny-btn" data-action="delete-area" data-id="${esc(a.id)}">外す</button></div></div>`).join('')||'<p class="hint">よく行くお店や公園を地図に出しておけます。</p>'}${list.length<AREA_MAX?'<button class="btn outline wide" style="margin-top:10px" data-action="add-area-map">地図で場所を選んで追加</button>':''}</div>`;
  }
  function updateShareIndicator() {
    updateShareUI();
    const el=$('shareStatus'); if(!el)return;
    const share=state.share, mine=activePeople().find(p=>p.user_id===selfId());
    if(state.stopFailed){el.textContent='GPS更新は止まりました。通信が戻ったら公開停止を再試行してください。更新から5分で地図から消えます。';return;}
    if(!share&&mine?.kind==='checkin'){el.textContent=`選んだ地点を共有中。残り約${Math.max(0,Math.ceil((Date.parse(mine.expires_at)-Date.now())/60000))}分。自動更新はありません。`;return;}
    if(!share){el.textContent='前に共有した位置が表示されています。この端末ではGPSを更新していません。';return;}
    const remaining=Math.max(0,Math.ceil((share.until-Date.now())/60000));
    if(share.phase==='locating'){el.textContent='位置情報を取得しています。ブラウザの許可を確認してください。';return;}
    const stale=!mine||(share.kind!=='manual'&&Date.now()-Date.parse(mine.updated_at)>C.FRESH_MS);
    el.textContent=`${share.kind==='manual'?'選んだ地点':'GPSの現在地'}を共有${stale?'待機中':'中'}。残り約${remaining}分。${stale?'新しい位置情報を取得できていません。':share.kind==='gps'?'画面を閉じると更新が止まることがあります。':'自動更新はありません。'}`;
  }
  function mapGo(lat,lng) {
    if(!state.mapReady){notify('地図を読み込めませんでした');return;}
    if(window.matchMedia('(max-width:800px)').matches)setSheet(true);
    state.map.flyTo([lat,lng],15,{duration:.45});
  }
  function setSheet(collapsed) {
    state.sheetCollapsed=collapsed; $('sidePanel').classList.toggle('collapsed',collapsed);
    document.body.classList.toggle('side-collapsed',collapsed);
    updateSheetLabel();
  }
  function updateSheetLabel() {
    const button=document.querySelector('.sheet-handle');
    const names={now:`いまいる人を見る（${activePeople().length}人）`,plans:'出没予定を見る',account:'マイページを見る'};
    button.textContent=state.sheetCollapsed?names[state.tab]:'地図を広く見る';
    button.setAttribute('aria-label',button.textContent);
    button.setAttribute('aria-expanded',String(!state.sheetCollapsed));
  }
  function openModal(name) {
    state.previousFocus=document.activeElement;
    $(name+'Overlay').classList.add('open');
    setTimeout(()=>$(name+'Overlay').querySelector('input:not([type="hidden"]),button')?.focus(),0);
  }
  function closeModal(name) { $(name+'Overlay').classList.remove('open');state.previousFocus?.focus?.({preventScroll:true}); }
  function askConfirm(message, title='予定を削除', label='削除する', noLabel='キャンセル') {
    $('confirmTitle').textContent=title;$('confirmMessage').textContent=message;$('confirmYes').textContent=label;{const n=document.querySelector('.confirm-actions [data-action="confirm-no"]');if(n)n.textContent=noLabel;}
    openModal('confirm');setTimeout(placeToast,0);return new Promise(resolve=>{state.confirmResolve=resolve;});
  }
  function resolveConfirm(value) { closeModal('confirm');state.confirmResolve?.(value);state.confirmResolve=null; }
  function defaultDraft() { const d=new Date();d.setDate(d.getDate()+1);return {id:'',title:'',date:dateYMD(d),endDate:dateYMD(d),start:'18:00',end:'20:00',place:'',details:'',lat:null,lng:null}; }
  function gatherDraft() {
    state.draft={...state.draft,id:$('editId').value,title:$('eventTitle').value,date:$('eventDate').value,endDate:$('eventEndDate').value,start:$('eventStart').value,end:$('eventEnd').value,place:$('eventPlace').value,details:$('eventDetail').value,stadiumPlan:$('eventStadium').value,mode:document.querySelector('input[name="eventMode"]:checked')?.value||'go',lat:state.chosen?.lat??null,lng:state.chosen?.lng??null};
  }
  function restoreEvent() {
    const d=state.draft;
    for(const [id,key] of Object.entries({editId:'id',eventTitle:'title',eventDate:'date',eventEndDate:'endDate',eventStart:'start',eventEnd:'end',eventPlace:'place',eventDetail:'details'}))$(id).value=d[key]||'';
    $('eventStadium').value=d.stadiumPlan||'unset';
    {const m=d.mode==='match'?'match':'go';document.querySelectorAll('input[name="eventMode"]').forEach(r=>r.checked=r.value===m);}
    state.chosen=C.validPoint(d)?{lat:Number(d.lat),lng:Number(d.lng)}:null;
    $('eventDialogTitle').textContent=d.id?'出没予定':'出没予定を登録';
    {const ev=d.id&&state.events.find(x=>x.id===d.id),b=$('eventRemove');b.hidden=!ev;if(ev){const st=isMatch(ev)?matchState(ev):'';const cm=st==='open'||st==='matched';b.dataset.id=ev.id;b.dataset.action=cm?'cancel-match':'delete-event';b.textContent=cm?'募集を取り消す':'予定を消す';}}$('eventSave').textContent=d.id?'変更を保存':'予定を登録する';
    updateCoords();openModal('event');
  }
  function newEvent(event) {
    if(!logged()){state.tab='account';render();notify('予定の登録にはログインしてください');return;}
    if(event){const start=new Date(event.starts_at),end=new Date(event.ends_at);state.draft={id:event.id,title:event.title,date:dateYMD(start),endDate:dateYMD(end),start:timeText(start),end:timeText(end),place:event.place_name,autoPlace:event.auto_place??event.place_name,stadiumPlan:event.stadium_plan,mode:event.mode||'go',details:event.details,...{lat:event.lat,lng:event.lng}};}
    else state.draft=defaultDraft();
    $('placeQuery').value='';$('placeResults').innerHTML='';restoreEvent();
  }
  function venueName(current, candidate){
    return !current.trim() || current===state.draft.autoPlace ? candidate||'' : current;
  }
  function updateCoords() {
    const p=state.chosen,from=p&&state.draft?.fromBspot,c=$('coordText');
    $('placeQuery').closest('.searchline').hidden=!!from;$('placeResults').hidden=!!from;document.querySelector('#eventForm [data-action="pick-map"]').hidden=!!from;
    c.classList.toggle('coord-set',!!p);
    if(from)c.innerHTML=`<span class="coord-ok">✓ ${esc(from)}の位置で登録します</span><button type="button" class="linklike" data-action="place-unlock">変える</button>`;
    else c.innerHTML=p?'<span class="coord-ok">✓ 位置は選べています</span>':'地図上の位置を選んでください。';
  }
  async function saveEvent() {
    gatherDraft();const draft=state.draft, record={...C.eventRecord(draft,selfId()),stadium_plan:draft.stadiumPlan||'unset',auto_place:draft.autoPlace||'',...(state.mode==='live'&&(draft.mode==='match'||(draft.id&&state.events.find(ev=>ev.id===draft.id)?.mode))?{mode:draft.mode==='match'?'match':'go'}:{})};
    {const old=draft.id&&state.events.find(ev=>ev.id===draft.id);
      if(old&&old.partner&&!old.cancelled_at&&(old.starts_at!==record.starts_at&&Date.parse(old.starts_at)!==Date.parse(record.starts_at)||Date.parse(old.ends_at)!==Date.parse(record.ends_at)||old.lat!==record.lat||old.lng!==record.lng||old.place_name!==record.place_name||(old.mode||'go')!==record.mode)
        &&!await askConfirm('日時・場所を変えると、成立している約束は取り消して募集し直します。','約束を取り消して変更しますか？','変更する'))return;}
    if(draft.id&&!state.events.some(ev=>ev.id===draft.id&&ev.user_id===selfId()))throw Error('自分の予定のみ編集できます');
    if(state.mode==='demo') {
      await updateDemo(latest=>{
        if(!draft.id){latest.events.push({id:uid(),...record});return;}
        const event=latest.events.find(ev=>ev.id===draft.id&&ev.user_id===selfId());
        if(!event)throw Error('この予定は削除されています');
        Object.assign(event,record);
      });
    } else {
      const q=draft.id?state.sb.from('events').update(record).eq('id',draft.id).eq('user_id',selfId()):state.sb.from('events').insert(record);
      const {error}=await q.select('id').single();if(error)throw error;await loadLive();
    }
    closeModal('event');closePlace();state.draft=null;state.tab='plans';state.filter='all';state.listQueries.plans='';setSheet(false);render();notify(draft.id?'予定を更新しました':'出没予定を登録しました');
  }
  async function deleteEvent(id) {
    const ev=state.events.find(e=>e.id===id&&e.user_id===selfId());if(!ev)return;
    if(!await askConfirm(`「${ev.title}」を消しますか？`,'予定を消す','消す'))return;
    if(state.mode==='demo'){await updateDemo(latest=>{latest.events=latest.events.filter(e=>e.id!==id);latest.rsvps=latest.rsvps.filter(r=>r.event_id!==id);});}
    else {const {data,error}=await state.sb.from('events').delete().eq('id',id).eq('user_id',selfId()).select('id');if(error)throw error;if(!data?.length)throw Error('削除できませんでした。予定を再読み込みしてください');await loadLive();}
    closeModal('event');state.draft=null;notify('予定を消しました');
  }
  async function rsvp(id) {
    const ev=activeEvents().find(e=>e.id===id);if(!logged()||!ev||ev.user_id===selfId())return;
    const exists=state.rsvps.some(r=>r.event_id===id&&r.user_id===selfId());
    if(state.mode==='demo'){await updateDemo(latest=>{latest.rsvps=latest.rsvps.filter(r=>!(r.event_id===id&&r.user_id===selfId()));if(!exists&&latest.events.some(e=>e.id===id))latest.rsvps.push({event_id:id,user_id:selfId()});});}
    else {const q=exists?state.sb.from('rsvps').delete().eq('event_id',id).eq('user_id',selfId()):state.sb.from('rsvps').insert({event_id:id,user_id:selfId()});const {error}=await q;if(error)throw error;await loadLive();}
    notify(exists?'参加予定を取り消しました':'参加予定に登録しました');
  }
  function selectedPoint() {
    if(!state.selected)return null;
    return {...state.selected,name:clean($('selectedLabel').value)||state.selected.name||'選んだ場所'};
  }
  function showMapTab() {
    state.tab='now';render();if(isMobile())setSheet(true);
  }
  function stadiumText(event){return '当日のスタジアム：'+(EVENT_STADIUM[event.stadium_plan]||'未設定');}
  function eventTimeRange(event) {
    const sameDay=dateYMD(new Date(event.starts_at))===dateYMD(new Date(event.ends_at));
    return fmtDate(event.starts_at)+' 〜 '+(sameDay?timeText(event.ends_at):fmtDate(event.ends_at));
  }
  function renderMapEvent(event) {
    if(!event){closePlace();return;}
    const mine=event.user_id===selfId();
    const participants=attendees(event);
    const joined=!mine&&participants.includes(selfId());
    $('mapEventStatus').textContent=Date.parse(event.starts_at)<=Date.now()?'開催中':'出没予定';
    $('mapEventTitle').textContent=event.title;
    $('mapEventTime').textContent=eventTimeRange(event);
    const placeLink=$('mapEventPlace');
    placeLink.textContent=event.place_name;
    placeLink.href='https://www.google.com/maps/search/?api=1&query='+Number(event.lat)+','+Number(event.lng);
    placeLink.setAttribute('aria-label',event.place_name+'をマップアプリで開く');
    $('mapEventStadium').textContent=stadiumText(event);
    $('mapEventNote').textContent=event.details;
    $('mapEventNote').hidden=!event.details;
    $('mapEventHost').textContent='主催：'+nameFor(event.user_id);
    $('mapEventBadges').innerHTML=profileBadges(event.user_id);
    $('mapEventCount').textContent='参加予定 '+participants.length+'人（主催含む）';
    const action=$('mapEventAction');
    action.dataset.id=event.id;
    action.dataset.action=mine?'edit-event':'rsvp';
    action.textContent=mine?'編集':joined?'参加を取り消す':'参加する';
    action.classList.toggle('is-joined',joined);action.hidden=false;action.disabled=false;
    if(isMatch(event)){const st=matchState(event);
      $('mapEventStatus').textContent=({open:'あと1人で開催',matched:involved(event)?'対戦成立！':'成立済み',cancelled:'中止',closed:'締め切り'})[st];
      $('mapEventCount').innerHTML=st==='matched'&&involved(event)?'相手：'+esc(fullName(mine?event.partner:event.user_id)):mine&&st==='open'?'相手を募集中':'';
      if(mine){action.dataset.action=st==='open'||st==='matched'?'edit-event':'delete-event';action.textContent=st==='open'||st==='matched'?'編集':'削除';}
      else if(st==='open'){action.dataset.action='join-match';action.textContent='自分も行ける';}
      else if(st==='matched'&&event.partner===selfId()&&Date.parse(event.starts_at)>Date.now()){action.dataset.action='leave-match';action.textContent='辞退する';}
      else action.hidden=true;}
  }
  function openMapEvent(event) {
    closePlace();
    state.map.closePopup();
    $('mapSearchResults').hidden=true;
    $('mapSearch').blur();
    showMapTab();
    state.selectedEventId=event.id;
    renderMapEvent(event);
    $('mapEvent').hidden=false;
    document.body.classList.add('place-selected');
    $('mapEvent').querySelector('.map-event-scroll').scrollTop=0;
    $('mapEventTitle').focus({preventScroll:true});
    state.map.setView([event.lat,event.lng],Math.max(state.map.getZoom(),15),{animate:false});
    updateOverlaySizes();
    focusAboveCard([event.lat,event.lng],$('mapEvent'));
  }
  // ピンが上の検索欄・絞り込みと下のカードのあいだ（見えている部分のまん中）に来るように地図を動かす。
  // ほかのタブから来たときは地図の大きさが変わるので、描き直しを待ってから計算する
  function focusAboveCard(ll,card){
    const go=()=>{if(!state.mapReady||!card||card.hidden)return;state.map.invalidateSize({pan:false});
      const box=state.map.getContainer().getBoundingClientRect();if(!box.height)return;
      let top=box.top;document.querySelectorAll('#mapSearchPanel,[data-action="map-layer"]').forEach(el=>{if(el&&el.offsetParent!==null){const r=el.getBoundingClientRect();if(r.height&&r.bottom>top&&r.bottom<box.top+box.height*.5)top=r.bottom;}});
      const cr=card.getBoundingClientRect(),bottom=cr.height&&cr.top>top?Math.min(cr.top,box.bottom):box.bottom;
      const pt=state.map.latLngToContainerPoint(ll),wantX=box.width/2,wantY=(top+bottom)/2-box.top;
      state.map.panBy([pt.x-wantX,pt.y-wantY],{animate:false});};
    requestAnimationFrame(()=>requestAnimationFrame(go));setTimeout(go,320);
  }
  function selectPlace(place, move=true) {
    if(!C.validPoint(place))return;
    closePlace();
    state.selected={lat:Number(place.lat),lng:Number(place.lng),name:clean(place.name)||'指定した地点',address:clean(place.address)};$('selectedPlace').classList.add('is-peek');
    showMapTab();$('mapSearch').blur();$('mapSearchResults').hidden=true;
    $('selectedLabel').value=state.selected.name;
    $('selectedDetail').textContent=state.selected.address||`${state.selected.lat.toFixed(5)}, ${state.selected.lng.toFixed(5)}`;
    if(!state.selected.address&&config.searchUrl){const sel=state.selected,u=config.searchUrl.replace(/search\/?$/,'reverse')+`?format=jsonv2&zoom=17&accept-language=ja&lat=${sel.lat}&lon=${sel.lng}`;
      fetch(u).then(r=>r.ok?r.json():null).then(j=>{if(!j||state.selected!==sel)return;const a=j.address||{};const txt=[a.city||a.town||a.village||'',a.suburb||a.quarter||a.neighbourhood||'',a.road||''].filter(Boolean).join(' ')||j.display_name;if(txt){sel.address=txt;$('selectedDetail').textContent=txt+(j.name?`（${j.name}付近）`:'');}}).catch(()=>{});}
    $('selectedNearby').hidden=true;$('selectedPlace').hidden=false;document.body.classList.add('place-selected');
    updateSavedButton();
    $('areaHereButton').hidden=!(state.extras&&state.mode==='live');{const b=$('bspotHereButton');if(b)b.hidden=!(state.mode==='live'&&(state.bspotsReady||state.bspotsSample));}
    if(state.mapReady){
      state.selectedMarker?.remove();
      state.selectedMarker=L.marker([state.selected.lat,state.selected.lng],{icon:L.divIcon({className:'selected-marker',html:'<span class="selected-pin"></span>',iconSize:[34,44],iconAnchor:[17,41]})}).addTo(state.map);
      if(move)state.map.setView([state.selected.lat,state.selected.lng],16);
      requestAnimationFrame(()=>{
        updateOverlaySizes();
        // Keep the selected pin in the unobscured portion of the map.
        if(move)focusAboveCard([state.selected.lat,state.selected.lng],$('selectedPlace'));
        if(!move)pinIntoView();
      });
      setTimeout(()=>radarScan(state.selected,false),move?120:30);
    }
  }
  function refreshInfo(){
    if($('mapInfo').hidden||!state.infoKey||!state.popByKey)return;
    const html=state.popByKey[state.infoKey];
    if(html===undefined){$('mapInfo').hidden=true;state.infoKey=null;document.body.classList.remove('place-selected');updateOverlaySizes();return;}
    if($('mapInfoBody').innerHTML!==html)$('mapInfoBody').innerHTML=html;
  }
  function showInfo(html,lat,lng,key=null){
    closePlace();hideRadar();endPick();state.infoKey=key;
    $('mapInfoBody').innerHTML=html;$('mapInfo').hidden=false;document.body.classList.add('place-selected');
    requestAnimationFrame(()=>{updateOverlaySizes();if(state.mapReady&&lat!=null){const pt=state.map.latLngToContainerPoint([lat,lng]),limit=state.map.getSize().y-$('mapInfo').offsetHeight-60;if(pt.y>limit)state.map.panBy([0,pt.y-limit],{animate:true});}});
  }
  function closePlace() {
    state.selectedMarker?.remove();state.selectedMarker=null;state.selected=null;
    state.selectedEventId=null;state.infoKey=null;
    $('selectedPlace').hidden=true;$('mapEvent').hidden=true;$('mapInfo').hidden=true;
    document.body.classList.remove('place-selected');updateOverlaySizes();
  }
  function updateSavedButton() {
    if(!state.selected)return;
    const exists=savedSpots().some(p=>placeKey(p)===placeKey(state.selected));
    $('saveSpotButton').textContent=exists?'★ 保存済み（タップで解除）':'☆ この場所を保存';
    $('saveSpotButton').setAttribute('aria-pressed',String(exists));
  }
  function saveSelected() {
    const place=selectedPoint();if(!place)return;
    const key=SPOTS_KEY+':'+selfId(),spots=savedSpots(),exists=spots.some(p=>placeKey(p)===placeKey(place));
    const next=spots.filter(p=>placeKey(p)!==placeKey(place));
    if(!exists){if(next.length>=100)throw Error('保存できる場所は100件までです');next.unshift(place);}
    storage.set(key,next);state.selected=place;updateSavedButton();render();notify(exists?'場所の保存を解除しました':'場所をこの端末に保存しました');
  }
  const CHECKIN_KEY='beyspot_checkin_minutes';
  const CHECKIN_CHOICES=[30,60,120,180];
  const minutesLabel=m=>m<60?`${m}分`:`${m/60}時間`;
  function checkinMinutes(){const v=Number($('checkinDuration')?.value);return CHECKIN_CHOICES.includes(v)?v:60;}
  function updateCheckinNote(){return;const m=checkinMinutes();$('selectedNote').textContent=state.mode==='demo'?`「ここにいる」は選んだ地点を${minutesLabel(m)}、端末内に登録します。`:`「ここにいる」は選んだ地点を${minutesLabel(m)}、利用者に共有します。あとから停止できます。`;}
  async function registerHere() {
    const place=selectedPoint();if(!place)return;
    if(!logged())throw Error('ログインしてください');
    if(state.share||activePeople().some(p=>p.user_id===selfId()))await stopShare(true);
    const minutes=checkinMinutes();storage.set(CHECKIN_KEY,minutes);
    const token=shares.begin();state.share={token,until:Date.now()+minutes*60000,kind:'manual',privacy:'exact',phase:'locating'};
    try{
      const sent=await publishLocation(place,Date.now(),token);if(!sent)throw Error('地点を登録できませんでした');
      state.stopFailed=false;closePlace();showMapTab();notify(state.mode==='demo'?`この場所にいる状態を${minutesLabel(minutes)}登録しました`:`この場所を${minutesLabel(minutes)}共有します`);
    }catch(error){state.share=null;throw error;}
  }
  // フリバスペースから出没予定（期間限定なら、その時間を最初から入れておく）
  function eventAtBspot(b){
    newEvent();if(!state.draft)return;
    const d={...state.draft,fromBspot:(isTemp(b)?'期間限定フリバ':'フリバスペース')+`「${b.name}」`,title:state.draft.title||b.name.slice(0,60),stadiumPlan:'store',place:b.name,autoPlace:b.name,lat:Number(b.lat),lng:Number(b.lng)};
    if(isTemp(b)){const j=t=>new Date(t+9*3600e3).toISOString(),s0=Math.max(Date.parse(b.starts_at),Math.ceil(Date.now()/9e5)*9e5),e0=Date.parse(b.ends_at);
      if(s0<e0){d.date=j(s0).slice(0,10);d.start=j(s0).slice(11,16);d.endDate=j(e0).slice(0,10);d.end=j(e0).slice(11,16);}}
    state.draft=d;closePlace();restoreEvent();
  }
  function eventHere() {
    const place=selectedPoint();if(!place)return;
    newEvent();if(!state.draft)return;
    state.draft={...state.draft,place:place.name,autoPlace:place.name,lat:place.lat,lng:place.lng};closePlace();restoreEvent();
  }
  function updateOverlaySizes() {
    const activeCard=!$('mapInfo').hidden?$('mapInfo'):$('mapEvent').hidden?$('selectedPlace'):$('mapEvent');
    document.documentElement.style.setProperty('--place-height',activeCard.hidden?'0px':activeCard.offsetHeight+'px');
    document.documentElement.style.setProperty('--sheet-height',$('sidePanel').offsetHeight+'px');
  }
  // 場所検索：Mapbox（店名・施設・駅）＋国土地理院（住所）。Mapboxが使えないときはPhoton・Nominatim
  const JP_BBOX='122,24,154,46';
  const isAddressy=q=>/[0-9０-９一二三四五六七八九十]+(丁目|番地?|号)|[都道府県市区町村]/.test(q);
  async function getJSON(url,ms=8000){const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);try{const r=await fetch(url,{headers:{Accept:'application/json'},signal:c.signal});if(!r.ok)throw Error('http '+r.status);return await r.json();}finally{clearTimeout(t);}}
  async function searchGSI(q){
    const data=await getJSON('https://msearch.gsi.go.jp/address-search/AddressSearch?q='+encodeURIComponent(q));
    return (Array.isArray(data)?data:[]).slice(0,5).map(f=>({lat:Number(f.geometry?.coordinates?.[1]),lng:Number(f.geometry?.coordinates?.[0]),name:clean(f.properties?.title),address:clean(f.properties?.title)})).filter(C.validPoint);
  }
  // 店名・施設・駅・住所：Mapbox Search Box（地図の真ん中に近い順）
  async function searchMapbox(q){
    if(!config.mapboxToken)throw Error('no token');
    const u=new URL('https://api.mapbox.com/search/searchbox/v1/forward');
    for(const [k,v] of Object.entries({q,language:'ja',country:'jp',limit:'8',access_token:config.mapboxToken}))u.searchParams.set(k,v);
    if(state.mapReady){const c=state.map.getCenter();u.searchParams.set('proximity',c.lng.toFixed(5)+','+c.lat.toFixed(5));}
    const data=await getJSON(u);
    return (data?.features||[]).map(f=>{const pr=f.properties||{},co=pr.coordinates||{};const lat=Number(co.latitude??f.geometry?.coordinates?.[1]),lng=Number(co.longitude??f.geometry?.coordinates?.[0]);
      return {lat,lng,name:clean(pr.name)||q,address:clean(pr.full_address||pr.place_formatted||''),src:'mb'};}).filter(C.validPoint);
  }
  async function searchPhoton(q){
    const u=new URL('https://photon.komoot.io/api/');u.searchParams.set('q',q);u.searchParams.set('limit','6');u.searchParams.set('bbox',JP_BBOX);
    if(state.mapReady){const c=state.map.getCenter();u.searchParams.set('lat',c.lat.toFixed(4));u.searchParams.set('lon',c.lng.toFixed(4));}
    const data=await getJSON(u);
    return (data?.features||[]).map(f=>{const pr=f.properties||{},addr=[pr.state,pr.city,pr.district,pr.locality,pr.street,pr.housenumber].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(' ');
      return {lat:Number(f.geometry?.coordinates?.[1]),lng:Number(f.geometry?.coordinates?.[0]),name:clean(pr.name)||clean(addr)||q,address:clean(addr)};}).filter(C.validPoint);
  }
  async function searchNominatim(q){
    const wait=1100-(Date.now()-state.searchAt);if(wait>0)await new Promise(r=>setTimeout(r,wait));state.searchAt=Date.now();
    const url=new URL(config.searchUrl||'https://nominatim.openstreetmap.org/search');
    for(const [key,value] of Object.entries({format:'jsonv2',limit:'6','accept-language':'ja',countrycodes:'jp',q}))url.searchParams.set(key,value);
    const data=await getJSON(url,12000);
    return (Array.isArray(data)?data:[]).filter(p=>C.validPoint({lat:p.lat,lng:p.lon})).map(p=>({lat:Number(p.lat),lng:Number(p.lon),name:clean(p.name)||clean(p.display_name).split(',')[0],address:clean(p.display_name)}));
  }
  async function lookupPlaces(query,typing=false) {
    const q=clean(query);if(!q)throw Error('場所名や住所を入力してください');
    const direct=C.coordsFromMapUrl(q);
    if(direct)return [{...direct,name:'指定した地点',address:`緯度 ${direct.lat.toFixed(5)} ・ 経度 ${direct.lng.toFixed(5)}`}];
    if(/^https?:\/\//i.test(q))throw Error('短縮URLは展開できません。場所名・住所・緯度,経度で検索できます');
    const local=savedSpots().filter(p=>(p.name+' '+p.address).toLowerCase().includes(q.toLowerCase()));
    const key=(typing?'t:':'e:')+q;
    if(state.searchCache[key])return mergePlaces(local,state.searchCache[key]);
    // Mapboxを主に使い、住所らしい入力は国土地理院も合わせる。Mapboxが使えないときだけ、これまでのPhoton・Nominatim
    const [mbR,gsiR]=await Promise.allSettled([searchMapbox(q),searchGSI(q)]);
    const mb=mbR.status==='fulfilled'?mbR.value:[],gsi=gsiR.status==='fulfilled'?gsiR.value:[];
    let backup=[];
    if(mbR.status==='rejected'){const jobs=[searchPhoton(q)];if(!typing)jobs.push(searchNominatim(q));backup=(await Promise.allSettled(jobs)).flatMap(r=>r.status==='fulfilled'?r.value:[]);}
    if(!mb.length&&!gsi.length&&!backup.length&&mbR.status==='rejected'&&gsiR.status==='rejected'){if(local.length)return local;throw Error('検索できませんでした。地図を長押しでも選べます');}
    const places=isAddressy(q)?[...gsi,...mb,...backup]:[...mb,...backup,...gsi];
    const merged=mergePlaces([],places);state.searchCache[key]=merged;return mergePlaces(local,merged);
  }
  function mergePlaces(first,second) {
    const seen=new Set();return [...first,...second].filter(p=>{const key=Number(p.lat).toFixed(3)+','+Number(p.lng).toFixed(3)+'|'+p.name;if(seen.has(key))return false;seen.add(key);return true;}).slice(0,8);
  }
  function placeResultsHTML(places,action) {
    return places.map((p,i)=>`<button type="button" class="place-result" data-action="${action}" data-index="${i}"><span class="place-result-icon" aria-hidden="true">⌖</span><span><strong>${esc(p.name)}</strong><small>${esc(p.address)}</small></span></button>`).join('');
  }
  async function searchMap() {
    clearTimeout(state.suggestTimer);const request=++state.mapSearchRequest,area=$('mapSearchResults');
    const q=clean($('mapSearch').value);if(!q){showSavedResults();return;}
    closePlace();showMapTab();area.hidden=false;area.innerHTML='<p class="search-message">場所を検索しています…</p>';
    try{
      const places=await lookupPlaces(q);if(request!==state.mapSearchRequest)return;state.mapHits=places;
      area.innerHTML=places.length?placeResultsHTML(places,'select-map-place'):'<p class="search-message">見つかりませんでした。地図を長押しでも選べます。</p>';
    }catch(error){if(request===state.mapSearchRequest)area.innerHTML=`<p class="search-message">${esc(error.message)}</p>`;}
    $('mapSearch').blur();
  }
  async function suggestMap(){
    const request=++state.mapSearchRequest,area=$('mapSearchResults'),q=clean($('mapSearch').value);if(q.length<2)return;
    try{const places=await lookupPlaces(q,true);if(request!==state.mapSearchRequest)return;state.mapHits=places;
      area.hidden=false;area.innerHTML=places.length?placeResultsHTML(places,'select-map-place'):'<p class="search-message">候補がありません。「検索」で詳しく探せます。</p>';}catch(_){}
  }
  function showSavedResults() {
    if(clean($('mapSearch').value))return;
    state.mapHits=savedSpots().slice(0,8);const area=$('mapSearchResults');area.hidden=false;
    area.innerHTML=state.mapHits.length?'<p class="search-caption">保存した場所</p>'+placeResultsHTML(state.mapHits,'select-map-place'):'<p class="search-message">駅名・施設名・住所で探せます。地図を長押しでも選べます。</p>';
  }
  function locateMe() {
    if(!navigator.geolocation||!window.isSecureContext){notify('この開き方ではGPSを使えません。場所検索か地図タップで登録できます');return;}
    notify('現在地を取得しています…');
    navigator.geolocation.getCurrentPosition(position=>selectPlace({lat:position.coords.latitude,lng:position.coords.longitude,name:'現在地'}),()=>notify('現在地を取得できません。Safariの位置情報の許可を確認するか、地図から指定してください'),{enableHighAccuracy:true,timeout:15000,maximumAge:10000});
  }
  async function searchPlace() {
    const request=++state.searchRequest,area=$('placeResults');area.innerHTML='<p class="search-message">検索中…</p>';
    try{const places=await lookupPlaces($('placeQuery').value);if(request!==state.searchRequest)return;state.lastHits=places;
      area.innerHTML=places.length?placeResultsHTML(places,'select-event-place'):'<p class="search-message">見つかりませんでした。地図から指定できます。</p>';
    }catch(error){if(request===state.searchRequest)area.innerHTML=`<p class="search-message">${esc(error.message)}</p>`;}
  }
  function pickEvent() { gatherDraft();if(!state.mapReady){notify('地図が利用できません。検索または緯度,経度で指定してください');return;}closePlace();closeModal('event');state.pickMode='event';$('pickPrompt').hidden=false;$('pickText').textContent='予定を登録する地点をタップ';setSheet(true); }
  function endPick() { state.pickMode=null;$('pickPrompt').hidden=true; }
  function cancelPick() { const was=state.pickMode;endPick();if(was==='event')restoreEvent();else{if(was==='area')state.tab='account';setSheet(false);render();} }
  function shareSettings() { return {minutes:Number($('shareDuration')?.value||60),privacy:'exact'}; }
  function clearWatch() { if(state.geowatch!==null){navigator.geolocation?.clearWatch(state.geowatch);state.geowatch=null;}state.freshRequest=false; }
  async function publishLocation(point, measuredAt, token) {
    const share=state.share;if(!share||!shares.current(token)||share.token!==token||Date.now()>=share.until)return false;
    if(!C.validPoint(point)||!Number.isFinite(measuredAt)||Date.now()-measuredAt>60000||measuredAt>Date.now()+10000)return false;
    const mode=state.mode,client=state.sb,userId=selfId();
    const location=share.privacy==='approx'?C.coarse(point.lat,point.lng):point;
    const record={user_id:userId,lat:Number(location.lat),lng:Number(location.lng),precision:share.privacy,kind:share.kind==='manual'?'checkin':'live',updated_at:new Date(measuredAt).toISOString(),expires_at:new Date(share.until).toISOString()};
    return shares.enqueue(token,async()=>{
      if(mode==='demo'){await updateDemo(latest=>{
        if(share.written && !latest.positions.some(p=>p.user_id===userId && p.session===share.session))return;
        share.session ||= uid();share.written=true;
        latest.positions=latest.positions.filter(p=>p.user_id!==userId);
        latest.positions.push({...record,session:share.session});
      });}
      else{const {error}=await client.from('positions').upsert(record);if(error)throw error;}
      if(!shares.current(token))return false;
      state.lastPush=Date.now();share.phase='active';
      if(mode==='live')await loadLive();else render();return true;
    });
  }
  async function stopShare(silent=false) {
    const mode=state.mode,client=state.sb,userId=selfId();clearWatch();state.share=null;endPick();
    try{
      await shares.stop(async()=>{
        if(mode==='demo'){await updateDemo(latest=>{latest.positions=latest.positions.filter(p=>p.user_id!==userId);});}
        else if(client&&userId){const {error}=await client.from('positions').delete().eq('user_id',userId);if(error)throw error;}
      });
      state.stopFailed=false;if(mode==='live'&&client===state.sb&&state.user)await loadLive();render();if(!silent)notify('位置共有を停止しました');
    }catch(error){state.stopFailed=true;render();throw Error('GPS更新は停止しました。公開停止に失敗しました。通信を確認して再試行してください');}
  }
  function receiveGps(position, token) {
    const share=state.share;if(!share||share.token!==token||!shares.current(token)||document.hidden)return;
    const timestamp=Number(position.timestamp);state.lastPosition=Date.now();
    if(Date.now()-state.lastPush<12000&&share.phase==='active')return;
    const first=share.phase!=='active';
    publishLocation({lat:position.coords.latitude,lng:position.coords.longitude},timestamp,token).then(sent=>{
      if(sent&&first){notify('現在地の共有を開始しました');if(state.mapReady)state.map.setView([position.coords.latitude,position.coords.longitude],14);}
    }).catch(error=>notify('位置を更新できません：'+error.message));
  }
  function gpsError(error,token) {
    if(!state.share||state.share.token!==token)return;
    if(error.code===1){stopShare(true).catch(e=>notify(e.message));notify('位置情報が許可されていません。地図からの指定も使えます');}
    else{state.share.phase=state.lastPush?'active':'locating';notify('GPSを取得できません。窓際で試すか、地図から指定してください');}
    render();
  }
  const SHARE_KEY='beyspot_share_minutes';
  function askShare(){
    if(!logged())throw Error('ログインしてください');
    if(state.share||myNow())return;
    const saved=Number(storage.get(SHARE_KEY,60)),m=CHECKIN_CHOICES.includes(saved)?saved:60;
    document.querySelectorAll('input[name="shareMinutes"]').forEach(r=>{r.checked=Number(r.value)===m;});
    closePlace();openModal('shareAsk');setTimeout(()=>$('shareAskOverlay').querySelector('[data-action="close-share-ask"]').focus(),0);
  }
  function confirmShare(){
    const m=Number(document.querySelector('input[name="shareMinutes"]:checked')?.value)||60;
    storage.set(SHARE_KEY,m);closeModal('shareAsk');startGps(m);
  }
  function updateShareUI(){
    const mine=logged()?myNow():null,on=!!state.share||!!mine;
    document.body.classList.toggle('is-sharing',on);
    const b=$('shareBanner'),f=$('shareFab');if(!b)return;
    b.hidden=!on;
    if(on){const left=Math.max(0,Math.ceil((nowUntil()-Date.now())/60000));const t=state.share?.phase==='locating'?'位置を取得中…':`残り${left>=60?`${Math.floor(left/60)}時間${left%60?left%60+'分':''}`:`${left}分`}・全員に表示`;if($('shareBannerLeft').textContent!==t)$('shareBannerLeft').textContent=t;}
    const html=on?'<span class="fab-stop" aria-hidden="true"></span>共有を止める':'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20z" fill="currentColor"/><path d="M12 10v4.5M12 17.2v.1" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>位置情報を共有';
    if(f&&f.dataset.on!==String(on)){f.dataset.on=String(on);f.innerHTML=html;f.classList.toggle('on',on);}
  }
  function startGps(minutes) {
    if(!logged())throw Error('ログインしてください');
    if(state.share)return;
    if(!navigator.geolocation||!window.isSecureContext)throw Error('GPSにはHTTPSまたはlocalhostで開く必要があります。地図からの指定も使えます');
    const settings={minutes:Number(minutes)||60,privacy:'exact'},token=shares.begin();
    state.share={token,until:Date.now()+Math.min(180,Math.max(1,settings.minutes))*60000,privacy:settings.privacy,kind:'gps',phase:'locating'};
    state.stopFailed=false;state.lastPosition=0;state.lastPush=0;
    state.geowatch=navigator.geolocation.watchPosition(p=>receiveGps(p,token),e=>gpsError(e,token),{enableHighAccuracy:settings.privacy==='exact',maximumAge:10000,timeout:15000});render();
  }
  function freshGps() {
    const share=state.share;if(!share||share.kind!=='gps'||state.freshRequest||document.hidden)return;
    state.freshRequest=true;
    navigator.geolocation.getCurrentPosition(p=>{state.freshRequest=false;receiveGps(p,share.token);},e=>{state.freshRequest=false;gpsError(e,share.token);},{enableHighAccuracy:share.privacy==='exact',maximumAge:10000,timeout:15000});
  }
  function myNow(){return activePeople().find(p=>p.user_id===selfId());}
  function nowUntil(){const n=myNow();return state.share?.until||(n?Date.parse(n.expires_at):0);}
  function fillNow(){
    const n=myNow();if(!n&&!state.share){closeModal('now');return;}
    const gps=state.share?state.share.kind==='gps':n?.kind!=='checkin';
    $('nowKind').textContent=gps?'GPS':'地図で選んだ地点';
    const left=Math.max(0,Math.ceil((nowUntil()-Date.now())/60000));
    $('nowLeft').textContent='あと'+(left>=60?`${Math.floor(left/60)}時間${left%60?left%60+'分':''}`:`${left}分`);
  }
  function editNow(){
    if(!myNow()&&!state.share)return;
    closePlace();const saved=Number(storage.get(CHECKIN_KEY,60));$('nowDuration').value=String(CHECKIN_CHOICES.includes(saved)?saved:60);
    fillNow();openModal('now');
  }
  async function changeNowTime(){
    const m=Number($('nowDuration').value);if(!CHECKIN_CHOICES.includes(m))return;storage.set(CHECKIN_KEY,m);
    const until=Date.now()+m*60000,n=myNow();if(state.share)state.share.until=until;
    if(state.mode==='demo'){await updateDemo(latest=>{latest.positions.forEach(p=>{if(p.user_id===selfId())p.expires_at=new Date(until).toISOString();});});render();}
    else if(n){const {error}=await state.sb.from('positions').upsert({user_id:n.user_id,lat:n.lat,lng:n.lng,precision:n.precision,kind:n.kind,updated_at:n.updated_at,expires_at:new Date(until).toISOString()});if(error)throw error;await loadLive();}
    fillNow();notify(`あと${minutesLabel(m)}にしました`);
  }
  function editOwn(key){
    try{
      if(key==='now')editNow();
      else if(key.startsWith('area:')){const a=myAreas().find(x=>x.id===key.slice(5));if(a)openArea(a);}
      else if(key.startsWith('event:')){const ev=state.events.find(x=>x.id===key.slice(6)&&x.user_id===selfId());if(ev){closePlace();newEvent(ev);}}
    }catch(e){notify(e.message);}
  }
  function manualShare() {
    if(!state.mapReady)throw Error('地図が利用できません');
    closePlace();showMapTab();state.privacy=shareSettings().privacy;state.pickMode='manual';$('pickText').textContent='登録したい地点をタップ';$('pickPrompt').hidden=false;setSheet(true);notify('場所を検索するか、地図をタップして選んでください');
  }
  // ---- 出没エリア ----
  function openArea(area){
    if(!state.user)throw Error('ニックネームではじめると登録できます');
    if(!area.id&&myAreas().length>=AREA_MAX)throw Error(`出没エリアは${AREA_MAX}か所までです。マイページで消してから追加してください`);
    state.areaDraft={id:area.id||'',lat:Number(area.lat),lng:Number(area.lng)};
    $('areaLabel').value=area.name&&area.name!=='地図で選んだ場所'&&area.name!=='現在地'?area.name:'';
    $('areaWhen').value=area.when_text||'';
    $('areaDialogTitle').textContent=area.id?'出没エリアを編集':'出没エリアに登録';
    $('areaSave').textContent=area.id?'変更を保存':'登録する';
    $('areaCount').textContent=area.id?'':`登録済み ${myAreas().length}/${AREA_MAX}`;
    $('areaDialogTitle').textContent=area.id?'出没エリア':'出没エリアに登録';
    $('areaHint').hidden=$('areaNotice').hidden=!!area.id;$('areaRemove').hidden=!area.id;$('areaRemove').dataset.id=area.id||'';
    closePlace();openModal('area');
  }
  function addAreaFromMap(){
    if(!state.mapReady)throw Error('地図が利用できません');
    if(myAreas().length>=AREA_MAX)throw Error(`出没エリアは${AREA_MAX}か所までです`);
    closePlace();state.tab='now';render();state.pickMode='area';$('pickText').textContent='出没エリアにする場所をタップ（検索も使えます）';$('pickPrompt').hidden=false;setSheet(true);
  }
  async function saveArea(){
    const d=state.areaDraft;if(!d)return;
    const name=clean($('areaLabel').value),when=clean($('areaWhen').value);
    if(!name)throw Error('場所の名前を入れてください');if(name.length>60||when.length>40)throw Error('入力できる文字数を超えています');
    const record={name,when_text:when,lat:d.lat,lng:d.lng};
    const q=d.id?state.sb.from('areas').update(record).eq('id',d.id).eq('user_id',selfId()):state.sb.from('areas').insert({...record,user_id:selfId()});
    const {error}=await q;if(error)throw Error(/3か所/.test(error.message)?'出没エリアは3か所までです':'登録できませんでした：'+error.message);
    closeModal('area');state.areaDraft=null;await loadLive();notify(d.id?'出没エリアを更新しました':'出没エリアに登録しました');
  }
  async function deleteArea(id){
    const a=myAreas().find(x=>x.id===id);if(!a)return;
    if(!await askConfirm(`「${a.name}」を出没エリアから外しますか？`,'エリアを外す','外す'))return;
    const {error}=await state.sb.from('areas').delete().eq('id',id).eq('user_id',selfId());if(error)throw error;closeModal('area');state.areaDraft=null;await loadLive();notify('出没エリアから外しました');
  }
  // ---- 対戦記録 ----
  function battleCandidates(){
    const me=selfId(),q=clean(state.battleDraft?.query).toLowerCase().replace(/＃/g,'#');
    const valid=id=>id&&id!==me&&state.profiles.some(p=>p.id===id);
    if(q){
      const [namePart,tagPart]=q.includes('#')?[q.split('#')[0].trim(),q.split('#')[1].trim()]:[q,''];
      const digits=!tagPart&&/^\d{2,4}$/.test(namePart);
      const hit=p=>{const n=(p.display_name||'').toLowerCase(),t=p.tag||'';
        if(digits)return t.startsWith(namePart)||n.includes(namePart);
        return (!namePart||n.includes(namePart))&&(!tagPart||t.startsWith(tagPart));};
      return [{title:'検索結果',ids:state.profiles.filter(p=>p.id!==me&&hit(p)).slice(0,30).map(p=>p.id)}];
    }
    const groups=[],used=new Set();
    const add=(title,ids)=>{const list=[...new Set(ids)].filter(id=>valid(id)&&!used.has(id)).slice(0,8);list.forEach(id=>used.add(id));if(list.length)groups.push({title,ids:list});};
    const base=activePeople().find(p=>p.user_id===me)||myAreas()[0];
    const near=activePeople().filter(p=>p.user_id!==me);
    if(base)near.sort((a,b)=>meters(base,a)-meters(base,b));
    add('近くにいる人',near.map(p=>p.user_id));
    const mine=myAreas();add('同じ出没エリアの人',state.areas.filter(a=>a.user_id!==me&&mine.some(m=>meters(m,a)<800)).map(a=>a.user_id));
    add('最近対戦した人',myBattles().map(b=>battleView(b).other));
    return groups;
  }
  function renderBattleForm(){
    const d=state.battleDraft;if(!d)return;
    const box=$('battleOpponent');
    if(d.free){box.innerHTML=`<div class="field"><label for="battleFreeNick">相手のニックネーム</label><input autocomplete="off" id="battleFreeNick" maxlength="32" value="${esc(d.freeName||'')}" placeholder="例：ケイタ"></div><button type="button" class="linklike" data-action="battle-free">登録している人から選ぶ</button>`;$('battleFreeNick').addEventListener('input',e=>{d.freeName=e.target.value;});}
    else if(d.opponent){box.innerHTML=`<div class="picked-opponent">${avatarHTML(d.opponent)}<div><strong>${esc(fullName(d.opponent))}</strong>${profileBadges(d.opponent)}</div><button type="button" class="tiny-btn" data-action="pick-opponent" data-id="">変える</button></div>`;}
    else{
      const groups=battleCandidates();
      box.innerHTML=`<div class="field"><label for="battleSearch">対戦相手</label><input id="battleSearch" type="search" placeholder="ニックネームか #番号 で探す" autocomplete="off" value="${esc(d.query||'')}"></div><div id="battleCandidates" class="candidate-list">${candidateHTML(groups)}</div><button type="button" class="linklike" data-action="battle-free">相手がまだ登録していない</button>`;
      $('battleSearch').addEventListener('input',()=>{d.query=$('battleSearch').value;$('battleCandidates').innerHTML=candidateHTML(battleCandidates());});
    }
    $('battleResultField').hidden=!d.free;
    $('battleHelp').textContent=d.free?'自分だけのメモになります。':'勝った人が記録して、負けた人がOKすると確定します。';
    const sb=$('battleForm').querySelector('button[type="submit"]');if(sb)sb.textContent=d.free?'記録する':'勝ったので記録する';
    document.querySelectorAll('[data-action="battle-result"]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.value===d.result)));
  }
  function candidateHTML(groups){
    return groups.map(g=>`<p class="candidate-title">${esc(g.title)}</p>${g.ids.map(id=>`<button type="button" class="candidate" data-action="pick-opponent" data-id="${esc(id)}">${avatarHTML(id)}<span><strong>${esc(nameFor(id))}</strong><small>#${esc(tagFor(id)||'----')}${(()=>{const r=recordOf(id);return r.total?' ・ '+recordText(r):'';})()}</small></span></button>`).join('')}`).join('')||'<p class="hint">名前か #番号 で探してください。</p>';
  }
  function openBattle(opponent){
    if(!state.user)throw Error('ニックネームではじめると記録できます');
    state.battleDraft={opponent:opponent&&opponent!==selfId()?opponent:'',result:'',free:false,query:''};
    renderBattleForm();openModal('battle');
  }
  async function saveBattle(){
    const d=state.battleDraft;if(!d)return;
    if(d.free)d.freeName=clean($('battleFreeNick')?.value);
    if(!d.free&&!d.opponent)throw Error('対戦相手を選んでください');
    if(d.free&&!d.freeName)throw Error('相手のニックネームを入れてください');
    if(!d.free){
      d.result='win';
      const dup=incomingRequests().find(b=>b.reporter===d.opponent);
      if(dup)throw Error(`${nameFor(d.opponent)}さんがもう記録しています。承認待ちから「OK」してください`);
    }
    if(!d.result)throw Error('勝ち・負けを選んでください');
    const record={reporter:selfId(),result:d.result,
      ...(d.free?{status:'memo',opponent:null,opponent_name:d.freeName.slice(0,32)}:{status:'pending',opponent:d.opponent,opponent_name:''})};
    const {data:ins,error}=await state.sb.from('battles').insert(record).select('*').single();if(error)throw Error('記録できませんでした：'+error.message);
    closeModal('battle');state.battleDraft=null;await loadLive();
    if(!d.free&&state.powerReady&&d.result!=='draw'&&ins&&ins.rate_slot===false){notify(SAME_DAY_MSG);return;}
    notify(d.free?'メモとして記録しました':`記録しました。${nameFor(d.opponent)}さんがOKすると確定します`);
  }
  async function confirmBattle(id){
    const {error}=await state.sb.rpc('confirm_battle',{battle_id:id});if(error)throw Error('承認できませんでした');await loadLive();if(!$('powerOverlay').classList.contains('open'))notify('対戦を確定しました');
  }
  async function removeBattle(id,reject){
    const b=state.battles.find(x=>x.id===id);if(!b)return;
    const ok=reject?await askConfirm(`${fullName(b.reporter)}さんが登録した対戦を「ちがう」として消しますか？`,'対戦記録を確認','ちがうので消す'):await askConfirm('この対戦記録を消しますか？確定済みの場合、相手の戦績からも消えます。','対戦記録を消す','消す');
    if(!ok)return;
    const {data,error}=await state.sb.from('battles').delete().eq('id',id).select('id');if(error)throw error;if(!data?.length)throw Error('消せませんでした');
    await loadLive();notify(reject?'記録を消しました':'対戦記録を消しました');
  }
  async function setProfile() {
    const displayName = clean($('nickField').value);
    const stadiumStatus = $('stadiumStatus').value;
    if (!displayName || displayName.length > 32) throw Error('ニックネームは1〜32文字で入力してください');
    if (!Object.hasOwn(STADIUM_OPTIONS, stadiumStatus)) {
      throw Error('スタジアムを選び直してください');
    }
    const record = {id:selfId(), display_name:displayName, stadium_status:stadiumStatus,battle_ready:$('battleReady').value==='yes'};
    if (state.mode === 'demo') {
      await updateDemo(latest=>Object.assign(latest.profiles.find(person=>person.id===selfId()),record));
    } else {
      const {error} = await state.sb.from('profiles').upsert(record).select('id').single();
      if (error) throw error;
      await loadLive();
    }
    notify('プロフィールを保存しました');
  }
  async function sendReport(reason) {
    const target=state.pendingReport;closeModal('report');if(!target)return;
    if(state.mode==='demo'){state.localReports={...(state.localReports||{}),[target.type+':'+target.id]:1};render();notify('通報しました（試用版では保存されません）');return;}
    const {error}=await state.sb.from('reports').insert({reporter:selfId(),target_type:target.type,target_id:String(target.id),reason});
    if(error&&error.code!=='23505')throw error;
    await loadLive();notify('通報しました。ご協力ありがとうございます');
  }
  async function loadLive() {
    const client=state.sb,userId=selfId(),revision=state.revision,request=++state.request;if(!client)return;
    const results=await Promise.all([
      client.from('profiles').select('*').limit(1000),
      client.from('positions').select('user_id,lat,lng,precision,updated_at,expires_at,kind').gt('expires_at',iso()).or(`kind.eq.checkin,updated_at.gt.${new Date(Date.now()-C.FRESH_MS).toISOString()}`).limit(1000),
      client.from('events').select('*').gt('ends_at',iso()).order('starts_at',{ascending:true}).limit(300),
      client.from('rsvps').select('event_id,user_id').limit(10000),
      state.user?client.from('reports').select('target_type,target_id,reporter').limit(10000):Promise.resolve({data:[]})
    ]);
    if(client!==state.sb||userId!==selfId()||revision!==state.revision||request!==state.request)return;
    const error=results.find(r=>r.error)?.error;if(error){setStatus('データを更新できません。通信状態と接続設定を確認してください。',true);throw error;}
    [state.profiles,state.positions,state.events,state.rsvps,state.reports]=results.map(r=>r.data||[]);
    // 出没エリア・対戦記録（DBの準備がまだなら、この機能だけ隠す）
    const extra=await Promise.all([
      client.from('areas').select('*').limit(3000),
      client.from('battles').select('*').order('played_at',{ascending:false}).limit(3000)
    ]);
    if(client!==state.sb||userId!==selfId()||request!==state.request)return;
    state.extras=!extra.some(r=>r.error);
    [state.areas,state.battles]=state.extras?extra.map(r=>r.data||[]):[[],[]];
    {const qs=[client.from('power_stats').select('*').limit(3000)];
      if(state.user)qs.push(client.from('power_slots').select('*').gte('day',new Date(Date.now()+9*3600e3-864e5).toISOString().slice(0,10)),client.rpc('my_power_results'));
      const pr=await Promise.all(qs);if(client!==state.sb||userId!==selfId()||request!==state.request)return;state.powerReady=state.extras&&!pr[0].error;
      state.power=state.powerReady?pr[0].data||[]:[];state.slots=pr[1]&&!pr[1].error?pr[1].data||[]:[];state.powerResults=pr[2]&&!pr[2].error?pr[2].data||[]:[];}
    {const tq=await Promise.all([client.from('bspot_edits').select('spot_id,user_id,kind,at').limit(10000),client.from('events').select('id,user_id,partner,starts_at,cancelled_at').not('partner','is',null).limit(3000)]);
      if(client!==state.sb||userId!==selfId()||request!==state.request)return;
      state.bspotEdits=tq[0].error?[]:tq[0].data||[];state.doneMatches=tq[1].error?[]:tq[1].data||[];}
    state.traces=[]; // 気配は廃止（2026-12-02）。共有を止めたら何も残さない
    {const sv=await client.from('spot_visits').select('id,user_id,lat,lng,place_name,day').gte('day',todayJST()).limit(3000);if(client!==state.sb||userId!==selfId()||request!==state.request)return;state.visitsReady=!sv.error;state.visits=sv.error?[]:(sv.data||[]);}
    {const COLS='id,name,lat,lng,equipment,paid,price_note,status,paused_until,status_note,confirmed_at,url,memo';
      let bs=await client.from('battle_spots').select(COLS+',starts_at,ends_at').limit(3000);state.bspotTempReady=!bs.error;
      if(bs.error)bs=await client.from('battle_spots').select(COLS).limit(3000);
      if(!bs.error&&!state.bspotTempReady&&/preview/.test(location.pathname))bs={data:[...(bs.data||[]),...TEMP_SAMPLE()],error:null};if(client!==state.sb||userId!==selfId()||request!==state.request)return;state.bspotsReady=!bs.error;state.bspotsSample=!!bs.error&&/preview/.test(location.pathname);state.bspots=bs.error?(state.bspotsSample?BSPOT_SAMPLE():[]):(bs.data||[]);}
    computeTitles();setStatus();noticeRequests();render();bumpAreas();checkPowerResults();checkMatches();checkNewTitles();
  }
  function noticeRequests(){
    if(!state.user)return;
    const ids=incomingRequests().map(b=>b.id);
    if(state.knownRequests&&ids.some(id=>!state.knownRequests.includes(id)))notify('対戦の承認リクエストが届きました（対戦タブ）');
    state.knownRequests=ids;
  }
  async function bumpAreas(){
    // 自分の出没エリアに「最近も使っている」しるしをつける（1日1回）
    if(state.seenBumped||!state.user||!state.extras)return;
    const old=myAreas().filter(a=>Date.now()-Date.parse(a.seen_at)>86400000);state.seenBumped=true;
    if(old.length)await state.sb.from('areas').update({seen_at:iso()}).in('id',old.map(a=>a.id)).eq('user_id',selfId());
  }
  function scheduleLoad() { clearTimeout(state.loadTimer);state.loadTimer=setTimeout(()=>loadLive().catch(e=>console.error(e)),200); }
  function startRealtime() {
    const client=state.sb;if(!client)return;
    // 前の接続を外し終えてから作り直す（同時に呼ばれても順番に処理する）
    state.rtChain=(state.rtChain||Promise.resolve()).then(()=>openRealtime(client)).catch(e=>console.error(e));
  }
  async function openRealtime(client) {
    if(client!==state.sb)return;
    await client.removeAllChannels();if(client!==state.sb)return;state.channelSeq=(state.channelSeq||0)+1;let channel=client.channel('beybe-radar-'+state.channelSeq+'-'+Date.now().toString(36));
    for(const table of state.user?['positions','events','rsvps','profiles','reports','areas','battles','power_stats']:['positions','events','rsvps','profiles','areas','battles','power_stats'])channel=channel.on('postgres_changes',{event:'*',schema:'public',table},scheduleLoad);
    state.channel=channel;
    channel.subscribe(status=>{if(client!==state.sb||channel!==state.channel)return;state.connected=status==='SUBSCRIBED';if(status==='SUBSCRIBED'&&/接続し直しています/.test($('connectionStatus')?.textContent||''))setStatus();if(status==='CHANNEL_ERROR'||status==='TIMED_OUT')setStatus('接続し直しています。定期更新で情報を確認中です。');});
    clearInterval(state.refreshTimer);state.refreshTimer=setInterval(()=>loadLive().catch(()=>{}),30000);
  }
  async function ensureProfile(client,user) {
    const {data,error}=await client.from('profiles').select('id').eq('id',user.id).maybeSingle();if(error)throw error;
    if(!data){const meta=user.user_metadata||{};const display=String(state.pendingName||meta.name||meta.full_name||meta.user_name||meta.preferred_username||'ブレーダー').trim().slice(0,32)||'ブレーダー';const {error}=await client.from('profiles').upsert({id:user.id,display_name:display},{onConflict:'id',ignoreDuplicates:true});if(error)throw error;}
  }
  async function disconnect() {
    ++state.revision;++state.request;state.authSub?.unsubscribe();state.authSub=null;
    clearInterval(state.refreshTimer);clearTimeout(state.loadTimer);
    if(state.sb){await state.sb.removeAllChannels();state.sb.auth.stopAutoRefresh();}state.sb=null;state.user=null;
    state.profiles=[];state.positions=[];state.events=[];state.rsvps=[];state.renderKey='';
  }
  async function startSupabase(url,key) {
    C.validateConnection(url,key);if(!window.supabase?.createClient)throw Error('認証ライブラリを読み込めません');
    await stopShare(true);await disconnect();state.mode='live';state.tab='account';setStatus('接続しています…');render();
    const client=window.supabase.createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});state.sb=client;
    const {data,error}=await client.auth.getSession();if(error)throw error;state.user=data.session?.user||null;
    state.authSub=client.auth.onAuthStateChange((event,session)=>{
      if(client!==state.sb)return;const previous=state.user?.id;state.user=session?.user||null;
      if(previous!==state.user?.id){clearWatch();state.share=null;shares.stop();++state.request;state.positions=[];state.profiles=[];state.events=[];state.rsvps=[];state.renderKey='';render();}
      setTimeout(async()=>{
        if(client!==state.sb)return;
        if(state.user){try{await ensureProfile(client,state.user);await loadLive();if(event!=='TOKEN_REFRESHED')startRealtime();}catch(e){setStatus('データを読み込めません。接続設定を確認してください。',true);}}
        else{try{await loadLive();startRealtime();}catch(e){render();}}
      },0);
    }).data.subscription;
    if(state.user){await ensureProfile(client,state.user);await loadLive();startRealtime();}else{state.tab='now';setStatus();try{await loadLive();startRealtime();}catch(e){render();}}
  }
  async function startAnon() {
    if(!state.sb)throw Error('接続を確認してください');
    const name=clean($('startNick').value).slice(0,32);if(!name)throw Error('ニックネームを入れてください');
    if(!$('startAgree').checked)throw Error('同意のチェックを入れてください');
    state.pendingName=name;
    const {error}=await state.sb.auth.signInAnonymously({options:{data:{name}}});
    if(error)throw Error('はじめられませんでした。少し時間をおいて試してください');
    notify(`${name}さん、ようこそ！`);
  }
  async function logout() { await stopShare(true);const {error}=await state.sb.auth.signOut();if(error)throw error;state.user=null;state.tab='account';state.profiles=[];state.positions=[];state.events=[];state.rsvps=[];render();notify('ログアウトしました'); }
  async function switchDemo() { await stopShare(true);await disconnect();state.mode='demo';state.tab='now';setStatus();closeModal('settings');demo=readDemo();render(); }
  async function runBusy(button,action) { if(button?.disabled)return;if(button)button.disabled=true;try{await action();}catch(error){console.error(error);notify(error.message||'操作できませんでした');}finally{if(button?.isConnected)button.disabled=false;} }
  function attachEvents() {
    document.addEventListener('click',async e=>{
      const t=e.target.closest('button[data-action],button[data-tab],button[data-filter]');if(!t)return;
      if(t.dataset.tab){closePlace();endPick();$('mapSearchResults').hidden=true;state.tab=t.dataset.tab;setSheet(isMobile()&&state.tab==='now');render();return;}
      if(t.dataset.filter){state.filter=t.dataset.filter;render();return;}
      const action=t.dataset.action,id=t.dataset.id;
      if(!logged()&&/^(new-event|event-here|register-here|manual-share|start-share|ask-share|share-fab|confirm-share|rsvp|report|report-reason|edit-event|delete-event|pick-map|save-spot|area-here|area-copy|add-area-map|edit-area|delete-area|new-battle|join-ranking|join-match|leave-match|cancel-match|confirm-battle|reject-battle|delete-battle)$/.test(action)){closePlace();endPick();state.tab='account';setSheet(isMobile());render();notify('登録や参加は、ニックネームではじめると使えます');return;}
      if(action==='confirm-no'){resolveConfirm(false);return;}if(action==='confirm-yes'){resolveConfirm(true);return;}
      await runBusy(t,async()=>{
        if(action==='new-event')newEvent();
        else if(action==='close-event'){closeModal('event');endPick();state.draft=null;}
        else if(action==='pick-map')pickEvent();else if(action==='cancel-pick')cancelPick();
        else if(action==='toggle-sheet')setSheet(!state.sheetCollapsed);
        else if(action==='map-layer'){const k=t.dataset.layer;state.mapLayer=state.mapLayer===k?'':k;closePlace();renderMap();}
        else if(action==='show-people'||action==='show-plans'){closePlace();endPick();state.tab=action==='show-people'?'now':'plans';setSheet(false);render();}
        else if(action==='close-place')closePlace();
        else if(action==='area-here'){const p=selectedPoint();if(p)openArea(p);}
        else if(action==='area-copy')openArea({name:t.dataset.name,lat:Number(t.dataset.lat),lng:Number(t.dataset.lng)});
        else if(action==='add-area-map')addAreaFromMap();
        else if(action==='edit-now')editNow();else if(action==='close-now')closeModal('now');else if(action==='now-stop'){closeModal('now');await stopShare();}
        else if(action==='remove-area')await deleteArea(id);
        else if(action==='bspot-mode'){state.mapLayer=state.mapLayer==='bspots'?'':'bspots';closePlace();renderMap();if(state.mapLayer==='bspots'&&!shownBspots().length)notify('まだ登録がありません。地図を長押しして登録できます');}
        else if(action==='bspot-k'){const k=t.dataset.k;state.bspotShow[k]=!state.bspotShow[k];if(!state.bspotShow.free&&!state.bspotShow.paid){state.bspotShow.free=true;state.bspotShow.paid=true;}closePlace();renderMap();}
        else if(action==='bspot-here'){const p=selectedPoint();if(p)openBspot(p);}
        else if(action==='temp-go'){const b=state.bspots.find(x=>x.id===id);if(b){showMapTab();mapGo(b.lat,b.lng);if(!tempLive(b)){state.mapLayer='bspots';}setTimeout(()=>{state.popByKey['b'+b.id]=bspotPop(b);showInfo(state.popByKey['b'+b.id],b.lat,b.lng,'b'+b.id);},350);}}
        else if(action==='place-unlock'){if(state.draft)state.draft.fromBspot=null;updateCoords();}
        else if(action==='bspot-event'){const b=state.bspots.find(x=>x.id===id);if(b)eventAtBspot(b);}
        else if(action==='bspot-edit'){const b=state.bspots.find(x=>x.id===id);if(b)openBspot(b);}
        else if(action==='bspot-delete'){const d=state.bspotDraft,b=d&&state.bspots.find(x=>x.id===d.id);if(b&&await askConfirm(`「${b.name}」を地図から削除します。元に戻せません。`,'フリバを削除','削除する')){const {data,error}=await state.sb.from('battle_spots').delete().eq('id',b.id).select('id');if(error||!data?.length)throw Error('削除できませんでした');closeModal('bspot');state.bspotDraft=null;closePlace();await loadLive();notify('削除しました');}}
        else if(action==='bspot-same'){const d=state.bspotDraft;if(d&&d.id){const {error}=await state.sb.from('battle_spots').update({status:state.bspots.find(x=>x.id===d.id)?.status||'open'}).eq('id',d.id);if(error)throw Error('送れませんでした');closeModal('bspot');state.bspotDraft=null;await loadLive();notify('ありがとう！最終確認日を更新しました');}}
        else if(action==='close-bspot'){closeModal('bspot');state.bspotDraft=null;}
        else if(action==='spot-go'){if(!logged()){closePlace();state.tab='account';setSheet(isMobile());render();notify('ニックネームを登録すると使えます');}else await toggleSpotVisit(id,t.dataset.day);}
        else if(action==='spot-member'){const a=state.areas.find(x=>String(x.id)===id);if(a){state.popByKey['a'+a.id]=areaPop(a);showInfo(state.popByKey['a'+a.id],a.lat,a.lng,'a'+a.id);}}
        else if(action==='sprite-act'){const k=t.dataset.k,lat=+t.dataset.lat,lng=+t.dataset.lng;closePlace();if(state.mapReady&&isFinite(lat)&&isFinite(lng))state.map.panTo([lat,lng],{animate:true,duration:.35});setTimeout(()=>playAct(k),420);}
        else if(action==='edit-area'){const a=myAreas().find(x=>x.id===id);if(a)openArea(a);}
        else if(action==='delete-area')await deleteArea(id);
        else if(action==='close-area'){closeModal('area');state.areaDraft=null;}
        else if(action==='go-area'){const a=state.areas.find(x=>x.id===id);if(a){mapGo(a.lat,a.lng);}}
        else if(action==='new-battle')openBattle(id);
        else if(action==='open-player')openPlayer(id);
        else if(action==='close-player')closeModal('player');
        else if(action==='player-battle'){closeModal('player');openBattle(id);}
        else if(action==='player-area'){closeModal('player');const a=state.areas.find(x=>x.id===id);if(a){showMapTab();mapGo(a.lat,a.lng);}}
        else if(action==='delete-account')await deleteAccount();
        else if(action==='close-battle'){closeModal('battle');state.battleDraft=null;}
        else if(action==='pick-opponent'){if(state.battleDraft){state.battleDraft.opponent=id||'';renderBattleForm();}}
        else if(action==='battle-free'){if(state.battleDraft){state.battleDraft.free=!state.battleDraft.free;state.battleDraft.opponent='';renderBattleForm();}}
        else if(action==='battle-result'){if(state.battleDraft){state.battleDraft.result=t.dataset.value;renderBattleForm();}}
        else if(action==='confirm-battle')await confirmBattle(id);
        else if(action==='power-next')nextPower();
        else if(action==='avatar-remove')await removeAvatar();
        else if(action==='wear-title'){if($('powerOverlay').classList.contains('open'))nextPower();await wearTitle(t.dataset.key);}
        else if(action==='unwear-title')await wearTitle(null);
        else if(action==='nudge-close'){storage.set(nudgeKey(),true);render();}
        else if(action==='nudge-go'){const w=$('recoveryWord');if(w){w.closest('.setting-card').scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>w.focus({preventScroll:true}),400);}}
        else if(action==='join-ranking'){const {error}=await state.sb.rpc('join_ranking');if(error)throw Error('参加できませんでした');await loadLive();notify('ランキングに参加しました');}
        else if(action==='join-match')await joinMatch(id);
        else if(action==='leave-match')await leaveMatch(id);
        else if(action==='cancel-match'){await cancelMatch(id);if(state.events.find(x=>x.id===id)?.cancelled_at)closeModal('event');}
        else if(action==='reject-battle')await removeBattle(id,true);
        else if(action==='delete-battle')await removeBattle(id,false);
        else if(action==='save-spot')saveSelected();
        else if(action==='register-here')await registerHere();
        else if(action==='event-here')eventHere();
        else if(action==='select-map-place'){const p=state.mapHits[Number(t.dataset.index)];if(p)chooseMapPoint(p,true);}
        else if(action==='open-saved'){const p=savedSpots()[Number(t.dataset.index)];if(p)selectPlace(p);}
        else if(action==='search-place')await searchPlace();
        else if(action==='select-event-place'){const p=state.lastHits[Number(t.dataset.index)];if(p&&C.validPoint(p)){state.chosen={lat:Number(p.lat),lng:Number(p.lng)};$('eventPlace').value=venueName($('eventPlace').value,p.name);state.draft.autoPlace=p.name;updateCoords();$('placeResults').innerHTML='';if(state.mapReady)state.map.setView([state.chosen.lat,state.chosen.lng],15);}}
        else if(action==='go-event'){const p=activeEvents().find(ev=>ev.id===id);if(p&&state.mapReady)openMapEvent(p);else notify('地図を読み込めませんでした');}
        else if(action==='go-point'){hideRadar();mapGo(+t.dataset.lat,+t.dataset.lng);}
        else if(action==='radar-here')radarHere();
        else if(action==='my-location')goMyLocation();
        else if(action==='open-place'){$('selectedPlace').classList.remove('is-peek');setTimeout(pinIntoView,60);updateOverlaySizes();}
        else if(action==='toggle-place'){$('selectedPlace').classList.toggle('is-peek');setTimeout(pinIntoView,60);}
        else if(action==='close-radar')hideRadar();
        else if(action==='go-person'){const p=activePeople().find(p=>p.user_id===id);if(p)mapGo(p.lat,p.lng);}
        else if(action==='edit-event'){const p=state.events.find(ev=>ev.id===id&&ev.user_id===selfId());if(p)newEvent(p);}
        else if(action==='report'){state.pendingReport={type:t.dataset.type,id};openModal('report');}
        else if(action==='close-report')closeModal('report');
        else if(action==='report-reason')await sendReport(t.dataset.reason);
        else if(action==='admin-delete-event'){if(await askConfirm('この予定を管理者として削除します。元に戻せません。','管理者削除','削除する')){const {error}=await state.sb.from('events').delete().eq('id',id);if(error)throw error;await loadLive();notify('予定を削除しました');}}
        else if(action==='admin-delete-user'){if(await askConfirm('この人の位置共有を管理者として消します。','管理者削除','消す')){const {error}=await state.sb.from('positions').delete().eq('user_id',id);if(error)throw error;await loadLive();notify('位置共有を消しました');}}
        else if(action==='delete-event')await deleteEvent(id);else if(action==='rsvp')await rsvp(id);
        else if(action==='go-account'){state.tab='account';setSheet(false);render();}
        else if(action==='start-share'||action==='ask-share')askShare();else if(action==='share-fab'){if(state.share||myNow())await stopShare();else askShare();}else if(action==='confirm-share')confirmShare();else if(action==='close-share-ask')closeModal('shareAsk');else if(action==='manual-share')manualShare();else if(action==='stop-share')await stopShare();
        else if(action==='center-map')mapGo(...TOKYO);
        else if(action==='go-gps')locateMe();
        else if(action==='logout'){if(state.user?.is_anonymous&&!(await askConfirm('合言葉が未設定のため、ログアウトすると同じアカウントには戻れません。先にマイページの「引き継ぎ」で合言葉を設定するのがおすすめです。','ログアウトしますか？','ログアウトする')))return;await logout();}
        else if(action==='edit-recovery'){state.recoveryEdit=true;render();}
        else if(action==='show-hint'){await showHint();}
        else if(action==='reset-demo'){if(await askConfirm('プロフィール・現在地・予定・参加情報を初期化します。保存した場所は残ります。','試用データをリセット','リセットする')){await stopShare(true);state.renderKey='';await updateDemo(latest=>Object.assign(latest,seedDemo()));notify('最初の状態に戻しました');}}
        else if(action==='settings'){$('sbUrl').value=config.supabaseUrl||savedConnection?.url||'';$('sbKey').value=config.supabasePublicKey||savedConnection?.key||'';openModal('settings');}
        else if(action==='close-settings')closeModal('settings');else if(action==='use-demo')await switchDemo();
        else if(action==='connect-supabase'){const url=clean($('sbUrl').value),key=clean($('sbKey').value);await startSupabase(url,key);savedConnection={url,key};storage.set(CONFIG_KEY,savedConnection);closeModal('settings');}
      });
    });
    document.addEventListener('submit',e=>{
      if(!['mapSearchForm','eventForm','profileForm','loginForm','startForm','areaForm','bspotForm','battleForm','recoveryForm','restoreForm'].includes(e.target.id))return;e.preventDefault();
      runBusy(e.submitter,async()=>{
        if(e.target.id==='recoveryForm')await saveRecovery();else if(e.target.id==='restoreForm')await restoreAccount();else if(e.target.id==='areaForm')await saveArea();else if(e.target.id==='bspotForm')await saveBspot();else if(e.target.id==='battleForm')await saveBattle();else if(e.target.id==='startForm')await startAnon();else if(e.target.id==='mapSearchForm')await searchMap();else if(e.target.id==='eventForm')await saveEvent();else if(e.target.id==='profileForm')await setProfile();
        else{const email=clean($('loginEmail').value);if(!state.sb)throw Error('接続を確認してください');const redirect=location.protocol.startsWith('http')?location.origin+location.pathname:undefined;const {error}=await state.sb.auth.signInWithOtp({email,options:redirect?{emailRedirectTo:redirect}:{}});if(error)throw error;notify('ログインメールを送りました。受信箱を確認してください');}
      });
    });
    $('listSearch').addEventListener('input',()=>{state.listQueries[state.tab]=$('listSearch').value;render();});
    $('mapSearch').addEventListener('focus',()=>{if(state.selected||!$('mapEvent').hidden)closePlace();if(isMobile())setSheet(true);showSavedResults();});
    $('nowDuration').addEventListener('change',()=>changeNowTime().catch(e=>notify(e.message)));
    document.addEventListener('toggle',e=>{if(e.target.id==='profileMore')state.profileMoreOpen=e.target.open;},true);
    document.addEventListener('toggle',e=>{if(e.target.classList?.contains('title-box'))state.titlesOpen=e.target.open;},true);
    document.addEventListener('change',e=>{if(e.target.name==='bspotTerm'){$('bspotTempFields').hidden=e.target.value!=='temp';return;}if(e.target.name==='bspotPaid'){$('bspotNoteField').hidden=e.target.value!=='paid';return;}if(e.target.name==='bspotStatus'){$('bspotPauseFields').hidden=e.target.value!=='paused';return;}if(e.target.id==='rankArea'){state.rankArea=e.target.value;render();}
      if(e.target.id==='avatarFile'&&e.target.files?.[0]){const f=e.target.files[0];e.target.value='';uploadAvatar(f).catch(err=>notify(err.message||'画像を保存できませんでした'));}});
    $('mapSearch').addEventListener('input',()=>{clearTimeout(state.suggestTimer);const q=clean($('mapSearch').value);if(q.length<2){++state.mapSearchRequest;if(!q)showSavedResults();else $('mapSearchResults').hidden=true;return;}state.suggestTimer=setTimeout(suggestMap,450);});
    document.addEventListener('pointerdown',e=>{if(!$('mapSearchPanel').contains(e.target))$('mapSearchResults').hidden=true;});
    $('selectedLabel').addEventListener('change',()=>{if(state.selected)state.selected.name=clean($('selectedLabel').value)||state.selected.name;});
    $('placeQuery').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();runBusy(document.querySelector('[data-action="search-place"]'),searchPlace);}});
    $('eventDate').addEventListener('change',()=>{if($('eventEndDate').value<$('eventDate').value)$('eventEndDate').value=$('eventDate').value;});
    for(const name of ['event','settings','confirm','report','area','battle','power','shareAsk'])$(name+'Overlay').addEventListener('click',e=>{if(e.target!==$(name+'Overlay'))return;if(name==='confirm')resolveConfirm(false);else closeModal(name);});
    document.addEventListener('keydown',e=>{
      const open=[...document.querySelectorAll('.modaloverlay.open')].pop();
      if(e.key==='Escape'){if(state.confirmResolve)resolveConfirm(false);else if(open)open.classList.remove('open');else if(state.pickMode)cancelPick();else if(!$('mapSearchResults').hidden)$('mapSearchResults').hidden=true;else closePlace();}
      if(e.key==='Tab'&&open){const items=[...open.querySelectorAll('button:not(:disabled),input:not([type="hidden"]),select,textarea,a[href]')].filter(el=>el.offsetParent!==null),first=items[0],last=items.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}
    });
    window.addEventListener('storage',e=>{
      if(state.mode!=='demo'||e.key!==DEMO_KEY)return;
      demo=readDemo();
      if(state.share?.written&&!demo.positions.some(p=>p.user_id===selfId()&&p.session===state.share.session)){
        clearWatch();state.share=null;shares.stop();
      }
      render();
    });
    window.addEventListener('offline',()=>setStatus('オフラインです。通信が戻ると最新情報を取得します。',true));
    window.addEventListener('online',()=>{setStatus();if(state.mode==='live')loadLive().catch(()=>{});freshGps();});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(state.mode==='live')loadLive().catch(()=>{});freshGps();render();}});
    window.addEventListener('pagehide',clearWatch);
    window.addEventListener('pageshow',e=>{if(e.persisted){state.share=null;render();}});
  }
  const isTyping=el=>!!el&&(el.tagName==='TEXTAREA'||el.tagName==='SELECT'||(el.tagName==='INPUT'&&!['checkbox','radio','button','submit'].includes(el.type)));
  async function boot() {
    $('eventStadium').innerHTML=profileOptions(EVENT_STADIUM,'unset');
    attachEvents();sourceDemo();initMap();render();await updateDemo(()=>{});
    if(isMobile())setSheet(true);
    const updateViewport=()=>{
      document.documentElement.style.setProperty('--app-height',(window.visualViewport?.height||window.innerHeight)+'px');
      const active=document.activeElement;
      document.body.classList.toggle('keyboard-open',isMobile()&&isTyping(document.activeElement));
      updateOverlaySizes();state.map?.invalidateSize({pan:false});
    };
    window.addEventListener('resize',updateViewport);window.visualViewport?.addEventListener('resize',updateViewport);
    document.addEventListener('focusin',e=>{if(!isMobile()||!isTyping(e.target))return;updateViewport();setTimeout(()=>{window.scrollTo(0,0);e.target.scrollIntoView({block:'center'});},350);});
    document.addEventListener('focusout',()=>setTimeout(updateViewport,120));
    {const card=$('selectedPlace');let g=null;
      card.addEventListener('touchstart',e=>{if(e.target.closest('input,select,textarea'))return;g={y:e.touches[0].clientY,dy:0};},{passive:true});
      card.addEventListener('touchmove',e=>{if(!g)return;g.dy=e.touches[0].clientY-g.y;if(Math.abs(g.dy)>8){e.preventDefault();card.style.transition='none';card.style.transform=`translateY(${Math.max(card.classList.contains('is-peek')?-40:0,g.dy)}px)`;}},{passive:false});
      card.addEventListener('touchend',e=>{if(!g)return;const dy=g.dy;g=null;card.style.transition='';card.style.transform='';
        if(dy<-30){card.classList.remove('is-peek');setTimeout(pinIntoView,60);}else if(dy>50){if(card.classList.contains('is-peek'))closePlace();else card.classList.add('is-peek');}
        else if(Math.abs(dy)<6&&card.classList.contains('is-peek')&&!e.target.closest('button,input,select')){card.classList.remove('is-peek');setTimeout(pinIntoView,60);}});}
    {const side=$('sidePanel'),sc=$('panelContent');let g=null;
      side.addEventListener('touchstart',e=>{if(!isMobile()||e.touches.length>1)return;const onHandle=!!e.target.closest('.sheet-handle');
        if(!onHandle&&e.target.closest('input,select,textarea'))return;g={y:e.touches[0].clientY,x:e.touches[0].clientX,onHandle,top:sc.scrollTop<=0,drag:false,dy:0};},{passive:true});
      side.addEventListener('touchmove',e=>{if(!g)return;const dy=e.touches[0].clientY-g.y,dx=e.touches[0].clientX-g.x;
        if(!g.drag){if(Math.abs(dy)<8||Math.abs(dx)>Math.abs(dy))return;
          if(g.top&&dy>0&&sc.scrollTop<=0&&document.body.classList.contains('scrolled-down')){document.body.classList.remove('scrolled-down');setTimeout(()=>window.dispatchEvent(new Event('resize')),0);g=null;return;}
          if(g.onHandle||state.sheetCollapsed||(g.top&&dy>0&&sc.scrollTop<=0))g.drag=true;else{g=null;return;}}
        e.preventDefault();g.dy=dy;side.style.transition='none';side.style.transform=`translateY(${state.sheetCollapsed?Math.min(0,dy):Math.max(0,dy)}px)`;},{passive:false});
      const done=()=>{if(!g)return;const {drag,dy}=g;g=null;side.style.transition='';side.style.transform='';if(!drag)return;
        if(!state.sheetCollapsed&&dy>60)setSheet(true);else if(state.sheetCollapsed&&dy<-40)setSheet(false);};
      side.addEventListener('touchend',done);side.addEventListener('touchcancel',done);}
    {let last=0;const sc=$('panelContent');sc.addEventListener('scroll',()=>{if(!isMobile())return;const y=sc.scrollTop,d=y-last;last=y;
      const room=sc.scrollHeight-sc.clientHeight;const hide=y>8&&room>140?true:y<=2?false:null;if(hide===null||document.body.classList.contains('scrolled-down')===hide)return;
      document.body.classList.toggle('scrolled-down',hide);setTimeout(updateViewport,0);},{passive:true});}
    if(window.ResizeObserver){const observer=new ResizeObserver(updateOverlaySizes);observer.observe($('sidePanel'));observer.observe($('selectedPlace'));observer.observe($('mapEvent'));}
    updateViewport();
    // Live wiring is optional during the hands-on preview.
    const url=!config.previewOnly&&(config.supabaseUrl||savedConnection?.url),key=!config.previewOnly&&(config.supabasePublicKey||savedConnection?.key);
    if(config.previewOnly||config.supabaseUrl&&config.supabasePublicKey)document.querySelector('[data-action="settings"]').hidden=true;
    if(config.previewOnly)$('eventForm').querySelector('.notice').textContent='試用版です。登録した予定はこのブラウザ内にだけ保存されます。ほかの人には公開されません。';
    if(url&&key){try{await startSupabase(url,key);}catch(error){setStatus('接続できませんでした：'+error.message,true);}}
    let lastShape='';
    state.expiry=setInterval(()=>{
      if($('nowOverlay').classList.contains('open'))fillNow();
      if(state.share&&Date.now()>=state.share.until){stopShare(true).then(()=>notify('共有時間が終了しました')).catch(e=>notify(e.message));}
      updateShareIndicator();const shape=JSON.stringify([activePeople().map(p=>p.user_id),activeEvents().map(e=>e.id)]);
      if(shape!==lastShape){lastShape=shape;render();}
      if(state.share?.kind==='gps'&&Date.now()-state.lastPosition>30000)freshGps();
    },1000);
    setInterval(()=>{
      if(state.mode==='demo'){demo=readDemo();sourceDemo();}render();
    },60000);
  }
  boot().catch(error=>{console.error(error);notify('起動できませんでした：'+error.message);});
})();
