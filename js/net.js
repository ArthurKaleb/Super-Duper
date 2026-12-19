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
    { name: 'HiveMQ', url: 'wss://broker.hivemq.com:8884/mqtt' },
    { name: 'Mosquitto', url: 'wss://test.mosquitto.org:8081/mqtt' }
  ];
  var PEER_JOIN_TIMEOUT = 5000;   // rota direta; o relay entra em paralelo antes disso
  var RELAY_START_DELAY = 2200;   // não espera a direta falhar por completo
  var MQTT_JOIN_TIMEOUT = 9000;   // teto da tentativa relay (brokers em paralelo)
  var GRACE_MS = 60000;           // herói pode voltar (tela bloqueada/troca de rede) sem perder pontos
  var CHUNK = 55000;              // pedaços p/ mensagens grandes no relay

  function rand(n) {
    var s = '';
    var bytes = new Uint8Array(n);
    (window.crypto || {}).getRandomValues ? window.crypto.getRandomValues(bytes)
      : bytes.forEach(function (_, i) { bytes[i] = Math.floor(Math.random() * 256); });
    bytes.forEach(function (b) { s += ('0' + b.toString(16)).slice(-2); });
    return s;
  }
  /* Rostos/chapéus são dinâmicos (pastas caras/ e chapeus/ do repositório):
     NÃO usar lista fixa de ids aqui — ela descartava todo chapéu novo e o
     herói aparecia sem chapéu no host. Aceita qualquer id seguro e, junto,
     o caminho da imagem (faceSrc/hatSrc) para o host desenhar mesmo se a
     lista dele ainda estiver desatualizada. Só caminhos do próprio jogo. */
  function sanitizeAvatar(a) {
    a = a && typeof a === 'object' ? a : {};
    var pick = function (v, list, def) { return list.indexOf(v) >= 0 ? v : def; };
    var safeId = function (v, def) {
      return (typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(v)) ? v : def;
    };
    var safeSrc = function (v) {
      if (typeof v !== 'string' || v.length > 300) return null;
      if (/^(caras|chapeus|assets)\/[^\s"'<>\\]+$/.test(v) && v.indexOf('..') < 0) return v;
      if (/^https:\/\/raw\.githubusercontent\.com\/ArthurKaleb\/Super-Duper\/[^\s"'<>\\]+$/.test(v)) return v;
      if (/^https:\/\/arthurkaleb\.github\.io\/Super-Duper\/[^\s"'<>\\]+$/.test(v)) return v;
      return null;
    };
    var out = {
      shape: pick(a.shape, ['square', 'circle', 'triangle', 'prism', 'capsule'], 'square'),
      color: pick(a.color, ['red', 'blue', 'yellow', 'green', 'purple', 'pink', 'cyan', 'orange'], 'red'),
      face: safeId(a.face, 'padrao'),
      hat: safeId(a.hat, 'nenhum')
    };
    var fs = safeSrc(a.faceSrc), hs = safeSrc(a.hatSrc);
    if (fs) out.faceSrc = fs;
    if (hs && out.hat !== 'nenhum') out.hatSrc = hs;
    return out;
  }
  function clampNum(n) { return Math.max(-1, Math.min(1, Number(n) || 0)); }
  function normalizeCode(raw) {
    var c = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (/^ADCE\d{6}$/.test(c)) return 'ADCE-' + c.slice(4);
    if (/^\d{6}$/.test(c)) return 'ADCE-' + c;
    return null;
  }
  function newCode() {
    var n = 100000 + Math.floor(Math.random() * 900000);
    try { var b = new Uint32Array(1); window.crypto.getRandomValues(b); n = 100000 + (b[0] % 900000); } catch (e) {}
    return 'ADCE-' + String(n);
  }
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
    this.buf = new Uint8Array(0); this.bufOff = 0; this.packetId = 1; this.lastRecv = 0; this._qosChain = Promise.resolve(true);
    this.subs = new Map();       // topic -> qos (para reassinar ao reconectar)
    this.pendingAck = new Map(); // packetId -> resolve
    this.handlers = {}; this.reconnectMs = 1000; this.lastSend = 0;
    this.clientId = 'sd' + rand(10); // 22 caracteres: alguns brokers recusam ID maior que 23
  }
  MqttClient.prototype.on = function (evt, fn) { (this.handlers[evt] = this.handlers[evt] || []).push(fn); };
  MqttClient.prototype.fire = function (evt, a, b) {
    (this.handlers[evt] || []).slice().forEach(function (fn) { try { fn(a, b); } catch (e) {} });
  };
  var TEXT_ENC = new TextEncoder(), TEXT_DEC = new TextDecoder();
  function encStr(s) {
    var b = TEXT_ENC.encode(s);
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
    var connectTimer = setTimeout(function () { try { ws.close(); } catch (e) {} }, 8000);
    ws.onopen = function () {
      if (self.ws !== ws) return;
      var flags = 0x02; // clean session
      var payload = [encStr(self.clientId)];
      if (self.opts.will) {
        flags |= 0x04 | ((self.opts.will.qos || 0) << 3) | (self.opts.will.retain ? 0x20 : 0);
        payload.push(encStr(self.opts.will.topic));
        payload.push(encStr(self.opts.will.payload));
      }
      var vh = concatBytes([encStr('MQTT'), new Uint8Array([4, flags, 0, 20])]);
      self.rawSend(encPacket(0x10, concatBytes([vh].concat(payload))));
    };
    ws.onmessage = function (ev) {
      if (self.ws !== ws) return;
      self.lastRecv = Date.now();
      var chunk = new Uint8Array(ev.data);
      if (self.bufOff) { self.buf = self.buf.slice(self.bufOff); self.bufOff = 0; }
      self.buf = self.buf.length ? concatBytes([self.buf, chunk]) : chunk;
      self.parse();
    };
    ws.onerror = function () { try { ws.close(); } catch (e) {} };
    ws.onclose = function () {
      if (self.ws !== ws) return;
      clearTimeout(connectTimer); clearInterval(self._pingTimer);
      var was = self.connected;
      self.connected = false; self.buf = new Uint8Array(0); self.bufOff = 0;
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
      self.reconnectMs = Math.min(12000, self.reconnectMs * 1.6) + Math.random() * 350;
      self.connect();
    }, this.reconnectMs);
  };
  MqttClient.prototype.parse = function () {
    for (;;) {
      var avail = this.buf.length - this.bufOff;
      if (avail < 2) break;
      var mult = 1, len = 0, pos = this.bufOff + 1, digit, hops = 0;
      do {
        if (pos >= this.buf.length) return;
        digit = this.buf[pos++];
        len += (digit & 127) * mult; mult *= 128;
        if (++hops > 4 || len > 2097152) { try { this.ws.close(); } catch (e) {} return; }
      } while (digit & 128);
      if (this.buf.length < pos + len) return;
      var type = this.buf[this.bufOff], body = this.buf.subarray(pos, pos + len);
      this.bufOff = pos + len;
      this.handle(type, body);
    }
    if (this.bufOff === this.buf.length) { this.buf = new Uint8Array(0); this.bufOff = 0; }
    else if (this.bufOff > 65536) { this.buf = this.buf.slice(this.bufOff); this.bufOff = 0; }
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
      if (body.length < 2) return;
      var qos = (type >> 1) & 3;
      var tlen = (body[0] << 8) | body[1];
      if (tlen > body.length - 2 || (qos > 0 && body.length < 2 + tlen + 2)) return;
      var topic = TEXT_DEC.decode(body.slice(2, 2 + tlen));
      var off = 2 + tlen, pid = 0;
      if (qos > 0) { pid = (body[off] << 8) | body[off + 1]; off += 2; }
      var payload = TEXT_DEC.decode(body.slice(off));
      if (qos === 1) this.rawSend(encPacket(0x40, new Uint8Array([pid >> 8, pid & 255])));
      this.fire('message', topic, payload);
    } else if (kind === 0x40) { // PUBACK
      var id = (body[0] << 8) | body[1];
      var resolve = this.pendingAck.get(id);
      if (resolve) { this.pendingAck.delete(id); resolve(true); }
    } else if (kind === 0x90) { // SUBACK: 0x80 = assinatura recusada
      if (body[2] === 0x80) { try { this.ws.close(); } catch (e) {} }
    }
    // PINGRESP (0xd0): nada a fazer
  };
  MqttClient.prototype.startPing = function () {
    var self = this;
    clearInterval(this._pingTimer);
    this.lastRecv = Date.now();
    this._pingTimer = setInterval(function () {
      if (!self.connected) return;
      if (Date.now() - self.lastRecv > 35000) { try { self.ws.close(); } catch (e) {} return; }
      if (Date.now() - self.lastSend > 10000) self.rawSend(encPacket(0xc0, new Uint8Array(0)));
    }, 4000);
  };
  MqttClient.prototype.nextPid = function () {
    do { this.packetId = (this.packetId % 65535) + 1; } while (this.pendingAck.has(this.packetId));
    return this.packetId;
  };
  MqttClient.prototype.buffered = function () {
    try { return (this.ws && this.ws.bufferedAmount) || 0; } catch (e) { return 0; }
  };
  MqttClient.prototype.sendSubscribe = function (topic, qos) {
    var pid = this.nextPid();
    this.rawSend(encPacket(0x82, concatBytes([
      new Uint8Array([pid >> 8, pid & 255]), encStr(topic), new Uint8Array([qos])
    ])));
  };
  MqttClient.prototype.subscribe = function (topic, qos) {
    this.subs.set(topic, qos || 0);
    if (this.connected) this.sendSubscribe(topic, qos || 0);
  };
  MqttClient.prototype._publishNow = function (topic, payload, qos, retain) {
    if (!this.connected) return Promise.resolve(false);
    // Snapshot/input atrasado não serve: se o cano entupiu, descarta o
    // descartável em vez de enfileirar lag para os próximos segundos.
    if (!qos && this.buffered() > 32768) return Promise.resolve(false);
    if (qos && this.buffered() > 1048576) return Promise.resolve(false);
    var pid = 0, parts = [encStr(topic)];
    if (qos > 0) {
      pid = this.nextPid();
      parts.push(new Uint8Array([pid >> 8, pid & 255]));
    }
    parts.push(TEXT_ENC.encode(payload));
    var type = 0x30 | ((qos || 0) << 1) | (retain ? 1 : 0);
    var ok = this.rawSend(encPacket(type, concatBytes(parts)));
    if (!ok || !qos) return Promise.resolve(ok);
    var self = this;
    return new Promise(function (resolve) {
      self.pendingAck.set(pid, resolve);
      setTimeout(function () {
        if (self.pendingAck.delete(pid)) resolve(false);
      }, 5000);
    });
  };
  MqttClient.prototype.publish = function (topic, payload, qos, retain) {
    if (!qos) return this._publishNow(topic, payload, qos, retain);
    // QoS1 em fila por cliente: pergunta/resultado/pódio não se atropelam,
    // mesmo quando uma mensagem grande vai em pedaços.
    var self = this;
    var run = function () { return self._publishNow(topic, payload, qos, retain); };
    this._qosChain = this._qosChain.then(run, run);
    return this._qosChain;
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
        role: null, code: null, base: null, closed: false, closing: false, gen: 0,
        // host
        peer: null, mqtts: [], players: new Map(), // playerId -> registro
        byCid: new Map(), banned: new Set(), hostId: 'h' + rand(6),
        presenceTimer: 0, sweepTimer: 0, lastSnapMqtt: 0, snapSeq: 0, eventSeq: 0,
        // jogador
        cid: 'c' + rand(5), playerId: null, via: null, conn: null, connFast: null, mqtt: null,
        brokerIdx: -1, hostSeen: null, joining: false, joined: false,
        pingTimer: 0, watchdogTimer: 0, rtt: null, lastHostMsg: 0, lastReconnectAt: 0,
        reconnectTries: 0, inputSeq: 0, lastInputAt: 0, inputTimer: 0, pendingInput: null,
        joinData: null, epoch: 0, seenMids: new Set(), chunks: new Map(),
        lastEventSeq: 0, eventBuffer: new Map(), eventTimer: 0
      };
    }
    function fire(evt, data) {
      (handlers[evt] || []).slice().forEach(function (fn) {
        try { fn(data); } catch (e) { console.error('[net]', evt, e); }
      });
    }
    function teardown(expected) {
      if (expected && state !== expected) return state; // não derruba uma sala nova
      var s = state;
      clearInterval(s.presenceTimer); clearInterval(s.sweepTimer); clearInterval(s.pingTimer);
      clearInterval(s.watchdogTimer); clearTimeout(s.inputTimer); clearTimeout(s.eventTimer);
      s.players.forEach(function (p) { clearTimeout(p.graceTimer); });
      try { if (s.connFast) s.connFast.close(); } catch (e) {}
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
      var total = Number(msg.total), part = Number(msg.part);
      if (!msg.mid || !(total >= 1 && total <= 64) || !(part >= 0 && part < total) ||
          typeof msg.data !== 'string' || msg.data.length > CHUNK + 1024) return;
      var entry = state.chunks.get(msg.mid);
      if (!entry) {
        entry = { parts: new Array(total), got: 0, total: total, at: Date.now() };
        state.chunks.set(msg.mid, entry);
      }
      if (entry.total !== total) return;
      if (entry.parts[part] === undefined) { entry.parts[part] = msg.data; entry.got++; }
      if (entry.got === entry.total) {
        state.chunks.delete(msg.mid);
        try { deliver(JSON.parse(entry.parts.join(''))); } catch (e) {}
      }
      var cutoff = Date.now() - 30000;
      state.chunks.forEach(function (v, k) { if (v.at < cutoff) state.chunks.delete(k); });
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
      if (state.closing) { ack && ack({ ok: false, error: 'Fechando a sala anterior — tente de novo em um instante.' }); return; }
      if (state.role) { ack && ack({ ok: false, error: 'já está numa sala' }); return; }
      state.role = 'host'; // síncrono: clique duplo não cria duas salas
      var code = newCode();
      status({ phase: 'host-creating', text: 'Criando a sala…' });
      topicBase(code).then(function (base) {
        if (state.role !== 'host' || state.code) return;
        state.code = code; state.base = base;
        state.players = new Map(); state.byCid = new Map();
        var settled = false, peerReady = false, peerSettled = false, mqttReady = 0, mqttChecked = 0, collision = false;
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
            var complete = function (ok) { if (!done) { done = true; mqttChecked++; if (ok) mqttReady++; resolve(); maybeFinish(); } };
            setTimeout(function () { complete(mqtt.connected); }, 5000);
            mqtt.on('connect', function () {
              mqtt.subscribe(base + '/up', 1);
              mqtt.subscribe(base + '/pres', 1);
              if (settled && state.role === 'host' && state.base === base)
                mqtt.publish(base + '/pres', JSON.stringify({ hid: state.hostId, ts: Date.now() }), 1, true);
              // Espera um instante pela presença retida: se já houver outro
              // host vivo com este código, sorteia outro código.
              setTimeout(function () { complete(true); }, 1100);
            });
            mqtt.on('message', function (topic, payload) {
              if (topic === base + '/pres') {
                try {
                  var pres = JSON.parse(payload);
                  // Sem comparar relógios: presença viva de outro host com o
                  // mesmo código = colisão, sorteia outro código.
                  if (pres.hid && pres.hid !== state.hostId && !pres.off && pres.ts) {
                    collision = true;
                    if (settled && state.role === 'host')
                      status({ phase: 'warn', text: 'Outro host apareceu com o mesmo código — feche e crie outra sala se algo estranhar.' });
                  }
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
          var elapsed = Date.now() - startedAt;
          // Espera a checagem de colisão dos brokers que responderam, sem
          // ficar refém do broker mais lento.
          if (mqttReady >= 1 && peerSettled && (mqttChecked >= BROKERS.length || elapsed > 3500)) { finish(); return; }
          if (mqttReady >= 2 && elapsed > 2500) { finish(); return; }
          if (peerReady && mqttChecked >= 1 && elapsed > 3500) { finish(); return; }
          if (elapsed > 6500 && (peerReady || mqttReady)) { finish(); return; }
          setTimeout(finish, 8000);
        };
        [2600, 3600, 4600, 6600].forEach(function (ms) { setTimeout(maybeFinish, ms); });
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
      state.presenceTimer = setInterval(publishPresence, 5000);
      state.sweepTimer = setInterval(function () {
        var now = Date.now();
        state.players.forEach(function (p, id) {
          // Silêncio longo (tela bloqueada, troca de rede): para o boneco e
          // dá o período de graça em vez de expulsar de uma vez.
          if (!p.graceTimer && now - p.lastSeen > 30000) hostGrace(id);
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
      if (p.via === 'peer' && qos === 0 && p.connFast && p.connFast.open) {
        if (buffered(p.connFast) <= 16384) { try { p.connFast.send(msg); } catch (e) {} }
      } else if (p.via === 'peer' && p.conn) {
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
      var mqttCount = 0, mqttBuffered = 0;
      state.players.forEach(function (p) {
        if (p.via === 'mqtt') { mqttCount++; if (p.mqtt) mqttBuffered = Math.max(mqttBuffered, p.mqtt.buffered()); }
      });
      var relayMs = mqttCount <= 4 ? 70 : mqttCount <= 12 ? 90 : mqttCount <= 24 ? 120 : 160;
      if (mqttBuffered > 65536) relayMs *= 2;
      var sendMqtt = !droppable || now - state.lastSnapMqtt >= relayMs;
      if (droppable && sendMqtt) state.lastSnapMqtt = now;
      var mqttUsed = new Set();
      state.players.forEach(function (p) {
        if (p.via === 'peer' && p.conn) {
          var fast = droppable && p.connFast && p.connFast.open ? p.connFast : p.conn;
          if (droppable && (!fast.open || buffered(fast) > 16384)) return;
          // Snapshot pessoal no direto: cada herói recebe só o próprio placar.
          var out = msg;
          if (msg.t === 'snap' && msg.data && Array.isArray(msg.data.p)) {
            var me = null;
            for (var i = 0; i < msg.data.p.length; i++) if (msg.data.p[i][0] === p.id) { me = msg.data.p[i]; break; }
            out = { t: 'snap', seq: msg.seq, hid: msg.hid, to: p.cid,
                    data: { ph: msg.data.ph, tm: msg.data.tm, me: me } };
          }
          try { if (fast.open) fast.send(out); else if (!droppable) queuePeer(p.conn, out); } catch (e) {}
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
        if (state.closing) return;
        if (state.banned.has(cid)) {
          var bt = { cid: cid, via: via, conn: conn || null, mqtt: via === 'mqtt' ? channel : null };
          hostSendTo(bt, { t: 'join-ack', ok: false, error: 'Você foi removido desta sala.' }, 1);
          return;
        }
        var existingId = state.byCid.get(cid);
        if (existingId && state.players.has(existingId)) {
          // Reconexão (ou troca de rota): mesmo herói, mesmos pontos.
          var p0 = state.players.get(existingId);
          clearTimeout(p0.graceTimer); p0.graceTimer = 0;
          p0.via = via; p0.conn = conn || null; p0.mqtt = via === 'mqtt' ? channel : null;
          if (msg.epoch != null) p0.epoch = Math.max(p0.epoch || 0, Number(msg.epoch) || 0);
          p0.lastSeen = Date.now();
          hostSendTo(p0, { t: 'join-ack', ok: true, id: existingId, code: state.code, resumed: true }, 1);
          fire('player:resumed', { id: existingId });
          return;
        }
        if (state.players.size >= MAX_PLAYERS) {
          var tmp = { cid: cid, via: via, conn: conn || null, mqtt: via === 'mqtt' ? channel : null };
          hostSendTo(tmp, { t: 'join-ack', ok: false, error: 'Sala cheia (40 heróis).' }, 1);
          return;
        }
        var playerId; do { playerId = 'p' + rand(3); } while (state.players.has(playerId));
        var name = String(msg.name || 'Herói').trim().slice(0, 12) || 'Herói';
        var p = { id: playerId, cid: cid, via: via, conn: conn || null, mqtt: via === 'mqtt' ? channel : null,
                  epoch: Number(msg.epoch) || 0, lastSeen: Date.now(), graceTimer: 0 };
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
      // Canal rápido (input/snapshot) não substitui o canal confiável.
      if (via === 'peer' && conn && conn._sdFast) {
        player.connFast = conn;
        if (player.via !== 'peer') { player.via = 'peer'; player.mqtt = null; }
        clearTimeout(player.graceTimer); player.graceTimer = 0;
      } else if (player.via !== via || (via === 'mqtt' && player.mqtt !== channel) || (via === 'peer' && player.conn !== conn)) {
        player.via = via; player.conn = conn || null; player.mqtt = via === 'mqtt' ? channel : null;
        if (via !== 'peer') player.connFast = null;
        clearTimeout(player.graceTimer); player.graceTimer = 0;
      }
      if (msg.t !== 'gone' && msg.t !== 'leave') {
        // Atividade válida pela rota atual cancela a graça: will atrasado
        // ou sweep antigo nunca remove herói que está jogando.
        clearTimeout(player.graceTimer); player.graceTimer = 0;
        player.lastSeen = Date.now();
      }
      if (msg.t === 'route') { /* rota confirmada pelo jogador: já adotada acima */ }
      else if (msg.t === 'stats') { player.rtt = Math.max(0, Math.min(10000, Number(msg.rtt) || 0)); }
      else if (msg.t === 'input') {
        if (msg.seq != null) {
          if (player.lastInputSeq != null && msg.seq <= player.lastInputSeq) return;
          player.lastInputSeq = msg.seq;
        }
        fire('player:input', { id: id, x: clampNum(msg.x), y: clampNum(msg.y) });
      }
      else if (msg.t === 'dash') fire('player:dash', { id: id });
      else if (msg.t === 'avatar') fire('player:avatar', { id: id, avatar: sanitizeAvatar(msg.avatar) });
      else if (msg.t === 'ping') hostSendTo(player, { t: 'pong', ts: msg.ts }, 0);
      else if (msg.t === 'leave') {
        if (msg.epoch == null || (Number(msg.epoch) || 0) >= (player.epoch || 0)) hostRemovePlayer(id);
      }
      else if (msg.t === 'gone') {
        // Will de sessão/rota antiga não derruba a sessão nova.
        var epochOk = msg.epoch == null || (Number(msg.epoch) || 0) >= (player.epoch || 0);
        var channelOk = via !== 'mqtt' || player.via !== 'mqtt' || player.mqtt === channel;
        if (epochOk && channelOk) hostGrace(id);
      }
    }
    function hostGrace(id) {
      var p = state.players.get(id);
      if (!p || p.graceTimer) return;
      fire('player:input', { id: id, x: 0, y: 0 }); // para de andar enquanto reconecta
      var expire = function () {
        var cur = state.players.get(id);
        if (!cur) return;
        var silent = Date.now() - cur.lastSeen;
        if (silent < GRACE_MS) { cur.graceTimer = setTimeout(expire, GRACE_MS - silent + 250); return; }
        hostRemovePlayer(id);
      };
      p.graceTimer = setTimeout(expire, GRACE_MS);
    }
    function hostAcceptPeer(conn) {
      var cid = null;
      if (conn.metadata && conn.metadata.kind === 'fast') conn._sdFast = true;
      conn.on('data', function (msg) {
        if (msg && msg.cid) cid = msg.cid;
        if (msg && msg.t === 'hello-fast') {
          conn._sdFast = true;
          var hid2 = state.byCid.get(cid), hp = hid2 && state.players.get(hid2);
          if (hp) { hp.connFast = conn; hp.lastSeen = Date.now(); }
          return;
        }
        hostOnPlayerMsg(msg, 'peer', null, conn);
      });
      var gone = function () {
        if (!cid) return;
        var id = state.byCid.get(cid);
        var p = id && state.players.get(id);
        if (p && p.connFast === conn) p.connFast = null;
        else if (p && p.conn === conn) hostGrace(id); // pode voltar pelo relay
      };
      conn.on('close', gone);
      conn.on('error', gone);
    }
    function hostClose() {
      if (state.role !== 'host' || state.closing) return;
      var closingState = state;
      state.closing = true;
      var msg = { t: 'room:closed', mid: 'm' + rand(6) };
      hostBroadcast(msg, false);
      // Também em todos os brokers: quem está reconectando/entrando ouve.
      msg.hid = state.hostId; msg.to = '*';
      state.mqtts.forEach(function (m) {
        if (m && m.connected) mqttSend(m, state.base + '/down', msg, 1, false);
      });
      setTimeout(function () { if (state === closingState) hostBroadcast(msg, false); }, 220);
      var mqtts = state.mqtts.slice(), base = state.base, hostId = state.hostId;
      setTimeout(function () {
        mqtts.forEach(function (m) {
          if (m && m.connected)
            m.publish(base + '/pres', JSON.stringify({ hid: hostId, ts: 0, off: 1 }), 1, true);
        });
        setTimeout(function () { teardown(closingState); }, 400);
      }, 300);
      state.role = null; // bloqueia novos comandos enquanto fecha
    }

    /* ================= JOGADOR ================= */
    function playerSend(msg, qos) {
      msg.cid = state.cid; msg.epoch = state.epoch;
      if (state.via === 'peer' && state.conn) {
        // Input/ping vão pelo canal rápido não-confiável: pacote velho não
        // segura o novo. Eventos importantes ficam no canal confiável.
        if (!qos && state.connFast && state.connFast.open) {
          if (buffered(state.connFast) <= 16384) { try { state.connFast.send(msg); } catch (e) {} }
        } else {
          try { if (state.conn.open) state.conn.send(msg); else queuePeer(state.conn, msg); } catch (e) {}
        }
      } else if (state.via === 'mqtt' && state.mqtt) {
        mqttSend(state.mqtt, state.base + '/up', msg, qos || 0, false);
      }
    }
    function deliverEvent(msg) {
      state.lastHostMsg = Date.now();
      fire('evt', msg.data);
    }
    function playerOnHostMsg(msg, via) {
      if (!msg || typeof msg !== 'object') return;
      if (msg.to && msg.to !== '*' && msg.to !== state.cid) return;
      if (state.hostSeen && msg.hid && msg.hid !== state.hostSeen) return;
      if (dedupe(msg)) return;
      state.lastHostMsg = Date.now();
      if (msg.t === 'snap') {
        if (msg.seq != null && msg.seq <= (state.lastSnapSeq || 0)) return;
        state.lastSnapSeq = msg.seq; fire('snap', msg.data);
      } else if (msg.t === 'evt') {
        // Eventos em ordem: se um chegou adiantado (troca de rota), segura
        // um instante esperando o anterior; depois entrega mesmo assim.
        if (msg.seq == null) { deliverEvent(msg); return; }
        if (!state.lastEventSeq) state.lastEventSeq = msg.seq - 1;
        if (msg.seq <= state.lastEventSeq) return;
        if (msg.seq === state.lastEventSeq + 1) {
          state.lastEventSeq = msg.seq; deliverEvent(msg);
          while (state.eventBuffer.has(state.lastEventSeq + 1)) {
            var nxt = state.eventBuffer.get(state.lastEventSeq + 1);
            state.eventBuffer.delete(nxt.seq); state.lastEventSeq = nxt.seq; deliverEvent(nxt);
          }
        } else {
          state.eventBuffer.set(msg.seq, msg);
          clearTimeout(state.eventTimer);
          state.eventTimer = setTimeout(function () {
            var pending = [...state.eventBuffer.values()].sort(function (a, b) { return a.seq - b.seq; });
            state.eventBuffer.clear();
            pending.forEach(function (m) { state.lastEventSeq = Math.max(state.lastEventSeq, m.seq); deliverEvent(m); });
          }, 900);
        }
      } else if (msg.t === 'pong') {
        var sample = Math.max(1, Date.now() - msg.ts);
        state.rtt = state.rtt == null ? Math.round(sample) : Math.round(state.rtt * .65 + sample * .35);
        status({ phase: 'quality', via: state.via, rtt: state.rtt,
                 text: (state.via === 'mqtt' ? 'Rota alternativa' : 'Conexão direta') + ' • ' + state.rtt + ' ms' });
      } else if (msg.t === 'kicked') {
        state.closed = true; state.joined = false; fire('kicked'); teardown(state);
      } else if (msg.t === 'room:closed') {
        state.closed = true; state.joined = false; fire('room:closed'); teardown(state);
      }
    }
    function startPing() {
      clearInterval(state.pingTimer); clearInterval(state.watchdogTimer);
      var tick = function () { if (state.joined && !state.closed) playerSend({ t: 'ping', ts: Date.now() }, 0); };
      state.pingTimer = setInterval(tick, 2500);
      setTimeout(tick, 500);
      // Watchdog: host sumiu (aba fechada, rede caiu) não deixa o jogador
      // preso num controle morto — tenta voltar sozinho, mesmo herói.
      state.watchdogTimer = setInterval(function () {
        if (!state.joined || state.closed || state._reconnecting) return;
        var silent = Date.now() - (state.lastHostMsg || 0);
        if (silent > 9000) playerReconnect('O host parou de responder — tentando reconectar…');
        else if (silent > 5000) status({ phase: 'reconnecting', via: state.via, text: 'Conexão instável — segurando seu herói…' });
      }, 2000);
    }
    function joinSucceeded(res, via, ack, isReconnect) {
      state.joined = true; state.joining = false; state.via = via; state.closed = false;
      state.playerId = res.id; state.hostSeen = res.hid || state.hostSeen;
      state.lastHostMsg = Date.now(); state.reconnectTries = 0;
      playerSend({ t: 'route', mid: 'm' + rand(6) }, 1); // confirma a rota vencedora ao host
      status({ phase: 'joined', via: via,
               text: (isReconnect ? 'Reconectado' : 'Conectado') +
                     (via === 'mqtt' ? ' pela rota alternativa (boa para rede móvel)' : ' direto ao host') });
      startPing();
      if (ack) ack({ ok: true, id: res.id, code: res.code, via: via, resumed: !!res.resumed });
      else fire('net:reconnected', { via: via, id: res.id });
    }

    /* Rota direta WebRTC. token permite cancelar quando outra rota vence. */
    function tryPeerJoin(code, data, timeoutMs, token) {
      return new Promise(function (resolve) {
        var done = false, peer = null, conn = null, fast = null, resendTimer = 0;
        var cleanup = function (keep) {
          clearTimeout(timer); clearTimeout(resendTimer);
          if (!keep) {
            try { if (fast) fast.close(); } catch (e) {}
            try { if (peer) peer.destroy(); } catch (e) {}
            if (state.peer === peer) { state.peer = null; state.conn = null; state.connFast = null; }
          }
        };
        var finish = function (r) {
          if (done) return; done = true;
          cleanup(r.ok);
          resolve(r);
        };
        var timer = setTimeout(function () { finish({ ok: false }); }, timeoutMs);
        if (token) token.cancel = function () { finish({ ok: false, cancelled: true }); };
        try { peer = new Peer(Object.assign({ debug: 0 }, window.SD_PEER_CONFIG || {})); }
        catch (e) { finish({ ok: false }); return; }
        state.peer = peer;
        peer.on('error', function (err) {
          if (done) return;
          if (err && err.type === 'peer-unavailable') finish({ ok: false, notFound: true });
          else if (err && ['network','server-error','socket-error','socket-closed'].indexOf(err.type) >= 0) finish({ ok: false });
        });
        peer.on('open', function () {
          if (done) return;
          conn = peer.connect(peerIdFor(code), { reliable: true, metadata: { kind: 'main' } });
          state.conn = conn;
          var ask = function () {
            try { conn.send({ t: 'join', cid: state.cid, epoch: state.epoch, name: data.name, avatar: data.avatar }); } catch (e) {}
          };
          conn.on('open', function () {
            ask();
            resendTimer = setTimeout(function () { if (!done) ask(); }, 2200);
            // Canal rápido paralelo para input/snapshot (não-confiável).
            try {
              fast = peer.connect(peerIdFor(code), { reliable: false, metadata: { kind: 'fast' } });
              state.connFast = fast;
              fast.on('open', function () { try { fast.send({ t: 'hello-fast', cid: state.cid }); } catch (e) {} });
              fast.on('data', function (msg) { if (state.joined && state.via === 'peer') playerOnHostMsg(msg, 'peer'); });
              fast.on('close', function () { if (state.connFast === fast) state.connFast = null; });
              fast.on('error', function () { if (state.connFast === fast) state.connFast = null; });
            } catch (e) { /* sem canal rápido: usa o confiável */ }
          });
          conn.on('data', function (msg) {
            if (msg && msg.t === 'join-ack' && msg.to === state.cid) {
              if (!msg.ok) { finish({ ok: false, fatal: true, error: msg.error }); return; }
              finish({ ok: true, res: msg, via: 'peer' });
              return;
            }
            if (state.joined && state.via === 'peer') playerOnHostMsg(msg, 'peer');
          });
          var dropped = function () {
            if (!done) { finish({ ok: false }); return; }
            if (state.joined && state.via === 'peer' && !state.closed) playerReconnect('A conexão direta caiu — voltando pela rota alternativa…');
          };
          conn.on('close', dropped);
          conn.on('error', dropped);
        });
        peer.on('disconnected', function () { try { if (!peer.destroyed) peer.reconnect(); } catch (e) {} });
      });
    }

    /* Relay MQTT: brokers sondados EM PARALELO; entra pelo primeiro que
       mostrar a presença do host. token permite cancelar os perdedores. */
    function tryMqttJoin(code, data, timeoutMs, token) {
      return topicBase(code).then(function (base) {
        state.base = base;
        return new Promise(function (resolve) {
          var done = false, chosen = null, clients = [];
          var finish = function (r) {
            if (done) return; done = true; clearTimeout(timer);
            clients.forEach(function (c) { if (c.mqtt !== chosen || !r.ok) c.mqtt.close(true); });
            if (!r.ok && state.mqtt && clients.some(function (c) { return c.mqtt === state.mqtt; })) state.mqtt = null;
            resolve(r);
          };
          var timer = setTimeout(function () { finish({ ok: false }); }, timeoutMs);
          if (token) token.cancel = function () { finish({ ok: false, cancelled: true }); };
          var firstConnectAt = 0;
          var presenceTimer = setInterval(function () {
            if (done) { clearInterval(presenceTimer); return; }
            // Broker conectou e nenhum viu o host: código errado/host offline.
            // Se nenhum broker nem conectou, espera o teto da tentativa.
            if (!chosen && firstConnectAt && Date.now() - firstConnectAt > 6500) {
              clearInterval(presenceTimer); finish({ ok: false, notFound: true });
            }
          }, 500);
          BROKERS.forEach(function (broker, brokerIdx) {
            var mqtt = new MqttClient(broker, {
              will: { topic: base + '/up', qos: 1, retain: false,
                      payload: JSON.stringify({ t: 'gone', cid: state.cid, epoch: state.epoch }) }
            });
            var entry = { mqtt: mqtt, idx: brokerIdx, sawPresence: false, asked: 0 };
            clients.push(entry);
            var ask = function () {
              if (done) return;
              // Pede entrada em todos os brokers em paralelo, sem esperar a
              // presença retida (que pode demorar): o host deduplica pelo
              // cid e a primeira resposta vence.
              mqttSend(mqtt, base + '/up',
                { t: 'join', cid: state.cid, epoch: state.epoch, name: data.name, avatar: data.avatar, mid: 'm' + rand(6) }, 1, false);
              if (++entry.asked < 4) setTimeout(ask, 1800);
            };
            mqtt.on('connect', function () {
              if (!firstConnectAt) firstConnectAt = Date.now();
              mqtt.subscribe(base + '/down', 1);
              mqtt.subscribe(base + '/pres', 1);
              if (state.joined && state.via === 'mqtt' && state.mqtt === mqtt && !state.closed) {
                // Broker reconectou sozinho: reentra com o mesmo cid.
                mqttSend(mqtt, base + '/up',
                  { t: 'join', cid: state.cid, epoch: state.epoch, name: state.joinData.name, avatar: state.joinData.avatar, mid: 'm' + rand(6) }, 1, false);
                status({ phase: 'joined', via: 'mqtt', text: 'Reconectado pela rota alternativa' });
                startPing();
              } else if (!done) {
                setTimeout(ask, 250);
              }
            });
            mqtt.on('message', function (topic, payload) {
              if (topic === base + '/pres') {
                try {
                  var pres = JSON.parse(payload);
                  if (pres.ts && !pres.off) entry.sawPresence = true; else if (pres.off && state.joined && state.mqtt === mqtt &&
                             state.hostSeen && pres.hid === state.hostSeen) {
                    // Host pode ter só oscilado: watchdog/reconexão decide.
                    status({ phase: 'reconnecting', via: 'mqtt', text: 'Host oscilou — tentando segurar a conexão…' });
                  }
                } catch (e) {}
                return;
              }
              if (topic !== base + '/down') return;
              mqttReceive(payload, function (msg) {
                if (msg && msg.t === 'join-ack' && msg.to === state.cid) {
                  if (done) return;
                  if (!msg.ok) { finish({ ok: false, fatal: true, error: msg.error }); return; }
                  chosen = mqtt;
                  state.mqtt = mqtt; state.brokerIdx = brokerIdx; state.via = 'mqtt';
                  finish({ ok: true, res: msg, via: 'mqtt' });
                  return;
                }
                if (state.joined && state.via === 'mqtt' && state.mqtt === mqtt) playerOnHostMsg(msg, 'mqtt');
              });
            });
            mqtt.on('disconnect', function () {
              if (done && state.joined && state.via === 'mqtt' && state.mqtt === mqtt && !state.closed)
                status({ phase: 'reconnecting', via: 'mqtt', text: 'Conexão oscilou — reconectando…' });
            });
            mqtt.connect();
          });
        });
      });
    }

    /* Corrida de rotas: direta primeiro; relay entra em paralelo após
       RELAY_START_DELAY (ou na hora, se a direta falhar). Primeira que
       conectar vence; as outras são canceladas. */
    function raceJoin(code, data) {
      state.epoch = (state.epoch || 0) + 1; // sessão nova invalida wills antigos
      var forceRelay = /[?&]sdrelay=1/.test(location.search) || window.SD_FORCE_RELAY;
      return new Promise(function (resolve) {
        var settled = false, peerToken = {}, mqttToken = {}, relayStarted = false;
        var finish = function (r, final) {
          if (settled) return;
          if (r.ok || r.fatal || final) {
            settled = true;
            setTimeout(function () {
              if (r.via !== 'peer' && peerToken.cancel) peerToken.cancel();
              if (r.via !== 'mqtt' && mqttToken.cancel) mqttToken.cancel();
            }, 350);
            resolve(r);
          }
        };
        var startRelay = function () {
          if (relayStarted || settled) return; relayStarted = true;
          status({ phase: 'joining', via: 'mqtt',
                   text: 'Tentando também a rota alternativa (boa para rede móvel)…' });
          tryMqttJoin(code, data, MQTT_JOIN_TIMEOUT, mqttToken).then(function (r) {
            if (r.ok || r.fatal) finish(r);
            relayDone = true;
            if (!settled && peerDone) finish({ ok: false }, true);
          });
        };
        var peerDone = forceRelay, relayDone = false;
        if (forceRelay) { startRelay(); return; }
        status({ phase: 'joining', via: 'peer', text: 'Conectando direto ao host…' });
        var relayTimer = setTimeout(startRelay, RELAY_START_DELAY);
        tryPeerJoin(code, data, PEER_JOIN_TIMEOUT, peerToken).then(function (r) {
          peerDone = true;
          if (r.ok || r.fatal) { clearTimeout(relayTimer); finish(r); return; }
          if (!relayStarted) { clearTimeout(relayTimer); startRelay(); }
          else if (relayDone && !settled) finish({ ok: false }, true);
        });
      });
    }

    function playerJoin(data, ack) {
      var code = normalizeCode(data && data.code);
      if (!code) { ack && ack({ ok: false, error: 'Código inválido. Confira o código da sala (ex.: ADCE-123456).' }); return; }
      if (state.joining) { ack && ack({ ok: false, error: 'Já estou tentando entrar… aguarde um instante.' }); return; }
      if (state.closing) { ack && ack({ ok: false, error: 'Fechando a sala anterior — tente de novo em um instante.' }); return; }
      if (state.role) teardown();
      state.role = 'player'; state.code = code; state.joining = true; state.joinData = data;
      // Reload/aba descartada: mesmo cid na mesma sala = mesmo herói/pontos.
      var savedCid = null;
      try {
        var saved = JSON.parse(sessionStorage.getItem('sd-player') || 'null');
        if (saved && saved.code === code && saved.cid) savedCid = saved.cid;
      } catch (e) {}
      state.cid = savedCid || ('c' + rand(5));
      try { sessionStorage.setItem('sd-player', JSON.stringify({ code: code, cid: state.cid })); } catch (e) {}
      state.hostSeen = null; state.lastSnapSeq = 0; state.lastEventSeq = 0;
      state.eventBuffer.clear(); state.seenMids.clear(); state.chunks.clear();
      raceJoin(code, data).then(function (r) {
        if (r.ok) { joinSucceeded(r.res, r.via, ack); return; }
        state.joining = false;
        if (r.fatal) { teardown(state); ack && ack({ ok: false, error: r.error }); return; }
        teardown(state);
        ack && ack({ ok: false, error: 'Não consegui alcançar a sala. Confira o código, se o host está com o jogo aberto e a internet dos dois aparelhos, e toque em ENTRAR para tentar de novo.' });
      }).catch(function () {
        state.joining = false; teardown(state);
        ack && ack({ ok: false, error: 'Algo deu errado ao conectar. Toque em ENTRAR para tentar de novo.' });
      });
    }

    /* Reconexão no meio do jogo: mesmo cid = mesmo herói e mesmos pontos.
       Tenta algumas vezes com espera crescente; só desiste no fim, com
       aviso claro e botão de tentar de novo na tela do controle. */
    function playerReconnect(reason) {
      if (state.closed || state._reconnecting || state.role !== 'player') return;
      if (Date.now() - state.lastReconnectAt < 3000) return;
      state._reconnecting = true;
      state.lastReconnectAt = Date.now();
      // Fecha o transporte velho para ele não ressuscitar e roubar a rota.
      var oldMqtt = state.mqtt, oldPeer = state.peer;
      state.mqtt = null; state.conn = null; state.connFast = null; state.peer = null;
      try { if (oldMqtt) oldMqtt.close(true); } catch (e) {}
      try { if (oldPeer) oldPeer.destroy(); } catch (e) {}
      status({ phase: 'reconnecting', via: state.via, text: reason || 'Reconectando…' });
      var data = state.joinData || {};
      raceJoin(state.code, data).then(function (r) {
        state._reconnecting = false;
        if (r.ok) {
          if (data.avatar) { state.joinData.avatar = data.avatar; }
          joinSucceeded(r.res, r.via, null, true);
          if (data.avatar) playerSend({ t: 'avatar', avatar: data.avatar, mid: 'm' + rand(6) }, 1);
          return;
        }
        if (r.fatal) { state.closed = true; state.joined = false; fire('kicked'); teardown(state); return; }
        state.reconnectTries++;
        if (state.reconnectTries < 5 && !state.closed) {
          var wait = Math.min(12000, 2500 * state.reconnectTries);
          status({ phase: 'reconnecting', via: state.via,
                   text: 'Ainda sem alcançar o host — nova tentativa em ' + Math.round(wait / 1000) + 's…' });
          setTimeout(function () { playerReconnect(reason); }, wait);
        } else if (!state.closed) {
          state.joined = false;
          status({ phase: 'lost', via: state.via, text: 'Conexão perdida. Toque em RECONECTAR para voltar com o mesmo herói.' });
          fire('net:lost');
        }
      });
    }

    /* Troca de rede / volta da tela bloqueada: acorda e confere a rota. */
    try {
      var wake = function () {
        if (document.hidden) return;
        if (state.role === 'host') {
          try { if (state.peer && state.peer.disconnected && !state.peer.destroyed) state.peer.reconnect(); } catch (e) {}
          state.mqtts.forEach(function (m) {
            if (m && m.connected)
              m.publish(state.base + '/pres', JSON.stringify({ hid: state.hostId, ts: Date.now() }), 1, true);
          });
        } else if (state.role === 'player' && !state.closed) {
          if (state.joined) playerSend({ t: 'ping', ts: Date.now() }, 0);
          if (state.joined && Date.now() - (state.lastHostMsg || 0) > 7000)
            playerReconnect('Voltando da tela bloqueada — reconectando…');
        }
      };
      document.addEventListener('visibilitychange', wake);
      window.addEventListener('online', wake);
      window.addEventListener('pageshow', wake);
    } catch (e) {}

    /* ================= API compatível com o socket.io ================= */
    return {
      on: function (evt, fn) { (handlers[evt] = handlers[evt] || []).push(fn); },
      emit: function (evt, data, ack) {
        switch (evt) {
          case 'host:create': hostCreate(ack); break;
          case 'host:meta': break; // sem lista pública de salas na versão online
          case 'host:snap':
            if (state.role === 'host') hostBroadcast({ t: 'snap', seq: ++state.snapSeq, data: data }, true);
            break;
          case 'host:event':
            if (state.role === 'host') hostBroadcast({ t: 'evt', seq: ++state.eventSeq, mid: 'm' + rand(6), data: data }, false);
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
                state.banned.add(kp.cid); // reconexão automática não desfaz a expulsão
                hostSendTo(kp, { t: 'kicked', mid: 'm' + rand(6) }, 1);
                var conn = kp.conn, connFast = kp.connFast;
                hostRemovePlayer(data.id);
                setTimeout(function () {
                  try { if (conn) conn.close(); } catch (e) {}
                  try { if (connFast) connFast.close(); } catch (e) {}
                }, 250);
              }
            }
            break;
          }
          case 'host:close': hostClose(); break;
          case 'player:join': playerJoin(data, ack); break;
          case 'player:input': {
            if (state.role !== 'player' || !state.joined || state.closed) break;
            var qx = Math.round(clampNum(data && data.x) * 100) / 100;
            var qy = Math.round(clampNum(data && data.y) * 100) / 100;
            var now = Date.now();
            var minMs = state.via === 'mqtt' ? 50 : 33; // 20 Hz relay / 30 Hz direto
            var flush = function (x, y) {
              state.lastInputAt = Date.now();
              state.pendingInput = null;
              playerSend({ t: 'input', seq: ++state.inputSeq, x: x, y: y }, 0);
            };
            if ((qx === 0 && qy === 0) || now - state.lastInputAt >= minMs) {
              clearTimeout(state.inputTimer); state.inputTimer = 0;
              flush(qx, qy);
            } else {
              state.pendingInput = { x: qx, y: qy }; // latest-wins, nunca perde o vetor final
              if (!state.inputTimer) {
                state.inputTimer = setTimeout(function () {
                  state.inputTimer = 0;
                  if (state.pendingInput && state.joined && !state.closed)
                    flush(state.pendingInput.x, state.pendingInput.y);
                }, minMs - (now - state.lastInputAt));
              }
            }
            break;
          }
          case 'player:reconnect':
            if (state.role === 'player' && !state.closed) {
              state.reconnectTries = 0; state.lastReconnectAt = 0;
              playerReconnect('Tentando reconectar…');
            }
            break;
          case 'player:dash':
            if (state.role === 'player' && state.joined && !state.closed) {
              if (state.pendingInput) {
                clearTimeout(state.inputTimer); state.inputTimer = 0;
                playerSend({ t: 'input', seq: ++state.inputSeq, x: state.pendingInput.x, y: state.pendingInput.y }, 0);
                state.pendingInput = null; state.lastInputAt = Date.now();
              }
              playerSend({ t: 'dash', mid: 'm' + rand(6) }, 1);
            }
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
        if (state.role === 'player' && (state.joined || state.joining)) {
          var leaving = state;
          if (state.joined) playerSend({ t: 'leave', mid: 'm' + rand(6) }, 1);
          state.joined = false; state.closed = true;
          setTimeout(function () { teardown(leaving); }, 300);
          return;
        }
        teardown(state);
      },
      connect: function () { /* transporte sob demanda: nada a fazer */ }
    };
  }

  window.io = function () { return createSocket(); };
  window.SDNet = { normalizeCode: normalizeCode, brokers: BROKERS.map(function (b) { return b.name; }) };
})();
