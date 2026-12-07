// 称号・二つ名（2026-12-03）
// 確定した対戦記録などから、だれがどの称号を持っているかを画面側で判定する。
// 名前の横に出すのは「本人が選んでいて、しかも判定で取れている称号」だけ。
(function(){
  'use strict';
  const DAY=864e5, JST=9*3600e3;
  // 戦闘力差の称号（数字はここだけ変えればよい）
  const UPSET={gekokujo:200,jaikiri:350,kakumei:500};
  const LIST=[
    {key:'uijin',name:'初陣',group:'対戦',cond:'違う5人と対戦する',goal:5},
    {key:'mrextend',name:'This is EXTEND',group:'対戦',cond:'エクステンド（#9501）だけの称号',rare:true,hidden:true},
    {key:'uchishi',name:'エクステンドを討ちし者',group:'対戦',cond:'マップに立っているエクステンド（#9501）に勝つ'},
    {key:'win3',name:'三連勝',group:'連勝',cond:'負けなしで、違う3人に勝つ',goal:3},
    {key:'win5',name:'五人抜き',group:'連勝',cond:'負けなしで、違う5人に勝つ',goal:5},
    {key:'win9',name:'G1なら優勝級',group:'連勝',cond:'負けなしで、違う9人に勝つ',goal:9,rare:true},
    {key:'win10',name:'天下無双',group:'連勝',cond:'負けなしで、違う10人に勝つ',goal:10,rare:true},
    {key:'gekokujo',name:'下剋上',group:'格上撃破',cond:`戦闘力が${UPSET.gekokujo}以上高い相手に勝つ`},
    {key:'jaikiri',name:'ジャイキリ',group:'格上撃破',cond:`戦闘力が${UPSET.jaikiri}以上高い相手に勝つ`},
    {key:'kakumei',name:'革命者',group:'格上撃破',cond:`戦闘力が${UPSET.kakumei}以上高い相手に勝つ`,rare:true},
    {key:'shingeki',name:'快進撃',group:'勢い',cond:'7日間で戦闘力を100以上上げる',goal:100},
    {key:'rookie',name:'注目のルーキー',group:'勢い',cond:'登録15日以内の人の中で勝利数1位（3勝以上）。15日を過ぎると外れる',live:true},
    {key:'rookie_ex',name:'注目のルーキーだった者',group:'勢い',cond:'注目のルーキーになったことがある（ほかの人に抜かれた、または登録から15日が過ぎた）'},
    {key:'chouten',name:'頂点',group:'勢い',cond:'戦闘力ランキング1位を30日守る。1位から落ちると外れる',live:true,rare:true},
    {key:'fukutsu',name:'不屈の精神',group:'負けても',cond:'10連敗する',goal:10},
    {key:'nanakorobi',name:'七転び八起き',group:'負けても',cond:'通算20敗のあとも戦う',goal:20,special:true},
    {key:'gyakushu',name:'逆襲の帝王',group:'負けても',cond:'5連敗のあとすぐに、負けなしで違う5人に勝つ',rare:true},
    {key:'fukushu',name:'復讐者',group:'負けても',cond:'負けた相手に次の対戦で勝つ、を違う5人に',goal:5},
    {key:'aisho',name:'相性良し',group:'人との縁',cond:'同じ相手に5連勝（1日1勝まで数える）',goal:5},
    {key:'kaogahiroi',name:'顔が広い',group:'人との縁',cond:'違う15人と対戦する',goal:15},
    {key:'tomodachi',name:'もはや友達',group:'人との縁',cond:'同じ相手と30戦する',goal:30},
    {key:'asakatsu',name:'朝活',group:'時間帯',cond:'朝5時〜9時に記録した対戦が10戦',goal:10},
    {key:'yorugata',name:'夜型',group:'時間帯',cond:'夜22時〜朝4時に記録した対戦が10戦',goal:10},
    {key:'noroshi',name:'狼煙を上げる者',group:'出没予定',cond:'主催した出没予定に相手が来て、その日に対戦が確定、を5回',goal:5},
    {key:'yobebakuru',name:'呼べば来る',group:'出没予定',cond:'参加した出没予定で、その日に主催者との対戦が確定、を10回',goal:10},
    {key:'kaitaku',name:'開拓者',group:'フリバ',cond:'登録したフリバスペースが、ほかの3人に情報を直される',goal:3},
    {key:'chousain',name:'現地調査員',group:'フリバ',cond:'フリバスペースの情報を15回直す（5か所以上）',goal:15}
  ];
  const BY=Object.fromEntries(LIST.map(t=>[t.key,t]));
  const jstDay=t=>new Date(Date.parse(t)+JST).toISOString().slice(0,10);
  const jstHour=t=>new Date(Date.parse(t)+JST).getUTCHours();

  // data: {battles, profiles, power, events, bspotEdits, rankList(), now}
  function compute(data){
    const now=data.now||Date.now();
    const st=new Map(); // userId -> 集計
    const S=id=>{let s=st.get(id);if(!s){s={opps:new Set(),wins:0,losses:0,streakSet:new Set(),bestStreak:0,lossRun:0,bestLossRun:0,
      comeback:null,gyakushu:false,pair:new Map(),revenge:new Set(),upset:0,morning:0,night:0,ratings:[],rise:0,after20:false};st.set(id,s);}return s;};
    const rating=new Map(), R=id=>rating.has(id)?rating.get(id):1500;
    const list=(data.battles||[]).filter(b=>b.status==='confirmed'&&b.opponent&&(b.result==='win'||b.result==='lose'))
      .sort((a,b)=>String(a.confirmed_at||a.created_at).localeCompare(String(b.confirmed_at||b.created_at))||String(a.id).localeCompare(String(b.id)));
    // 1位の移り変わり（頂点用）
    const inRank=new Set((data.rankIds||[]));let leaders=new Set(),leaderSince=new Map();
    for(const b of list){
      const w=b.result==='win'?b.reporter:b.opponent, l=b.result==='win'?b.opponent:b.reporter;
      const t=b.confirmed_at||b.created_at, day=jstDay(t);
      const rw=R(w), rl=R(l);
      if(b.rated!==false){const ew=1/(1+10**((rl-rw)/400)),mv=Math.min(rl,Math.round(24*(1-ew)));rating.set(w,rw+mv);rating.set(l,rl-mv);}
      const sw=S(w), sl=S(l);
      // 時間帯は記録した時刻
      const h=jstHour(b.created_at||t);
      for(const s of [sw,sl]){if(h>=5&&h<9)s.morning++;if(h>=22||h<4)s.night++;}
      sw.opps.add(l);sl.opps.add(w);
      // 勝った側
      if(sw.losses>=20)sw.after20=true;
      sw.wins++;sw.streakSet.add(l);sw.bestStreak=Math.max(sw.bestStreak,sw.streakSet.size);
      if(sw.lossRun>=5)sw.comeback=new Set();
      if(sw.comeback){sw.comeback.add(l);if(sw.comeback.size>=5)sw.gyakushu=true;}
      sw.lossRun=0;
      sw.upset=Math.max(sw.upset,rl-rw);
      {const p=sw.pair.get(l)||{n:0,streak:0,lastWinDay:'',best:0,lastLost:false};
        if(p.lastLost)sw.revenge.add(l);
        if(p.lastWinDay!==day){p.streak++;p.lastWinDay=day;}p.best=Math.max(p.best,p.streak);p.n++;p.lastLost=false;sw.pair.set(l,p);}
      // 負けた側
      if(sl.losses>=20)sl.after20=true;
      sl.losses++;sl.streakSet=new Set();sl.comeback=null;sl.lossRun++;sl.bestLossRun=Math.max(sl.bestLossRun,sl.lossRun);
      {const p=sl.pair.get(w)||{n:0,streak:0,lastWinDay:'',best:0,lastLost:false};p.streak=0;p.lastWinDay='';p.n++;p.lastLost=true;sl.pair.set(w,p);}
      // 快進撃：7日前の値と、その間の一番低い値から、どれだけ上がったか
      for(const [id,s] of [[w,sw],[l,sl]]){
        const tt=Date.parse(t);let base=1500,low=Infinity;
        for(const r of s.ratings){if(r.t<=tt-7*DAY)base=r.v;else low=Math.min(low,r.v);}
        s.ratings.push({t:tt,v:R(id)});s.rise=Math.max(s.rise,R(id)-Math.min(base,low));
      }
      // 1位
      if(inRank.size){let top=-1,set=new Set();for(const id of inRank){const v=R(id);if(v>top){top=v;set=new Set([id]);}else if(v===top)set.add(id);}
        for(const id of set)if(!leaders.has(id))leaderSince.set(id,Date.parse(t));leaders=set;}
    }
    const out=new Map(), prog=new Map();
    const give=(id,k)=>{let s=out.get(id);if(!s){s=new Set();out.set(id,s);}s.add(k);};
    for(const [id,s] of st){
      const p={uijin:s.opps.size,win3:s.bestStreak,win5:s.bestStreak,win9:s.bestStreak,win10:s.bestStreak,shingeki:s.rise,
        fukutsu:s.bestLossRun,nanakorobi:s.losses,fukushu:s.revenge.size,kaogahiroi:s.opps.size,
        aisho:Math.max(0,...[...s.pair.values()].map(x=>x.best)),tomodachi:Math.max(0,...[...s.pair.values()].map(x=>x.n)),
        asakatsu:s.morning,yorugata:s.night};
      prog.set(id,p);
      for(const t of LIST)if(t.goal&&!t.special&&p[t.key]!==undefined&&p[t.key]>=t.goal)give(id,t.key);
      if(s.after20)give(id,'nanakorobi');
      if(s.gyakushu)give(id,'gyakushu');
      for(const k of Object.keys(UPSET))if(s.upset>=UPSET[k])give(id,k);
    }
    // エクステンドを討ちし者：#9501に一度でも勝った人。This is EXTEND：#9501本人だけ
    {const boss=(data.profiles||[]).find(p=>String(p.tag)==='9501');if(boss)give(boss.id,'mrextend');
      if(boss)for(const b of list){const w=b.result==='win'?b.reporter:b.opponent,l=b.result==='win'?b.opponent:b.reporter;if(l===boss.id&&w!==boss.id)give(w,'uchishi');}}
    // 注目のルーキー
    {const fresh=(data.profiles||[]).filter(p=>p.created_at&&now-Date.parse(p.created_at)<15*DAY).map(p=>({id:p.id,w:st.get(p.id)?.wins||0,r:R(p.id)})).filter(x=>x.w>=3);
      if(fresh.length){fresh.sort((a,b)=>b.w-a.w||b.r-a.r);const top=fresh[0];fresh.filter(x=>x.w===top.w&&x.r===top.r).forEach(x=>give(x.id,'rookie'));}}
    // 注目のルーキーだった者：対戦を時間順にたどり、2026-12-04 20:52（トリバー#1781がルーキーのとき）以降に一度でもルーキーだった人のうち、いまは違う人
    const ROOKIE_EX_FROM=Date.parse('2026-12-04T11:52:00Z');
    {const profs=(data.profiles||[]).filter(p=>p.created_at).map(p=>({id:p.id,c:Date.parse(p.created_at)}));
      const tb=list.map(b=>({b,t:Date.parse(b.confirmed_at||b.created_at)}));
      const checks=[...tb.map(x=>x.t),...profs.map(p=>p.c+15*DAY+1),ROOKIE_EX_FROM].filter(t=>t<=now).sort((a,b)=>a-b);
      const wins=new Map(),rt=new Map(),RR=id=>rt.has(id)?rt.get(id):1500,ever=new Set();let k=0;
      for(const T of checks){
        while(k<tb.length&&tb[k].t<=T){const b=tb[k].b,w=b.result==='win'?b.reporter:b.opponent,l=b.result==='win'?b.opponent:b.reporter;
          if(b.rated!==false){const rw=RR(w),rl=RR(l),ew=1/(1+10**((rl-rw)/400)),mv=Math.min(rl,Math.round(24*(1-ew)));rt.set(w,rw+mv);rt.set(l,rl-mv);}
          wins.set(w,(wins.get(w)||0)+1);k++;}
        const fresh=profs.filter(p=>p.c<=T&&T-p.c<15*DAY).map(p=>({id:p.id,w:wins.get(p.id)||0,r:RR(p.id)})).filter(x=>x.w>=3);
        if(fresh.length){fresh.sort((a,b)=>b.w-a.w||b.r-a.r);const top=fresh[0];if(T>=ROOKIE_EX_FROM)fresh.filter(x=>x.w===top.w&&x.r===top.r).forEach(x=>ever.add(x.id));}
      }
      for(const id of ever)if(!out.get(id)?.has('rookie'))give(id,'rookie_ex');}
    // 頂点：いま1位で、1位になってから30日以上
    {const rl=data.rankList||[];for(const r of rl){if(r.rank!==1)continue;const since=leaderSince.get(r.user_id);if(leaders.has(r.user_id)&&since&&now-since>=30*DAY)give(r.user_id,'chouten');}}
    // 出没予定（成立した予定の日に、主催者と相手の対戦が確定している）
    {const host=new Map(),guest=new Map();
      const fought=new Set(list.map(b=>[b.reporter,b.opponent].sort().join('|')+'|'+jstDay(b.played_at||b.created_at)));
      for(const e of data.events||[]){if(!e.partner||e.cancelled_at)continue;
        if(!fought.has([e.user_id,e.partner].sort().join('|')+'|'+jstDay(e.starts_at)))continue;
        host.set(e.user_id,(host.get(e.user_id)||0)+1);guest.set(e.partner,(guest.get(e.partner)||0)+1);}
      for(const [id,n] of host){(prog.get(id)||prog.set(id,{}).get(id)).noroshi=n;if(n>=5)give(id,'noroshi');}
      for(const [id,n] of guest){(prog.get(id)||prog.set(id,{}).get(id)).yobebakuru=n;if(n>=10)give(id,'yobebakuru');}}
    // フリバ
    {const creator=new Map(),editors=new Map(),mine=new Map();
      for(const e of data.bspotEdits||[]){
        if(e.kind==='create')creator.set(e.spot_id,e.user_id);
        else{let s=editors.get(e.spot_id);if(!s){s=new Set();editors.set(e.spot_id,s);}s.add(e.user_id);
          let m=mine.get(e.user_id);if(!m){m={days:new Set(),spots:new Set()};mine.set(e.user_id,m);}m.days.add(e.spot_id+'|'+jstDay(e.at));m.spots.add(e.spot_id);}}
      for(const [spot,c] of creator){const n=[...(editors.get(spot)||[])].filter(u=>u!==c).length;const p=prog.get(c)||prog.set(c,{}).get(c);p.kaitaku=Math.max(p.kaitaku||0,n);if(n>=3)give(c,'kaitaku');}
      for(const [id,m] of mine){const p=prog.get(id)||prog.set(id,{}).get(id);p.chousain=m.days.size;if(m.days.size>=15&&m.spots.size>=5)give(id,'chousain');}}
    return {earned:out,progress:prog,ratings:rating};
  }
  window.BeyTitles={LIST,BY,UPSET,compute};
})();
