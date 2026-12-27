# Desempenho do first run

Para o resto do app, veja [app-performance.md](app-performance.md).

Medições e decisões de desempenho das telas do first run (dezembro de 2026). A regra: otimizar sem mudar nada visível. Cada mudança abaixo foi comprovada idêntica pixel a pixel antes de entrar. Uma troca que mude o visual precisa de aprovação antes.

## Como medir

- Servidor de desenvolvimento com o bridge simulado (`pnpm dev`, ou `node node_modules/vite/bin/vite.js --port <porta>`). Chromium headless via Playwright com GPU: `channel: "chromium"`, `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist`. Sem GPU, o Chromium rasteriza em software e os números de pintura não valem.
- Para abrir uma etapa direto, grave antes de carregar a página `localStorage["epigraph-first-run"] = {"version":1,"status":"pending","step":"<etapa>","path":<null|"sync"|"backup"|"fresh">,"cancellable":true}`. Faça isso uma vez por sessão (marque em `sessionStorage`), senão o recarregamento volta para a etapa gravada.
- Trace com `devtools.timeline`, `disabled-by-default-devtools.timeline`, `disabled-by-default-devtools.timeline.invalidationTracking` e `cc`. Some `UpdateLayoutTree`, `Layout`, `Paint` e conte `ProxyMain::BeginMainFrame`. Os eventos `StyleInvalidatorInvalidationTracking`/`LayoutInvalidationTracking` dizem qual elemento invalidou e por quê.
- Prova de identidade visual: pause todas as animações no mesmo instante (`document.getAnimations()` com `currentTime` fixo e `pause()`, mais `pauseAnimations()`/`setCurrentTime()` nos SVG), capture antes e depois da mudança e compare os pixels. O critério é 0 pixel diferente em todos os quadros.
- Repita com `Emulation.setCPUThrottlingRate` 4 para simular uma máquina fraca.

## O que foi corrigido

| Mudança | Onde vale | Efeito medido |
|---|---|---|
| Estrelas do `SkyField`: a intensidade de cada estrela entra num `color-mix` e os keyframes usam números simples (`dd215f715`) | Todas as telas do first run, splash e fundo do app | As estrelas param de recalcular o estilo da tela inteira a cada piscada |
| Cache da leitura das folhas de estilo pelo provider de tema (`840d41ce3`) | Toda troca de tema no app | A troca de tema não varre mais todas as regras CSS |
| `color` próprio no céu do first run (`.ep-sky` e `.first-run-sky`) (`c618ecf4d`) | Todas as telas; só pesa quando o tema muda | A troca de tema não invalida mais as ~220 estrelas por herança |
| Contenção do texto de apoio da etapa de tema (`.theme-lede`: altura fixa de 23 px, `contain: size layout`) (`c618ecf4d`) | Etapa de tema | Cada clique de tema deixa de refazer o layout da página |
| Mock de desenvolvimento semeia a biblioteca de novels com `progress`, `bookmarks` e `history` (`96aebbb55`) | Só no navegador de desenvolvimento | Some o aviso `RESTORE_DESTINATION_CORRUPT` na etapa de sync |
| Pontos SMIL da constelação param com movimento reduzido: `svg.pauseAnimations()` e `setCurrentTime(0)` deixam cada ponto no início da linha, sob a capa central (`d1ec39311`) | Etapa de trackers, só com movimento reduzido (sistema ou ajuste do app) | A regra CSS de movimento reduzido não alcança SMIL; agora nenhum ponto se move nem aparece. Com movimento normal nada muda |
| Mock responde `get_suwayomi_update_lock_status` e a consulta `EpigraphSourceDetails`; `index.html` declara um ícone vazio (`data:,`) (`5a7557353`) | Só no navegador de desenvolvimento e nos testes | Somem os avisos do mock e o 404 de `favicon.ico` em todas as etapas |
| As 17 miniaturas da etapa de tema começam com `content-visibility: hidden` (classe `defer-previews` no trilho) e são liberadas depois do primeiro quadro, enquanto todos os cartões ainda estão com opacidade 0 no atraso da entrada (`aea16e9c7`) | "Começar" da boas-vindas para a etapa de tema | O clique chega ao primeiro quadro em ~342–396 ms com CPU 4x mais lenta, antes ~485–708 ms. Mesmos quadros e mesma animação: nenhum quadro mostra cartão sem miniatura, nem pulando 6 cartões no trilho |
| A boas-vindas que sai fica `position: fixed` na casca escalada (`91e9b5ee7`) | "Começar" da boas-vindas para a etapa de tema | Antes, ao entrar a barra do topo e o stepper da etapa de tema, a boas-vindas caía para a segunda linha da grade durante os 560 ms da saída: descia 60 px e encolhia de 800 para 740 px de altura. Agora some no mesmo lugar, com a mesma escala e o mesmo fade |
| Liberação das miniaturas em duas fases: depois do primeiro quadro só os cartões à vista (e um além de cada borda); os outros 1,8 s depois, quando a entrada já assentou, ou no primeiro toque no trilho (roda, ponteiro, foco ou ‹ ›) (`91e9b5ee7`) | Etapa de tema | Os primeiros quadros rasterizam só o que aparece. Nenhum cartão visível fica sem miniatura |
| A casca da boas-vindas só põe o próprio `data-theme="nocturne"` quando o app não está em Nocturne puro (outro tema, tema salvo ou destaque/fonte de título definidos inline na raiz). Ela observa a raiz com um `MutationObserver` | "Começar" da boas-vindas para a etapa de tema | Com o app em Nocturne, tirar o atributo no clique fazia o navegador recalcular todos os ~3.300 tokens de tema de todo o fluxo dentro da tarefa do clique. Sem diferença de estilo: 302 elementos × 2.806 propriedades comparados com e sem o atributo, 0 diferenças. Mediana de 6 cliques, sem limitar a CPU: estilo de 25,4 para 13,7 ms, tarefa do clique de 56,4 para 39,4 ms |
| A etapa seguinte à boas-vindas monta um quadro depois do clique em "Começar": `requestAnimationFrame` e depois `setTimeout(0)`. Nesse quadro a boas-vindas já começa a sair (`25f079cc0`) | "Começar" da boas-vindas para a etapa de tema | Com CPU 4x mais lenta, mediana da tarefa do clique de 37,8 para 19,3 ms, e a tarefa mais longa de ~40 para ~24 ms (traces pareados). O trabalho total não muda: só sai do clique. A entrada da etapa de tema tem as mesmas animações, quadro a quadro, e a tela assentada tem 0 de 1.024.000 pixels diferentes. Com movimento reduzido, a etapa monta na mesma tarefa, como antes |
| Céu e estrelas param quando a janela está minimizada ou escondida na bandeja. O `App.svelte` grava `data-epigraph-out-of-sight` na raiz a partir de `isMinimized()`/`isVisible()` da janela Tauri (ou `document.hidden`), nos mesmos eventos em que o Rust ajusta a memória do WebView. O CSS põe `animation-play-state: paused` nas luzes do first run e nas estrelas do `SkyField` (`f7c1a0f62`) | First run, splash e fundo do app, só fora da vista | O WebView2 mantém `document.hidden` falso com a janela minimizada, então as animações seguiam rodando. Agora elas param onde estavam e continuam do mesmo ponto quando a janela volta. Com a janela visível nada muda |

Etapa de tema, por clique num tema (máquina rápida, GPU):

| | Antes | Depois |
|---|---|---|
| Layout | 23–29 ms | 2 ms |
| Recálculo de estilo | 560 ms (somado na sequência medida) | 408 ms |
| Quadros lentos | 29–32 | 6–13 |
| Layout com CPU 4x mais lenta | 171–256 ms | 9–13 ms |

O que sobra no clique (cerca de 500 ms com CPU 4x mais lenta) é o recálculo de estilo da página inteira (~1.284 elementos), porque o tema troca variáveis CSS na raiz. Reduzir isso exigiria mudar o efeito visual da troca de tema.

## Estado de cada etapa

Repouso de 2 s, 1280×800, GPU, após a troca de tema. Nenhuma etapa tem quadro acima de 17 ms.

| Etapa | Trabalho em repouso | Observações |
|---|---|---|
| Tema | ~12 quadros/s de estilo (ver abaixo) | Corrigida acima |
| Entrada | estilo ~122 ms em 2 s | 34 capas maiores que o tamanho exibido, sem custo medido (ver abaixo) |
| Sync | estilo ~154 ms, layout ~18 ms, pintura ~12 ms | Animações `sync-wp-*`, `fr-spin`, `sync-indeterminate` |
| Backup | estilo ~164 ms, layout ~18 ms, pintura ~13 ms | `backup-scan` e 8× `backup-fly` |
| Fontes | estilo ~131 ms | — |
| Trackers | layout ~1,2 ms em todo quadro (~73 ms/s) | Ver abaixo |
| Descobrir | estilo ~134 ms | 672 elementos |
| Concluído | estilo ~133 ms | `complete-breathe` |

Transições (clique no botão principal, 2 s de trace): nenhum quadro acima de 50 ms em máquina rápida. A pior era o "Começar" da boas-vindas, que monta a etapa de tema (ver abaixo). Com CPU 4x mais lenta, os piores quadros ficam entre 133 e 300 ms.

## Custos conhecidos que ficaram

- **Quadros de repouso a ~12 por segundo.** Em todas as etapas, o Chromium roda um quadro principal cerca de 12 vezes por segundo e recalcula o estilo das ~220 estrelas (~1,3 ms por quadro, ~1,5% de um núcleo). Só acontece com as luzes que derivam (`.first-run-sky i`) e as estrelas do `SkyField` animando juntas: pausar qualquer um dos dois zera os quadros. Não reproduz numa página isolada com os mesmos elementos. Testados sem efeito: `transition: none`, `filter: none`, `contain: strict`, `will-change`, `isolation` e keyframes só de opacidade. A causa é interna do Chromium.
- **Ponto da constelação na etapa de trackers.** O `<animateMotion>` SMIL que leva o ponto pela curva marca o círculo para layout em todo quadro ("SVG resource invalidated"), ~1,2 ms por quadro. Testados: contenção de layout no SVG e no contêiner (sem efeito) e CSS `offset-path` com `offset-distance` (troca o layout por um recálculo de estilo do mesmo tamanho, porque toda animação CSS no thread principal arrasta o estilo das estrelas). Fica como está.
- **Capas grandes na etapa de entrada.** As capas têm 400×600 e aparecem a no máximo ~73×105 px (1280×800; a casca escala até 1,6x). Medido com cópias de 240×360 trocadas na rede: nenhum ganho. São os mesmos arquivos da parede da boas-vindas, que já estão decodificados quando a etapa abre. Com as originais, o trace da entrada e das trocas de cena não tem nenhuma decodificação; com as cópias aparecem 10–16 ms de decodificação extra. A tarefa mais longa, o trabalho total e a pintura ficam dentro do ruído, sem quadro perdido. As capas ficam como estão.
- **Miniaturas da etapa de tema.** Limite superior medido escondendo o conteúdo das miniaturas (`.mini-library-preview > *`), CPU 4x mais lenta, clique num tema: a tarefa mais longa cai ~50 ms (260–321 para 213–256 ms) e a pintura e o commit ~30–50 ms cada, mas o trabalho total quase não muda (1.492–1.664 para 1.415–1.660 ms). Reescrever as miniaturas como um elemento só arriscaria a identidade visual por um ganho pequeno. Ficam como estão.
- **Recálculo de estilo durante o círculo do tema.** É o que mais pesa num clique de tema: ~33 recálculos em ~1,1 s, o primeiro ~220 ms em 1.310 elementos e depois 35–57 ms em 400–466 elementos por quadro (CPU 4x mais lenta). As invalidações vêm das animações das estrelas do `SkyField` (~850 por classe `d0`/`d1`/`d2`), das letras da descrição (`theme-lede-char`, 254) e dos cartões (`theme-slab`, 165). Em repouso as estrelas ficam no compositor (sem `compositeFailed`) e a etapa de tema faz 1 recálculo a cada 2 s. Dentro da view transition elas voltam ao thread principal. Variantes medidas (3 rodadas, CPU 4x, ~860–975 ms de estilo como está): sem a view transition o recálculo continua (~840–956 ms), então o círculo não é a causa; sem a transição de `color` de 0,8 s do `.first-run-shell`, herdada por toda a etapa, ~−100 ms de estilo; com as estrelas pausadas, ~−170 ms de estilo e ~−250 ms de thread ocupado; sem as animações das letras ou dos cartões o estilo não muda, e sem as dos cartões a pintura cai de ~127 para ~64 ms. Nenhuma dessas variantes rende igual: o texto que herda a cor do shell trocaria de cor na hora, e as estrelas parariam de piscar durante o círculo. Por isso nenhuma foi aplicada sem aprovação.
- **`RESTORE_BOOKS_STORAGE_UNAVAILABLE` na etapa de sync.** Esperado fora do Tauri: os livros só existem no armazenamento do desktop.
- **"Começar" da boas-vindas.** Com o app em Nocturne, a tarefa do clique já não recalcula os tokens de tema (tabela acima). O clique monta a etapa de tema inteira na mesma tarefa (~13 ms de DOM, ~23 ms de estilo em 1.347 elementos, ~8 ms de layout em máquina rápida). Depois, a montagem passou a rodar um quadro depois do clique, enquanto a boas-vindas já sai (tabela acima); o que saiu dela foi o estilo das miniaturas, adiado até o primeiro quadro (tabela acima). Com CPU 4x mais lenta, a tarefa do clique caiu de 375–552 ms para 265–315 ms, e a liberação das miniaturas (130–181 ms) roda depois do primeiro quadro, antes de qualquer cartão aparecer aos 350 ms. `content-visibility: auto` permanente foi descartado: deixava miniaturas em branco por alguns quadros ao pular vários cartões no trilho. O resto do travamento é da GPU, não do thread principal: compilação de shaders. Na primeira vez, o processo de GPU compila 28 programas novos para desenhar a etapa de tema (`D3DCompile`, ~210–230 ms em threads de fundo), e a thread principal da GPU fica ~165–175 ms esperando por eles (`Program::MainLinkLoadEvent::wait`). Por isso o raster soma 200–260 ms no primeiro clique e 45–60 ms depois, e o primeiro clique entrega ~40 quadros onde o segundo entrega ~96. Não é um efeito só: desligar o desfoque do céu, a máscara do trilho, o filtro dos cartões, o 3D da entrada, os blend modes, o grão ou o desfoque do título, um por vez ou todos juntos, deixa o clique na mesma faixa, porque cada efeito tira só alguns dos 28 programas. O cache de shaders fica no perfil do WebView2 (`dev.epigraph.app\EBWebView` no app instalado, `Epigraph-dev\WebView2` no build de desenvolvimento). Num perfil persistente do Chromium, a segunda abertura já não compila nada e o clique fica em 53–54 ms de raster. O custo cai só na primeira abertura num computador, ou depois que o driver de vídeo ou o runtime do WebView2 trocam e invalidam o cache. Gravações e testes em navegador novo, como os GIFs, sempre pegam esse caso frio. Desenhar a etapa de tema escondida antes do clique só para compilar os shaders foi descartado.

## Instalação nova no app de verdade (2026-12-27)

Medido no app compilado, com perfil novo e mouse real. Nada disso aparece no servidor de desenvolvimento.

- **As boas-vindas não esperam o servidor de quadrinhos.** Antes, o app perguntava ao servidor se a biblioteca estava vazia, e na primeira vez ele leva segundos para subir. Agora o Rust olha o disco antes de criar qualquer arquivo (`untouched_install.rs`): sem nada nas pastas do perfil, a instalação é nova e o first run abre direto. O aviso de servidor sem resposta só aparece depois de 60 s de silêncio.
- **O que a placa de vídeo compila fica fora da vista.** `FirstRunEffectWarmup` desenha as boas-vindas escondidas e as 8 amostras mais lentas antes de a tela de abertura sair (no máximo 6 s). As outras esperam a entrada terminar. Depois vêm o ensaio de Tema e Seus dados, e por fim o da Biblioteca (`FirstRunLibraryRehearsal`), em qualquer etapa parada.
- **Como achar um efeito que falta.** Apague `ShaderCache`, `GPUPersistentCache`, `Default/GPUCache`, `Default/DawnGraphiteCache` e `Default/DawnWebGPUCache` do perfil de teste (nunca o do app instalado) e grave um trace por CDP com `disabled-by-default-skia.shaders` e `disabled-by-default-skia.gpu`. Cada `createGraphicsPipeline` traz o nome do efeito, e o `addRenderPass` longo logo depois é a travada. Um mesmo efeito tem programas diferentes sozinho (`x1`), junto de um ícone (`x4`) e dentro de uma moldura arredondada; a amostra precisa repetir o caso.
- **O ensaio da Biblioteca sai em partes.** Com tudo no mesmo quadro ele parava as boas-vindas por 533 ms; agora entra uma parte a cada poucos quadros e a pior pausa é 167 ms, a de um único programa.
- **O ensaio da Biblioteca cobre também o que vem depois.** Ele inclui a barra de progresso na capa (quem sincroniza já chega com leitura em andamento), a capa quando o ponteiro sai e a primeira visita ao Explorar. Medido com cache de vídeo vazio: "Abrir biblioteca" de 217 para 50 ms, Início de 83 ms para nenhum quadro lento, Explorar de 200 para no máximo 33–50 ms. Downloads ainda para ~130 ms na primeira visita de cada instalação.
- **Nenhum trabalho trava a tela.** Em Preparar, cada instalação entra numa fila e o resto da tela segue livre. Em Biblioteca, os títulos populares são buscados na etapa anterior e aparecem fonte por fonte; as escolhas entram numa fila, e Concluir só espera se algo ainda estiver sendo salvo.

O que não dá para reduzir daqui: na primeira abertura num computador, o WebView2 leva de 3 a 4,6 s para criar o próprio perfil, antes de existir uma página.

## Movimento do ponteiro

O puxão magnético dos botões saiu em `bf17a9ffd`, e nenhum elemento de `src` usa mais `data-tilt` ou `data-spotlight`. O `pointerEffects` (`src/lib/motion/motion.ts`) ainda ouvia `pointermove` e `pointerout` no app inteiro para esses atributos, fazendo dois `closest()` sem resultado a cada movimento. Esses ouvintes saíram; ficou só o `pointerdown` das ondas de clique e dos sublinhados de campo. Nada é escrito por movimento do ponteiro.

## Troca de tema rápida

O círculo que espalha o tema a partir do clique (`revealThemeChange` em `src/lib/motion/motion.ts`) roda uma view transition por vez. Uma escolha feita durante um círculo encerra esse círculo na hora: o tema dele entra inteiro. Em seguida a nova escolha cresce a partir do próprio clique. Antes, escolhas feitas nos 900 ms de um círculo trocavam o tema sem animação. View transitions empilhadas na velocidade do clique já derrubaram o renderer do WebView2, por isso nunca correm duas juntas. Com movimento reduzido a troca continua instantânea.

## Servidor de desenvolvimento travado

Uma vez, depois de `pnpm build`, o Vite ficou preso na inicialização (CPU alta, porta nunca aberta, log vazio). O perfil mostrou o chokidar varrendo `src/paraglide` (~235 mil `stat`; são 3.558 arquivos de mensagens em 5 idiomas). Depois de uma execução que recriou `node_modules/.vite/deps`, a inicialização normal voltou a levar 9–12 s. Se acontecer de novo, apague `node_modules/.vite` e inicie outra vez. A configuração do Vite não foi alterada.
