# SUPER DUPER ONLINE — Batalha de Perguntas

Versão online do SUPER DUPER: qualquer pessoa, com a própria internet, de
qualquer lugar, entra pelo navegador — sem servidor contratado e sem conta
em hospedagem. Basta publicar esta pasta como página estática (HTTPS, ex.:
GitHub Pages) e compartilhar o link.

## Como funciona

- Um aparelho cria a sala (**CRIAR SALA (HOST / TV)**) e vira a autoridade da
  partida (física, colisões, power-ups e pontos rodam nele, como na versão
  local).
- A tela do host mostra **QR Code, link e código** (`ADCE-123456`).
- Os jogadores abrem o link no celular, digitam o nome e entram. A conexão
  é **híbrida, com troca automática de rota**:
  1. **Rota direta (WebRTC/PeerJS)** — a mais rápida, tentada primeiro.
  2. **Rota alternativa (relay MQTT sobre WSS em brokers públicos
     gratuitos)** — entra sozinha quando a rede bloqueia a conexão direta,
     o que é comum com **celular roteando internet, dados móveis e NAT
     rigoroso**. O host escuta nas duas rotas ao mesmo tempo.
- Se a conexão cair no meio do jogo, o herói **reconecta sozinho** pela
  rota alternativa e volta para a mesma sala, com os mesmos pontos.
- Um selo no canto da tela mostra a rota usada e a latência
  (⚡ direta / 🛰️ rota alternativa).
- Tudo do jogo foi preservado, nas proporções do projeto original: menu,
  sala de espera, joystick + dash, personalização do herói, editor de
  projetos/perguntas, temas, cenários, power-ups, Modo Caos, pódio, sons e
  a música-tema.

## Limitações honestas

- O host precisa **manter a aba do jogo aberta** durante a partida; se fechar,
  a sala fecha para todos.
- A rota alternativa depende de **brokers públicos gratuitos** (EMQX e
  HiveMQ). Eles são feitos para testes e uso leve: funcionam bem para uma
  partida entre amigos, mas não há garantia de disponibilidade nem de
  desempenho — se os dois caírem, só a rota direta funciona. O tráfego do
  jogo é pequeno (snapshots enxutos, ~10x/s no relay) para respeitar esse
  uso. O tópico da sala é derivado de um hash do código, mas quem tiver o
  código da sala pode entrar — compartilhe só com quem vai jogar.
- Na rota alternativa a latência é maior que na direta (o tráfego passa
  pelo broker); o jogo continua jogável, e o selo de conexão mostra os ms.
- Sem servidor central, **não há lista pública de salas**: a entrada é por
  link, QR Code ou código compartilhado pelo host.

## Estrutura

- `index.html`, `css/style.css`, `js/app.js` — o jogo (mesmo da versão local)
- `js/net.js` — transporte híbrido WebRTC + relay MQTT (mesma API interna
  do Socket.IO; cliente MQTT mínimo embutido, sem biblioteca extra)
- `js/vendor/peerjs.min.js`, `js/vendor/qrcode.js` — bibliotecas embutidas
  (PeerJS 1.5.5 e qrcode-generator 1.4.4), sem CDN
- `assets/` — logo, ícones, caras/, chapeus/, cenas/ e `tema.mp3`
  (recomprimido de 320 kbps para 128 kbps para a página carregar leve)

A versão local (mesma rede Wi-Fi, com `server.js` Express + Socket.IO e o
programa Windows) continua existindo separada e não foi alterada.
