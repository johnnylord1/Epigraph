# Relatório de Bugs e Problemas — Epigraph Desktop

[Matriz funcional](functional-audit.md) · [Guia do usuário](user-guide.md) · [Melhorias e dívidas](improvement-report.md)

[Evidências de verificação por execução e artefato](verification-evidence.md).

## Pendências e problemas conhecidos — 23/12/2026 (pós-merge `f18b3823e`)

Registro dos problemas observados, lacunas conhecidas e validações ainda pendentes após o merge da PR #2 (`54e87d937`, redesign nativo + integrações `integration/dot-20261219` e `integration/dot-android-20261219`) e dos merges de `docs/trim-desktop-agent-rules` (`4c597379d`) e `redesign/comments-sign-in` (`f18b3823e`).

### Problemas observados e lacunas de interface

- **Datas de capítulos cortadas (corrigido em 24/12/2026):** datas de outros anos ficavam truncadas nas listas de quadrinhos e novels (por exemplo, `"11 de abr. c"`). A coluna tinha de 60 a 80 px úteis e a data mais longa em português pede 115 px; agora tem 120 px (`src/components/shared/SeriesDetailV3Shell.svelte`). Coberto por `SeriesDetailV3Shell.browser.test.ts` em 1000, 1280 e 1600 px, em português e inglês. Conferido também no app compilado, em português, em três obras.
- **Limpeza de sessões dos comentários sem botão na interface (`reader_comments_clear_sign_ins`):** o comando Rust (`src-tauri/src/reader_comments_webview.rs`) e a função de bridge `clearReaderCommentsSignIns` (`src/lib/bridge/readerComments.ts`) estão implementados e cobertos por testes, mas ainda não há um botão nas Configurações ou no painel de comentários para o usuário encerrar todas as sessões salvas de uma vez. Até lá, o logout precisa ser feito na própria página de comentários.
- **Envio real de capas do Discord depende de `uguu.se` (`src-tauri/src/discord_cover.rs`):** quando nenhum endpoint alternativo está configurado, o envio real de capas do Discord Rich Presence depende da disponibilidade do host externo `uguu.se`. Os dois testes unitários (`uses_uguu_when_no_custom_upload_endpoint_is_configured` e `accepts_uguu_https_response_with_3h_expiration`) foram desacoplados do DNS externo.
- **Fechamento silencioso intermitente na abertura (não reproduzido):** em uma abertura com duas instâncias compiladas isoladas, ambas fecharam logo em seguida sem erro registrado no Windows. Não se repetiu em 3 reaberturas consecutivas; manter sob observação.
- **Login dos comentários não persiste no Android:** o painel do leitor Android usa um perfil de navegação temporário, apagado ao fechar, enquanto o Desktop mantém a sessão. Há um rascunho não integrado e não testado com login salvo e opção de sair.
- **Higiene técnica pendente (sem impacto funcional direto):**
  - Aviso Svelte `binding_property_non_reactive` em `src/components/pages/Library.svelte` (`bind:this={sectionPanels.books}` e `bind:this={sectionPanels.comics}`).
  - Os dados simulados do modo navegador (`src/lib/bridge/mocks/`) ainda usam títulos/capas reais em alguns pontos, em desacordo com `AGENTS.md`.

### Limitações conhecidas de protocolo e comportamento

- **Empate de posição de leitura:** desde 24/12/2026 vence a posição mais avançada do livro; só entre posições com o mesmo percentual o relógio decide, e uma reexportação passiva sem o relógio original ainda pode trocar qual das duas fica. O percentual é o mesmo nos dois casos.
- **Retomada de restauração após reiniciar o app:** cancelar e tentar novamente na mesma tela já retoma de onde parou (`bd20dcfa5`), mas não há retomada durável após fechar e reabrir o aplicativo (precisaria distinguir uma restauração interrompida de uma nova restauração intencional).

- **Âncoras fora da raiz do site:** o sync distingue endereços pelo `#` apenas quando o resto é a raiz (`/#/titles/…`). Dois capítulos em `/pagina#a` e `/pagina#b` ainda dividem o mesmo registro.

### Validado no emulador em 23/12/2026

Emulador Android com uma instância isolada do Desktop, pareados por deep link:

- Remover e readicionar quadrinhos nos dois sentidos (0,2–1,7 s), com os capítulos lidos preservados dos dois lados.
- Duas obras de uma fonte com endereços que só mudam depois do `#` sincronizando como registros separados; atualização de um celular que já tinha as duas misturadas; celular antigo com Desktop novo sem perder obra no computador.
- Marcar capítulos como não lidos no celular chega ao computador.
- Livro importado no celular chega com o `byteSize` do arquivo; progresso de 0% é enviado e o PDF reabre na página 1.
- PDF aberto pelo sumário na página certa.
- Rotação no PDF contínuo: o teste encontrou o progresso avançando uma página ao girar. Corrigido em `PdfContinuousView.kt` e conferido com quatro rotações seguidas.
- Página do livro aberta no celular (24/12/2026): não percebia a posição que chegava pelo sync, e "Continuar" gravava o ponto antigo por cima do mais novo. Corrigido em `LocalBookDetailsController.kt`; a tela passou a acompanhar a posição e "Continuar" abriu na mais recente, sem voltar atrás em nenhum lado. Conferido com o Desktop compilado e isolado: PC avançando e voltando páginas com a tela aberta no celular, e celular avançando com o PC acompanhando.

### Validações ainda pendentes em ambiente real

- **Celular Android real + Desktop atual:** repetir no aparelho os itens validados no emulador e o pareamento por QR e por PIN (até agora só por deep link via `adb`; o emulador não encontra o computador na rede).
- **Dois PCs reais na rede (Wi-Fi):** as medições de sincronização de quadrinhos em 0,7–1,6 s nos dois sentidos foram feitas com duas instâncias isoladas no mesmo computador.
- **Android (emulador / aparelho):**
  - `PdfContinuousViewTest` exige Java 21 e só roda localmente; o CI usa Java 17 e o pula.
  - Cobrir testes de ciclo de vida de onboarding, acesso a arquivos, religação e pausa de EPUB.
- **Desktop (app compilado):**
  - Validar troca de pasta de downloads com a fila ativa no Suwayomi real.
  - Validar interrupção e reabertura do app durante uma restauração com perfil descartável.
  - Conferir no executável compilado o ajuste final da animação da etapa de Backup e fazer conferência no WebView2 em 800×600 e temas claros nas telas fora do first-run.

## Revalidação do primeiro acesso — 02/09/2026 (em andamento)

Os totais históricos abaixo não certificam o novo first-run. Na build limpa
baseada em `583af8d`, o cadastro do repositório de extensões falhou porque o pacote Windows
ainda incluía Suwayomi 2.1.1867, incompatível com o índice atual `.pb`.
A correção candidata empacota o JAR 2.3.2243 permitido no manifesto, mantendo
Java 21 e os bloqueios do updater. Não foi criado um catálogo ou instalador
de extensões paralelo.

Repetido pelos controles visíveis em outro perfil MAIN descartável: seleção
de tema, bloqueio de avanço sem dependências, cadastro do endereço GitHub,
catálogo com 1.394 extensões, rejeição de cadastro duplicado e persistência
do tema, etapa e repositório após reabrir o app e reiniciar o Suwayomi. Cadastrar
só o repositório continua sem liberar o avanço. Após confirmação explícita,
Source L 1.4.10 foi instalada pelo catálogo: uma extensão instalada, 27 fontes
confirmadas por consulta somente de leitura e avanço liberado pela interface.
Isso não substitui o cenário separado de instalação por APK local.

Passaram 9 testes do preparador, 20 do updater, 27 contratos de certificação
Suwayomi e 17 testes de transporte/compatibilidade/fontes. A criação real em
diretório vazio e sua repetição também passaram. A revisão do empacotamento
foi aprovada após corrigir o comando local e a detecção de Java incompleto.

Na etapa seguinte, foi reproduzido um painel de trackers vazio: o primeiro
acesso selecionava a aba sem inicializar seu conteúdo lazy. A correção reutiliza
`ensurePaneHydrated`, com teste real de Settings que falhou antes e passou
depois. Passaram 48 testes relacionados e 6 testes browser de Settings;
revisão independente sem bloqueadores neste incremento. A nova build nativa
confirmou os serviços visíveis e a navegação de ida/volta. Source L persistiu após
reinício completo. Na sequência passaram 1.310 testes unitários (4 ignorados)
e 57 testes browser; Svelte sem erros e com 54 avisos de CSS preexistentes.

A descoberta embutida ainda apresentou um problema visual: seu cabeçalho
fixo ocupa o topo da janela, cobrindo o header do wizard e duplicando controles.
A correção e o reteste desse limite de composição estão em andamento; os
totais anteriores não certificam esse cenário, que ainda não tinha cobertura.

Pendente: conclusão do setup, readers, backups/exports, integração autenticada
dos trackers e regressão de atualização de perfis existentes. A revisão estática
apontou uma hipótese de bloqueio ao adicionar o primeiro quadrinho sem
atualizar o snapshot da Library, além de perda da aba Novels na retomada;
ambas ainda precisam de reprodução e correção nesta jornada. Não há commit
final nem aprovação do release.

## Resumo executivo

- Funcionalidades analisadas: 63.
- Funcionando: 28; funcionando parcialmente: 5; quebradas: 0.
- Somente interface: 0; implementadas mas inacessíveis: 1; não implementadas: 0.
- Não foi possível testar: 9; dependem de configuração ausente: 5; dependem de serviço externo: 15.
- Bugs registrados: **8** — todos resolvidos após revalidação.
- O gate Svelte/TypeScript passou com 0 erros e 0 warnings em 21/07/2026. Os riscos abertos estão registrados como melhorias de certificação, acessibilidade, integrações e desempenho, não como bugs reproduzidos.

Nenhum bug de severidade Crítica ou Alta foi reproduzido no caminho do usuário. Isso não significa ausência de risco: vários fluxos nativos e externos ficaram bloqueados pelas limitações registradas na auditoria.

## BUG-007 — Restore não provisiona dependências nem materializa toda a Library

**Severidade:** Alta
**Prioridade sugerida:** P0
**Status:** Resolvido
**Área:** Settings > Storage / Backup

O planner identificava repositórios, extensões e plugins ausentes, mas os
classificava como bloqueio e a execução nunca os provisionava. O export de
manga também omitia os stores, o ZIP do LNReader seguia pelo caminho de manga e
o resultado podia terminar sem as obras esperadas na Library.

A execução agora mostra as dependências encontradas e, após aprovação
explícita, restaura-as de forma aditiva, atualiza catálogos e provisiona o que
está disponível antes da Library. Sources sem extensão continuam com o ID
original; apenas **Skip** as remove. O backup unificado grava stores de manga,
Mihon campo 106 é interpretado quando existe, e o fluxo LNReader possui detecção
e execução próprias. Falhas não recuperáveis não apagam repositórios ou dados.

## BUG-008 — Link comum de repositório falha em Browse > Sources

**Severidade:** Média
**Prioridade sugerida:** P1
**Status:** Resolvido
**Área:** Browse > Sources

O campo pedia um link de repositório, mas o runtime aceitava somente a URL do
índice. Páginas como `https://github.com/<owner>/extensions` falhavam e a
rotina de salvamento podia remover stores atuais antes de confirmar o novo.

Links raiz, tree e blob válidos do GitHub agora são convertidos para o índice
raw canônico; URLs diretas continuam aceitas. A atualização adiciona primeiro
e remove por último, preservando a configuração anterior caso a inclusão falhe.
Em 01/09/2026, o fluxo visual converteu a página raiz do repositório para
`https://raw.githubusercontent.com/<owner>/extensions/repo/index.pb`, carregou
1.394 extensões e preservou o store após reiniciar o Suwayomi.

### Limitação de fronteira Core/Mobile

O relatório desktop ainda não deve declarar certificação completa em aparelho
físico. A bridge profile-scoped já materializa mais de 600 obras, categorias,
capas, detalhes, capítulos e páginas no mobile; progresso, categorias e leitura
offline foram confirmados em um emulador pareado com o perfil real. Permanecem
como evidência ambiental um aparelho físico, uma mudança real no inventário de
extensões e a recuperação da porta padrão após restart do Windows. Isso não é
uma falha comprovada da UI desktop, do Core ou do Syncd já testado.

## Ambiente utilizado

- Windows 11 Pro 10.0.26200 x64.
- Node.js 25.2.0, pnpm 10.33.0, Rust/Cargo 1.94.1.
- Svelte 5, Vite 5.4.21, Tauri v2 e WebView2.
- Branch `main`, commit inicial `2acec71a5e332eb24898f01fbe99742f068169eb`, em 18/07/2026.
- Execução em cópia temporária do worktree vivo; perfil persistente não modificado.
- Suwayomi, trackers, Hardcover, Discord, FlareSolverr e updater sem configuração de sucesso disponível.

## Classificação

- Severidade: Crítica, Alta, Média ou Baixa.
- Prioridade: P0, P1, P2 ou P3.
- Status usado nos bugs: Confirmado ou Resolvido. Hipóteses são explicitamente marcadas como tal.

### Revalidação após o Marco 63

- `BUG-001`: resolvido com inventário de 2.675 component tokens ativos, família Syncd 98/98 e alias de divisor ligado a um token existente; 803/803 testes unit/jsdom passaram.
- `BUG-003`: resolvido no harness atual; 9/9 arquivos e 44/44 testes browser passaram em execução serial.
- `BUG-004`: resolvido; `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check` encerra com código 0.
- `BUG-005`: resolvido por normalização equivalente das formas mDNS com e sem ponto final; o phase gate real concluiu com sucesso.
- `BUG-006`: resolvido funcionalmente pelos Marcos 58, 61 e 62; o harness nativo isolado concluiu 7/7 cenários. O isolamento completo de portas e ownership de PIDs continua como melhoria `IMP-017`, não como regressão funcional aberta.
- `BUG-002`: resolvido; o `svelte-check` passou com 0 erros e 0 warnings em 21/07/2026.

## BUG-001 — Contratos de tema não acompanham os novos tokens Syncd

**Severidade:** Média
**Prioridade sugerida:** P1
**Status:** Resolvido
**Área:** Temas / Syncd Desktop
**Funcionalidade afetada:** FUNC-040
**Rota ou tela:** Settings > Appearance e modal Syncd
**Ambiente:** projeto Vitest `unit` na cópia temporária
**Mudança relacionada:** diffs não commitados em `src/styles/tokens.css`, `src/styles/nocturne-theme.css`, `src/components/settings/SyncdConnectionThemeTokens.test.ts` e painel Syncd.

### Descrição

O inventário e os contratos de tokens continuam com contagens/aliases anteriores à expansão do modal Syncd. O gate unitário falha de forma determinística.

### Pré-condições

- Worktree no commit/base e com as mudanças não commitadas registradas na auditoria.
- Dependências já instaladas.

### Passos para reproduzir

1. Executar `pnpm exec vitest run --project unit --reporter=basic`.
2. Observar `src/lib/theme/themeGate.test.ts` e `src/lib/theme/themeInventory.test.ts`.

### Resultado atual

Cinco testes falham. Exemplos:

- cores de componente: esperado 1.459, recebido 1.471;
- tokens editáveis: esperado 1.448, recebido 1.460;
- inventário total: esperado 2.637, recebido 2.675;
- família Syncd: esperado 60, recebido 98;
- alias ausente no contrato: `--component-syncd-modal-divider -> --component-settings-divider`.

### Resultado esperado

O inventário, os aliases e as contagens devem representar exatamente os tokens efetivos e o gate deve passar sem atualizar snapshots de forma cega.

### Frequência

Sempre.

### Impacto para o usuário

Indireto: reduz a confiança de que temas builtin e customizados cobrem o novo painel Syncd sem cores ou contraste fora do contrato.

### Evidências

- 5 falhas em 632 testes do projeto `unit`.
- Arquivos relacionados: `src/lib/theme/themeGate.test.ts`, `src/lib/theme/themeInventory.test.ts` e diffs Syncd/tema.

### Causa provável

**Hipótese com alta confiança:** tokens foram adicionados ao painel Syncd e aos estilos, mas os inventários/aliases esperados pelos gates não foram reconciliados.

### Direção sugerida para correção

Revisar semanticamente cada token novo, atualizar alias/família e regenerar somente os inventários cuja mudança seja intencional. Não mascarar divergências alterando apenas números.

### Possíveis regressões

Temas builtin, temas customizados, contraste do modal, divisores, estados de sessão e detalhes Syncd.

## BUG-002 — Verificação Svelte/TypeScript falhava com 308 erros

**Severidade:** Média
**Prioridade sugerida:** P1
**Status:** Resolvido
**Área:** Frontend / contratos
**Funcionalidade afetada:** transversal
**Rota ou tela:** múltiplas
**Ambiente:** `svelte-check` no worktree atual
**Mudança relacionada:** parte dos erros toca arquivos recentemente modificados, mas a origem temporal de todos eles não foi confirmada.

### Descrição

O baseline original tinha 308 erros e 11 warnings, incluindo testes e código de produção. Os contratos afetados foram corrigidos em lotes e o type-check voltou a ser um gate confiável.

### Pré-condições

- Dependências instaladas conforme lockfile.

### Passos para reproduzir

1. Executar `pnpm exec svelte-check --tsconfig ./tsconfig.json`.
2. Aguardar o resumo.

### Resultado atual

Em 21/07/2026, o comando conclui com 0 erros e 0 warnings. O snapshot histórico de 308 erros e 11 warnings em 76 arquivos incluía:

- `Reader.svelte` passa/binda `toolsOpen`, mas `ReaderHud.svelte` não declara a propriedade;
- valores opcionais/null em assets de books, library state, recomendações e Hardcover;
- `Uint8Array` incompatível com `BlobPart`/`BufferSource` em offline manga e backup;
- divergências de módulos de mensagens i18n e de identidade de novel source.

### Resultado esperado

Zero erros de tipo, ou baseline explícito e reduzido que não esconda regressões novas.

### Frequência

Resolvido no baseline atual.

### Impacto para o usuário

Indireto, mas amplo: contratos quebrados podem emergir como estados inválidos, recursos ausentes ou falhas silenciosas em readers, backup, books, novels e i18n.

### Evidências

- Snapshot histórico: `svelte-check found 308 errors and 11 warnings in 76 files`.
- Revalidação de 21/07/2026: `svelte-check found 0 errors and 0 warnings`.
- `pnpm build` continua sendo um gate separado, pois o empacotamento isolado não substitui o type-check.

### Causa provável

**Causa confirmada:** dívida acumulada de contratos entre componentes, módulos e fixtures, corrigida sem `any`, `@ts-ignore` ou supressões amplas.

### Direção sugerida para correção

Manter o comando no gate de release e impedir regressões. Cada mudança de contrato deve continuar acompanhada pelo teste funcional da área.

### Possíveis regressões

Readers, importação/offline, backup, i18n, recomendações, Hardcover, books e novels.

## BUG-003 — Suite browser estava vermelha e capturava estados assíncronos instáveis

**Severidade:** Média
**Prioridade sugerida:** P1
**Status:** Resolvido
**Área:** Certificação UI / Library / Settings
**Funcionalidade afetada:** FUNC-005, FUNC-006, FUNC-047 e FUNC-062
**Rota ou tela:** Library e Settings
**Ambiente:** Vitest browser-components, 1280×800
**Mudança relacionada:** correções históricas no workspace Vitest, Settings e componentes de biblioteca.

### Descrição

Na auditoria original, o projeto browser não fornecia um resultado determinístico: bodies de Library falhavam por mocks/fixtures, o service worker MSW não registrava e snapshots de Settings eram tirados antes de operações assíncronas terminarem. A revalidação de 21/07/2026 passou 44/44 testes.

### Pré-condições

- Browser provider configurado pelo workspace atual.

### Passos para reproduzir

1. Executar `pnpm test:browser`.
2. Inspecionar falhas e capturas `*.actual.png` somente na cópia temporária.

### Resultado na auditoria original

- 9 arquivos: 6 passaram e 3 falharam.
- 44 testes: 27 passaram e 17 falharam.
- 23 erros não tratados.
- `BooksLibraryBody`: 4/4 falhas por leitura de `metadata` em `undefined`.
- `ComicsLibraryBody`: 8/8 falhas porque `vi.mocked(...).mockReset` não é função.
- Settings: 5 snapshots falham; Storage diverge 9,0525% porque o actual ainda mostra `Refreshing…`/`Not configured`, enquanto o baseline já contém dados carregados.
- MSW tenta registrar `mockServiceWorker.js`, mas recebe `text/html`; também há ausência de `invoke`/`transformCallback` Tauri e reload de Vite após otimização tardia de dependência.

### Resultado esperado

O harness deve instalar mocks antes do render, esperar estado estável e produzir capturas repetíveis; falhas do aplicativo devem ser separadas das falhas do ambiente de teste.

### Frequência

Resolvido no harness atual.

### Impacto para o usuário

Indireto: regressões visuais e comportamentais de Library/Settings podem entrar sem um gate confiável. Não há evidência suficiente para afirmar que a tela Storage de produção esteja quebrada.

### Evidências

- Resultado consolidado do comando.
- Comparação visual baseline/actual de Storage.
- Quatro capturas atuais, sem dados sensíveis, foram preservadas em `images/user-guide/`.

### Causa provável

**Hipótese com alta confiança:** combinação de fixtures incompatíveis, mocks Tauri incompletos, MSW mal servido e ausência de espera por conclusão de `refresh`.

### Direção sugerida para correção

Corrigir o boot do harness, estabilizar mocks/fixtures e esperar sinais observáveis de ready antes do snapshot. Não atualizar baselines enquanto o actual estiver em loading.

### Possíveis regressões

Library de comics/books, Storage, About, Content, General e Reader Settings.

## BUG-004 — Gate `cargo fmt --check` falha

**Severidade:** Baixa
**Prioridade sugerida:** P2
**Status:** Resolvido
**Área:** Rust / manutenção
**Funcionalidade afetada:** nenhuma manifestação direta confirmada
**Rota ou tela:** backend
**Ambiente:** rustfmt 1.94.1
**Mudança relacionada:** worktree vivo; autoria não atribuída.

### Descrição

O código Rust não atende ao formato esperado pelo toolchain atual.

### Pré-condições

- Toolchain Rust 1.94.1.

### Passos para reproduzir

1. Executar `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check`.

### Resultado atual

O comando retorna código 1 e mostra diffs em:

- `src-tauri/src/suwayomi_update.rs`;
- `src-tauri/src/syncd/routes/suwayomi_proxy.rs`.

### Resultado esperado

O check deve encerrar com código 0 sem modificar arquivos.

### Frequência

Sempre.

### Impacto para o usuário

Nenhum impacto direto confirmado; o problema bloqueia ou enfraquece gates de manutenção/CI.

### Evidências

Saída do rustfmt check. Após o drift concorrente, os 493 testes Rust passam.

### Causa provável

**Hipótese:** alterações foram salvas sem aplicar o formatter do toolchain atual.

### Direção sugerida para correção

Em uma tarefa própria e após preservar mudanças concorrentes, aplicar/revisar rustfmt somente aos arquivos afetados e repetir testes. Esta auditoria não executou formatação com escrita.

### Possíveis regressões

Baixas; ainda assim, revisar diffs em Suwayomi updater e proxy Syncd antes de aceitar.

## BUG-005 — Gate de descoberta Syncd diverge do `serviceType` publicado

**Severidade:** Média
**Prioridade sugerida:** P1
**Status:** Resolvido
**Área:** Syncd Desktop / descoberta LAN
**Funcionalidade afetada:** FUNC-058
**Rota ou tela:** modal Syncd / backend de descoberta
**Ambiente:** Windows 11, perfil temporário, gate não interativo
**Mudança relacionada:** worktree vivo; autoria não atribuída.

### Descrição

O provider publica o tipo mDNS canônico com ponto final, `_epigraph-sync._tcp.local.`, coerente com as constantes e testes Rust. O gate PowerShell exige `_epigraph-sync._tcp.local` e encerra com erro.

### Passos para reproduzir

1. Executar `scripts/run-syncd-discovery-phase-gate.ps1` na cópia temporária preparada.
2. Aguardar o endpoint ficar saudável.
3. Observar a validação de `publication.serviceType`.

### Resultado atual

O endpoint responde 200 e reporta provider `lan-publication` ativo, mas o gate falha com “unexpected service type” por diferença exclusiva do ponto final.

### Resultado esperado

Produtor, consumidores e gate devem compartilhar uma representação canônica ou normalizar o ponto final antes da comparação.

### Frequência

Sempre no snapshot auditado.

### Impacto para o usuário

Não foi reproduzida falha de descoberta na UI; o impacto confirmado é a perda do gate de certificação e o risco de consumidores divergirem na normalização do tipo mDNS.

### Evidências e direção sugerida

JSON real do endpoint temporário, constante Rust com ponto final e asserção do script sem ponto. Centralizar a constante/normalização e manter um teste de contrato único frontend/backend/script.

### Possíveis regressões

Descoberta LAN, fallback manual, publicação mDNS e ferramentas de diagnóstico.

## BUG-006 — Runner nativo Syncd não gera bootstrap após falha de readiness

**Severidade:** Média
**Prioridade sugerida:** P1
**Status:** Resolvido
**Área:** Syncd Desktop / lifecycle nativo
**Funcionalidade afetada:** FUNC-057
**Rota ou tela:** Settings > Security > Syncd
**Ambiente:** Tauri/WebView2 release, perfil descartável, driver nativo
**Mudança relacionada:** lifecycle/replicação Syncd mudaram durante a auditoria; autoria não atribuída.

### Descrição

No smoke nativo, o host abriu o painel e instalou subscriptions, mas o sidecar encerrou com erro de endereço em uso. O lifecycle tentou ler `runtime.json`, que não existia, exibiu “Sync needs attention” e não produziu o bootstrap/QR.

### Passos para reproduzir

1. Construir sidecar release e app Tauri sem bundle na cópia temporária.
2. Iniciar `tauri-driver` em portas isoladas.
3. Executar o runner de duas instâncias com perfis descartáveis.
4. Aguardar o smoke “Host bootstrap readiness”.

### Resultado atual

`syncd-bootstrap-bundle-host` fica vazio e o runner encerra após aproximadamente 122 segundos. A repetição não alcançou o mesmo ponto porque o driver caiu com conexão recusada, evidenciando também fragilidade do harness.

### Resultado esperado

O lifecycle deve iniciar ou reutilizar uma única instância do sidecar, produzir `runtime.json` de forma atômica e gerar o bootstrap. Cada execução local deve receber portas exclusivas; colisões devem ter diagnóstico acionável, retry limitado em outra porta e recuperação idempotente.

### Frequência

Reproduzido em uma execução nativa completa do smoke; a segunda tentativa foi inconclusiva por falha do driver.

### Impacto para o usuário

No cenário reproduzido, o usuário não consegue criar QR nem parear outro desktop. Não há evidência suficiente para afirmar que todas as instalações de produção são afetadas.

### Evidências e direção sugerida

Log do sidecar com `os error 10048`, ausência de `runtime.json`, timeout do runner e captura nativa redigida apenas por descrição porque continha caminho privado. Tornar start/stop idempotentes e distinguir “já em execução” de colisão externa.

Para o app, manter uma porta preferida persistida, mas selecionar outra quando ela estiver ocupada; a porta efetiva deve ser gravada em `runtime.json` e publicada no QR/mDNS sem exigir decisão do usuário. O estado interno deve permanecer no diretório padrão do aplicativo, com temporários e logs limitados e limpos automaticamente. Para a automação, alocar dinamicamente driver, WebDriver nativo, servidores locais e sidecars, usando `runId`, diretórios e perfis exclusivos. A limpeza deve usar apenas os PIDs iniciados pela própria execução, sem encerrar processos por nome, caminho genérico ou porta isoladamente.

Usuários em computadores diferentes podem usar a mesma porta porque seus endereços IP são distintos. Contas, perfis ou instâncias no mesmo Windows compartilham o namespace TCP e precisam de portas diferentes.

### Possíveis regressões

QR, pairing, restart, reconnect, sessões persistidas e replicação entre desktops.

## Suspeitas não promovidas a bug

- Os erros históricos de tipo em `ReaderHud`/`Reader`, backup e offline manga não tiveram manifestação de runtime reproduzida individualmente e já não aparecem no gate atual.
- O actual de Storage em loading comprova instabilidade do teste, não defeito funcional da tela.
- `source.settings.write` não possuía chamador de produção e foi removida da capacidade publicada no Marco 65; testes negativos impedem sua reintrodução acidental.
- Chunks grandes são risco de desempenho, não bug reproduzido de usuário.
- O aviso de update baseado apenas na release pública mais recente foi corrigido no Marco 69. O histórico GitHub continua visível, mas disponibilidade e instalação dependem exclusivamente do endpoint assinado configurado.

## Fechamento do Marco 71 — gate final de release

Em 22/07/2026, `pnpm release:verify` concluiu os 16 gates bloqueantes em uma única execução serial. Passaram `svelte-check` (0 erros/0 warnings), 151 arquivos e 852 testes unit/jsdom, 10 arquivos e 48 testes browser, contratos de tema, certificações Suwayomi e de integrações, budgets de bundle, 324 testes Rust do app, 172 testes Rust do binário, builds frontend/Tauri e os smokes WebView2 de dados, viewport e navegação.

Nenhum bug novo foi promovido. Os seis bugs confirmados permanecem resolvidos. Os riscos residuais são validações condicionais ou manuais, não regressões observadas: instalação assinada do updater, sucesso contra serviços externos reais, manga/fullscreen dependente de catálogo e auditoria completa com leitor de tela.

## Atualização SR9-SR13 — sources e extensions

Em 28/07/2026, os gates determinísticos de candidate, promoção, updates
transacionais, fronteira do adapter e anti-bot passaram sem promover novo bug.
O workflow controlado preservou identidades após restart, executou com uma JVM
e uma source por vez e não acessou websites.

Pendências não promovidas a bug: exercitar Docker FlareSolverr quando
disponível e executar as validações live, assinadas ou manuais já classificadas
como condicionais. O `pnpm release:verify` foi repetido no HEAD atual em
01/08/2026 e passou todos os gates bloqueantes.

## Atualização do Marco 72H

Em 29/07/2026, nenhum novo bug de produto foi promovido. Os gates unit/jsdom,
browser, temas, runtime Suwayomi determinístico, integrações, bundles, Rust,
builds, dados locais, viewports e navegação passaram em execuções controladas.

Dois problemas do harness foram corrigidos sem alterar o app: o provider
browser usava a porta fixa 63315/host implícito, e a medição direcional tratava
o atraso de `requestAnimationFrame` do WebView2 como trabalho do Svelte. O
browser agora usa porta loopback alocada pelo sistema; a Library bloqueia até
o primeiro frame estável e pelos custos app-owned, mediana global, long tasks,
heap e lifecycle, enquanto o segundo frame do compositor permanece evidência
observacional.

O registro acima descreve a execução interrompida de 29/07/2026 e permanece
como evidência histórica da instabilidade operacional daquele lote. Ela foi
reexecutada no HEAD atual em 01/08/2026; a execução completa terminou com
sucesso, limpeza de temporários e worktree preservado. Isso não promoveu um
novo bug de produto.

## Revalidação final do release — 01/08/2026

No commit `50f1c8f6ea6c91da2c19113a826a42d187b668f1`, `pnpm release:verify`
passou os 16 gates bloqueantes: `svelte-check` 0/0, 189 arquivos de
unit/jsdom com 1.119 testes aprovados e 1 skip, browser 10/10 com 48/48,
temas, Suwayomi determinístico, integrações, bundles, Rust (349 Epigraph + 176
Syncd), builds frontend/Tauri e os gates WebView2 de dados, viewport e
navegação.

A auditoria visual nativa adicional abriu a build no DISPLAY3 sem console
auxiliar visível e validou Home, Library e Settings em 1280×800 e 800×600.
Foram confirmados foco em controles visíveis, `scrollWidth` igual ao viewport e
ausência de clipping horizontal. O perfil era descartável e vazio; por isso
cards de Home e a mensagem de Library vazia são limitações do cenário, não
falhas de carregamento. A evidência final versionada permanece em
`docs/screenshots/marco72h-final/`; capturas transitórias da sessão foram
removidas após a inspeção.

O gate de navegação também confirmou Search sem dim residual, toast com a
barra de vida em execução e ausência de crescimento monotônico de listeners ou
observers. A mediana de startup total ficou acima da referência histórica,
mas o resultado foi explicitamente não bloqueante porque a maior parcela ficou
antes ou fora da ativação do shell; essa observação permanece como melhoria,
não como bug reproduzido.
