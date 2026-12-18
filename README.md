# SUPER DUPER ONLINE — Batalha de Perguntas

Versão online do SUPER DUPER: qualquer pessoa, com a própria internet, de
qualquer lugar, entra pelo navegador — sem servidor contratado e sem conta
em hospedagem. Basta publicar esta pasta como página estática (HTTPS) e
compartilhar o link.

## Como funciona

- Um aparelho cria a sala (**CRIAR SALA (HOST / TV)**) e vira a autoridade da
  partida (física, colisões, power-ups e pontos rodam nele, como na versão
  local).
- A tela do host mostra **QR Code, link e código** (`ADCE-123456`).
- Os jogadores abrem o link no celular, digitam o nome e conectam **direto
  ao host** via WebRTC (DataChannel). A sinalização inicial usa o broker
  público gratuito do PeerJS; o jogo em si é ponto a ponto.
- Tudo do jogo foi preservado: menu, sala de espera, joystick + dash,
  personalização do herói, editor de projetos/perguntas, temas, cenários,
  power-ups, Modo Caos, pódio, sons e a música-tema.

## Limitações honestas

- O host precisa **manter a aba do jogo aberta** durante a partida; se fechar,
  a sala fecha para todos.
- Algumas redes (NAT muito rigoroso, Wi-Fi de empresa/escola) podem bloquear
  a conexão direta entre aparelhos. O PeerJS inclui servidores TURN públicos
  que contornam a maioria dos casos, mas não é garantia total.
- A latência depende da internet e da distância de cada jogador até o host.
- Sem servidor central, **não há lista pública de salas**: a entrada é por
  link, QR Code ou código compartilhado pelo host.

## Estrutura

- `index.html`, `css/style.css`, `js/app.js` — o jogo (mesmo da versão local)
- `js/net.js` — transporte WebRTC (substitui o Socket.IO; mesma API interna)
- `js/vendor/peerjs.min.js`, `js/vendor/qrcode.js` — bibliotecas embutidas
  (PeerJS 1.5.5 e qrcode-generator 1.4.4), sem CDN
- `assets/` — logo, ícones, caras/, chapeus/, cenas/ e `tema.mp3`
  (recomprimido de 320 kbps para 128 kbps para a página carregar leve)

A versão local (mesma rede Wi-Fi, com `server.js` Express + Socket.IO e o
programa Windows) continua existindo separada e não foi alterada.
