'use strict';
/* SUPER DUPER ONLINE — transporte híbrido e robusto.
 *
 * O problema: com celular roteando internet / dados móveis, o NAT da rede
 * móvel costuma bloquear a conexão direta WebRTC entre aparelhos, e o
 * jogador não conseguia entrar na sala.
 *
 * A solução: duas rotas, com troca automática.
 *  1) Direta (WebRTC/PeerJS): a mais rápida, tentada primeiro.
 *  2) Relay (MQTT sobre WSS em brokers públicos gratuitos): o tráfego passa
 *     por um servidor público — funciona atrás de praticamente qualquer
 *     NAT, inclusive roteamento de celular. O host escuta nas duas rotas
 *     (e nos dois brokers) ao mesmo tempo; o jogador usa a que conectar.
 * Se a rota direta cair no meio do jogo, o jogador reconecta pelo relay
 * e volta para a mesma sala, com o mesmo herói e os mesmos pontos.
 *
 * O host continua sendo a autoridade da partida. O tópico MQTT da sala é
 * derivado de um hash do código (não é o código em texto puro).
 * Expõe um objeto com a mesma cara do `socket` que o app.js já usa:
 * socket.on(evento, fn), socket.emit(evento, dados, ack), disconnect/connect.
 * Também emite eventos de janela 'sd-net-status' para a interface mostrar
 * a rota usada e a qualidade da conexão. */
(function () {
  var PEER_PREFIX = 'super-duper-';
  var MAX_PLAYERS = 40;
  var BROKERS = (typeof window !== 'undefined' && window.SD_MQTT_BROKERS) || [
    { name: 'EMQX', url: 'wss://broker.emqx.io:8084/mqtt' },
    { name: 'HiveMQ', url: 'wss://broker.hivemq.com:8884/mqtt' }
  ];
  var PEER_JOIN_TIMEOUT = 6000;   // rota direta: desiste e cai para o relay
  var MQTT_JOIN_TIMEOUT = 9000;   // por broker
  var GRACE_MS = 20000;           // tempo para o herói reconectar sem sair da sala
  var CHUNK = 55000;              // pedaços p/ mensagens grandes no relay

  function rand(n) {
    var s = '';
    var bytes = new Uint8Array(n);
    (window.crypto || {}).getRandomValues ? window.crypto.getRandomValues(bytes)
      : bytes.forEach(function (_, i) { bytes[i] = Math.floor(Math.random() * 256); });
    bytes.forEach(function (b) { s += ('0' + b.toString(16)).slice(-2); });
    return s;
  }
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
  function status(detail) {
    try { window.dispatchEvent(new CustomEvent('sd-net-status', { detail: detail })); } catch (e) {}
  }
  /* Tópico da sala: hash do código, para não expor ADCE-###### no broker. */
  function topicBase(code) {
    var text = 'super-duper-online:' + code;
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
        var hex = '';
        new Uint8Array(buf).forEach(function (b) { hex += ('0' + b.toString(16)).slice(-2); });
        return 'sd2/' + hex.slice(0, 32);
      }).catch(function () { return topicBaseFallback(text); });
    }
    return Promise.resolve(topicBaseFallback(text));
  }
  function topicBaseFallback(text) {
    var h1 = 0x811c9dc5, h2 = 0x01000193;
    for (var i = 0; i < text.length; i++) {
      h1 = Math.imul(h1 ^ text.charCodeAt(i), 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (text.charCodeAt(i) + i), 0x85ebca6b) >>> 0;
    }
    return 'sd2/' + ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8) +
      ('00000000' + Math.imul(h1 ^ h2, 0xc2b2ae35).toString(16)).slice(-8);
  }

  /* ============ Cliente MQTT mínimo (3.1.1 sobre WebSocket) ============ */
  function MqttClient(broker, opts) {
    this.broker = broker; this.opts = opts || {};
    this.ws = null; this.connected = false; this.closed = false;
    this.buf = new Uint8Array(0); this.packetId = 1;
    this.subs = new Map();       // topic -> qos (para reassinar ao reconectar)
    this.pendingAck = new Map(); // packetId -> resolve
    this.handlers = {}; this.reconnectMs = 1000; this.lastSend = 0;
    this.clientId = 'sd' + rand(10);
  }
  MqttClient.prototype.on = function (evt, fn) { (this.handlers[evt] = this.handlers[evt] || []).push(fn); };
  MqttClient.prototype.fire = function (evt, a, b) {
    (this.handlers[evt] || []).slice().forEach(function (fn) { try { fn(a, b); } catch (e) {} });
  };
  function encStr(s) {
    var b = new TextEncoder().encode(s);
    var out = new Uint8Array(2 + b.length);
    out[0] = b.length >> 8; out[1] = b.length & 255; out.set(b, 2);
    return out;
  }
  function encPacket(type, body) {
    var len = body.length, head = [type];
    do { var d = len % 128; len >>= 7; if (len) d |= 0x80; head.push(d); } while (len);
    var out = new Uint8Array(head.length + body.length);
    out.set(head, 0); out.set(body, head.length);
    return out;
  }
  function concatBytes(parts) {
    var total = parts.reduce(function (n, p) { return n + p.length; }, 0);
    var out = new Uint8Array(total), off = 0;
    parts.forEach(function (p) { out.set(p, off); off += p.length; });
    return out;
  }
  MqttClient.prototype.rawSend = function (bytes) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    try { this.ws.send(bytes); this.lastSend = Date.now(); return true; } catch (e) { return false; }
  };
  MqttClient.prototype.connect = function () {
    var self = this;
    if (this.closed) return;
    var ws;
    try { ws = new WebSocket(this.broker.url, 'mqtt'); } catch (e) { this.scheduleReconnect(); return; }
    this.ws = ws; ws.binaryType = 'arraybuffer';
    var connectTimer = setTimeout(function () { try { ws.close(); } catch (e) {} }, 10000);
    ws.onopen = function () {
      var flags = 0x02; // clean session
      var payload = [encStr(self.clientId)];
      if (self.opts.will) {
        flags |= 0x04 | ((self.opts.will.qos || 0) << 3) | (self.opts.will.retain ? 0x20 : 0);
        payload.push(encStr(self.opts.will.topic));
        payload.push(encStr(self.opts.will.payload));
      }
      var vh = concatBytes([encStr('MQTT'), new Uint8Array([4, flags, 0, 25])]);
      self.rawSend(encPacket(0x10, concatBytes([vh].concat(payload))));
    };
    ws.onmessage = function (ev) {
      var chunk = new Uint8Array(ev.data);
      self.buf = concatBytes([self.buf, chunk]);
      self.parse();
    };
    ws.onerror = function () { try { ws.close(); } catch (e) {} };
    ws.onclose = function () {
      clearTimeout(connectTimer);
      var was = self.connected;
      self.connected = false; self.buf = new Uint8Array(0);
      self.pendingAck.forEach(function (r) { r(false); }); self.pendingAck.clear();
      if (was) self.fire('disconnect');
      if (!self.closed) self.scheduleReconnect();
    };
    this._connectTimer = connectTimer;
  };
  MqttClient.prototype.scheduleReconnect = function () {
    var self = this;
    if (this.closed || this._reconnectTimer) return;
    this._reconnectTimer = setTimeout(function () {
      self._reconnectTimer = 0;
      self.reconnectMs = Math.min(15000, self.reconnectMs * 1.7);
      self.connect();
    }, this.reconnectMs);
  };
  MqttClient.prototype.parse = function () {
    for (;;) {
      if (this.buf.length < 2) return;
      var mult = 1, len = 0, pos = 1, digit;
      do {
        if (pos >= this.buf.length) return;
        digit = this.buf[pos++];
        len += (digit & 127) * mult; mult *= 128;
        if (mult > 128 * 128 * 128) { this.buf = new Uint8Array(0); return; }
      } while (digit & 128);
      if (this.buf.length < pos + len) return;
      var type = this.buf[0], body = this.buf.slice(pos, pos + len);
      this.buf = this.buf.slice(pos + len);
      this.handle(type, body);
    }
  };
  MqttClient.prototype.handle = function (type, body) {
    var kind = type & 0xf0;
    if (kind === 0x20) { // CONNACK
      clearTimeout(this._connectTimer);
      if (body[1] !== 0) { try { this.ws.close(); } catch (e) {} return; }
      this.connected = true; this.reconnectMs = 1000;
      var self = this;
      this.subs.forEach(function (qos, topic) { self.sendSubscribe(topic, qos); });
      this.startPing();
      this.fire('connect');
    } else if (kind === 0x30) { // PUBLISH recebido
      var qos = (type >> 1) & 3;
      var tlen = (body[0] << 8) | body[1];
      var topic = new TextDecoder().decode(body.slice(2, 2 + tlen));
      var off = 2 + tlen, pid = 0;
      if (qos > 0) { pid = (body[off] << 8) | body[off + 1]; off += 2; }
      var payload = new TextDecoder().decode(body.slice(off));
      if (qos === 1) this.rawSend(encPacket(0x40, new Uint8Array([pid >> 8, pid & 255])));
      this.fire('message', topic, payload);
    } else if (kind === 0x40) { // PUBACK
      var id = (body[0] << 8) | body[1];
      var resolve = this.pendingAck.get(id);
      if (resolve) { this.pendingAck.delete(id); resolve(true); }
    }
    // SUBACK (0x90) e PINGRESP (0xd0): nada a fazer
  };
  MqttClient.prototype.startPing = function () {
    var self = this;
    clearInterval(this._pingTimer);
    this._pingTimer = setInterval(function () {
      if (!self.connected) return;
      if (Date.now() - self.lastSend > 12000) self.rawSend(encPacket(0xc0, new Uint8Array(0)));
    }, 5000);
  };
  MqttClient.prototype.sendSubscribe = function (topic, qos) {
    var pid = this.packetId = (this.packetId % 65535) + 1;
    this.rawSend(encPacket(0x82, concatBytes([
      new Uint8Array([pid >> 8, pid & 255]), encStr(topic), new Uint8Array([qos])
    ])));
  };
  MqttClient.prototype.subscribe = function (topic, qos) {
    this.subs.set(topic, qos || 0);
    if (this.connected) this.sendSubscribe(topic, qos || 0);
  };
  MqttClient.prototype.publish = function (topic, payload, qos, retain) {
    if (!this.connected) return Promise.resolve(false);
    var pid = 0, parts = [encStr(topic)];
    if (qos > 0) {
      pid = this.packetId = (this.packetId % 65535) + 1;
      parts.push(new Uint8Array([pid >> 8, pid & 255]));
    }
    parts.push(new TextEncoder().encode(payload));
    var type = 0x30 | ((qos || 0) << 1) | (retain ? 1 : 0);
    var ok = this.rawSend(encPacket(type, concatBytes(parts)));
    if (!ok || !qos) return Promise.resolve(ok);
    var self = this;
    return new Promise(function (resolve) {
      self.pendingAck.set(pid, resolve);
      setTimeout(function () {
        if (self.pendingAck.delete(pid)) resolve(false);
      }, 8000);
    });
  };
  MqttClient.prototype.close = function (graceful) {
    this.closed = true;
    clearInterval(this._pingTimer);
    clearTimeout(this._reconnectTimer); clearTimeout(this._connectTimer);
    if (this.ws) {
      if (graceful && this.connected) this.rawSend(encPacket(0xe0, new Uint8Array(0)));
      try { this.ws.close(); } catch (e) {}
    }
    this.connected = false;
  };

  /* ============ Socket híbrido (mesma API do socket.io) ============ */
  function buffered(conn) {
    try { return (conn.dataChannel && conn.dataChannel.bufferedAmount) || 0; } catch (e) { return 0; }
  }
  function createSocket() {
    var handlers = {};
    var state = freshState();
    function freshState() {
      return {
        role: null, code: null, base: null, closed: false,
        // host
        peer: null, mqtts: [], players: new Map(), // playerId -> registro
        byCid: new Map(), hostId: 'h' + rand(6), presenceTimer: 0, sweepTimer: 0,
        lastSnapMqtt: 0, snapSeq: 0,
        // jogador
        cid: 'c' + rand(8), playerId: null, via: null, conn: null, mqtt: null,
        brokerIdx: -1, hostSeen: null, joining: false, joined: false,
        pingTimer: 0, rtt: null, lastInputAt: 0, inputTimer: 0, pendingInput: null,
        joinData: null, seenMids: new Set(), chunks: new Map()
      };
    }
    function fire(evt, data) {
      (handlers[evt] || []).slice().forEach(function (fn) {
        try { fn(data); } catch (e) { console.error('[net]', evt, e); }
      });
    }
    function teardown() {
      var s = state;
      clearInterval(s.presenceTimer); clearInterval(s.sweepTimer); clearInterval(s.pingTimer);
      clearTimeout(s.inputTimer);
      s.players.forEach(function (p) { clearTimeout(p.graceTimer); });
      try { if (s.peer) s.peer.destroy(); } catch (e) {}
      s.mqtts.forEach(function (m) { m.close(true); });
      if (s.mqtt) s.mqtt.close(true);
      state = freshState();
      return s;
    }

    /* ---------- envio com pedaços (mensagens grandes no relay) ---------- */
    function mqttSend(mqtt, topic, obj, qos, retain) {
      var text = JSON.stringify(obj);
      if (text.length <= CHUNK) return mqtt.publish(topic, text, qos, retain);
      var mid = 'm' + rand(6), total = Math.ceil(text.length / CHUNK), chain = Promise.resolve(true);
      for (var i = 0; i < total; i++) {
        (function (part) {
          chain = chain.then(function () {
            return mqtt.publish(topic, JSON.stringify({
              t: '__chunk', mid: mid, part: part, total: total,
              data: text.slice(part * CHUNK, (part + 1) * CHUNK)
            }), 1, false);
          });
        })(i);
      }
      return chain;
    }
    function mqttReceive(text, deliver) {
      var msg;
      try { msg = JSON.parse(text); } catch (e) { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.t !== '__chunk') { deliver(msg); return; }
      var entry = state.chunks.get(msg.mid);
      if (!entry) { entry = { parts: new Array(msg.total), got: 0, total: msg.total }; state.chunks.set(msg.mid, entry); }
      if (entry.parts[msg.part] === undefined) { entry.parts[msg.part] = msg.data; entry.got++; }
      if (entry.got === entry.total) {
        state.chunks.delete(msg.mid);
        try { deliver(JSON.parse(entry.parts.join(''))); } catch (e) {}
      }
      if (state.chunks.size > 20) state.chunks.clear();
    }
    function dedupe(msg) {
      if (!msg.mid) return false;
      if (state.seenMids.has(msg.mid)) return true;
      state.seenMids.add(msg.mid);
      if (state.seenMids.size > 400) state.seenMids = new Set([...state.seenMids].slice(-200));
      return false;
    }

    /* ================= HOST ================= */
    function hostCreate(ack, attempt) {
      attempt = attempt || 0;
      if (state.role) { ack && ack({ ok: false, error: 'já está numa sala' }); return; }
      var code = newCode();
      status({ phase: 'host-creating', text: 'Criando a sala…' });
      topicBase(code).then(function (base) {
        if (state.role) return;
        state.role = 'host'; state.code = code; state.base = base;
        state.players = new Map(); state.byCid = new Map();
        var settled = false, peerReady = false, peerSettled = false, mqttReady = 0, collision = false;
        var startedAt = Date.now();
        var finish = function () {
          if (settled) return; settled = true;
          if (collision && attempt < 8) { teardown(); hostCreate(ack, attempt + 1); return; }
          if (!peerReady && !mqttReady) {
            teardown();
            ack && ack({ ok: false, error: 'Não consegui criar a sala. Confira a internet do host e tente de novo.' });
            return;
          }
          startHostServices();
          status({ phase: 'host-ready', via: peerReady && mqttReady ? 'direta+relay' : (mqttReady ? 'relay' : 'direta'),
                   text: 'Sala aberta' + (mqttReady ? ' (com rota alternativa para redes móveis)' : '') });
          var baseUrl = location.href.split(/[?#]/)[0];
          ack && ack({ ok: true, code: code, urls: [baseUrl], online: true });
        };
        // Rota direta (PeerJS)
        try {
          var peer = new Peer(peerIdFor(code), Object.assign({ debug: 0 }, window.SD_PEER_CONFIG || {}));
          state.peer = peer;
          peer.on('open', function () { peerReady = true; peerSettled = true; maybeFinish(); });
          peer.on('connection', function (conn) { hostAcceptPeer(conn); });
          peer.on('disconnected', function () { try { if (!peer.destroyed) peer.reconnect(); } catch (e) {} });
          peer.on('error', function (err) {
            if (err && err.type === 'unavailable-id') collision = true;
            peerSettled = true;
            maybeFinish();
          });
        } catch (e) { peerSettled = true; /* sem PeerJS: segue só no relay */ }
        // Rotas relay (os dois brokers, para o jogador usar o que a rede dele deixar)
        var presenceWait = BROKERS.map(function (broker, idx) {
          return new Promise(function (resolve) {
            var mqtt = new MqttClient(broker, {
              will: { topic: base + '/pres', qos: 1, retain: true,
                      payload: JSON.stringify({ hid: state.hostId, ts: 0, off: 1 }) }
            });
            state.mqtts[idx] = mqtt;
            var done = false;
            var complete = function (ok) { if (!done) { done = true; if (ok) mqttReady++; resolve(); maybeFinish(); } };
            setTimeout(function () { complete(mqtt.connected); }, 7000);
            mqtt.on('connect', function () {
              mqtt.subscribe(base + '/up', 1);
              mqtt.subscribe(base + '/pres', 1);
              // Espera um instante pela presença retida: se já houver outro
              // host vivo com este código, sorteia outro código.
              setTimeout(function () { complete(true); }, 900);
            });
            mqtt.on('message', function (topic, payload) {
              if (topic === base + '/pres') {
                try {
                  var pres = JSON.parse(payload);
                  if (pres.hid && pres.hid !== state.hostId && pres.ts && Date.now() - pres.ts < 30000) collision = true;
                } catch (e) {}
              } else if (topic === base + '/up') {
                mqttReceive(payload, function (msg) { hostOnPlayerMsg(msg, 'mqtt', mqtt); });
              }
            });
            mqtt.connect();
          });
        });
        var maybeFinish = function () {
          // Abre a sala assim que houver rota utilizável: não espera o broker
          // mais lento (o outro continua ligando em segundo plano).
          if (settled) return;
          if (collision) { finish(); return; }
          if (mqttReady >= 1 && (peerSettled || Date.now() - startedAt > 3000)) { finish(); return; }
          if (peerReady && Date.now() - startedAt > 4000) { finish(); return; }
          Promise.race([
            Promise.all(presenceWait),
            new Promise(function (r) { setTimeout(r, 7500); })
          ]).then(function () { if (peerReady || mqttReady) finish(); });
          setTimeout(finish, 9000);
        };
        setTimeout(maybeFinish, 3100);
        setTimeout(maybeFinish, 4100);
        maybeFinish();
      });
    }
    function startHostServices() {
      var publishPresence = function () {
        state.mqtts.forEach(function (mqtt) {
          if (mqtt && mqtt.connected)
            mqtt.publish(state.base + '/pres', JSON.stringify({ hid: state.hostId, ts: Date.now() }), 1, true);
        });
      };
      publishPresence();
      state.presenceTimer = setInterval(publishPresence, 10000);
      state.sweepTimer = setInterval(function () {
        var now = Date.now();
        state.players.forEach(function (p, id) {
          if (!p.graceTimer && now - p.lastSeen > 45000) hostRemovePlayer(id);
        });
      }, 5000);
    }
    function hostRemovePlayer(id) {
      var p = state.players.get(id);
      if (!p) return;
      clearTimeout(p.graceTimer);
      state.players.delete(id);
      if (state.byCid.get(p.cid) === id) state.byCid.delete(p.cid);
      fire('player:left', { id: id });
    }
    function hostSendTo(p, msg, qos) {
      msg.hid = state.hostId; msg.to = p.cid;
      if (p.via === 'peer' && p.conn) {
        try { if (p.conn.open) p.conn.send(msg); else queuePeer(p.conn, msg); } catch (e) {}
      } else if (p.via === 'mqtt' && p.mqtt) {
        mqttSend(p.mqtt, state.base + '/down', msg, qos == null ? 1 : qos, false);
      }
    }
    function queuePeer(conn, msg) {
      if (!conn._sdQueue) {
        conn._sdQueue = [];
        conn.on('open', function () {
          var q = conn._sdQueue; conn._sdQueue = null;
          (q || []).forEach(function (m) { try { conn.send(m); } catch (e) {} });
        });
      }
      if (conn._sdQueue.length < 200) conn._sdQueue.push(msg);
    }
    function hostBroadcast(msg, droppable) {
      msg.hid = state.hostId; msg.to = '*';
      var now = Date.now();
      var sendMqtt = !droppable || now - state.lastSnapMqtt >= 95; // relay: snapshot ~10x/s
      if (droppable && sendMqtt) state.lastSnapMqtt = now;
      var mqttUsed = new Set();
      state.players.forEach(function (p) {
        if (p.via === 'peer' && p.conn) {
          if (droppable && (!p.conn.open || buffered(p.conn) > 65536)) return;
          try { if (p.conn.open) p.conn.send(msg); else if (!droppable) queuePeer(p.conn, msg); } catch (e) {}
        } else if (p.via === 'mqtt' && p.mqtt && sendMqtt && !mqttUsed.has(p.mqtt)) {
          mqttUsed.add(p.mqtt); // uma publicação por broker, todos os heróis recebem
          mqttSend(p.mqtt, state.base + '/down', msg, droppable ? 0 : 1, false);
        }
      });
    }
    function hostOnPlayerMsg(msg, via, channel, conn) {
      if (!msg || typeof msg !== 'object' || state.role !== 'host') return;
      if (dedupe(msg)) return;
      var cid = String(msg.cid || '');
      if (!cid) return;
      if (msg.t === 'join') {
        var existingId = state.byCid.get(cid);
        if (existingId && state.players.has(existingId)) {
          // Reconexão (ou troca de rota): mesmo herói, mesmos pontos.
          var p0 = state.players.get(existingId);
          clearTimeout(p0.graceTimer); p0.graceTimer = 0;
          p0.via = via; p0.conn = conn || null; p0.mqtt = via === 'mqtt' ? channel : null;
          p0.lastSeen = Date.now();
          hostSendTo(p0, { t: 'join-ack', ok: true, id: existingId, code: state.code, resumed: true }, 1);
          return;
        }
        if (state.players.size >= MAX_PLAYERS) {
          var tmp = { cid: cid, via: via, conn: conn || null, mqtt: via === 'mqtt' ? channel : null };
          hostSendTo(tmp, { t: 'join-ack', ok: false, error: 'Sala cheia (40 heróis).' }, 1);
          return;
        }
        var playerId = 'p' + rand(4);
        var name = String(msg.name || 'Herói').trim().slice(0, 12) || 'Herói';
        var p = { cid: cid, via: via, conn: conn || null, mqtt: via === 'mqtt' ? channel : null,
                  lastSeen: Date.now(), graceTimer: 0 };
        state.players.set(playerId, p);
        state.byCid.set(cid, playerId);
        hostSendTo(p, { t: 'join-ack', ok: true, id: playerId, code: state.code }, 1);
        fire('player:joined', { id: playerId, name: name, avatar: sanitizeAvatar(msg.avatar) });
        return;
      }
      var id = state.byCid.get(cid);
      if (!id || !state.players.has(id)) return;
      var player = state.players.get(id);
      // Se a mensagem veio por outra rota, o herói trocou de rota: adota a nova.
      if (player.via !== via || (via === 'mqtt' && player.mqtt !== channel) || (via === 'peer' && player.conn !== conn)) {
        player.via = via; player.conn = conn || null; player.mqtt = via === 'mqtt' ? channel : null;
        clearTimeout(player.graceTimer); player.graceTimer = 0;
      }
      player.lastSeen = Date.now();
      if (msg.t === 'input') fire('player:input', { id: id, x: clampNum(msg.x), y: clampNum(msg.y) });
      else if (msg.t === 'dash') fire('player:dash', { id: id });
      else if (msg.t === 'avatar') fire('player:avatar', { id: id, avatar: sanitizeAvatar(msg.avatar) });
      else if (msg.t === 'ping') hostSendTo(player, { t: 'pong', ts: msg.ts }, 0);
      else if (msg.t === 'leave') hostRemovePlayer(id);
      else if (msg.t === 'gone') hostGrace(id);
    }
    function hostGrace(id) {
      var p = state.players.get(id);
      if (!p || p.graceTimer) return;
      fire('player:input', { id: id, x: 0, y: 0 }); // para de andar enquanto reconecta
      p.graceTimer = setTimeout(function () { hostRemovePlayer(id); }, GRACE_MS);
    }
    function hostAcceptPeer(conn) {
      var cid = null;
      conn.on('data', function (msg) {
        if (msg && msg.cid) cid = msg.cid;
        hostOnPlayerMsg(msg, 'peer', null, conn);
      });
      var gone = function () {
        if (!cid) return;
        var id = state.byCid.get(cid);
        var p = id && state.players.get(id);
        if (p && p.conn === conn) hostGrace(id); // pode voltar pelo relay
      };
      conn.on('close', gone);
      conn.on('error', gone);
    }
    function hostClose() {
      if (state.role !== 'host') return;
      hostBroadcast({ t: 'room:closed', mid: 'm' + rand(6) }, false);
      var mqtts = state.mqtts.slice(), base = state.base, hostId = state.hostId;
      setTimeout(function () {
        mqtts.forEach(function (m) {
          if (m && m.connected)
            m.publish(base + '/pres', JSON.stringify({ hid: hostId, ts: 0, off: 1 }), 1, true);
        });
        setTimeout(function () { teardown(); }, 350);
      }, 250);
      state.role = null; // bloqueia novos comandos enquanto fecha
    }

    /* ================= JOGADOR ================= */
    function playerSend(msg, qos) {
      msg.cid = state.cid;
      if (state.via === 'peer' && state.conn) {
        try { if (state.conn.open) state.conn.send(msg); else queuePeer(state.conn, msg); } catch (e) {}
      } else if (state.via === 'mqtt' && state.mqtt) {
        mqttSend(state.mqtt, state.base + '/up', msg, qos || 0, false);
      }
    }
    function playerOnHostMsg(msg, via) {
      if (!msg || typeof msg !== 'object') return;
      if (msg.to && msg.to !== '*' && msg.to !== state.cid) return;
      if (state.hostSeen && msg.hid && msg.hid !== state.hostSeen) return;
      if (dedupe(msg)) return;
      if (msg.t === 'snap') { if (msg.seq != null && msg.seq <= (state.lastSnapSeq || 0)) return; state.lastSnapSeq = msg.seq; fire('snap', msg.data); }
      else if (msg.t === 'evt') fire('evt', msg.data);
      else if (msg.t === 'pong') {
        state.rtt = Math.max(1, Math.round(Date.now() - msg.ts));
        status({ phase: 'quality', via: state.via, rtt: state.rtt,
                 text: (state.via === 'mqtt' ? 'Rota alternativa' : 'Conexão direta') + ' • ' + state.rtt + ' ms' });
      }
      else if (msg.t === 'kicked') { state.closed = true; fire('kicked'); }
      else if (msg.t === 'room:closed') { state.closed = true; fire('room:closed'); }
    }
    function startPing() {
      clearInterval(state.pingTimer);
      var tick = function () { if (state.joined && !state.closed) playerSend({ t: 'ping', ts: Date.now() }, 0); };
      state.pingTimer = setInterval(tick, 4000);
      setTimeout(tick, 600);
    }
    function joinSucceeded(res, via, ack) {
      state.joined = true; state.joining = false; state.via = via;
      state.playerId = res.id; state.hostSeen = res.hid || state.hostSeen;
      status({ phase: 'joined', via: via,
               text: via === 'mqtt' ? 'Conectado pela rota alternativa (boa para rede móvel)' : 'Conectado direto ao host' });
      startPing();
      ack && ack({ ok: true, id: res.id, code: res.code, via: via, resumed: !!res.resumed });
    }

    /* Tentativa 1: rota direta WebRTC. Resolve {ok} ou {ok:false,error?,fatal?} */
    function tryPeerJoin(code, data, timeoutMs) {
      return new Promise(function (resolve) {
        var done = false;
        var finish = function (r) { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
        var timer = setTimeout(function () {
          try { if (state.peer) state.peer.destroy(); } catch (e) {}
          state.peer = null; state.conn = null;
          finish({ ok: false });
        }, timeoutMs);
        var peer;
        try { peer = new Peer(Object.assign({ debug: 0 }, window.SD_PEER_CONFIG || {})); }
        catch (e) { finish({ ok: false }); return; }
        state.peer = peer;
        peer.on('error', function (err) {
          if (err && err.type === 'peer-unavailable') {
            // Host pode estar só no relay (rede dele bloqueou o direto): tenta relay.
            try { peer.destroy(); } catch (e) {}
            if (state.peer === peer) { state.peer = null; state.conn = null; }
            finish({ ok: false, notFound: true });
          } else if (!done && err && (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error')) {
            try { peer.destroy(); } catch (e) {}
            if (state.peer === peer) { state.peer = null; state.conn = null; }
            finish({ ok: false });
          }
        });
        peer.on('open', function () {
          if (done) return;
          var conn = peer.connect(peerIdFor(code), { reliable: true });
          state.conn = conn;
          conn.on('open', function () {
            try { conn.send({ t: 'join', cid: state.cid, name: data.name, avatar: data.avatar }); } catch (e) {}
          });
          conn.on('data', function (msg) {
            if (msg && msg.t === 'join-ack') {
              if (!msg.ok) { finish({ ok: false, fatal: true, error: msg.error }); return; }
              state.via = 'peer';
              finish({ ok: true, res: msg, via: 'peer' });
              return;
            }
            if (state.joined && state.via === 'peer') playerOnHostMsg(msg, 'peer');
          });
          var dropped = function () {
            if (!done) { finish({ ok: false }); return; }
            if (state.joined && state.via === 'peer' && !state.closed) playerReconnect();
          };
          conn.on('close', dropped);
          conn.on('error', dropped);
        });
        peer.on('disconnected', function () { try { if (!peer.destroyed) peer.reconnect(); } catch (e) {} });
      });
    }

    /* Tentativa relay: MQTT/WSS num broker. */
    function tryMqttJoin(code, data, brokerIdx, timeoutMs) {
      return topicBase(code).then(function (base) {
        state.base = base;
        return new Promise(function (resolve) {
          var done = false;
          var mqtt = new MqttClient(BROKERS[brokerIdx], {
            will: { topic: base + '/up', qos: 1, retain: false,
                    payload: JSON.stringify({ t: 'gone', cid: state.cid }) }
          });
          var finish = function (r) {
            if (done) return; done = true; clearTimeout(timer);
            if (!r.ok) { mqtt.close(true); if (state.mqtt === mqtt) state.mqtt = null; }
            resolve(r);
          };
          var timer = setTimeout(function () { finish({ ok: false }); }, timeoutMs);
          var sawPresence = false, firstConnect = true;
          mqtt.on('connect', function () {
            mqtt.subscribe(base + '/down', 1);
            mqtt.subscribe(base + '/pres', 1);
            if (firstConnect) {
              firstConnect = false;
              // Sem presença retida do host neste broker, a sala não está
              // aqui: parte para o próximo broker sem esperar o teto todo.
              setTimeout(function () { if (!done && !sawPresence) finish({ ok: false }); }, 3500);
            }
            // Pequena espera para a assinatura valer antes de pedir entrada;
            // e repete o pedido, caso o host ainda esteja ligando o relay.
            var tries = 0;
            var ask = function () {
              if (done) return;
              mqttSend(mqtt, base + '/up',
                { t: 'join', cid: state.cid, name: data.name, avatar: data.avatar, mid: 'm' + rand(6) }, 1, false);
              if (++tries < 3) setTimeout(ask, 2500);
            };
            setTimeout(ask, 350);
          });
          mqtt.on('message', function (topic, payload) {
            if (topic === base + '/pres') {
              try {
                var pres = JSON.parse(payload);
                if (pres.ts && Date.now() - pres.ts < 30000) sawPresence = true;
              } catch (e) {}
              return;
            }
            if (topic !== base + '/down') return;
            mqttReceive(payload, function (msg) {
              if (msg && msg.t === 'join-ack' && msg.to === state.cid) {
                if (!msg.ok) { finish({ ok: false, fatal: true, error: msg.error }); return; }
                state.mqtt = mqtt; state.brokerIdx = brokerIdx; state.via = 'mqtt';
                finish({ ok: true, res: msg, via: 'mqtt' });
                return;
              }
              if (state.joined && state.via === 'mqtt' && state.mqtt === mqtt) playerOnHostMsg(msg, 'mqtt');
            });
          });
          mqtt.on('disconnect', function () {
            if (!done) return;
            if (state.joined && state.via === 'mqtt' && state.mqtt === mqtt && !state.closed) {
              status({ phase: 'reconnecting', via: 'mqtt', text: 'Conexão oscilou — reconectando…' });
              // O MqttClient reconecta sozinho; ao voltar, pede entrada de novo
              // com o mesmo cid e o host restaura o mesmo herói.
              var onBack = function () {
                mqttSend(mqtt, base + '/up',
                  { t: 'join', cid: state.cid, name: state.joinData.name, avatar: state.joinData.avatar, mid: 'm' + rand(6) }, 1, false);
                status({ phase: 'joined', via: 'mqtt', text: 'Reconectado pela rota alternativa' });
                startPing();
              };
              mqtt.on('connect', onBack);
            }
          });
          mqtt.connect();
        });
      });
    }

    function playerJoin(data, ack) {
      var code = normalizeCode(data && data.code);
      if (!code) { ack && ack({ ok: false, error: 'Código inválido. Confira o código da sala (ex.: ADCE-123456).' }); return; }
      if (state.joining) { ack && ack({ ok: false, error: 'Já estou tentando entrar… aguarde um instante.' }); return; }
      if (state.role) teardown();
      state.role = 'player'; state.code = code; state.joining = true; state.joinData = data;
      state.cid = 'c' + rand(8); state.hostSeen = null; state.lastSnapSeq = 0;
      var forceRelay = /[?&]sdrelay=1/.test(location.search) || window.SD_FORCE_RELAY;
      var attempt = forceRelay ? Promise.resolve({ ok: false }) : (function () {
        status({ phase: 'joining', via: 'peer', text: 'Conectando direto ao host…' });
        return tryPeerJoin(code, data, PEER_JOIN_TIMEOUT);
      })();
      attempt.then(function (r) {
        if (r.ok) { joinSucceeded(r.res, r.via, ack); return null; }
        if (r.fatal) { state.joining = false; ack && ack({ ok: false, error: r.error }); return null; }
        status({ phase: 'joining', via: 'mqtt',
                 text: 'A conexão direta não passou nesta rede (comum no roteamento do celular). Tentando a rota alternativa…' });
        var chain = Promise.resolve({ ok: false });
        BROKERS.forEach(function (_, idx) {
          chain = chain.then(function (prev) {
            if (prev.ok || prev.fatal) return prev;
            return tryMqttJoin(code, data, idx, MQTT_JOIN_TIMEOUT);
          });
        });
        return chain;
      }).then(function (r) {
        if (!r) return;
        if (r.ok) { joinSucceeded(r.res, r.via, ack); return; }
        state.joining = false;
        if (r.fatal) { ack && ack({ ok: false, error: r.error }); return; }
        teardown();
        ack && ack({ ok: false, error: 'Não consegui alcançar a sala nem pela rota alternativa. Confira o código, se o host está com o jogo aberto e a internet dos dois aparelhos, e tente de novo.' });
      }).catch(function () {
        state.joining = false;
        ack && ack({ ok: false, error: 'Algo deu errado ao conectar. Tente de novo.' });
      });
    }

    /* Rota direta caiu no meio do jogo: volta pelo relay, mesmo herói. */
    function playerReconnect() {
      if (state.closed || state._reconnecting) return;
      state._reconnecting = true;
      status({ phase: 'reconnecting', via: 'mqtt', text: 'A conexão direta caiu — voltando pela rota alternativa…' });
      var data = state.joinData || {};
      var chain = Promise.resolve({ ok: false });
      BROKERS.forEach(function (_, idx) {
        chain = chain.then(function (prev) {
          if (prev.ok) return prev;
          return tryMqttJoin(state.code, data, idx, MQTT_JOIN_TIMEOUT);
        });
      });
      chain.then(function (r) {
        state._reconnecting = false;
        if (r.ok) {
          state.joined = true; state.via = 'mqtt'; state.hostSeen = r.res.hid || state.hostSeen;
          status({ phase: 'joined', via: 'mqtt', text: 'Reconectado pela rota alternativa — mesmo herói, mesmos pontos' });
          startPing();
          // Reenvia o visual atual, por garantia.
          if (data.avatar) playerSend({ t: 'avatar', avatar: data.avatar, mid: 'm' + rand(6) }, 1);
        } else if (!state.closed) {
          state.closed = true;
          fire('room:closed');
        }
      });
    }

    /* ================= API compatível com o socket.io ================= */
    return {
      on: function (evt, fn) { (handlers[evt] = handlers[evt] || []).push(fn); },
      emit: function (evt, data, ack) {
        switch (evt) {
          case 'host:create': hostCreate(ack); break;
          case 'host:meta': break; // sem lista pública de salas na versão online
          case 'host:snap':
            if (state.role === 'host') { data.seq = ++state.snapSeq; hostBroadcast({ t: 'snap', seq: data.seq, data: data }, true); }
            break;
          case 'host:event':
            if (state.role === 'host') hostBroadcast({ t: 'evt', mid: 'm' + rand(6), data: data }, false);
            break;
          case 'host:to': {
            if (state.role === 'host' && data) {
              var p = state.players.get(data.id);
              if (p) hostSendTo(p, { t: 'evt', mid: 'm' + rand(6), data: data.evt }, 1);
            }
            break;
          }
          case 'host:kick': {
            if (state.role === 'host' && data) {
              var kp = state.players.get(data.id);
              if (kp) {
                hostSendTo(kp, { t: 'kicked', mid: 'm' + rand(6) }, 1);
                var conn = kp.conn;
                hostRemovePlayer(data.id);
                if (conn) setTimeout(function () { try { conn.close(); } catch (e) {} }, 250);
              }
            }
            break;
          }
          case 'host:close': hostClose(); break;
          case 'player:join': playerJoin(data, ack); break;
          case 'player:input': {
            if (state.role !== 'player' || !state.joined) break;
            var now = Date.now();
            if (state.via === 'mqtt' && now - state.lastInputAt < 70) {
              state.pendingInput = data;
              if (!state.inputTimer) {
                state.inputTimer = setTimeout(function () {
                  state.inputTimer = 0;
                  if (state.pendingInput) {
                    state.lastInputAt = Date.now();
                    playerSend({ t: 'input', x: state.pendingInput.x, y: state.pendingInput.y }, 0);
                    state.pendingInput = null;
                  }
                }, 70 - (now - state.lastInputAt));
              }
              break;
            }
            state.lastInputAt = now;
            if (state.via !== 'peer' || !state.conn || buffered(state.conn) <= 65536)
              playerSend({ t: 'input', x: data && data.x, y: data && data.y }, 0);
            break;
          }
          case 'player:dash':
            if (state.role === 'player') playerSend({ t: 'dash', mid: 'm' + rand(6) }, 1);
            break;
          case 'player:avatar':
            if (state.role === 'player') {
              if (state.joinData) state.joinData.avatar = data;
              playerSend({ t: 'avatar', avatar: data, mid: 'm' + rand(6) }, 1);
            }
            break;
          default: break;
        }
      },
      disconnect: function () {
        if (state.role === 'host') { hostClose(); return; }
        if (state.role === 'player' && state.joined) {
          playerSend({ t: 'leave', mid: 'm' + rand(6) }, 1);
          var s = state;
          setTimeout(function () { if (state === s) teardown(); }, 300);
          state.joined = false; state.closed = true;
          return;
        }
        teardown();
      },
      connect: function () { /* transporte sob demanda: nada a fazer */ }
    };
  }

  window.io = function () { return createSocket(); };
  window.SDNet = { normalizeCode: normalizeCode, brokers: BROKERS.map(function (b) { return b.name; }) };
})();
