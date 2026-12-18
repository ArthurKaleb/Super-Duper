'use strict';
/* SUPER DUPER ONLINE — transporte WebRTC ponto a ponto (PeerJS).
   Substitui o servidor Socket.IO da versão local: a sinalização usa o
   broker público gratuito do PeerJS só para os aparelhos se encontrarem;
   depois disso, host (TV) e jogadores falam direto via DataChannel.
   O host continua sendo a autoridade da partida, como na versão local.
   Expõe um objeto com a mesma cara do `socket` que o app.js já usa:
   socket.on(evento, fn), socket.emit(evento, dados, ack), disconnect/connect. */
(function () {
  var PEER_PREFIX = 'super-duper-';
  var MAX_PLAYERS = 40;

  function sanitizeAvatar(a) {
    a = a && typeof a === 'object' ? a : {};
    var pick = function (v, list, def) { return list.indexOf(v) >= 0 ? v : def; };
    return {
      shape: pick(a.shape, ['square', 'circle', 'triangle', 'prism', 'capsule'], 'square'),
      color: pick(a.color, ['red', 'blue', 'yellow', 'green', 'purple', 'pink', 'cyan', 'orange'], 'red'),
      face: String(a.face || 'padrao').slice(0, 24),
      hat: String(a.hat || 'nenhum').slice(0, 24)
    };
  }
  function clampNum(n) { return Math.max(-1, Math.min(1, Number(n) || 0)); }
  function normalizeCode(raw) {
    var c = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (/^ADCE\d{6}$/.test(c)) return 'ADCE-' + c.slice(4);
    if (/^\d{6}$/.test(c)) return 'ADCE-' + c;
    return null;
  }
  function newCode() { return 'ADCE-' + String(Math.floor(100000 + Math.random() * 900000)); }
  function peerIdFor(code) { return PEER_PREFIX + code.toLowerCase(); }
  function buffered(conn) {
    try { return (conn.dataChannel && conn.dataChannel.bufferedAmount) || 0; } catch (e) { return 0; }
  }
  function safeSend(conn, msg) {
    if (!conn) return;
    try {
      if (conn.open) { conn.send(msg); return; }
      // Conexão ainda abrindo (ex.: join-ack logo após o 'join'): enfileira
      // em vez de descartar, e despeja quando o DataChannel abrir.
      if (!conn._sdQueue) {
        conn._sdQueue = [];
        conn.on('open', function () {
          var q = conn._sdQueue; conn._sdQueue = null;
          (q || []).forEach(function (m) { try { conn.send(m); } catch (e) {} });
        });
      }
      if (conn._sdQueue.length < 200) conn._sdQueue.push(msg);
    } catch (e) { /* conexão caiu */ }
  }

  function createSocket() {
    var handlers = {};
    var state = freshState();
    function freshState() {
      return { role: null, peer: null, code: null, conns: new Map(), // host: playerId -> conn
               conn: null, playerId: null, closed: false, joinAck: null, joinTimer: 0 };
    }
    function fire(evt, data) {
      (handlers[evt] || []).slice().forEach(function (fn) {
        try { fn(data); } catch (e) { console.error('[net]', evt, e); }
      });
    }
    function destroyPeer() {
      try { if (state.peer) state.peer.destroy(); } catch (e) {}
      var keep = state;
      state = freshState();
      return keep;
    }
    function watchBroker(peer) {
      peer.on('disconnected', function () {
        // Caiu do broker de sinalização: os DataChannels abertos continuam;
        // reconecta para novos jogadores conseguirem entrar.
        try { if (!peer.destroyed) peer.reconnect(); } catch (e) {}
      });
    }

    /* ---------------- HOST ---------------- */
    function hostCreate(ack, attempt) {
      attempt = attempt || 0;
      if (state.role) { ack && ack({ ok: false, error: 'já está numa sala' }); return; }
      var code = newCode();
      var peer = new Peer(peerIdFor(code), Object.assign({ debug: 0 }, window.SD_PEER_CONFIG || {}));
      var settled = false;
      peer.on('open', function () {
        if (settled) return; settled = true;
        state.role = 'host'; state.peer = peer; state.code = code; state.conns = new Map();
        watchBroker(peer);
        peer.on('connection', function (conn) { hostAccept(conn); });
        var base = location.href.split(/[?#]/)[0];
        ack && ack({ ok: true, code: code, urls: [base], online: true });
      });
      peer.on('error', function (err) {
        if (!settled && err && err.type === 'unavailable-id' && attempt < 10) {
          settled = true;
          try { peer.destroy(); } catch (e) {}
          hostCreate(ack, attempt + 1); // código sorteado já existe: sorteia outro
          return;
        }
        if (!settled) {
          settled = true;
          try { peer.destroy(); } catch (e) {}
          ack && ack({ ok: false, error: 'Não consegui conectar ao serviço de salas. Confira a internet e tente de novo.' });
        } else {
          console.warn('[net] host peer error', err && err.type);
        }
      });
    }
    function hostAccept(conn) {
      var playerId = null;
      conn.on('data', function (msg) {
        if (!msg || typeof msg !== 'object') return;
        if (msg.t === 'join') {
          if (playerId) return;
          if (state.conns.size >= MAX_PLAYERS) {
            safeSend(conn, { t: 'join-ack', ok: false, error: 'Sala cheia (40 heróis).' });
            setTimeout(function () { try { conn.close(); } catch (e) {} }, 300);
            return;
          }
          playerId = 'p' + Math.random().toString(16).slice(2, 10);
          var name = String(msg.name || 'Herói').trim().slice(0, 12) || 'Herói';
          state.conns.set(playerId, conn);
          safeSend(conn, { t: 'join-ack', ok: true, id: playerId, code: state.code });
          fire('player:joined', { id: playerId, name: name, avatar: sanitizeAvatar(msg.avatar) });
        } else if (!playerId) {
          return; // só aceita entrada de quem já entrou na sala
        } else if (msg.t === 'input') {
          fire('player:input', { id: playerId, x: clampNum(msg.x), y: clampNum(msg.y) });
        } else if (msg.t === 'dash') {
          fire('player:dash', { id: playerId });
        } else if (msg.t === 'avatar') {
          fire('player:avatar', { id: playerId, avatar: sanitizeAvatar(msg.avatar) });
        }
      });
      var gone = function () {
        if (playerId && state.conns.get(playerId) === conn) {
          state.conns.delete(playerId);
          fire('player:left', { id: playerId });
        }
        playerId = null;
      };
      conn.on('close', gone);
      conn.on('error', gone);
    }
    function hostBroadcast(msg, droppable) {
      state.conns.forEach(function (conn) {
        if (droppable && (!conn.open || buffered(conn) > 65536)) return; // snapshot atrasado: descarta
        safeSend(conn, msg);
      });
    }
    function hostClose() {
      if (state.role !== 'host') return;
      hostBroadcast({ t: 'room:closed' }, false);
      var conns = [...state.conns.values()];
      destroyPeer();
      setTimeout(function () { conns.forEach(function (c) { try { c.close(); } catch (e) {} }); }, 250);
    }

    /* ---------------- JOGADOR ---------------- */
    function playerJoin(data, ack) {
      var code = normalizeCode(data && data.code);
      if (!code) { ack && ack({ ok: false, error: 'Código inválido. Confira o código da sala (ex.: ADCE-123456).' }); return; }
      if (state.role) destroyPeer();
      var peer = new Peer(Object.assign({ debug: 0 }, window.SD_PEER_CONFIG || {}));
      state.role = 'player'; state.peer = peer; state.code = code; state.joinAck = ack;
      var settled = false;
      var fail = function (error) {
        if (settled) return; settled = true;
        clearTimeout(state.joinTimer);
        destroyPeer();
        ack && ack({ ok: false, error: error });
      };
      state.joinTimer = setTimeout(function () {
        fail('Não consegui alcançar a sala. Confira o código, se o host está com o jogo aberto e tente outra rede (algumas redes de empresa/escola bloqueiam a conexão direta).');
      }, 20000);
      peer.on('error', function (err) {
        if (err && err.type === 'peer-unavailable') {
          fail('Sala não encontrada. Confira o código e se o host já criou a sala e mantém o jogo aberto.');
        } else if (!settled && err && (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error')) {
          fail('Sem conexão com o serviço de salas. Confira sua internet e tente de novo.');
        } else {
          console.warn('[net] player peer error', err && err.type);
        }
      });
      peer.on('open', function () {
        var conn = peer.connect(peerIdFor(code), { reliable: true });
        state.conn = conn;
        conn.on('open', function () {
          safeSend(conn, { t: 'join', name: data.name, avatar: data.avatar });
        });
        conn.on('data', function (msg) {
          if (!msg || typeof msg !== 'object') return;
          if (msg.t === 'join-ack') {
            if (settled) return; settled = true;
            clearTimeout(state.joinTimer);
            if (!msg.ok) { var e = msg.error; destroyPeer(); ack && ack({ ok: false, error: e }); return; }
            state.playerId = msg.id;
            watchBroker(peer);
            ack && ack({ ok: true, id: msg.id, code: msg.code });
          } else if (msg.t === 'snap') fire('snap', msg.data);
          else if (msg.t === 'evt') fire('evt', msg.data);
          else if (msg.t === 'kicked') { state.closed = true; fire('kicked'); }
          else if (msg.t === 'room:closed') { state.closed = true; fire('room:closed'); }
        });
        var dropped = function () {
          if (!settled) { fail('A conexão com a sala caiu antes de entrar. Tente de novo.'); return; }
          if (!state.closed) { state.closed = true; fire('room:closed'); }
        };
        conn.on('close', dropped);
        conn.on('error', dropped);
      });
    }

    /* ---------------- API compatível com o socket.io ---------------- */
    return {
      on: function (evt, fn) { (handlers[evt] = handlers[evt] || []).push(fn); },
      emit: function (evt, data, ack) {
        switch (evt) {
          case 'host:create': hostCreate(ack); break;
          case 'host:meta': break; // sem lista pública de salas na versão online
          case 'host:snap': if (state.role === 'host') hostBroadcast({ t: 'snap', data: data }, true); break;
          case 'host:event': if (state.role === 'host') hostBroadcast({ t: 'evt', data: data }, false); break;
          case 'host:to': {
            if (state.role === 'host' && data) {
              var conn = state.conns.get(data.id);
              if (conn) safeSend(conn, { t: 'evt', data: data.evt });
            }
            break;
          }
          case 'host:kick': {
            if (state.role === 'host' && data) {
              var kconn = state.conns.get(data.id);
              if (kconn) {
                safeSend(kconn, { t: 'kicked' });
                state.conns.delete(data.id);
                setTimeout(function () { try { kconn.close(); } catch (e) {} }, 250);
              }
            }
            break;
          }
          case 'host:close': hostClose(); break;
          case 'player:join': playerJoin(data, ack); break;
          case 'player:input':
            if (state.role === 'player' && state.conn && buffered(state.conn) <= 65536)
              safeSend(state.conn, { t: 'input', x: data && data.x, y: data && data.y });
            break;
          case 'player:dash':
            if (state.role === 'player') safeSend(state.conn, { t: 'dash' });
            break;
          case 'player:avatar':
            if (state.role === 'player') safeSend(state.conn, { t: 'avatar', avatar: data });
            break;
          default: break;
        }
      },
      disconnect: function () {
        if (state.role === 'host') hostClose(); else destroyPeer();
      },
      connect: function () { /* transporte sob demanda: nada a fazer */ }
    };
  }

  window.io = function () { return createSocket(); };
  window.SDNet = { normalizeCode: normalizeCode };
})();
