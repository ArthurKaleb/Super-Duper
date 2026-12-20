'use strict';
/* SUPER DUPER ONLINE — quiz multiplayer de arena (TV/host + celulares, cada um com a própria internet, via WebRTC) */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ARENA = 720, PLAYER_RADIUS = 18, R = PLAYER_RADIUS;
const PLAYER_HITBOX_RADIUS = Math.ceil(PLAYER_RADIUS * 1.45); // 27 (original)
const WALL_RADIUS = PLAYER_RADIUS + 2; // 20 (original)
const BODY_GAME = PLAYER_RADIUS * 2.8, BODY_LOBBY = PLAYER_RADIUS * 4.2; // 50.4 / 75.6 (original)
const ZONES = { A:{x:95,y:95,width:185,height:135,color:'#ff0000',name:'Vermelho'}, B:{x:440,y:95,width:185,height:135,color:'#0d00ff',name:'Azul'}, C:{x:95,y:490,width:185,height:135,color:'#fff700',name:'Dourado'}, D:{x:440,y:490,width:185,height:135,color:'#00ca14',name:'Verde'} };
const COLORS = { red:'#ff0000', blue:'#0d00ff', yellow:'#fff700', green:'#00ca14', purple:'#ae00ff', pink:'#ff4d73', cyan:'#00f0ff', orange:'#ffa64d' };
/* Rostos e chapéus são as imagens que o Luciano colocou nas pastas
   caras/ e chapeus/ do repositório — uma opção para cada imagem. */
const FACES_FALLBACK = [['padrao','Padrão','caras/Padrão.png'],['feliz','Feliz','caras/Feliz.png'],
  ['desconfiado','Desconfiado','caras/Desconfiado.png'],['raiva','Raiva','caras/Raiva.png'],
  ['dormindo','Dormindo','caras/Dormindo.png'],['robo','Robô','caras/Robo.png'],
  ['ciclope','Ciclope','caras/ciclope.png'],
  ['caras-simples-sem-pele-apena','Caras Simples Sem Pele Apena','caras/Caras_simples_sem_pele_apena.png'],
  ['caras-simples-sem-pele-apena-2','Caras Simples Sem Pele Apena 2','caras/Caras_simples_sem_pele_apena_2.png'],
  ['caras-simples-sem-pele-apena-3','Caras Simples Sem Pele Apena 3','caras/Caras_simples_sem_pele_apena_3.png'],
  ['caras-simples-sem-pele-apena-4','Caras Simples Sem Pele Apena 4','caras/Caras_simples_sem_pele_apena_4.png']];
const HATS_FALLBACK = [['nenhum','Nenhum',null],
  ['coroa','Coroa','chapeus/Coroa.png'],['mago','Mago','chapeus/mago.png'],['mago-2','Mago 2','chapeus/mago 2.png'],
  ['cartola','Cartola','chapeus/Cartola.png'],['cartola-2','Cartola 2','chapeus/Cartola (2).png'],['antenas','Antenas','chapeus/Antenas.png'],
  ['elfo','Elfo','chapeus/elfo.png'],['cozinheiro','Cozinheiro','chapeus/Chapeu_de_cozinheiro.png'],['gorro-natal','Gorro de Natal','chapeus/Gorro_de_natal.png'],
  ['gorro-natal-2','Gorro de Natal 2','chapeus/Gorro_de_natal_2.png'],['festa','Chapéu de festa','chapeus/chapeu_de_festa.png'],['festa-2','Chapéu de festa 2','chapeus/chapeu_de_festa_2.png'],
  ['festa-3','Chapéu de festa 3','chapeus/chapeu_de_festa_3.png'],['pirata','Pirata','chapeus/Um_chapeu_pirata.png'],['pirata-2','Pirata 2','chapeus/Um_chapeu_pirata (2).png'],
  ['fazendeiro','Fazendeiro','chapeus/Um_chapeu_de_fazendeiro.png'],['chapeu','Chapéu','chapeus/Um_chapeu.png'],['boina','Boina','chapeus/Uma_boina.png'],
  ['lacinho','Lacinho','chapeus/Um_lacinho.png'],['lacinho-2','Lacinho 2','chapeus/Um_lacinho_2.png'],['bone','Boné','chapeus/Um_bone.png'],
  ['bone-2','Boné 2','chapeus/Um_bone_2.png'],['bone-3','Boné 3','chapeus/Um_bone_3.png'],['bone-4','Boné 4','chapeus/Um_bone_4.png'],
  ['bone-5','Boné 5','chapeus/Um_bone_5.png'],['bone-6','Boné 6','chapeus/Um_bone_6.png'],['bone-7','Boné 7','chapeus/Um_bone_7.png'],
  ['bone-8','Boné 8','chapeus/Um_bone_8.png'],['bone-9','Boné 9','chapeus/Um_bone_9.png'],['bone-10','Boné 10','chapeus/Um_bone_10.png']];
/* DINÂMICO: ao abrir, o jogo lista as pastas caras/ e chapeus/ do
   repositório (API pública do GitHub) e monta as opções sozinho — imagem
   nova na pasta aparece na personalização sem mexer no código. A última
   listagem boa fica em cache (localStorage) para abrir na hora; se a API
   falhar (offline/limite de requisições), vale a lista embutida acima. */
let FACES=FACES_FALLBACK, HATS=HATS_FALLBACK;
let FACE_SRC={}, HAT_SRC={};
/* Ids da lista embutida x ids gerados do nome do arquivo (dinâmico) e ids
   bem antigos: todos apontam para o mesmo item, nos dois sentidos. Sem
   isso, celular com lista nova e host com lista antiga (ou o contrário)
   não reconheciam o chapéu um do outro e ele sumia no host. */
const AVATAR_ALIASES={pirata:'chapeu-pirata','pirata-2':'chapeu-pirata-2',
  fazendeiro:'chapeu-de-fazendeiro',cozinheiro:'chapeu-de-cozinheiro',
  'gorro-natal':'gorro-de-natal','gorro-natal-2':'gorro-de-natal-2',
  festa:'chapeu-de-festa','festa-2':'chapeu-de-festa-2','festa-3':'chapeu-de-festa-3',
  'chapeu-mago':'mago'};
const AVATAR_ALIASES_REV=Object.fromEntries(Object.entries(AVATAR_ALIASES).map(([a,b])=>[b,a]));
function avatarEquivalentId(id,map){
  if(!id) return null;
  if(map[id]) return id;
  if(AVATAR_ALIASES[id]&&map[AVATAR_ALIASES[id]]) return AVATAR_ALIASES[id];
  if(AVATAR_ALIASES_REV[id]&&map[AVATAR_ALIASES_REV[id]]) return AVATAR_ALIASES_REV[id];
  return null;
}
function refreshAvatarMaps(){
  FACE_SRC=Object.fromEntries(FACES.map(([id,,src])=>[id,src]));
  HAT_SRC=Object.fromEntries(HATS.filter(([, ,src])=>src).map(([id,,src])=>[id,src])); }
refreshAvatarMaps();
function defaultFaceId(){ return FACE_SRC.padrao?'padrao':(FACES[0]&&FACES[0][0])||'padrao'; }
function normalizeAvatar(a){ a=a||{};
  delete a.faceSrc; delete a.hatSrc; // caminho vai só na mensagem, não no salvo
  a.face=avatarEquivalentId(a.face,FACE_SRC)||defaultFaceId();
  a.hat=a.hat==='nenhum'?'nenhum':(avatarEquivalentId(a.hat,HAT_SRC)||'nenhum');
  return a; }
/* Avatar recebido de um jogador: NUNCA descartar rosto/chapéu só porque a
   lista deste aparelho ainda não conhece o id. Guarda o id como veio,
   registra o caminho da imagem que veio junto (ou o equivalente na lista
   local) e carrega a imagem sob demanda; ao terminar de carregar, o
   sprite é refeito e o item aparece no host. */
function resolveAvatarSrcs(a){ a=a&&typeof a==='object'?a:{};
  const faceEq=avatarEquivalentId(a.face,FACE_SRC);
  a.faceSrc=a.faceSrc||(faceEq?FACE_SRC[faceEq]:null)||FACE_SRC[defaultFaceId()]||null;
  if(a.face&&a.faceSrc&&!FACE_SRC[a.face]) FACE_SRC[a.face]=a.faceSrc;
  if(!a.hat||a.hat==='nenhum'){ a.hat='nenhum'; delete a.hatSrc; }
  else { const hatEq=avatarEquivalentId(a.hat,HAT_SRC);
    a.hatSrc=a.hatSrc||(hatEq?HAT_SRC[hatEq]:null);
    if(a.hatSrc&&!HAT_SRC[a.hat]) HAT_SRC[a.hat]=a.hatSrc;
    if(!a.hatSrc) delete a.hatSrc; }
  if(a.faceSrc) loadImg(a.faceSrc);
  if(a.hatSrc) loadImg(a.hatSrc);
  try{ avatarSprites.clear(); }catch(e){}
  return a; }
/* Mensagem de avatar: vai o avatar completo + caminho das imagens, para o
   host não depender de a lista dele estar igual à do celular. */
function avatarPayload(){
  return { shape:myAvatar.shape, color:myAvatar.color, face:myAvatar.face, hat:myAvatar.hat,
    faceSrc:FACE_SRC[myAvatar.face]||null,
    hatSrc:myAvatar.hat!=='nenhum'?(HAT_SRC[myAvatar.hat]||null):null };
}
let avatarSendTimer=0, avatarSentAt=0;
function sendAvatar(force){
  const now=Date.now();
  const doSend=()=>{ avatarSentAt=Date.now(); avatarSendTimer=0;
    try{ socket.emit('player:avatar',avatarPayload()); }catch(e){} };
  /* Trocas rápidas: manda a primeira na hora e a última logo em seguida
     (latest-wins), sem enfileirar uma fila de mensagens velhas no relay. */
  if(force||now-avatarSentAt>=150){ clearTimeout(avatarSendTimer); doSend(); }
  else if(!avatarSendTimer) avatarSendTimer=setTimeout(doSend,160);
}
function avatarIdFromFile(name){
  return name.replace(/\.[^.]+$/,'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLowerCase().replace(/^(um|uma)[_\s-]+/,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,''); }
const AVATAR_WORDS={bone:'Boné',chapeu:'Chapéu',padrao:'Padrão',robo:'Robô',natal:'Natal'};
function avatarNameFromFile(name){
  const words=name.replace(/\.[^.]+$/,'').replace(/^(um|uma)[_\s-]+/i,'')
    .replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim().split(' ');
  return words.map(w=>AVATAR_WORDS[w.toLowerCase()]||
    (w?w[0].toUpperCase()+w.slice(1):w)).join(' '); }
function avatarListFromApi(files,folder,withNone){
  const items=(Array.isArray(files)?files:[])
    .filter(f=>f&&f.type==='file'&&/\.(png|jpe?g|webp|gif)$/i.test(f.name||''))
    .map(f=>[avatarIdFromFile(f.name),avatarNameFromFile(f.name),
      f.download_url||(folder+'/'+encodeURI(f.name))])
    .filter(([id])=>id&&id!=='nenhum');
  const seen=new Set(), uniq=items.filter(([id])=>!seen.has(id)&&seen.add(id));
  uniq.sort((a,b)=>a[1].localeCompare(b[1],'pt-BR',{numeric:true}));
  if(!withNone){ const i=uniq.findIndex(([id])=>id==='padrao');
    if(i>0) uniq.unshift(uniq.splice(i,1)[0]); return uniq; }
  return [['nenhum','Nenhum',null],...uniq]; }
function applyAvatarLists(faces,hats){
  if(faces&&faces.length) FACES=faces;
  if(hats&&hats.length>1) HATS=hats;
  refreshAvatarMaps();
  FACES.forEach(([, ,src])=>loadImg(src));
  HATS.forEach(([, ,src])=>loadImg(src));
  try{ avatarSprites.clear(); }catch(e){}
  /* Lista nova chegou: heróis já na sala ganham o caminho das imagens e
     o chapéu que faltava passa a desenhar, sem o jogador trocar de novo. */
  try{ if(typeof Host!=='undefined') Host.players.forEach(p=>resolveAvatarSrcs(p.avatar)); }catch(e){}
  try{ if(typeof myAvatar!=='undefined'){ const before=myAvatar.face+'|'+myAvatar.hat;
      normalizeAvatar(myAvatar);
      localStorage.setItem('sd-avatar',JSON.stringify(myAvatar));
      if(before!==myAvatar.face+'|'+myAvatar.hat&&typeof role!=='undefined'&&role==='player') sendAvatar(true);
    } }catch(e){}
  const ed=$('#avatar-editor-2'), panel=$('#skin-panel');
  if(ed&&panel&&!panel.hidden&&typeof buildAvatarEditor==='function'){
    const openTab=ed.querySelector('.avatar-tab.sel');
    buildAvatarEditor(ed,()=>sendAvatar(),openTab?openTab.dataset.category:null);
  }
}
function loadAvatarListsDynamic(){
  try{ const cached=JSON.parse(localStorage.getItem('sd-avatar-lists')||'null');
    if(cached&&(cached.faces||cached.hats)) applyAvatarLists(cached.faces,cached.hats);
  }catch(e){}
  const base='https://api.github.com/repos/ArthurKaleb/Super-Duper/contents/';
  Promise.all(['caras','chapeus'].map(folder=>
    fetch(base+folder,{headers:{Accept:'application/vnd.github+json'}})
      .then(r=>{ if(!r.ok) throw new Error('GitHub '+r.status); return r.json(); })
      .then(files=>avatarListFromApi(files,folder,folder==='chapeus'))))
  .then(([faces,hats])=>{ if(!faces.length||hats.length<2) return;
    applyAvatarLists(faces,hats);
    try{ localStorage.setItem('sd-avatar-lists',JSON.stringify({faces,hats})); }catch(e){}
  }).catch(()=>{ /* offline/limite: fica o cache ou a lista embutida */ });
}
const SHAPES = [['square','Quadrado'],['circle','Círculo'],['triangle','Triângulo'],['prism','Prisma'],['capsule','Cápsula']];
const THEMES = [['original','Original'],['medieval','Medieval'],['floresta','Floresta'],['doces','Mundo dos Doces'],['noite','Noite de Mistérios'],['neon','Full HD 3D']];
/* Cenários são as imagens que o Luciano colocou na pasta cenas/ do
   repositório — uma opção para cada imagem, do mesmo jeito dinâmico que
   caras/ e chapeus/: imagem nova na pasta aparece sozinha no editor, sem
   mexer no código. A lista abaixo é só a reserva (offline/limite da API);
   os nomes bonitos dos 5 originais ficam preservados. */
const SCENE_NAMES = { cena1:'Gramado', cena2:'Deserto', cena3:'Pedra Azul', cena4:'Masmorra', cena5:'Pântano' };
let SCENES = { cena1:'cenas/cena1.png', cena2:'cenas/cena2.png', cena3:'cenas/cena3.png', cena4:'cenas/cena4.png', cena5:'cenas/cena5.png' };
let SCENE_LIST = Object.entries(SCENES).map(([id,src])=>[id,SCENE_NAMES[id]||id,src]);
function sceneListFromApi(files){
  const list=avatarListFromApi(files,'cenas',false)
    .map(([id,name,src])=>[id,SCENE_NAMES[id]||name,src]);
  /* Originais primeiro, na ordem; cenários novos depois, por nome. */
  const rank=id=>{ const m=/^cena(\d+)$/.exec(id); return m?+m[1]:999; };
  return list.sort((a,b)=>rank(a[0])-rank(b[0])||a[1].localeCompare(b[1],'pt-BR',{numeric:true}));
}
function sceneSrc(id){ return SCENES[id]||SCENES.cena1||(SCENE_LIST[0]&&SCENE_LIST[0][2])||null; }
function rebuildSceneOptions(selected){
  const sel=$('#ed-scene'); if(!sel) return;
  const cur=selected||sel.value||'cena1';
  sel.innerHTML=SCENE_LIST.map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('');
  /* Cenário salvo que não está (ainda) na lista não é apagado do projeto:
     fica como opção até a listagem confirmar o que existe na pasta. */
  if(cur&&!SCENES[cur]) sel.innerHTML+=`<option value="${esc(cur)}">${esc(cur)}</option>`;
  sel.value=cur&&[...sel.options].some(o=>o.value===cur)?cur:(SCENE_LIST[0]&&SCENE_LIST[0][0])||'cena1';
}
function applySceneList(list){
  if(!Array.isArray(list)||!list.length) return;
  SCENE_LIST=list.filter(([id,,src])=>id&&src);
  if(!SCENE_LIST.length) return;
  SCENES=Object.fromEntries(SCENE_LIST.map(([id,,src])=>[id,src]));
  let selected; try{ selected=editing?editing.backgroundScene:undefined; }catch(e){} /* editing ainda não declarado na abertura */
  rebuildSceneOptions(selected);
  try{ updateScenePreview(); }catch(e){}
  /* Host já em sala com esse cenário: troca a imagem sem recriar a sala. */
  try{ if(typeof Host!=='undefined'&&Host.project) Host.sceneImg=loadImg(sceneSrc(Host.project.backgroundScene)); }catch(e){}
}
function loadSceneListDynamic(){
  try{ const cached=JSON.parse(localStorage.getItem('sd-scene-list')||'null');
    if(Array.isArray(cached)&&cached.length) applySceneList(cached);
  }catch(e){}
  fetch('https://api.github.com/repos/ArthurKaleb/Super-Duper/contents/cenas',
    {headers:{Accept:'application/vnd.github+json'}})
    .then(r=>{ if(!r.ok) throw new Error('GitHub '+r.status); return r.json(); })
    .then(files=>{ const list=sceneListFromApi(files); if(!list.length) return;
      applySceneList(list);
      try{ localStorage.setItem('sd-scene-list',JSON.stringify(list)); }catch(e){}
    }).catch(()=>{ /* offline/limite: fica o cache ou a lista embutida */ });
}
const socket = io(); // transporte híbrido (js/net.js): direto WebRTC com fallback relay p/ rede móvel
/* rota/qualidade da conexão: direto ou rota alternativa (relay), com latência */
addEventListener('sd-net-status',(e)=>{
  const d=e.detail||{};
  if(d.phase==='joining'||d.phase==='host-creating'){
    const err=$('#join-error'); if(err && $('#scr-join').classList.contains('active')) err.textContent=d.text||'';
  }
  const recBtn=$('#ctrl-reconnect');
  if(recBtn) recBtn.hidden=!(d.phase==='lost'||d.phase==='reconnecting');
  if((d.phase==='reconnecting'||d.phase==='lost')&&d.text&&Date.now()-(window._sdToastAt||0)>8000){
    window._sdToastAt=Date.now(); toast('🔄 '+d.text);
  }
});
let role = null; // 'host' | 'player'
let wakeLock = null;
let countdownTimer = 0, countdownHideAt = 0;
let playerPhase = 'espera', ctrlVaiTimer = 0, ctrlVaiHideAt = 0;
function toast(msg){
  const stack=$('#toast-stack'); if(!stack) return;
  while(stack.children.length>=3) stack.firstChild.remove();
  const t=document.createElement('div'); t.className='toast-item'; t.setAttribute('role','status');
  t.textContent=msg; stack.appendChild(t);
  requestAnimationFrame(()=>t.classList.add('show'));
  setTimeout(()=>{ t.classList.remove('show'); setTimeout(()=>t.remove(),320); },3400);
}
function show(id){ $$('.screen').forEach(s=>s.classList.toggle('active', s.id===id));
  document.body.dataset.screen=id; window.scrollTo(0,0); updateWakeLock();
  if(id==='scr-host') requestAnimationFrame(()=>fitHostQuestion());
  if(id!=='scr-controller'){ hideCtrlVai(); const sp=$('#skin-panel'); if(sp) sp.hidden=true;
    const lc=$('#leave-confirm'); if(lc) lc.hidden=true; }
  if(id!=='scr-host') hideCountdown();
}
/* Mantém a tela acesa durante host/controle (evita bloqueio no meio do jogo). */
async function updateWakeLock(){
  const want=['scr-host','scr-controller'].includes(document.body.dataset.screen);
  try{
    if(want&&!wakeLock&&navigator.wakeLock) wakeLock=await navigator.wakeLock.request('screen');
    if(!want&&wakeLock){ await wakeLock.release(); wakeLock=null; }
  }catch(e){ wakeLock=null; }
}
document.addEventListener('visibilitychange',()=>{ if(!document.hidden){ wakeLock=null; updateWakeLock();
  if(countdownHideAt&&performance.now()>=countdownHideAt) hideCountdown();
  if(ctrlVaiHideAt&&performance.now()>=ctrlVaiHideAt) hideCtrlVai(); } });
$$('[data-back]').forEach(b=>b.addEventListener('click',()=>show('scr-menu')));

/* ---------- imagens (caras/chapeus/cenas) ---------- */
const imgCache = {};
function loadImg(src){ if(!src) return null; if(!imgCache[src]){ const i=new Image(); i.decoding='async';
    i.onload=()=>{ try{ avatarSprites.clear(); }catch(e){} };
    /* Falhou (rede/cache velho): não guarda o erro para sempre — limpa e
       tenta de novo na próxima vez que o item for desenhado. */
    i.onerror=()=>{ i._failed=true; try{ avatarSprites.clear(); }catch(e){}
      setTimeout(()=>{ if(imgCache[src]===i) delete imgCache[src]; },3000); };
    i.src=src; imgCache[src]=i; } return imgCache[src]; }
FACES.forEach(([, ,src])=>loadImg(src));
HATS.forEach(([, ,src])=>loadImg(src));
loadAvatarListsDynamic();
loadSceneListDynamic();
/* Cenas carregam sob demanda (só o host usa): celular não baixa 800 KB à toa. */

/* ---------- som: sintetizado realista + música tema ---------- */
const Sound = {
  ctx:null, on:true, music:null, noiseBuf:null, lastBump:0,
  ensure(){ if(!this.ctx){ try{ this.ctx=new (window.AudioContext||window.webkitAudioContext)(); this.master=this.ctx.createGain(); this.master.gain.value=.9;
    const comp=this.ctx.createDynamicsCompressor(); this.master.connect(comp); comp.connect(this.ctx.destination);}catch(e){} }
    if(this.ctx && this.ctx.state==='suspended') this.ctx.resume(); },
  tone(freq,dur,type='sine',gain=.2,slideTo=null,delay=0){ if(!this.on) return; this.ensure(); if(!this.ctx) return;
    const t=this.ctx.currentTime+delay, o=this.ctx.createOscillator(), g=this.ctx.createGain();
    o.type=type; o.frequency.setValueAtTime(freq,t); if(slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20,slideTo),t+dur);
    g.gain.setValueAtTime(0,t); g.gain.linearRampToValueAtTime(gain,t+.012); g.gain.exponentialRampToValueAtTime(.0001,t+dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t+dur+.05); },
  noise(dur=.3,gain=.25,filterFreq=900,delay=0,type='lowpass'){ if(!this.on) return; this.ensure(); if(!this.ctx) return;
    const t=this.ctx.currentTime+delay;
    if(!this.noiseBuf){ const len=this.ctx.sampleRate, buf=this.ctx.createBuffer(1,len,this.ctx.sampleRate), d=buf.getChannelData(0);
      for(let i=0;i<len;i++) d[i]=Math.random()*2-1; this.noiseBuf=buf; }
    const src=this.ctx.createBufferSource(); src.buffer=this.noiseBuf; src.loop=true;
    const f=this.ctx.createBiquadFilter(); f.type=type; f.frequency.setValueAtTime(filterFreq,t); f.frequency.exponentialRampToValueAtTime(Math.max(60,filterFreq*.25),t+dur);
    const g=this.ctx.createGain(); g.gain.setValueAtTime(gain,t); g.gain.exponentialRampToValueAtTime(.0001,t+dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t,Math.random()*.5); src.stop(t+dur+.05); },
  click(){ this.noise(.06,.12,2400,0,'bandpass'); this.tone(180,.07,'triangle',.1,90); },
  join(){ this.noise(.25,.18,700); this.tone(140,.28,'sine',.28,320); this.tone(420,.2,'triangle',.14,640,.07); },
  dash(){ this.noise(.32,.3,2600,0,'bandpass'); this.tone(90,.3,'sine',.2,240); },
  bump(p=1){ const now=performance.now(); if(now-this.lastBump<80) return; this.lastBump=now; this.noise(.14,.22*p,420); this.tone(75,.18,'sine',.3*p,45); },
  count(final){ this.tone(final?880:440,final?.55:.22,'triangle',.3,final?1320:null); if(final) this.noise(.5,.2,1800,.02,'bandpass'); },
  correct(){ this.noise(.45,.22,1500); [523,659,784,1046].forEach((f,i)=>this.tone(f,.5,'triangle',.2,null,i*.09)); },
  wrong(){ this.tone(220,.55,'sawtooth',.13,82); this.noise(.4,.16,300); },
  power(){ this.noise(.4,.25,3200,0,'bandpass'); this.tone(300,.4,'triangle',.2,1200); },
  boom(){ this.noise(.8,.5,240); this.tone(60,.8,'sine',.5,28); },
  fanfare(){ [392,523,659,784,1046,1318].forEach((f,i)=>this.tone(f,.7,'triangle',.24,null,i*.13)); this.noise(1.1,.14,2400,.1,'bandpass'); },
  startMusic(){ if(!this.on) return; if(!this.music){ this.music=new Audio('assets/tema.mp3'); this.music.loop=true; this.music.volume=.32; }
    this.music.play().catch(()=>{}); },
  stopMusic(){ if(this.music) this.music.pause(); }
};
document.addEventListener('pointerdown',()=>Sound.ensure(),{once:true});

/* ---------- tema ---------- */
let themeIdx = Math.max(0, THEMES.findIndex(([t])=>t===localStorage.getItem('sd-theme')));
function applyTheme(idx, announce=true){ themeIdx=((idx%THEMES.length)+THEMES.length)%THEMES.length;
  document.body.dataset.theme=THEMES[themeIdx][0]; localStorage.setItem('sd-theme',THEMES[themeIdx][0]);
  if(announce) toast('Tema: '+THEMES[themeIdx][1]); }
applyTheme(themeIdx,false);
$$('.btn-theme').forEach(b=>b.addEventListener('click',()=>{ applyTheme(themeIdx+1); Sound.click();
  if(role==='host') socket.emit('host:event',{type:'theme',theme:THEMES[themeIdx][0]}); }));

/* ---------- projetos (localStorage do host) ---------- */
const STORE_KEY='SUPER_DUPER_PROJECTS_V2';
function demoProject(){ return { id:'demo', name:'Batalha de Conhecimentos', description:'Perguntas para aquecer a arena!', category:'Demonstração', backgroundScene:'cena1', questions:[
  {text:'Qual é a cor da bandeira A?',a:'Vermelho',b:'Azul',c:'Dourado',d:'Verde',correct:'A',time:20,category:'Tutorial',explanation:'A bandeira A fica na área vermelha.',image:''},
  {text:'Qual objeto medieval protege o cavaleiro?',a:'Escudo',b:'Pena',c:'Tambor',d:'Livro vazio',correct:'A',time:25,category:'Medieval',explanation:'O escudo protege o cavaleiro durante a batalha.',image:''},
  {text:'Quantos lados tem um triângulo?',a:'2',b:'3',c:'4',d:'5',correct:'B',time:20,category:'Matemática',explanation:'Triângulo: três lados, três ângulos.',image:''},
  {text:'Qual planeta é conhecido como planeta vermelho?',a:'Vênus',b:'Júpiter',c:'Marte',d:'Saturno',correct:'C',time:25,category:'Ciências',explanation:'Marte tem essa cor por causa do óxido de ferro no solo.',image:''},
  {text:'Qual é o maior oceano da Terra?',a:'Atlântico',b:'Índico',c:'Ártico',d:'Pacífico',correct:'D',time:25,category:'Geografia',explanation:'O Pacífico cobre cerca de um terço da superfície do planeta.',image:''},
  {text:'Quantos minutos tem uma hora e meia?',a:'60',b:'75',c:'90',d:'120',correct:'C',time:20,category:'Matemática',explanation:'60 + 30 = 90 minutos.',image:''},
  {text:'Qual animal é conhecido como o melhor amigo do homem?',a:'Gato',b:'Cachorro',c:'Cavalo',d:'Papagaio',correct:'B',time:20,category:'Natureza',explanation:'O cachorro acompanha os humanos há milhares de anos.',image:''},
  {text:'Em que continente fica o Brasil?',a:'África',b:'Europa',c:'América do Sul',d:'Ásia',correct:'C',time:20,category:'Geografia',explanation:'O Brasil é o maior país da América do Sul.',image:''}
]};}
function normalizeQuestion(q,i=0){ q=q&&typeof q==='object'?q:{}; return {
  text:String(q.text||`Pergunta ${i+1}`), a:String(q.a||'Alternativa A'), b:String(q.b||'Alternativa B'),
  c:String(q.c||'Alternativa C'), d:String(q.d||'Alternativa D'),
  correct:['A','B','C','D'].includes(String(q.correct||'').toUpperCase())?String(q.correct).toUpperCase():'A',
  time:clamp(parseInt(q.time)||30,5,300), category:String(q.category||'Geral'),
  explanation:String(q.explanation||'Sem explicação.'), image:String(q.image||'') }; }
function normalizeProject(p){ p=p&&typeof p==='object'?p:{}; return {
  id:String(p.id||'proj-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6)),
  name:String(p.name||'Novo projeto'), description:String(p.description||''), category:String(p.category||'Geral'),
  /* Id seguro é preservado mesmo se a lista dinâmica ainda não chegou —
     senão um cenário novo seria apagado do projeto ao abrir o jogo. */
  backgroundScene:/^[a-z0-9][a-z0-9-]*$/.test(String(p.backgroundScene||''))?String(p.backgroundScene):'cena1',
  /* Passar manualmente: professor avança a pergunta quando quiser.
     Projeto antigo sem o campo = desligado (avança sozinho, como antes). */
  manualAdvance:p.manualAdvance===true||p.manualAdvance==='true'||p.passarManualmente===true,
  questions:Array.isArray(p.questions)?p.questions.map(normalizeQuestion):[] }; }
function loadProjects(){ try{ const raw=JSON.parse(localStorage.getItem(STORE_KEY)||'null');
    if(Array.isArray(raw)&&raw.length) return raw.map(normalizeProject); }catch(e){}
  return [demoProject()]; }
let saveTimer=0;
let lastStoredProjects=null;
try{ lastStoredProjects=localStorage.getItem(STORE_KEY); }catch(e){}
function flushProjects(){ clearTimeout(saveTimer); saveTimer=0;
  try{ const cur=localStorage.getItem(STORE_KEY);
    /* Outra aba gravou depois que esta carregou: a copia em memoria daqui
       esta velha e NAO pode sobrescrever a gravacao nova (era assim que
       desativar "Passar manualmente" numa aba voltava a ligar sozinho). */
    if(cur&&cur!==lastStoredProjects&&cur!==JSON.stringify(projects)){
      const fresh=JSON.parse(cur);
      if(Array.isArray(fresh)&&fresh.length){ projects=fresh.map(normalizeProject); lastStoredProjects=cur; return; }
    }
    const out=JSON.stringify(projects);
    localStorage.setItem(STORE_KEY,out); lastStoredProjects=out; }
  catch(e){ toast('⚠️ Sem espaço para salvar (imagens grandes?). Exporte o JSON!'); } }
function saveProjects(){ clearTimeout(saveTimer);
  saveTimer=setTimeout(flushProjects,250); }
/* Alternar uma opcao e fechar/recarregar a aba em seguida nao pode perder
   a mudanca: grava na hora ao esconder/fechar a pagina. */
window.addEventListener('pagehide',()=>{ if(saveTimer) flushProjects(); });
document.addEventListener('visibilitychange',()=>{ if(document.hidden&&saveTimer) flushProjects(); });
let projects = loadProjects(); saveProjects();

/* ---------- avatar ---------- */
let myAvatar = normalizeAvatar((()=>{ try{ return {...{shape:'square',color:'red',face:'padrao',hat:'nenhum'},...JSON.parse(localStorage.getItem('sd-avatar')||'{}')}; }catch(e){ return {shape:'square',color:'red',face:'padrao',hat:'nenhum'}; } })());
function drawAvatar(ctx,x,y,size,avatar,squash=0,angle=0){
  const c=COLORS[avatar.color]||COLORS.red, s=size;
  ctx.save(); ctx.translate(x,y); ctx.rotate(angle); ctx.scale(1+squash,1-squash);
  ctx.shadowColor=c; ctx.shadowBlur=18;
  ctx.fillStyle=c; ctx.strokeStyle='#fff'; ctx.lineWidth=8;
  const h=s/2;
  ctx.beginPath();
  if(avatar.shape==='circle') ctx.arc(0,0,h,0,Math.PI*2);
  else if(avatar.shape==='triangle'){ ctx.moveTo(0,-h); ctx.lineTo(h,h*.85); ctx.lineTo(-h,h*.85); ctx.closePath(); }
  else if(avatar.shape==='capsule'){ ctx.roundRect(-h*.72,-h,h*1.44,s,h*.72); }
  else if(avatar.shape==='prism'){ ctx.moveTo(-h,-h*.55); ctx.lineTo(0,-h); ctx.lineTo(h,-h*.55); ctx.lineTo(h,h); ctx.lineTo(-h,h); ctx.closePath(); }
  else ctx.rect(-h,-h,s,s);
  ctx.fill(); ctx.shadowBlur=0; ctx.stroke(); ctx.strokeStyle='#000'; ctx.lineWidth=4; ctx.stroke();
  const grad=ctx.createLinearGradient(0,-h,0,h); grad.addColorStop(0,'#ffffff55'); grad.addColorStop(.45,'#ffffff00'); grad.addColorStop(1,'#00000033');
  ctx.fillStyle=grad; ctx.fill();
  const face=loadImg(avatar.faceSrc||FACE_SRC[avatar.face]||
    FACE_SRC[avatarEquivalentId(avatar.face,FACE_SRC)]||FACE_SRC[defaultFaceId()]);
  if(face&&face.complete&&face.naturalWidth){ ctx.imageSmoothingEnabled=false;
    ctx.drawImage(face,-s*.45,-s*.45,s*.9,s*.9); ctx.imageSmoothingEnabled=true; }
  const hatSrc=avatar.hat&&avatar.hat!=='nenhum'
    ?(avatar.hatSrc||HAT_SRC[avatar.hat]||HAT_SRC[avatarEquivalentId(avatar.hat,HAT_SRC)]):null;
  if(hatSrc){ const hat=loadImg(hatSrc);
    if(hat&&hat.complete&&hat.naturalWidth){ ctx.imageSmoothingEnabled=false;
      ctx.drawImage(hat,-s*.54,-s/2+s*.30-s*1.08,s*1.08,s*1.08); ctx.imageSmoothingEnabled=true; } }
  ctx.restore();
}
/* Sprite de avatar pré-renderizado: sombra/gradiente/contornos uma vez só;
   no frame é um drawImage com squash/rotação. */
const avatarSprites=new Map();
function avatarSprite(avatar,size){
  const bucket=Math.round(size/4)*4;
  const key=[avatar.shape,avatar.color,avatar.face,avatar.hat,avatar.faceSrc||'',avatar.hatSrc||'',bucket].join('|');
  let cv=avatarSprites.get(key);
  if(cv) return cv;
  const pad=Math.ceil(bucket*.95), dim=bucket+pad*2;
  cv=document.createElement('canvas'); cv.width=cv.height=dim;
  drawAvatar(cv.getContext('2d'),dim/2,dim/2+bucket*.32,bucket,avatar,0,0);
  cv._pad=pad; cv._bucket=bucket;
  if(avatarSprites.size>160) avatarSprites.clear();
  avatarSprites.set(key,cv);
  return cv;
}
function drawAvatarFast(ctx,x,y,size,avatar,squash=0,angle=0){
  const cv=avatarSprite(avatar,size), scale=size/cv._bucket;
  ctx.save(); ctx.translate(x,y); ctx.rotate(angle); ctx.scale(scale*(1+squash),scale*(1-squash));
  ctx.drawImage(cv,-cv.width/2,-cv.height/2+cv._bucket*.32);
  ctx.restore();
}
function randomizeAvatar(){
  const colors=Object.keys(COLORS), shapes=SHAPES.map(x=>x[0]);
  myAvatar={ shape:shapes[Math.floor(Math.random()*shapes.length)],
    color:colors[Math.floor(Math.random()*colors.length)], face:'padrao', hat:'nenhum' };
  try{ localStorage.setItem('sd-avatar',JSON.stringify(myAvatar)); }catch(e){}
  return myAvatar;
}
function buildAvatarEditor(container,onChange,initialTab){
  container.innerHTML=''; container.classList.add('avatar-editor');
  const prev=document.createElement('div'); prev.className='avatar-preview';
  const cv=document.createElement('canvas'); cv.width=cv.height=440; prev.appendChild(cv); container.appendChild(prev);
  const paint=()=>{ const ctx=cv.getContext('2d'); ctx.clearRect(0,0,440,440); drawAvatar(ctx,220,275,220,myAvatar,Math.sin(Date.now()/300)*.05); };
  /* Rosto/chapéu aparecem só como imagem (sem nome), grande e visível. */
  const renderAccessory=(b,name,src)=>{ b.classList.add('accessory'); b.title=name;
    b.setAttribute('aria-label',name);
    if(src){ const img=document.createElement('img'); img.src=src; img.alt=''; img.draggable=false; b.appendChild(img); }
    else { b.classList.add('accessory-none'); b.textContent='✕'; } };
  /* Cada categoria tem aba e container próprios: adicionar opções a uma
     categoria não muda o posicionamento das outras. */
  const categories=[
    { id:'formas', label:'FORMAS', items:SHAPES,
      get:()=>myAvatar.shape, set:v=>myAvatar.shape=v },
    { id:'cores', label:'CORES', items:Object.entries(COLORS).map(([k])=>[k,k]),
      get:()=>myAvatar.color, set:v=>myAvatar.color=v,
      render:(b,v)=>{ b.classList.add('swatch'); b.style.background=COLORS[v]; b.title=v; b.setAttribute('aria-label','Cor '+v); } },
    { id:'rostos', label:'ROSTOS', items:FACES,
      get:()=>myAvatar.face, set:v=>myAvatar.face=v,
      render:(b,v,name,src)=>renderAccessory(b,name,src) },
    { id:'chapeus', label:'CHAPÉUS', items:HATS,
      get:()=>myAvatar.hat, set:v=>myAvatar.hat=v,
      render:(b,v,name,src)=>renderAccessory(b,name,src) },
  ];
  const wrap=document.createElement('div'); wrap.className='avatar-tabs-wrap';
  const tabBar=document.createElement('div'); tabBar.className='avatar-tab-bar';
  tabBar.setAttribute('role','tablist'); tabBar.setAttribute('aria-label','Categorias de personalização');
  const panels=document.createElement('div'); panels.className='avatar-tab-panels';
  const tabs=[], panelEls=[];
  const selectTab=(idx,focus)=>{
    tabs.forEach((t,i)=>{ const on=i===idx;
      t.classList.toggle('sel',on); t.setAttribute('aria-selected',on?'true':'false'); t.tabIndex=on?0:-1; });
    panelEls.forEach((p,i)=>{ p.hidden=i!==idx; });
    if(focus) tabs[idx].focus();
  };
  categories.forEach((cat,idx)=>{
    const tab=document.createElement('button'); tab.type='button'; tab.className='avatar-tab';
    tab.id='avatar-tab-'+cat.id; tab.textContent=cat.label; tab.dataset.category=cat.id;
    tab.setAttribute('role','tab'); tab.setAttribute('aria-controls','avatar-panel-'+cat.id);
    tab.onclick=()=>{ Sound.click(); selectTab(idx); };
    tab.onkeydown=(e)=>{ if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.preventDefault(); selectTab((idx+(e.key==='ArrowRight'?1:-1)+categories.length)%categories.length,true); } };
    tabBar.appendChild(tab); tabs.push(tab);
    const panel=document.createElement('section'); panel.className='avatar-tab-panel';
    panel.id='avatar-panel-'+cat.id; panel.dataset.category=cat.id;
    panel.setAttribute('role','tabpanel'); panel.setAttribute('aria-labelledby',tab.id);
    const grid=document.createElement('div'); grid.className='avatar-options-grid';
    cat.items.forEach(([v,name,src])=>{ const b=document.createElement('button'); b.type='button';
      b.className='opt'+(cat.get()===v?' sel':''); b.dataset.value=v;
      if(cat.render) cat.render(b,v,name,src); else b.textContent=name;
      b.onclick=()=>{ cat.set(v); try{ localStorage.setItem('sd-avatar',JSON.stringify(myAvatar)); }catch(e){}
        Sound.click(); paint();
        grid.querySelectorAll('.opt').forEach(x=>x.classList.remove('sel')); b.classList.add('sel');
        onChange&&onChange(); };
      grid.appendChild(b); });
    panel.appendChild(grid); panels.appendChild(panel); panelEls.push(panel);
  });
  wrap.appendChild(tabBar); wrap.appendChild(panels); container.appendChild(wrap);
  selectTab(Math.max(0,categories.findIndex(c=>c.id===initialTab)));
  paint(); const iv=setInterval(()=>{ if(!document.body.contains(cv)){clearInterval(iv);return;} if(document.hidden||!cv.getClientRects().length) return; paint(); },160);
}

/* ---------- menu / salas ---------- */
$('#menu-join').onclick=()=>{ Sound.click(); show('scr-join'); };
$('#menu-host').onclick=()=>{ Sound.click(); refreshHostProjects(); show('scr-host-create'); };
$('#menu-projects').onclick=()=>{ Sound.click(); renderProjects(); show('scr-projects'); };
socket.on('rooms',(rooms)=>{ const el=$('#rooms-list');
  if(!rooms.length){ el.innerHTML='<p class="muted">Nenhuma sala aberta ainda. Crie uma no computador/TV!</p>'; return; }
  el.innerHTML=rooms.map(r=>`<div class="room-item" data-code="${esc(r.code)}"><strong>${esc(r.code)}</strong>
    <span>${esc(r.project||'Batalha')} • ${r.players} herói(s) • ${r.phase==='espera'?'esperando':'jogando'}</span></div>`).join('');
  el.querySelectorAll('.room-item').forEach(it=>it.onclick=()=>{ $('#join-code').value=it.dataset.code; show('scr-join'); });
});
const params=new URLSearchParams(location.search);
if(params.get('sala')){ $('#join-code').value=params.get('sala').toUpperCase(); show('scr-join'); }

/* ================= HOST ================= */
const Host={ code:'', players:new Map(), phase:'espera', project:null, mode:'classic', opts:{},
  qIndex:-1, question:null, endsAt:0, zoneOrder:['A','B','C','D'], powerups:[], particles:[], shake:0,
  raf:0, lastT:0, snapAcc:0, chaosAcc:0, powerAcc:0, sceneImg:null, results:null,
  acc:0, alpha:1, frameEma:16, quality:2, playerList:[], drawList:[], bgCache:null, bgKey:'',
  countEndsAt:0, resultEndsAt:0, lastTimerText:'', zoneActive:{} };
/* Contagem 3-2-1-VAI!: o sumiço NÃO depende de animação nem de um único
   setTimeout. Há prazo absoluto (performance.now) conferido a cada passo do
   host — inclusive no intervalo de aba oculta — e limpeza em toda troca de
   fase/tela. (O bug original: #countdown{display:flex} anulava o [hidden].) */
function hideCountdown(){
  clearTimeout(countdownTimer); countdownTimer=0; countdownHideAt=0;
  const cd=$('#countdown'); if(cd){ cd.hidden=true; cd.textContent=''; }
}
function showCountdown(text,hideAfterMs=0){
  const cd=$('#countdown'); if(!cd) return;
  clearTimeout(countdownTimer); countdownTimer=0; countdownHideAt=0;
  cd.hidden=false; cd.textContent=text;
  cd.style.animation='none'; void cd.offsetWidth; cd.style.animation='';
  if(hideAfterMs>0){
    countdownHideAt=performance.now()+hideAfterMs;
    countdownTimer=setTimeout(hideCountdown,hideAfterMs);
  }
}
function refreshHostProjects(){ const sel=$('#host-project'); const keep=sel.value;
  sel.innerHTML=projects.map(p=>
  `<option value="${esc(p.id)}">${esc(p.name)} (${p.questions.length} perguntas)${p.manualAdvance?' • passar manualmente':''}</option>`).join('');
  if(keep&&projects.some(p=>p.id===keep)) sel.value=keep;
  syncManualOpt(); }
/* O estado de "Passar manualmente" aparece e pode ser alternado na tela de
   criar a sala, valendo para o projeto selecionado na hora. Antes ele so
   existia dentro do editor: quem tinha copias do projeto (importado duas
   vezes), editava numa aba/origem e jogava em outra, desativava num lugar
   e a sala continuava manual sem nenhum sinal na tela. */
function syncManualOpt(){ const p=projects.find(x=>x.id===$('#host-project').value);
  const box=$('#opt-manual'); if(box) box.checked=!!(p&&p.manualAdvance); }
$('#host-project').addEventListener('change',syncManualOpt);
$('#opt-manual').addEventListener('change',()=>{ const p=projects.find(x=>x.id===$('#host-project').value);
  if(!p) return; p.manualAdvance=$('#opt-manual').checked; flushProjects(); refreshHostProjects();
  toast(p.manualAdvance?'⏸ Passar manualmente LIGADO neste projeto':'▶ Passar manualmente desligado: avança sozinho'); });
$('#host-create-btn').onclick=()=>{ const btn=$('#host-create-btn'); if(btn.disabled) return; btn.disabled=true; btn.textContent='CRIANDO…';
  const project=projects.find(p=>p.id===$('#host-project').value);
  if(!project||!project.questions.length) return toast('Esse projeto não tem perguntas. Adicione no editor!');
  /* O checkbox da tela de criar sala e a fonte da verdade desta partida. */
  project.manualAdvance=$('#opt-manual').checked; flushProjects();
  Host.project=project; Host.mode=$('#host-mode').value;
  Host.opts={ collisions:$('#opt-collisions').checked, ranking:$('#opt-ranking').checked, dash:$('#opt-dash').checked,
    powerups:$('#opt-powerups').checked, minPlayers:clamp(parseInt($('#opt-minplayers').value)||1,1,40) };
  socket.emit('host:create',{},(res)=>{ btn.disabled=false; btn.textContent='CRIAR SALA'; if(!res||!res.ok) return toast((res&&res.error)||'Não consegui criar a sala. Tente de novo.');
    role='host'; Host.code=res.code; Host.phase='espera'; Host.qIndex=-1; Host.players.clear(); Host.powerups=[]; Host.particles=[];
    Host.sceneImg=loadImg(sceneSrc(project.backgroundScene));
    $('#host-code').textContent=res.code;
    const base=(res.urls&&res.urls[0])||location.href.split(/[?#]/)[0];
    const joinUrl=base+'?sala='+res.code+'&v=20261219-uifix17';
    $('#host-url').textContent=joinUrl;
    try{ const qr=qrcode(0,'M'); qr.addData(joinUrl); qr.make();
      $('#host-qr').src=qr.createDataURL(6,8); }catch(e){ $('#host-qr').removeAttribute('src'); }
    $('#host-copy-link').onclick=async()=>{ try{ await navigator.clipboard.writeText(joinUrl);
        toast('🔗 Link da sala copiado! Manda para os heróis.'); }
      catch(e){ prompt('Copie o link da sala:',joinUrl); } };
    $('#host-side').style.display='';
    $('#host-ranking-panel').style.display=Host.opts.ranking?'':'none';
    $('#scr-host').classList.toggle('ranking-off',!Host.opts.ranking);
    setHostQuestion('SALA DE ESPERA','Os heróis estão chegando… andem à vontade pela arena!',null);
    $('#host-start').hidden=false; $('#host-next').hidden=true; $('#podium').hidden=true;
    updateHostMeta(); updateRanking(); show('scr-host'); startHostLoop();
    Sound.startMusic();
    toast('Sala criada! Compartilhe o link, QR Code ou código 📱');
  });
};
function updateHostMeta(){ socket.emit('host:meta',{phase:Host.phase,project:Host.project?Host.project.name:''});
  $('#host-count').textContent=`${Host.players.size} herói(s) na sala • mínimo ${Host.opts.minPlayers||1}`; }
function setHostQuestion(meta,text,q){
  $('#host-qnum').textContent=meta; $('#host-question').textContent=text;
  const img=$('#host-qimage');
  if(q&&q.image){ img.src=q.image; img.hidden=false; } else img.hidden=true;
  $('#host-explanation').hidden=true;
  const timer=$('#host-timer');
  timer.classList.remove('waiting','urgent'); timer.textContent=''; Host.lastTimerText='';
  $('#host-alts').innerHTML=q?['A','B','C','D'].map(L=>`<div class="alt ${L}" data-alt="${L}">${L}) ${esc(q[L.toLowerCase()])}</div>`).join(''):'';
  fitHostQuestion();
}
/* Pergunta dinâmica do host: pergunta, imagem e as 4 alternativas (e a
   explicação, quando aparece) SEMPRE inteiras dentro da coluna da
   esquerda, sem rolagem e sem alternativa cortada. Tudo ocupa a largura
   toda da coluna; quanto maior a pergunta/alternativas, menor fica o
   texto (--hq-scale no CSS). A imagem entra na largura toda, igual aos
   botões, centrada e sem corte (contain); só depois de o texto encolher
   até um piso legível é que a altura da imagem cede. Pergunta curta
   ganha texto um pouco maior, para preencher a coluna. */
function fitHostQuestion(){
  const box=$('#host-question-box'); if(!box) return;
  const img=$('#host-qimage');
  /* Host estreito empilhado (celular/tablet em pé): a caixa cresce com o
     conteúdo e a página rola; texto cheio e imagem na largura toda. */
  if(window.matchMedia('(max-width:900px)').matches){
    box.style.setProperty('--hq-scale','1');
    img.style.height=''; img.style.maxHeight='';
    return;
  }
  if(box.clientHeight<60||box.clientWidth<60) return; // espera/oculta: refaz ao mostrar
  const parts=[$('#host-qmeta'),$('#host-question'),$('#host-alts'),$('#host-explanation')]
    .filter(el=>el&&!el.hidden&&el.offsetHeight>=0);
  const hasImg=!img.hidden&&!!img.getAttribute('src');
  const cs=getComputedStyle(box);
  const padY=parseFloat(cs.paddingTop)+parseFloat(cs.paddingBottom);
  const gapBase=9; // gap da caixa = 9px * escala (CSS)
  /* altura natural da imagem ocupando a largura toda da coluna */
  let imgTarget=0;
  if(hasImg&&img.naturalWidth>0){
    const innerW=box.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);
    imgTarget=Math.min(innerW*img.naturalHeight/img.naturalWidth,250,box.clientHeight*.42);
  }
  const visibleCount=parts.length+(hasImg?1:0);
  let chosen=null;
  /* 1ª passada: encolhe o texto (de 1.18 até 0.58) mantendo a imagem
     inteira na largura toda; 2ª passada, só se ainda não couber, a
     altura da imagem cede junto com o texto até caber de qualquer jeito. */
  for(let pass=0;pass<2&&!chosen;pass++){
    const floor=pass===0?.58:.38;
    for(let scale=pass===0?1.18:.56;scale>=floor-.001;scale-=.02){
      box.style.setProperty('--hq-scale',scale.toFixed(3));
      const textH=parts.reduce((sum,el)=>sum+el.offsetHeight,0);
      const gaps=Math.max(0,visibleCount-1)*gapBase*scale;
      const avail=box.clientHeight-padY-gaps-textH; // sobra para a imagem
      if(pass===0){
        if(avail>=imgTarget-1){ chosen={scale,imgH:imgTarget}; break; }
      }else if(avail>=Math.min(imgTarget,72)){
        chosen={scale,imgH:Math.min(imgTarget,avail)}; break;
      }
    }
  }
  if(!chosen){ // texto gigante: menor escala e imagem com o que sobrar
    box.style.setProperty('--hq-scale','0.38');
    const textH=parts.reduce((sum,el)=>sum+el.offsetHeight,0);
    const gaps=Math.max(0,visibleCount-1)*gapBase*.38;
    chosen={scale:.38,imgH:Math.max(0,Math.min(imgTarget,box.clientHeight-padY-gaps-textH))};
  }
  box.style.setProperty('--hq-scale',chosen.scale.toFixed(3));
  if(hasImg){
    /* altura explícita: a moldura fica na largura toda e a foto centrada
       dentro dela, sem corte, mesmo quando a altura cedeu */
    img.style.maxHeight='none';
    img.style.height=(imgTarget>0?Math.round(chosen.imgH):'')+(imgTarget>0?'px':'');
  }else{ img.style.height=''; img.style.maxHeight=''; }
}
/* imagem chegou depois (download/decodificação): refaz a conta com a
   proporção real; imagem quebrada some em vez de ocupar a coluna */
$('#host-qimage').addEventListener('load',()=>fitHostQuestion());
$('#host-qimage').addEventListener('error',e=>{ e.target.hidden=true; fitHostQuestion(); });
let fitResizeTimer=0;
window.addEventListener('resize',()=>{ clearTimeout(fitResizeTimer);
  fitResizeTimer=setTimeout(()=>fitHostQuestion(),80); });
if(document.fonts&&document.fonts.ready) document.fonts.ready.then(()=>fitHostQuestion());
socket.on('player:joined',({id,name,avatar})=>{ if(role!=='host') return;
  const spots=[[180,180],[540,180],[180,540],[540,540],[360,160],[160,360],[560,360],[360,560]];
  const s=spots[Host.players.size%spots.length];
  const px=s[0]+(Math.random()*60-30), py=s[1]+(Math.random()*60-30);
  Host.players.set(id,{id,name,avatar:resolveAvatarSrcs(avatar),x:px,y:py,px,py,vx:0,vy:0,
    ix:0,iy:0,sx:0,sy:0,lastInputAt:performance.now(),phase:Math.random()*6.28,
    score:0,streak:0,acertos:0,maiorSequencia:0,dashCd:0,dashT:0,fx:{},squash:0,trail:[],dust:0,spawnT:0});
  Host.playerList=[...Host.players.values()]; Host.drawList=Host.playerList.slice();
  burst(px,py,'#ffcc00',26,5); Sound.join();
  toast(`⚔️ ${name} entrou na batalha!`); updateRanking(); updateHostMeta(); sendCurrentState(id); });
function sendCurrentState(id){
  socket.emit('host:to',{id,evt:{type:'theme',theme:THEMES[themeIdx][0]}});
  if(Host.phase==='pergunta'&&Host.question){
    const q=Host.question;
    socket.emit('host:to',{id,evt:{type:'question',qnum:Host.qIndex+1,total:Host.project.questions.length,
      text:q.text,a:q.a,b:q.b,c:q.c,d:q.d,secs:Math.ceil(Math.max(0,(Host.endsAt-performance.now())/1000)),mode:Host.mode}});
  } else if(Host.phase==='resultado'&&Host.question){
    socket.emit('host:to',{id,evt:{type:'result',correct:Host.question.correct,
      explanation:Host.question.explanation,results:Host.results||{},manual:manualAdvanceOn()}});
  } else if(Host.phase==='podio'){
    /* Reconectou no pódio: recebe o mesmo ranking com posição e título
       positivo que todo mundo recebeu no fim da partida. */
    const list=[...Host.players.values()].sort((a,b)=>b.score-a.score);
    socket.emit('host:to',{id,evt:{type:'podium',ranking:podiumRanking(list)}});
  } else if(Host.phase==='contagem'){
    socket.emit('host:to',{id,evt:{type:'phase',phase:'contagem',qnum:Host.qIndex+1,total:Host.project.questions.length}});
  }
}
socket.on('player:resumed',({id})=>{ if(role==='host') sendCurrentState(id); });
socket.on('player:left',({id})=>{ if(role!=='host') return; const p=Host.players.get(id);
  if(p){ burst(p.x,p.y,'#8099ff',16,3); Host.players.delete(id);
    Host.playerList=[...Host.players.values()]; Host.drawList=Host.playerList.slice();
    toast(`${p.name} saiu da sala.`); }
  updateRanking(); updateHostMeta(); });
socket.on('player:input',({id,x,y})=>{ const p=Host.players.get(id); if(p){ p.ix=x; p.iy=y; p.lastInputAt=performance.now(); } });
socket.on('player:avatar',({id,avatar})=>{ const p=Host.players.get(id); if(p) p.avatar=resolveAvatarSrcs(avatar); });
socket.on('player:dash',({id})=>{ const p=Host.players.get(id); if(!p||!Host.opts.dash||p.dashCd>0) return;
  let dx=p.ix,dy=p.iy; const m=Math.hypot(dx,dy);
  if(m<.15){ dx=p.vx; dy=p.vy; const m2=Math.hypot(dx,dy)||1; dx/=m2; dy/=m2; } else { dx/=m; dy/=m; }
  const boost=p.fx.turbo>0?1.35:1;
  p.vx=dx*980*boost; p.vy=dy*980*boost; p.dashT=.34; p.dashCd=.75; p.squash=.35;
  Sound.dash(); burst(p.x,p.y,COLORS[p.avatar.color],12,3); });
$('#host-close').onclick=()=>{ socket.emit('host:close'); leaveHost(); };
$('#podium-menu').onclick=()=>{ socket.emit('host:close'); leaveHost(); };
function leaveHost(){ hideCountdown(); role=null; cancelAnimationFrame(Host.raf); clearInterval(Host.hiddenIv); Sound.stopMusic(); show('scr-menu'); }
function updateRanking(){ const list=[...Host.players.values()].sort((a,b)=>b.score-a.score);
  $('#host-ranking').innerHTML=list.map((p,i)=>`<li class="${p.streak>=3?'fire':''}"><span>${i+1}º ${p.streak>=3?'🔥':''} ${esc(p.name)}</span><span>${p.score}</span></li>`).join('')||'<li>Nenhum herói ainda</li>'; }

$('#host-start').onclick=()=>startMatch();
$('#podium-again').onclick=()=>{ $('#podium').hidden=true; startMatch(); };
function manualAdvanceOn(){ return !!(Host.project&&Host.project.manualAdvance); }
function hostWaitingManual(){ return role==='host'&&Host.phase==='resultado'&&manualAdvanceOn(); }
function clearManualWait(){ const b=$('#host-next'); b.classList.remove('manual-waiting','gold'); }
$('#host-next').onclick=()=>{ if(Host.phase!=='resultado')return; clearManualWait(); nextQuestion(); };
/* Passar manualmente: Espaço/Enter no host avança (controle/apresentador),
   sem disparar digitando em campo de texto nem repetindo com a tecla segurada. */
document.addEventListener('keydown',e=>{
  if(!hostWaitingManual()||e.repeat)return;
  if(e.key!==' '&&e.key!=='Enter')return;
  const t=e.target;
  if(t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName||'')))return;
  if(!$('#scr-host').classList.contains('active'))return;
  e.preventDefault(); clearManualWait(); nextQuestion();
});
function startMatch(){
  if(Host.players.size<(Host.opts.minPlayers||1)) return toast(`Precisa de pelo menos ${Host.opts.minPlayers} herói(s) para começar!`);
  Host.players.forEach(p=>{ p.score=0; p.streak=0; p.acertos=0; p.maiorSequencia=0; });
  Host.qIndex=-1; Host.resultEndsAt=0; clearManualWait(); hideCountdown(); $('#podium').hidden=true; $('#host-start').hidden=true;
  socket.emit('host:event',{type:'theme',theme:THEMES[themeIdx][0]});
  nextQuestion();
}
function nextQuestion(){
  Host.qIndex++;
  const qs=Host.project.questions;
  if(Host.qIndex>=qs.length) return finishMatch();
  Host.question=qs[Host.qIndex]; Host.phase='contagem'; Host.zoneOrder=['A','B','C','D']; Host.powerups=[]; Host.results=null;
  Host.resultEndsAt=0; clearManualWait(); $('#host-next').hidden=true;
  setHostQuestion(`PERGUNTA ${Host.qIndex+1}/${qs.length} • ${Host.question.category}`,'Preparem-se…',null);
  socket.emit('host:event',{type:'phase',phase:'contagem',qnum:Host.qIndex+1,total:qs.length});
  updateHostMeta();
  showCountdown('3');
  Host.countEndsAt=performance.now()+2550; Host.countShown=3; Sound.count(false);
}
function beginQuestion(){
  const q=Host.question; Host.phase='pergunta';
  const secs=Host.mode==='chaos'?Math.max(8,Math.round(q.time*.75)):q.time;
  Host.endsAt=performance.now()+secs*1000; Host.chaosAcc=0; Host.powerAcc=2.5;
  setHostQuestion(`PERGUNTA ${Host.qIndex+1}/${Host.project.questions.length} • ${q.category}`,q.text,q);
  // pergunta (com imagem) vai UMA vez; o tick só leva posições/tempo
  socket.emit('host:event',{type:'question',qnum:Host.qIndex+1,total:Host.project.questions.length,
    text:q.text,a:q.a,b:q.b,c:q.c,d:q.d,secs,mode:Host.mode}); // imagem fica só na TV: celular não usa
  updateHostMeta();
}
function zoneAt(x,y){ const pos=['A','B','C','D']; for(let i=0;i<4;i++){ const z=ZONES[pos[i]]; if(x>=z.x&&x<=z.x+z.width&&y>=z.y&&y<=z.y+z.height) return Host.zoneOrder[i]; } return null; }
function endQuestion(){
  hideCountdown();
  const q=Host.question; Host.phase='resultado'; Host.results={};
  Host.players.forEach(p=>{ const z=zoneAt(p.x,p.y), ok=z===q.correct;
    let gain=0;
    if(ok){ p.streak++; p.acertos=(p.acertos||0)+1;
      p.maiorSequencia=Math.max(p.maiorSequencia||0,p.streak);
      gain=1000+Math.min(500,(p.streak-1)*125); p.score+=gain;
      burst(p.x,p.y,'#00ff0d',34,6); burst(p.x,p.y,'#ffcc00',20,4); }
    else { p.streak=0; burst(p.x,p.y,'#ff0000',18,4); }
    Host.results[p.id]={ok,gain,zone:z,score:p.score,streak:p.streak}; });
  $$('#host-alts .alt').forEach(el=>{ const L=el.dataset.alt;
    el.classList.toggle('correct',L===q.correct); el.classList.toggle('dim',L!==q.correct); });
  const ex=$('#host-explanation'); ex.textContent='💡 '+q.explanation; ex.hidden=false;
  const timerEl=$('#host-timer');
  timerEl.classList.remove('urgent','waiting'); timerEl.textContent='';
  const anyOk=Object.values(Host.results).some(r=>r.ok);
  if(anyOk) Sound.correct(); else Sound.wrong();
  Host.shake=Math.max(Host.shake,7);
  const manual=manualAdvanceOn(), last=Host.qIndex+1>=Host.project.questions.length;
  socket.emit('host:event',{type:'result',correct:q.correct,explanation:q.explanation,results:Host.results,manual});
  updateRanking(); updateHostMeta();
  const nextBtn=$('#host-next'); nextBtn.hidden=false;
  if(manual){
    /* Passar manualmente: resposta revelada e bonecos na arena, esperando o
       professor explicar. Sem prazo escondido: só avança no clique/tecla. */
    Host.resultEndsAt=0;
    nextBtn.textContent=last?'VER RESULTADO ▶':'PRÓXIMA PERGUNTA ▶';
    nextBtn.classList.add('gold','manual-waiting');
    timerEl.textContent='⏸ Aguardando o professor…';
    timerEl.classList.add('waiting');
  } else {
    clearManualWait();
    nextBtn.textContent=last?'Ver pódio 🏆':'Próxima ▶';
    Host.resultEndsAt=performance.now()+6500;
    timerEl.textContent='▶ Próxima em 7s…';
  }
  /* explicação + faixa de espera + botão de próxima mudam a altura
     disponível: refaz a conta para continuar cabendo tudo */
  fitHostQuestion();
}
/* ---------- TODOS OS HERÓIS: tela final com a turma inteira ----------
   O sentido do jogo é a turma inteira aparecer na tela principal e se
   sentir parte da batalha — ninguém some da foto final. Top 3 com medalha
   e boneco em destaque; TODOS os outros em cartões com o boneco deles
   (forma/cor/rosto/chapéu), nome, posição, pontos e um título positivo.
   Ninguém sai humilhado: quem não acertou nenhuma também ganha título. */
function heroTitles(list){
  /* Maior nº de acertos entre quem não é o campeão: "Mente afiada" vai
     para quem mais acertou sem levar o troféu (empate = todos ganham). */
  const maxAcertosForaDoCampeao=list.slice(1)
    .reduce((m,p)=>Math.max(m,p.acertos||0),0);
  return list.map((p,i)=>{
    if(i===0) return 'Campeão da turma 🏆';
    if(maxAcertosForaDoCampeao>0&&(p.acertos||0)===maxAcertosForaDoCampeao)
      return 'Mente afiada 🧠';
    if((p.maiorSequencia||0)>=3) return 'Sequência de fogo 🔥';
    if((p.acertos||0)>0) return 'Herói da turma ⭐';
    return 'Não desistiu 💪';
  });
}
/* Ranking que vai para os celulares (fim da partida e reconexão no pódio):
   posição e título junto, para o celular mostrar o título do herói. */
function podiumRanking(list){
  const titles=heroTitles(list);
  return list.map((p,i)=>({id:p.id,name:p.name,score:p.score,
    position:i+1,title:titles[i],
    acertos:p.acertos||0,maiorSequencia:p.maiorSequencia||0}));
}
/* Boneco do herói em canvas próprio, desenhado com o mesmo drawAvatar da
   arena (forma/cor/rosto/chapéu exatamente os dele). Se o rosto/chapéu
   ainda estiver carregando, repinta quando a imagem chegar. */
function heroAvatarCanvas(avatar){
  const s=200, cv=document.createElement('canvas');
  cv.className='hero-avatar';
  cv.width=Math.round(s*1.24); cv.height=Math.round(s*1.8);
  cv.setAttribute('aria-hidden','true');
  const paint=()=>{ const ctx=cv.getContext('2d');
    ctx.clearRect(0,0,cv.width,cv.height);
    drawAvatar(ctx,cv.width/2,s*1.25,s,avatar,0,0); };
  paint();
  const faceSrc=avatar&&(avatar.faceSrc||FACE_SRC[avatar.face]||
    FACE_SRC[avatarEquivalentId(avatar.face,FACE_SRC)]||FACE_SRC[defaultFaceId()]);
  const hatSrc=avatar&&avatar.hat&&avatar.hat!=='nenhum'
    ?(avatar.hatSrc||HAT_SRC[avatar.hat]||HAT_SRC[avatarEquivalentId(avatar.hat,HAT_SRC)]):null;
  [faceSrc,hatSrc].forEach(src=>{ const img=src&&loadImg(src);
    if(img&&!img.complete) img.addEventListener('load',paint,{once:true}); });
  return cv;
}
function heroCard(p,i,title,medal){
  const card=document.createElement('div');
  card.className='hero-card'+(medal?' hero-top place-'+(i+1):'');
  card.dataset.playerId=p.id;
  const pos=document.createElement('span'); pos.className='hero-pos';
  pos.textContent=medal?medal+' '+(i+1)+'º':(i+1)+'º';
  const name=document.createElement('span');
  /* Nome/título compridos encolhem um pouco em vez de cortar: na tela
     final ninguém aparece com o nome pela metade. */
  name.className='hero-name'+(String(p.name).length>12?' name-xlong'
    :String(p.name).length>9?' name-long':'');
  name.textContent=p.name; name.title=p.name;
  const ttl=document.createElement('span');
  ttl.className='hero-title'+(title.length>16?' title-long':'');
  ttl.textContent=title;
  const meta=document.createElement('span'); meta.className='hero-meta';
  meta.textContent=p.score+' pts';
  const text=document.createElement('span'); text.className='hero-text';
  text.append(name,ttl,meta);
  card.append(pos,heroAvatarCanvas(p.avatar),text);
  return card;
}
function renderPodium(list){
  const podium=$('#podium'), top=$('#podium-top'), grid=$('#podium-list');
  const titles=heroTitles(list), medals=['🥇','🥈','🥉'];
  /* Densidade pela turma: quanto mais heróis, menor o cartão/boneco/fonte,
     para caber TODO MUNDO de uma vez, sem rolar, até 40 jogadores. */
  const n=list.length;
  const density=n<=3?'xl':n<=8?'lg':n<=16?'md':n<=28?'sm':'xs';
  podium.className='density-'+density+(n<=3?' no-rest':'');
  /* Top 3 em ordem de pódio (2º, 1º, 3º), campeão no meio e maior. */
  top.innerHTML='';
  [1,0,2].filter(i=>i<n).forEach(i=>
    top.appendChild(heroCard(list[i],i,titles[i],medals[i])));
  const rest=list.slice(3);
  const cols=rest.length<=10?Math.max(1,Math.ceil(rest.length/2))
    :Math.min(8,Math.ceil(Math.sqrt(rest.length*1.55)));
  const rows=Math.max(1,Math.ceil(rest.length/Math.max(1,cols)));
  grid.style.setProperty('--cols',cols);
  grid.style.setProperty('--rows',rows);
  grid.innerHTML='';
  if(!n){ const empty=document.createElement('div');
    empty.className='hero-empty'; empty.textContent='Sem heróis.';
    grid.appendChild(empty); }
  rest.forEach((p,k)=>grid.appendChild(heroCard(p,k+3,titles[k+3],null)));
}
function finishMatch(){
  hideCountdown();
  Host.phase='podio';
  const list=[...Host.players.values()].sort((a,b)=>b.score-a.score);
  renderPodium(list);
  $('#podium').hidden=false; clearManualWait(); $('#host-next').hidden=true; $('#host-start').hidden=false;
  setHostQuestion('FIM DA BATALHA!','Todos os heróis na tela!',null); $('#host-timer').textContent='';
  Sound.fanfare();
  for(let i=0;i<5;i++) setTimeout(()=>burst(120+Math.random()*480,120+Math.random()*300,['#ffcc00','#ff0000','#0d00ff','#00ff0d','#ae00ff'][i],46,7),i*260);
  socket.emit('host:event',{type:'podium',ranking:podiumRanking(list)});
  updateRanking(); updateHostMeta();
}
/* power-ups */
const POWER_TYPES=[['turbo','⚡','#ffcc00'],['ima','🧲','#ff4d73'],['explosao','💥','#ffa64d'],['giro','🌀','#00f0ff']];
function spawnPowerup(){ if(!Host.opts.powerups&&Host.mode!=='chaos') return;
  const [type]=POWER_TYPES[Math.floor(Math.random()*POWER_TYPES.length)];
  Host.powerups.push({id:Math.random().toString(36).slice(2,7),type,x:90+Math.random()*(ARENA-180),y:90+Math.random()*(ARENA-180),t:0}); }
function applyPowerup(p,pu){
  Sound.power(); burst(pu.x,pu.y,'#ffffff',30,6);
  if(pu.type==='turbo'){ p.fx.turbo=5; toast(`⚡ ${p.name} pegou TURBO!`); }
  else if(pu.type==='ima'){ p.fx.ima=6; toast(`🧲 ${p.name} pegou ÍMÃ — puxa os rivais!`); }
  else if(pu.type==='giro'){ p.fx.giro=4; toast(`🌀 ${p.name} está GIRANDO — empurrão dobrado!`); }
  else if(pu.type==='explosao'){ Sound.boom(); Host.shake=Math.max(Host.shake,16);
    Host.players.forEach(o=>{ if(o===p) return; const dx=o.x-p.x,dy=o.y-p.y,d=Math.hypot(dx,dy)||1;
      if(d<260){ const f=(1-d/260)*900; o.vx+=dx/d*f; o.vy+=dy/d*f; o.squash=.4; } });
    burst(p.x,p.y,'#ffa64d',60,9); toast(`💥 ${p.name} explodiu a arena!`); }
  socket.emit('host:to',{id:p.id,evt:{type:'powerup',id:p.id,kind:pu.type}});
}
function burst(x,y,color,n=20,speed=4){
  const cap=Host.quality===2?650:Host.quality===1?380:180;
  n=Math.round(n*(Host.quality===2?1:Host.quality===1?.65:.4));
  for(let i=0;i<n;i++){ const a=Math.random()*Math.PI*2,s=(.3+Math.random())*speed*60;
    Host.particles.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s-40,life:.7+Math.random()*.6,t:0,color,size:3+Math.random()*6}); }
  if(Host.particles.length>cap) Host.particles.splice(0,Host.particles.length-cap); }

const arenaCv=$('#arena'), arenaCtx=arenaCv.getContext('2d');
const hostTimerEl=$('#host-timer'), hostScreenEl=$('#scr-host');
function startHostLoop(){
  cancelAnimationFrame(Host.raf); clearInterval(Host.hiddenIv);
  Host.lastT=performance.now(); Host.acc=0; Host.alpha=1;
  // Aba oculta: timers são estrangulados; compensa pelo tempo real decorrido
  // (com teto) para a pergunta não expirar com os heróis congelados.
  let hiddenLast=performance.now();
  Host.hiddenIv=setInterval(()=>{ if(role!=='host'||!document.hidden){ hiddenLast=performance.now(); return; }
    const now=performance.now();
    let steps=Math.min(90,Math.round((now-hiddenLast)/1000*60)); hiddenLast=now;
    while(steps-->0) stepHost(1/60);
    Host.alpha=1; sendSnap();
  },500);
  const loop=(t)=>{
    if(role!=='host') return;
    Host.raf=requestAnimationFrame(loop);
    const frameMs=t-Host.lastT; Host.lastT=t;
    if(document.hidden) return;
    // Qualidade adaptativa: TV fraca perde sombra/partícula antes de perder fps.
    Host.frameEma=Host.frameEma*.92+Math.min(frameMs,100)*.08;
    if(Host.frameEma>24&&Host.quality>0){ Host.quality--; Host.frameEma=16; }
    else if(Host.frameEma<12.5&&Host.quality<2&&Host.players.size<=20){ Host.quality++; Host.frameEma=16; }
    // Passo fixo 60 Hz + interpolação: mesma velocidade a 30/60/120 Hz,
    // sem túnel no dash e sem câmera lenta em hitch.
    Host.acc+=Math.min(frameMs/1000,.12);
    let steps=0;
    while(Host.acc>=1/60&&steps<5){ stepHost(1/60); Host.acc-=1/60; steps++; }
    if(steps===5) Host.acc=0; // descarta excedente em vez de espiralar
    Host.alpha=clamp(Host.acc*60,0,1);
    drawArena(t);
    Host.snapAcc+=frameMs/1000;
    const interval=Host.phase==='pergunta'?(Host.players.size>24?1/8:1/10):1/3;
    if(Host.snapAcc>=interval){ Host.snapAcc%=interval; sendSnap(); }
  };
  Host.raf=requestAnimationFrame(loop);
}
function sendSnap(){
  // Celular só precisa de fase/tempo e do próprio placar/cooldown:
  // nada de posições de todos nem power-ups ocupando a rede.
  const remain=Host.phase==='pergunta'?Math.max(0,(Host.endsAt-performance.now())/1000):0;
  socket.emit('host:snap',{ ph:Host.phase, tm:Math.round(remain*10)/10, mw:hostWaitingManual()?1:0,
    p:Host.playerList.map(p=>[p.id,p.score,p.streak,p.dashCd>0?1:0]) });
}
function stepHost(dt){
  if(hostScreenEl.dataset.phase!==Host.phase) hostScreenEl.dataset.phase=Host.phase;
  const now=performance.now();
  if(Host.phase==='contagem'){
    const left=Host.countEndsAt-now, shown=Math.ceil(left/850);
    if(left<=0){ showCountdown('VAI!',650); Sound.count(true); beginQuestion(); }
    else if(shown!==Host.countShown&&shown>=1&&shown<=3){
      Host.countShown=shown; showCountdown(String(shown)); Sound.count(false);
    }
  } else if(countdownHideAt&&now>=countdownHideAt){
    hideCountdown(); // prazo do VAI! vencido (cobre aba oculta/timer estrangulado)
  }
  if(Host.phase==='resultado'&&!manualAdvanceOn()&&Host.resultEndsAt){
    const left=Math.ceil((Host.resultEndsAt-now)/1000);
    const label=left>0?'▶ Próxima em '+left+'s…':'';
    if(label!==Host.lastTimerText){ Host.lastTimerText=label; hostTimerEl.textContent=label; }
    if(now>=Host.resultEndsAt){ Host.resultEndsAt=0; nextQuestion(); }
  }
  if(Host.phase==='pergunta'){
    const remain=(Host.endsAt-now)/1000;
    const label=Math.ceil(Math.max(0,remain))+'s';
    if(label!==Host.lastTimerText){ Host.lastTimerText=label; hostTimerEl.textContent=label; }
    hostTimerEl.classList.toggle('urgent',remain<=5);
    if(remain<=0) endQuestion();
    else {
      if(Host.mode==='chaos'){ Host.chaosAcc+=dt;
        if(Host.chaosAcc>4&&remain>3){ Host.chaosAcc=0;
          Host.zoneOrder=Host.zoneOrder.slice(1).concat(Host.zoneOrder[0]);
          toast('🌀 MODO CAOS: as bandeiras giraram!'); Sound.power(); Host.shake=Math.max(Host.shake,6);
          socket.emit('host:event',{type:'chaos',zoneOrder:Host.zoneOrder.join('')}); } }
      Host.powerAcc-=dt;
      if(Host.powerAcc<=0){ Host.powerAcc=Host.mode==='chaos'?4:7; if(Host.powerups.length<3) spawnPowerup(); }
    }
  }
  const players=Host.playerList;
  // Ocupação das zonas uma vez por passo (desenho usa pronta).
  Host.zoneActive={A:false,B:false,C:false,D:false};
  for(const p of players){
    p.px=p.x; p.py=p.y;
    p.dashCd=Math.max(0,p.dashCd-dt); p.dashT=Math.max(0,p.dashT-dt); p.spawnT+=dt;
    for(const k in p.fx) p.fx[k]=Math.max(0,p.fx[k]-dt);
    // Input velho não manda mais: celular travado/aba oculta para o herói.
    const stale=now-p.lastInputAt>650;
    const tx=stale?0:p.ix, ty=stale?0:p.iy;
    // Suaviza jitter de rede sem perder resposta (constante ~55 ms).
    const blend=1-Math.exp(-dt*18);
    p.sx+=(tx-p.sx)*blend; p.sy+=(ty-p.sy)*blend;
    const turbo=p.fx.turbo>0?1.55:1;
    const accel=2600*turbo, maxV=(p.dashT>0?1050:430)*turbo;
    p.vx+=p.sx*accel*dt; p.vy+=p.sy*accel*dt;
    const friction=p.dashT>0?.25:2.6; // deslize "no gelo"
    const damp=Math.max(0,1-friction*dt);
    p.vx*=damp; p.vy*=damp;
    const sp2=p.vx*p.vx+p.vy*p.vy;
    if(sp2>maxV*maxV){ const sp=Math.sqrt(sp2); p.vx*=maxV/sp; p.vy*=maxV/sp; }
    if(p.fx.ima>0) for(const o of players){ if(o===p) continue;
      const dx=p.x-o.x,dy=p.y-o.y,d2=dx*dx+dy*dy;
      if(d2<90000&&d2>PLAYER_HITBOX_RADIUS*PLAYER_HITBOX_RADIUS*4){
        const d=Math.sqrt(d2); o.vx+=dx/d*520*dt; o.vy+=dy/d*520*dt; } }
    p.x+=p.vx*dt; p.y+=p.vy*dt;
    wallBounce(p);
    p.squash*=Math.pow(.0015,dt); if(Math.abs(p.squash)<.01)p.squash=0;
    if(p.dashT>0||p.streak>=3){
      if(!p.trail.length||now-(p.trailAt||0)>=33){
        p.trailAt=now; p.trail.push({x:p.x,y:p.y,t:0,fire:p.streak>=3});
        if(p.trail.length>14)p.trail.shift();
      }
    }
    for(let i=p.trail.length-1;i>=0;i--){ p.trail[i].t+=dt; if(p.trail[i].t>=.4)p.trail.splice(i,1); }
    const sp=Math.sqrt(sp2);
    if(sp>240&&Host.quality>0&&Math.random()<dt*12)
      Host.particles.push({x:p.x,y:p.y+R*.8,vx:-p.vx*.12,vy:-30,life:.5,t:0,color:'#ffffff88',size:5});
    const z=zoneAt(p.x,p.y); if(z) Host.zoneActive[z]=true;
  }
  if(Host.opts.collisions){
    const min=PLAYER_HITBOX_RADIUS*2, min2=min*min;
    for(let i=0;i<players.length;i++) for(let j=i+1;j<players.length;j++){
      const a=players[i],b=players[j];
      let dx=b.x-a.x,dy=b.y-a.y; const d2=dx*dx+dy*dy;
      if(d2>0&&d2<min2){
        const d=Math.sqrt(d2); dx/=d; dy/=d; const push=(min-d)/2;
        a.x-=dx*push; a.y-=dy*push; b.x+=dx*push; b.y+=dy*push;
        const rel=(b.vx-a.vx)*dx+(b.vy-a.vy)*dy;
        if(rel<0){ const imp=-rel*(a.fx.giro>0||b.fx.giro>0?1.5:.92);
          a.vx-=dx*imp/2; a.vy-=dy*imp/2; b.vx+=dx*imp/2; b.vy+=dy*imp/2;
          if(Math.abs(rel)>300){ Sound.bump(1); Host.shake=Math.max(Host.shake,6);
            burst((a.x+b.x)/2,(a.y+b.y)/2,'#ffffff',16,4); a.squash=.3; b.squash=.3; } }
        wallClamp(a); wallClamp(b);
      }
    }
  }
  for(let i=Host.powerups.length-1;i>=0;i--){
    const pu=Host.powerups[i]; pu.t+=dt;
    for(const p of players){
      const dx=p.x-pu.x,dy=p.y-pu.y,rr=PLAYER_RADIUS+22;
      if(dx*dx+dy*dy<rr*rr){ applyPowerup(p,pu); Host.powerups.splice(i,1); break; }
    }
  }
  const drag=Math.pow(.3,dt); // arrasto das partículas independente de fps
  for(let i=Host.particles.length-1;i>=0;i--){
    const pt=Host.particles[i];
    pt.t+=dt; pt.x+=pt.vx*dt; pt.y+=pt.vy*dt; pt.vy+=420*dt; pt.vx*=drag;
    if(pt.t>=pt.life) Host.particles.splice(i,1);
  }
  Host.shake*=Math.pow(.001,dt); if(Host.shake<.2)Host.shake=0;
}
function wallClamp(p){
  p.x=clamp(p.x,WALL_RADIUS,ARENA-WALL_RADIUS);
  p.y=clamp(p.y,WALL_RADIUS,ARENA-WALL_RADIUS);
}
function wallBounce(p){
  if(p.x<WALL_RADIUS){ p.x=WALL_RADIUS; if(p.vx<0){ if(Math.abs(p.vx)>260){Sound.bump(.7);Host.shake=Math.max(Host.shake,4);burst(p.x,p.y,COLORS[p.avatar.color],10,3);} p.vx=-p.vx*1.12; p.squash=.32; } }
  if(p.x>ARENA-WALL_RADIUS){ p.x=ARENA-WALL_RADIUS; if(p.vx>0){ if(p.vx>260){Sound.bump(.7);Host.shake=Math.max(Host.shake,4);burst(p.x,p.y,COLORS[p.avatar.color],10,3);} p.vx=-p.vx*1.12; p.squash=.32; } }
  if(p.y<WALL_RADIUS){ p.y=WALL_RADIUS; if(p.vy<0){ if(Math.abs(p.vy)>260){Sound.bump(.7);Host.shake=Math.max(Host.shake,4);burst(p.x,p.y,COLORS[p.avatar.color],10,3);} p.vy=-p.vy*1.12; p.squash=.32; } }
  if(p.y>ARENA-WALL_RADIUS){ p.y=ARENA-WALL_RADIUS; if(p.vy>0){ if(p.vy>260){Sound.bump(.7);Host.shake=Math.max(Host.shake,4);burst(p.x,p.y,COLORS[p.avatar.color],10,3);} p.vy=-p.vy*1.12; p.squash=.32; } }
}
/* Fundo+zones em camada pronta: redesenha só quando cena/ordem/ocupação muda. */
function arenaBackground(){
  const scene=Host.sceneImg;
  const sceneReady=scene&&scene.complete&&scene.naturalWidth;
  const activeKey=Host.phase==='espera'?'espera':
    Host.zoneOrder.join('')+['A','B','C','D'].map(L=>Host.zoneActive[L]?'1':'0').join('');
  const key=(sceneReady?scene.src:'carregando')+'|'+activeKey+'|'+Host.quality;
  if(Host.bgCache&&Host.bgKey===key) return Host.bgCache;
  const cv=Host.bgCache||document.createElement('canvas');
  cv.width=cv.height=ARENA;
  const ctx=cv.getContext('2d');
  if(sceneReady){ ctx.drawImage(scene,0,0,ARENA,ARENA);
    ctx.fillStyle='#010c2022'; ctx.fillRect(0,0,ARENA,ARENA); }
  else { const g=ctx.createLinearGradient(0,0,0,ARENA); g.addColorStop(0,'#33b527'); g.addColorStop(1,'#228e18');
    ctx.fillStyle=g; ctx.fillRect(0,0,ARENA,ARENA);
    ctx.fillStyle='#ffffff10'; const cell=ARENA/8;
    for(let i=0;i<8;i++)for(let j=0;j<8;j++) if((i+j)%2===0) ctx.fillRect(i*cell,j*cell,cell,cell); }
  if(Host.phase==='espera'){
    ctx.fillStyle='rgba(0,0,0,0.18)'; ctx.fillRect(80,80,560,560);
    ctx.strokeStyle='#ffcc00'; ctx.lineWidth=5; ctx.strokeRect(80,80,560,560);
    ctx.fillStyle='#fff'; ctx.font='18px monospace'; ctx.textAlign='center';
    ctx.fillText('SALA DE ESPERA',ARENA/2,45);
  } else {
    const pos=['A','B','C','D'];
    Host.zoneOrder.forEach((L,i)=>{ const z=ZONES[pos[i]],zc=ZONES[L];
      const active=!!Host.zoneActive[L];
      const grow=active?30:0, x=z.x-grow/2, y=z.y-grow/2, w=z.width+grow, h=z.height+grow;
      ctx.fillStyle='rgba(0,0,0,0.32)'; ctx.fillRect(x,y,w,h);
      ctx.strokeStyle=zc.color; ctx.lineWidth=active?10:7;
      if(Host.quality===2){ ctx.shadowColor=zc.color; ctx.shadowBlur=active?18:8; }
      ctx.strokeRect(x,y,w,h); ctx.shadowBlur=0;
      ctx.fillStyle='#3b2413'; ctx.fillRect(z.x+26,z.y+18,8,100);
      ctx.fillStyle=zc.color; ctx.fillRect(z.x+34,z.y+20,54,48);
      ctx.beginPath(); ctx.moveTo(z.x+34,z.y+68); ctx.lineTo(z.x+61,z.y+88); ctx.lineTo(z.x+88,z.y+68); ctx.fill();
      ctx.font='36px monospace'; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillStyle='#000'; ctx.fillText(L,z.x+61,z.y+48); ctx.textBaseline='alphabetic';
    });
  }
  Host.bgCache=cv; Host.bgKey=key;
  return cv;
}
const POWER_META=Object.fromEntries(POWER_TYPES.map(t=>[t[0],t]));
function drawArena(now){
  const ctx=arenaCtx, alpha=Host.alpha;
  ctx.save(); ctx.clearRect(0,0,ARENA,ARENA);
  if(Host.shake) ctx.translate((Math.random()-.5)*Host.shake*2,(Math.random()-.5)*Host.shake*2);
  ctx.drawImage(arenaBackground(),0,0);
  for(const pu of Host.powerups){ const meta=POWER_META[pu.type];
    const bob=Math.sin(now/260+pu.x)*7;
    ctx.save(); ctx.translate(pu.x,pu.y+bob);
    if(Host.quality===2){ ctx.shadowColor=meta[2]; ctx.shadowBlur=26; }
    ctx.fillStyle='#080c24ee'; ctx.fillRect(-27,-27,54,54);
    ctx.strokeStyle=meta[2]; ctx.lineWidth=4; ctx.strokeRect(-27,-27,54,54); ctx.shadowBlur=0;
    ctx.font='30px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText(meta[1],0,2);
    ctx.restore(); }
  for(const p of Host.playerList) for(const tr of p.trail){
    ctx.globalAlpha=.4*(1-tr.t/.4); ctx.fillStyle=tr.fire?'#ffa64d':COLORS[p.avatar.color];
    const ts=R*1.5*(1-tr.t); ctx.fillRect(tr.x-ts/2,tr.y-ts/2,ts,ts); }
  ctx.globalAlpha=1;
  Host.drawList.sort((a,b)=>a.y-b.y);
  const bodyH=Host.phase==='espera'?BODY_LOBBY:BODY_GAME;
  for(const p of Host.drawList){
    const rx=p.px+(p.x-p.px)*alpha, ry=p.py+(p.y-p.py)*alpha;
    ctx.fillStyle='#00000055'; ctx.beginPath(); ctx.ellipse(rx,ry+R*.92,R*.95,R*.34,0,0,7); ctx.fill();
    const sp=Math.hypot(p.vx,p.vy), ang=sp>30?clamp(p.vx/2600,-.3,.3):0;
    // Fase constante por herói: balanço suave, sem jitter da posição.
    const bob=sp>40?Math.abs(Math.sin(now/90+p.phase))*-4:Math.sin(now/420+p.phase)*2;
    const spawn=p.spawnT<.45?1+Math.sin(p.spawnT/.45*Math.PI)*.5:1;
    if(p.streak>=3){ ctx.save();
      if(Host.quality===2){ ctx.shadowColor='#ffa64d'; ctx.shadowBlur=34; }
      ctx.fillStyle='#ffa64d33'; ctx.beginPath(); ctx.arc(rx,ry+bob,R*1.45,0,7); ctx.fill(); ctx.restore(); }
    drawAvatarFast(ctx,rx,ry+bob,bodyH*spawn,p.avatar,
      p.squash+clamp(sp/5200,0,.16),ang+(p.fx.giro>0?now/90:0));
    ctx.font='24px VT323, monospace'; ctx.textAlign='center';
    const label=(p.streak>=3?'🔥':'')+p.name;
    ctx.fillStyle='#000'; ctx.fillText(label,rx+1,ry-bodyH/2-12+bob+1);
    ctx.fillStyle='#fff'; ctx.fillText(label,rx,ry-bodyH/2-12+bob);
    if(Host.phase==='resultado'&&Host.results&&Host.results[p.id]){
      const r=Host.results[p.id];
      ctx.font='900 30px "Arial Black",sans-serif';
      ctx.fillStyle=r.ok?'#00ff0d':'#ff0000'; ctx.strokeStyle='#000c'; ctx.lineWidth=5;
      const txt=r.ok?'+'+r.gain:'✖';
      ctx.strokeText(txt,rx,ry-bodyH/2-40); ctx.fillText(txt,rx,ry-bodyH/2-40); }
  }
  for(const pt of Host.particles){ ctx.globalAlpha=1-pt.t/pt.life; ctx.fillStyle=pt.color;
    const ps=Math.max(2,pt.size*(1-pt.t/pt.life*.6)*1.6); ctx.fillRect(pt.x-ps/2,pt.y-ps/2,ps,ps); }
  ctx.globalAlpha=1; ctx.restore();
}

/* ================= JOGADOR ================= */
const Player={ id:'', code:'', name:'', score:0 };
$('#join-btn').onclick=()=>{
  const btn=$('#join-btn'); if(btn.disabled) return;
  const code=$('#join-code').value.trim().toUpperCase();
  const name=($('#join-name').value.trim()||'Herói').slice(0,12);
  if(!code) return $('#join-error').textContent='Digite o código da sala (ex.: ADCE-123456).';
  Sound.ensure(); randomizeAvatar();
  btn.disabled=true; btn.textContent='CONECTANDO…'; $('#join-error').textContent='Conectando…';
  socket.emit('player:join',{code,name,avatar:avatarPayload()},(res)=>{
    btn.disabled=false; btn.textContent='ENTRAR';
    if(!res||!res.ok){ $('#join-error').textContent=(res&&res.error)||'Não consegui entrar. Toque em ENTRAR para tentar de novo.'; Sound.wrong(); return; }
    role='player'; Player.id=res.id; Player.code=res.code; Player.name=name; Player.score=0;
    $('#ctrl-name').textContent=name; $('#ctrl-score').textContent='0 pts';
    setCtrlStatus('Na sala de espera — ande pela arena!'); $('#join-error').textContent='';
    buildAvatarEditor($('#avatar-editor-2'),()=>sendAvatar());
    setPlayerPhase('espera'); // botão de personalizar aparece no lobby
    show('scr-controller'); Sound.join(); vibrate(60);
    try{ screen.orientation&&screen.orientation.lock&&screen.orientation.lock('landscape').catch(()=>{}); }catch(e){}
  });
};
/* Fase do jogador: personalizar só na sala de espera; fora dela o botão some
   e o painel fecha. VAI! do celular tem prazo absoluto + timeout, igual ao host. */
function setPlayerPhase(ph){
  playerPhase=ph;
  const btn=$('#btn-skin'); if(btn) btn.hidden=ph!=='espera';
  if(ph!=='espera'){ const sp=$('#skin-panel'); if(sp) sp.hidden=true; }
}
function hideCtrlVai(){
  clearTimeout(ctrlVaiTimer); ctrlVaiTimer=0; ctrlVaiHideAt=0;
  const el=$('#ctrl-vai'); if(el) el.hidden=true;
}
function showCtrlVai(){
  const el=$('#ctrl-vai'); if(!el) return;
  clearTimeout(ctrlVaiTimer);
  el.hidden=false;
  el.style.animation='none'; void el.offsetWidth; el.style.animation='';
  ctrlVaiHideAt=performance.now()+650;
  ctrlVaiTimer=setTimeout(hideCtrlVai,650);
}
function setCtrlStatus(t,color){ const el=$('#ctrl-status'); el.textContent=t; el.style.color=color||''; }
function vibrate(ms){ try{ navigator.vibrate&&navigator.vibrate(ms); }catch(e){} }
function hideLeaveConfirm(){ const el=$('#leave-confirm'); if(el) el.hidden=true; }
$('#ctrl-leave').onclick=()=>{ Sound.click(); $('#leave-confirm').hidden=false; $('#leave-cancel').focus(); };
$('#leave-cancel').onclick=()=>{ hideLeaveConfirm(); Sound.click(); };
$('#leave-confirm').addEventListener('click',(e)=>{ if(e.target.id==='leave-confirm') hideLeaveConfirm(); });
$('#leave-yes').onclick=()=>{ hideLeaveConfirm(); hideCtrlVai(); socket.disconnect(); role=null; show('scr-menu'); };
$('#ctrl-reconnect').onclick=()=>{ Sound.click(); setCtrlStatus('Tentando reconectar…'); socket.emit('player:reconnect'); };
socket.on('net:lost',()=>{ if(role!=='player')return;
  setCtrlStatus('❌ Conexão perdida. Toque em RECONECTAR para voltar com o mesmo herói.','#ff4d73');
  $('#ctrl-reconnect').hidden=false; vibrate(200); });
socket.on('net:reconnected',(d)=>{ if(role!=='player')return; if(d&&d.id) Player.id=d.id;
  $('#ctrl-reconnect').hidden=true; setCtrlStatus('✅ Reconectado — mesmo herói, mesmos pontos!','#00ff0d');
  sendAvatar(true); });
/* Convergência: se alguma mensagem de avatar se perdeu no caminho, o host
   volta a ficar igual ao celular sozinho, sem o jogador trocar de novo. */
setInterval(()=>{ if(role==='player'&&playerPhase==='espera'&&!document.hidden) sendAvatar(true); },5000);
document.addEventListener('visibilitychange',()=>{ if(!document.hidden&&role==='player') sendAvatar(true); });
$('#btn-skin').onclick=()=>{ $('#skin-panel').hidden=false; sendAvatar(true); Sound.click(); };
$('#skin-close').onclick=()=>{ $('#skin-panel').hidden=true; sendAvatar(true); Sound.click(); };
socket.on('kicked',()=>{ if(role!=='player')return; hideCtrlVai(); role=null; toast('Você foi removido da sala.'); show('scr-menu'); });
socket.on('room:closed',()=>{ if(role!=='player')return; hideCtrlVai(); role=null; toast('A sala foi fechada pelo host.'); show('scr-menu'); });
let lastSnapUi='';
socket.on('snap',(snap)=>{ if(role!=='player')return;
  if(snap.ph&&snap.ph!==playerPhase) setPlayerPhase(snap.ph);
  if(ctrlVaiHideAt&&performance.now()>=ctrlVaiHideAt) hideCtrlVai();
  const me=snap.me||(snap.p&&snap.p.find(p=>p[0]===Player.id));
  const uiKey=[snap.ph,Math.ceil(snap.tm||0),me?me[1]:'',me?me[2]:'',me?me[3]:''].join('|');
  if(uiKey===lastSnapUi) return; lastSnapUi=uiKey;
  if(me){ Player.score=me[1]; $('#ctrl-score').textContent=me[1]+' pts'+(me[2]>=3?' 🔥':'');
    $('#btn-dash').classList.toggle('cooldown',!!me[3]); }
  if(snap.ph==='pergunta') setCtrlStatus(`⏱️ ${Math.ceil(snap.tm)}s — corra para a bandeira certa!`);
});
socket.on('evt',(evt)=>{ if(role!=='player'||!evt) return;
  if(evt.type==='theme'){ const i=THEMES.findIndex(t=>t[0]===evt.theme); if(i>=0) applyTheme(i,false); }
  else if(evt.type==='phase'&&evt.phase==='contagem'){ setPlayerPhase('contagem'); hideCtrlVai(); setCtrlStatus(`Pergunta ${evt.qnum}/${evt.total} chegando… prepare-se!`); }
  else if(evt.type==='question'){ setPlayerPhase('pergunta'); showCtrlVai(); setCtrlStatus('❓ '+evt.text); vibrate(40); }
  else if(evt.type==='chaos'){ setCtrlStatus('🌀 AS BANDEIRAS GIRARAM!'); vibrate([40,40,80]); }
  else if(evt.type==='powerup'&&evt.id===Player.id){ Sound.power(); vibrate(90); }
  else if(evt.type==='result'){ setPlayerPhase('resultado'); hideCtrlVai(); const r=evt.results&&evt.results[Player.id];
    const wait=evt.manual?' ⏳ Aguardando o professor…':'';
    if(r&&r.ok){ setCtrlStatus(`✅ ACERTOU! +${r.gain} pts${wait}`,'#00ff0d'); Sound.correct(); vibrate([60,40,120]); }
    else { setCtrlStatus(`❌ Era a bandeira ${evt.correct}. ${evt.explanation||''}${wait}`,'#ff4d73'); Sound.wrong(); vibrate(180); } }
  else if(evt.type==='podium'){ setPlayerPhase('podio'); hideCtrlVai();
    const ranking=Array.isArray(evt.ranking)?evt.ranking:[];
    const i=ranking.findIndex(p=>p.id===Player.id), me=i>=0?ranking[i]:null;
    const place=me&&me.position?me.position:i+1;
    /* Com título: "Fim! 7º lugar — Herói da turma ⭐". Host antigo sem
       título: mensagem de antes, sem quebrar. */
    setCtrlStatus(i===0?'🏆 VOCÊ VENCEU A BATALHA!'
      :me&&me.title?`Fim! ${place}º lugar — ${me.title}`
      :i>=0?`Fim! Você ficou em ${place}º lugar.`:'Fim da batalha! 🏆','#ffcc00');
    Sound.fanfare(); vibrate([100,60,100,60,220]); }
});
/* Joystick analógico latest-wins: relógio fixo, vetor final nunca se perde,
   heartbeat enquanto o dedo está ativo e zero ao esconder/bloquear a tela. */
(()=>{ const joy=$('#joystick'),stick=$('#stick');
  let active=null,rect=null,vec={x:0,y:0},sent={x:0,y:0},timer=0,lastDash=0;
  const sendNow=()=>{ sent={...vec}; if(role==='player') socket.emit('player:input',{x:vec.x,y:vec.y}); };
  const schedule=()=>{ if(timer) return;
    timer=setTimeout(()=>{ timer=0;
      if(vec.x!==sent.x||vec.y!==sent.y) sendNow();
      if(active!==null) schedule(); // heartbeat de 250 ms com o dedo ativo
    },active!==null&&vec.x===sent.x&&vec.y===sent.y?250:33); };
  const paint=()=>{ if(!rect) return;
    stick.style.transform=`translate3d(calc(-50% + ${vec.x*rect.width/2}px),calc(-50% + ${vec.y*rect.height/2}px),0)`; };
  const move=(e)=>{ if(!rect) rect=joy.getBoundingClientRect();
    let dx=(e.clientX-(rect.left+rect.width/2))/(rect.width/2);
    let dy=(e.clientY-(rect.top+rect.height/2))/(rect.height/2);
    const m=Math.hypot(dx,dy); if(m>1){dx/=m;dy/=m;}
    if(m<.06){dx=0;dy=0;}
    vec={x:Math.round(dx*100)/100,y:Math.round(dy*100)/100};
    paint(); schedule(); };
  joy.addEventListener('pointerdown',e=>{ active=e.pointerId; rect=joy.getBoundingClientRect();
    try{joy.setPointerCapture(active);}catch(err){} move(e); sendNow(); });
  joy.addEventListener('pointermove',e=>{ if(e.pointerId===active) move(e); });
  const end=e=>{ if(e&&e.pointerId!==active)return; active=null; vec={x:0,y:0};
    stick.style.transform='translate3d(-50%,-50%,0)'; sendNow(); };
  joy.addEventListener('pointerup',end); joy.addEventListener('pointercancel',end);
  addEventListener('resize',()=>{ rect=null; });
  document.addEventListener('visibilitychange',()=>{ if(document.hidden) end(null); });
  addEventListener('blur',()=>end(null));
  addEventListener('pagehide',()=>end(null));
  const dash=()=>{ if(role!=='player')return;
    const now=performance.now(); if(now-lastDash<750) return; lastDash=now;
    if(vec.x!==sent.x||vec.y!==sent.y) sendNow(); // direção fresca antes do dash
    socket.emit('player:dash'); Sound.dash(); vibrate(35); };
  $('#btn-dash').addEventListener('pointerdown',e=>{ e.preventDefault(); dash(); });
  const keys={};
  addEventListener('keydown',e=>{ if(role!=='player')return; keys[e.key.toLowerCase()]=true;
    if(e.key===' '){ e.preventDefault(); dash(); } keySend(); });
  addEventListener('keyup',e=>{ keys[e.key.toLowerCase()]=false; keySend(); });
  function keySend(){ const x=(keys['d']||keys['arrowright']?1:0)-(keys['a']||keys['arrowleft']?1:0);
    const y=(keys['s']||keys['arrowdown']?1:0)-(keys['w']||keys['arrowup']?1:0);
    const m=Math.hypot(x,y)||1; vec={x:x/m*(x||y?1:0),y:y/m*(x||y?1:0)}; sendNow(); }
})();

/* ================= PROJETOS / EDITOR ================= */
function renderProjects(){ const el=$('#projects-list');
  el.innerHTML=projects.map(p=>`<div class="project-card">
    <h3>${esc(p.name)}</h3><p class="muted">${esc(p.description||'')}</p>
    <p><strong>${p.questions.length}</strong> perguntas • ${esc(p.category)}${p.manualAdvance?' • ⏸ passar manualmente':''}</p>
    <button class="btn gold" data-edit="${esc(p.id)}">Editar</button>
    <button class="btn" data-dup="${esc(p.id)}">Duplicar projeto</button>
    <button class="btn" data-export="${esc(p.id)}">Exportar JSON</button>
    <button class="btn danger" data-del="${esc(p.id)}">Excluir</button></div>`).join('');
  el.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>openEditor(b.dataset.edit));
  el.querySelectorAll('[data-dup]').forEach(b=>b.onclick=()=>{ const p=projects.find(x=>x.id===b.dataset.dup);
    const copy=normalizeProject(JSON.parse(JSON.stringify(p))); copy.id='proj-'+Date.now().toString(36);
    copy.name=p.name+' (cópia)'; projects.push(copy); saveProjects(); renderProjects(); toast('Projeto duplicado!'); });
  el.querySelectorAll('[data-export]').forEach(b=>b.onclick=()=>exportProject(projects.find(x=>x.id===b.dataset.export)));
  el.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{ const p=projects.find(x=>x.id===b.dataset.del);
    if(confirm(`Excluir o projeto "${p.name}"?`)){ projects=projects.filter(x=>x.id!==p.id);
      if(!projects.length) projects=[demoProject()]; saveProjects(); renderProjects(); } });
}
function exportProject(p){ if(!p)return;
  const blob=new Blob([JSON.stringify(p,null,2)],{type:'application/json'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download=p.name.replace(/[^\wÀ-ÿ -]+/g,'').trim().replace(/\s+/g,'-').toLowerCase()+'.json';
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),2000); toast('JSON exportado — guarde como backup! 💾'); }
$('#proj-new').onclick=()=>{ const p=normalizeProject({name:'Novo projeto',category:'Geral',questions:[]});
  projects.push(p); saveProjects(); openEditor(p.id); };
$('#proj-import').onclick=()=>$('#proj-import-file').click();
$('#proj-import-file').onchange=(e)=>{ const f=e.target.files[0]; if(!f)return;
  f.text().then(txt=>{ try{ const data=JSON.parse(txt);
      const list=Array.isArray(data)?data:[data];
      list.forEach(p=>{ const np=normalizeProject(p); np.id='proj-'+Date.now().toString(36)+Math.random().toString(36).slice(2,5); projects.push(np); });
      saveProjects(); renderProjects(); toast(`✅ ${list.length} projeto(s) importado(s)!`);
    }catch(err){ toast('Arquivo JSON inválido.'); } });
  e.target.value=''; };

let editing=null, editingQ=-1;
function openEditor(id){ editing=projects.find(p=>p.id===id); if(!editing)return; editingQ=editing.questions.length?0:-1;
  $('#ed-name').value=editing.name; $('#ed-desc').value=editing.description;
  $('#ed-category').value=editing.category; $('#ed-manual').checked=!!editing.manualAdvance;
  rebuildSceneOptions(editing.backgroundScene);
  updateScenePreview(); renderQList(); renderQForm(); show('scr-editor'); }
function updateScenePreview(){ const src=sceneSrc($('#ed-scene').value);
  const img=$('#ed-scene-preview'); if(src){ img.src=src; img.hidden=false; } else img.hidden=true; }
function syncEditorMeta(){ if(!editing)return;
  editing.name=$('#ed-name').value||'Novo projeto'; editing.description=$('#ed-desc').value;
  editing.category=$('#ed-category').value||'Geral'; editing.backgroundScene=$('#ed-scene').value;
  editing.manualAdvance=$('#ed-manual').checked;
  saveProjects(); }
['ed-name','ed-desc','ed-category'].forEach(id=>$('#'+id).addEventListener('input',syncEditorMeta));
$('#ed-scene').addEventListener('change',()=>{ syncEditorMeta(); updateScenePreview(); });
$('#ed-manual').addEventListener('change',()=>{ syncEditorMeta(); flushProjects(); renderQList(); Sound.click();
  toast(editing.manualAdvance?'⏸ Passar manualmente LIGADO neste projeto':'▶ Passar manualmente desligado: avança sozinho'); });
$('#ed-back').onclick=()=>{ syncEditorMeta(); syncQForm(); renderProjects(); show('scr-projects'); };
$('#ed-export').onclick=()=>{ syncEditorMeta(); syncQForm(); exportProject(editing); };
function renderQList(){ const el=$('#ed-qlist');
  $('#ed-qtitle').textContent='Perguntas ('+editing.questions.length+')';
  el.innerHTML=editing.questions.map((q,i)=>`<button class="q-item ${i===editingQ?'sel':''}" data-q="${i}">
    <span>${i+1}. ${esc(q.text)}</span><small>${q.correct} • ${q.time}s</small></button>`).join('')
    ||'<p class="muted">Nenhuma pergunta ainda.</p>';
  el.querySelectorAll('[data-q]').forEach(b=>b.onclick=()=>{ syncQForm(); editingQ=+b.dataset.q; renderQList(); renderQForm(); });
  $('#ed-json').value=JSON.stringify(editing,null,2); }
function renderQForm(){ const q=editing.questions[editingQ];
  $('#ed-qempty').hidden=!!q; $('#ed-qfields').hidden=!q; if(!q)return;
  $('#q-text').value=q.text; $('#q-category').value=q.category;
  $('#q-a').value=q.a; $('#q-b').value=q.b; $('#q-c').value=q.c; $('#q-d').value=q.d;
  $('#q-correct').value=q.correct; $('#q-time').value=q.time; $('#q-explanation').value=q.explanation;
  const img=$('#q-image-preview'); if(q.image){ img.src=q.image; img.hidden=false; } else img.hidden=true; }
function syncQForm(){ const q=editing&&editing.questions[editingQ]; if(!q)return;
  q.text=$('#q-text').value||q.text; q.category=$('#q-category').value||'Geral';
  q.a=$('#q-a').value; q.b=$('#q-b').value; q.c=$('#q-c').value; q.d=$('#q-d').value;
  q.correct=$('#q-correct').value; q.time=clamp(parseInt($('#q-time').value)||30,5,300);
  q.explanation=$('#q-explanation').value; saveProjects(); }
let qListTimer=0;
['q-text','q-category','q-a','q-b','q-c','q-d','q-correct','q-time','q-explanation']
  .forEach(id=>$('#'+id).addEventListener('input',()=>{ syncQForm();
    clearTimeout(qListTimer); qListTimer=setTimeout(renderQList,300); }));
$('#ed-add-q').onclick=()=>{ syncQForm();
  editing.questions.push(normalizeQuestion({text:'Nova pergunta?',a:'Opção A',b:'Opção B',c:'Opção C',d:'Opção D',correct:'A',time:30,category:editing.category,explanation:''}));
  editingQ=editing.questions.length-1; saveProjects(); renderQList(); renderQForm(); Sound.click(); };
$('#q-dup').onclick=()=>{ syncQForm(); const q=editing.questions[editingQ]; if(!q)return;
  editing.questions.splice(editingQ+1,0,JSON.parse(JSON.stringify(q))); editingQ++; saveProjects(); renderQList(); renderQForm(); };
$('#q-del').onclick=()=>{ if(editingQ<0)return; editing.questions.splice(editingQ,1);
  editingQ=Math.min(editingQ,editing.questions.length-1); saveProjects(); renderQList(); renderQForm(); };
$('#q-up').onclick=()=>moveQ(-1); $('#q-down').onclick=()=>moveQ(1);
function moveQ(d){ syncQForm(); const i=editingQ,j=i+d;
  if(i<0||j<0||j>=editing.questions.length)return;
  [editing.questions[i],editing.questions[j]]=[editing.questions[j],editing.questions[i]];
  editingQ=j; saveProjects(); renderQList(); renderQForm(); }
/* Imagem da pergunta: arquivo, arrastar do Google e soltar, colar
   (Ctrl+V) ou colar o link — tudo cai no mesmo caminho. */
function setQImageFromImage(img,revoke){
  const q=editing&&editing.questions[editingQ]; if(!q)return;
  try{ const scale=Math.min(1,640/Math.max(img.width,img.height));
    const cv=document.createElement('canvas'); cv.width=Math.round(img.width*scale); cv.height=Math.round(img.height*scale);
    cv.getContext('2d').drawImage(img,0,0,cv.width,cv.height);
    q.image=cv.toDataURL('image/jpeg',.75);
  }catch(e){ q.image=img.src; } // imagem de outro site sem permissão de cópia: guarda o link
  saveProjects(); renderQForm(); toast('Imagem da pergunta adicionada! 🖼️');
  if(revoke)URL.revokeObjectURL(img.src);
}
function setQImageFromBlob(blob){
  if(!blob||!(editing&&editing.questions[editingQ]))return;
  const img=new Image();
  img.onload=()=>setQImageFromImage(img,true);
  img.onerror=()=>toast('Não consegui ler essa imagem 😕');
  img.src=URL.createObjectURL(blob);
}
async function setQImageFromUrl(url){
  url=String(url||'').trim(); if(!/^https?:\/\//i.test(url))return;
  toast('Pegando a imagem… 🖼️');
  try{ const r=await fetch(url); if(!r.ok)throw 0;
    const blob=await r.blob(); if(!blob.type.startsWith('image/'))throw 0;
    setQImageFromBlob(blob); return;
  }catch(e){}
  const img=new Image(); img.crossOrigin='anonymous';
  img.onload=()=>setQImageFromImage(img,false);
  img.onerror=()=>{ const q=editing&&editing.questions[editingQ];
    if(q){ q.image=url; saveProjects(); renderQForm(); toast('Imagem da pergunta adicionada! 🖼️'); } };
  img.src=url;
}
function imageUrlFromData(dt){
  const html=dt.getData('text/html')||'';
  const m=html.match(/<img[^>]+src=["']([^"']+)["']/i);
  if(m)return m[1].replace(/&amp;/g,'&');
  const uri=(dt.getData('text/uri-list')||'').split(/\r?\n/).find(l=>l&&!l.startsWith('#'));
  if(uri&&/^https?:\/\//i.test(uri))return uri.trim();
  const txt=(dt.getData('text/plain')||'').trim();
  if(/^https?:\/\/\S+$/i.test(txt))return txt;
  return '';
}
function handleImageData(dt){
  const f=[...(dt.files||[])].find(f=>f.type.startsWith('image/'));
  if(f){ setQImageFromBlob(f); return true; }
  const item=[...(dt.items||[])].find(i=>i.kind==='file'&&i.type.startsWith('image/'));
  if(item){ setQImageFromBlob(item.getAsFile()); return true; }
  const url=imageUrlFromData(dt);
  if(url){ setQImageFromUrl(url); return true; }
  return false;
}
$('#q-image-file').onchange=(e)=>{ setQImageFromBlob(e.target.files[0]); e.target.value=''; };
let qImageUrlTimer=0;
$('#q-image-url').addEventListener('input',e=>{ clearTimeout(qImageUrlTimer);
  const v=e.target.value.trim(); if(!/^https?:\/\/\S+$/i.test(v))return;
  qImageUrlTimer=setTimeout(()=>{ setQImageFromUrl(v); e.target.value=''; },350); });
const qImageDrop=$('#q-image-drop');
['dragenter','dragover'].forEach(ev=>qImageDrop.addEventListener(ev,e=>{
  e.preventDefault(); qImageDrop.classList.add('drag-over'); }));
['dragleave','drop'].forEach(ev=>qImageDrop.addEventListener(ev,e=>{
  e.preventDefault(); qImageDrop.classList.remove('drag-over'); }));
qImageDrop.addEventListener('drop',e=>{
  if(!handleImageData(e.dataTransfer))toast('Solte uma imagem aqui 🖼️'); });
/* Soltar fora da área não pode navegar para a imagem e perder o editor. */
document.addEventListener('dragover',e=>{ if(document.body.dataset.screen==='scr-editor')e.preventDefault(); });
document.addEventListener('drop',e=>{ if(document.body.dataset.screen==='scr-editor')e.preventDefault(); });
document.addEventListener('paste',e=>{
  if(document.body.dataset.screen!=='scr-editor'||$('#ed-qfields').hidden)return;
  const dt=e.clipboardData; if(!dt)return;
  const hasFile=[...(dt.items||[])].some(i=>i.kind==='file'&&i.type.startsWith('image/'));
  const inField=/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)&&document.activeElement.id!=='q-image-url';
  if(hasFile){ e.preventDefault(); handleImageData(dt); }
  else if(!inField&&handleImageData(dt))e.preventDefault();
});
$('#q-image-clear').onclick=()=>{ const q=editing.questions[editingQ]; if(q){ q.image=''; saveProjects(); renderQForm(); } };
$('#ed-json-apply').onclick=()=>{ try{ const data=JSON.parse($('#ed-json').value);
    const np=normalizeProject(data); np.id=editing.id;
    projects[projects.findIndex(p=>p.id===editing.id)]=np; editing=np;
    editingQ=editing.questions.length?0:-1; saveProjects(); openEditor(editing.id); toast('JSON aplicado! ✅');
  }catch(e){ toast('JSON inválido — confira as vírgulas e aspas.'); } };
document.addEventListener('click',e=>{ if(e.target.closest('.btn')) Sound.ensure(); });
/* Outra aba do jogo alterou os projetos (ex.: desativou "Passar
   manualmente" no editor com a sala aberta em outra aba): esta aba nao
   pode continuar com a copia velha em memoria nem sobrescreve-la ao
   salvar. Recarrega do armazenamento e, se for o host, aplica na hora —
   inclusive destravando uma espera manual ja em andamento. */
window.addEventListener('storage',e=>{
  if(e.key!==STORE_KEY||!e.newValue) return;
  let fresh; try{ fresh=JSON.parse(e.newValue); }catch(err){ return; }
  if(!Array.isArray(fresh)||!fresh.length) return;
  const hostId=Host.project&&Host.project.id;
  lastStoredProjects=e.newValue;
  projects=fresh.map(normalizeProject);
  if(editing){ const ed=projects.find(p=>p.id===editing.id);
    if(ed&&!$('#scr-editor').classList.contains('active')) editing=ed; }
  if($('#scr-projects').classList.contains('active')) renderProjects();
  if($('#scr-host-create').classList.contains('active')) refreshHostProjects();
  if(role==='host'&&hostId){
    const updated=projects.find(p=>p.id===hostId);
    if(updated&&updated.manualAdvance!==Host.project.manualAdvance){
      Host.project.manualAdvance=updated.manualAdvance;
      if(Host.phase==='resultado'){
        const last=Host.qIndex+1>=Host.project.questions.length;
        const nextBtn=$('#host-next');
        if(updated.manualAdvance){
          Host.resultEndsAt=0;
          nextBtn.textContent=last?'VER RESULTADO ▶':'PRÓXIMA PERGUNTA ▶';
          nextBtn.classList.add('gold','manual-waiting');
          $('#host-timer').textContent='⏸ Aguardando o professor…';
          $('#host-timer').classList.add('waiting');
        }else{
          clearManualWait();
          nextBtn.textContent=last?'Ver pódio 🏆':'Próxima ▶';
          $('#host-timer').classList.remove('waiting');
          Host.resultEndsAt=performance.now()+2500;
          Host.lastTimerText='';
        }
        fitHostQuestion();
        socket.emit('host:event',{type:'result',correct:Host.question.correct,
          explanation:Host.question.explanation,results:Host.results||{},manual:updated.manualAdvance});
      }
      toast(updated.manualAdvance?'⏸ Passar manualmente LIGADO':'▶ Passar manualmente desligado: avança sozinho');
    }
  }
});
