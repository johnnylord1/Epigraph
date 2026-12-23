# Desempenho do app

Medições e decisões de desempenho fora do first run (dezembro de 2026). O first run está em [first-run-performance.md](first-run-performance.md), com o método de trace e a prova pixel a pixel. A regra é a mesma: otimizar sem mudar nada visível; uma troca que mude o visual precisa de aprovação antes.

## Condições

Os tempos de interface vêm do build de produção no Chromium headless, com o bridge simulado e uma biblioteca grande. Os tempos de layout forçado foram medidos com a CPU 4x mais lenta; a CPU por fluxo, a primeira pintura e a contagem de chamadas, com a CPU normal. Os tempos dos cálculos de novels vêm do Node. As medições foram feitas numa máquina com outros processos rodando: servem para comparar antes e depois, não como valores absolutos. Nada aqui foi medido no executável nativo.

## O que foi corrigido

| Mudança | Commit | Efeito |
|---|---|---|
| A biblioteca só é gravada quando os dados mudam, e com a janela ociosa | `406d18ee9`, `f796abdd9` | Navegar não serializa mais a biblioteca inteira |
| Filtro, ordenação e posição das capas sem trabalho repetido | `6f765553d` | Menos CPU ao abrir e rolar a Biblioteca |
| Medidas de layout feitas depois do layout, não durante a navegação | `60a3391d2` | Layout forçado: Library 396 → 200 ms; Browse na segunda visita 268 → 0 ms |
| Capas em cache continuam válidas quando uma obra abre | `f0c8d654e` | Abrir uma obra não baixa e regrava todas as capas |
| A casca do app continua montada atrás do leitor | `49cc3a344` | Layout forçado ao fechar o leitor: 429–568 → 3–10 ms |
| A página coberta pelo detalhe não é recalculada | `01d78f0d1` | Layout forçado ao abrir o detalhe: 351–449 → 0 ms |
| Fontes da interface embutidas no app | `a295e8e0f` | Primeira pintura 324–420 → 100–168 ms; o app abre sem internet. O instalador cresce cerca de 6 MB |
| Comandos lentos fora da thread da janela | `5cb286084` | Gravar bibliotecas, importar livros e consultar o Docker não bloqueiam mais a thread que pinta a janela |
| Novels: buscas por índice no lugar de comparar todos os pares | `171be9ab4` | Ver a tabela de novels |

CPU da thread principal por fluxo, com a CPU normal:

| Fluxo | Antes | Depois |
|---|---|---|
| Abertura do app | 1.310 ms | 1.055 ms |
| Abrir a Biblioteca | 411 ms | 235 ms |
| Rolar a Biblioteca | 1.541 ms | 1.050 ms |
| Voltar para a Home | 296 ms | 93 ms |
| Biblioteca, segunda visita | 323 ms | 192 ms |

Chamadas ao bridge e à rede por fluxo:

| Fluxo | Antes | Depois |
|---|---|---|
| Abertura do app | 140 | 45 |
| App parado | 38 | 0 |
| Abrir a Biblioteca | 133 | 58 |
| Abrir o detalhe | 161 | 27 |
| Fechar o leitor | 190 | 20 |
| Browse | 55 | 24 |
| Downloads | 22 | 4 |
| Settings | 27 | 5 |

Novels:

| Operação | Antes | Depois |
|---|---|---|
| Normalizar 150 novels com 400 capítulos cada (a cada gravação) | 1.355–1.894 ms | 104–137 ms |
| Adicionar uma novel de 500 capítulos | 9.396 ms | 9 ms |
| Restaurar 15 novels com 3.000 capítulos no total | 274–279 ms | 17–30 ms |

Cada gravação também normaliza uma vez, não duas. O código novo e o antigo deram a mesma saída em 150.000 caminhos, 1.500 estados, 3.000 restaurações e 400 inclusões aleatórias.

## Filas de comandos

O Tauri executa um comando não `async` na thread que move e pinta a janela. Os comandos lentos ficam listados em `src-tauri/src/command_lanes.rs`: cada fila é uma thread que os executa um por vez, na ordem em que a página enviou. A ordem importa porque a página não espera uma gravação terminar para mandar a próxima. Ao fechar, o app espera as filas por um tempo limitado.

Um comando novo que leia ou grave disco, use a rede ou espere um processo deve ser `async` ou entrar numa dessas listas. Um teste confere que todo comando listado está registrado uma vez e não é `async`.

## Custos conhecidos que ficaram

- **Retomar a página no leitor de quadrinhos** ainda força layout (~47 + 32 ms com CPU 4x mais lenta).
- **Busca global:** cada tecla custa 8–31 ms com 2.000 mangás.
- **Grade de capítulos do detalhe de novel** não é paginada.
- **Círculo da troca de tema:** pausar as estrelas durante os 0,9 s economiza ~170 ms de estilo; tirar a transição gradual da cor do texto da casca economiza ~100 ms (CPU 4x mais lenta). As duas mudam o que se vê e não foram aplicadas.
- **Sem medição:** renderização de EPUB e PDF reais, leitor de novels com conteúdo e as filas de comandos no app nativo.
