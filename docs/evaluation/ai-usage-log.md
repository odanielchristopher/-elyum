# Registro de uso de IA na base experimental

## 25 de outubro de 2026 — Fases 0 e 1

- Agente: Codex.
- SHA inicial: `f7de1cffb0dbbb1d38eb0c251f2821a1cf5fb692`.
- Autorização: leitura integral dos documentos e specs referenciadas,
  diagnóstico, plano e ADR Express proposto; parar para aprovação.
- Contribuição: `docs/evaluation/phase-0-diagnosis-and-plan.md`,
  `docs/adr/ADR-EXPRESS-001.md` e este registro.
- Fontes: specs locais, implementação/configurações/testes existentes e
  documentação oficial Express citada no ADR. Memória de sessão anterior
  orientou a inspeção inicial; os fatos do diagnóstico foram rechecados.
- Validação: `pnpm test:ci`, `pnpm typecheck`, `pnpm typecheck:ts6` e
  `pnpm ci:lint`, todos com saída 0 no estado existente.
- Limites: exemplos Express são sketches não compilados; nenhum adapter,
  rename, cenário medido, coleta, resultado ou conclusão experimental criado.
- Revisão/compreensão humana: pendentes; ADR permanece `proposed`.
- Commit da contribuição: nenhum. `docs/` está ignorado pelo Git; a decisão
  sobre versionamento está registrada como pendência da Fase 0.
- Aprovação: esta entrada não registra aceite de plano, ADR ou baseline.

## 25 de outubro de 2026 — Revisão da composição Express

- Solicitação: atualizar o ADR conforme o esclarecimento do autor sobre
  preservação das características nativas e composição semelhante ao Fastify.
- Alterações: ADR recomenda factory default `elyum(app | router, options?)`
  com `.controller(Controller, ...middlewares)`, inferência de método/caminho,
  exemplos com app/Router e justificativa de `controller` frente a `usecase`.
- `compile()` foi deslocado para alternativa futura e secundária, fora do
  primeiro milestone; diagnóstico atualizado com a interpretação esclarecida.
- Status: direção de composição confirmada; ADR completo permanece `proposed`.
- Validação: formatação e links locais dos documentos; sem repetir testes de
  código nesta revisão exclusivamente documental.
- Limites: nenhuma implementação Express, rename ou entrada na Fase 2.

## 25 de outubro de 2026 — Escolhas de middleware e continuação registradas

- Autor confirmou a composição ordenada com exatamente um controller em
  qualquer posição e `@Next()` específico do adapter Express.
- Registrados também o retorno da mesma instância nativa enriquecida e JSON
  opt-in com opções nativas, conforme a discussão e preferências confirmadas.
- ADR, visão, arquitetura HTTP, estratégia de testes, brief e diagnóstico
  alinhados; nenhuma capacidade nova é apresentada como implementada.
- Extensão mínima neutra do executor é necessidade planejada de `@Next()`;
  sem alteração de fontes, testes ou dependências nesta rodada.
- Pendência consultada: callback `onError` que não responde delega o erro
  original ou permite fallback do Elyum; ADR completo segue `proposed`.
- Validação documental: formatação, links locais e revisão das alterações;
  os checks de código da Fase 0 não foram reexecutados nesta edição.
- Sem implementação Express, rename, coleta ou avanço para Fase 2.

## 25 de outubro de 2026 — Política de erros confirmada e ADR aceito

- Autor escolheu encaminhar o erro original ao próximo middleware quando
  `onError` configurado não responde; fallback seguro somente sem callback.
- ADR-EXPRESS-001 passou a `accepted` como decisão de design, com rejeição
  explícita do fallback após callback que não responde.
- Visão, arquitetura HTTP, estratégia de testes, brief e diagnóstico alinhados;
  os registros anteriores de propostas/pendências são históricos.
- Nenhuma decisão de API bloqueante restante; tipos exatos e extensão neutra
  do executor pertencem à implementação futura e à sua validação.
- Somente edição documental: sem fontes, testes, dependências, rename ou Fase 2.
- Validação: revisão dos links, coerência do status e formatação dos documentos
  da entrega; sem reexecutar checks de código nesta rodada.

## 25 de outubro de 2026 — Implementação autorizada da Fase 2

- Autor solicitou explicitamente executar o plano da Fase 2 após aceitar o ADR.
- Criado `@elyum/express` com Express 5.3.0 e tipos 5.0.6: instância nativa,
  registro ordenado, `@Next()`, JSON opt-in, DI e middleware de erros explícito.
- Executor HTTP recebeu somente `isExecutionDelegated` opcional e detecção de
  conflito antes de inspecionar resposta enviada. Core recebeu código de erro
  Express; não foram importados frameworks concretos em core/HTTP.
- Integração de aliases, referências e scripts; lockfile gerado pelo pnpm.
  A resolução atualizou também a dependência transitiva side-channel de
  internal-slot, além de adicionar dependências Express; não houve edição
  manual do lockfile. A serialização gerada difere da formatação anterior.
- Testes: 309 no monorepo, dos quais 46 no Express e 65 no HTTP (5 novos);
  Fastify manteve seus 35 testes passando. Builds e ambos os typechecks passaram.
- Consumo CJS/ESM sem aliases verificado; corrigidas condições de export de
  declarações por formato após detectar default ESM não chamável em fixture.
- Exemplo compilado: health 200 e echo 201, incluindo metadata de construtor,
  discovery e continuação nativa; servidores encerrados após verificação.
- Evidências e limitações: `phase-2-implementation-report.md`.
- Sem rename, variantes experimentais, M1–M3, benchmarks, publicação ou commits.
- Documentos seguem ignorados; revisão e compreensão finais do autor pendentes.

## 25 de outubro de 2026 — Regularização documental

- Origem da autorização: instruções explícitas do autor para regularização
  documental e Fase 3, em dois commits na branch
  `chore/evaluation-package-foundation`, sem merge ou PR.
- Decisões aprovadas pelo autor: organização de ADRs/relatórios, versionamento
  de docs/AGENTS e aceitação de ADR-EVAL pelo projeto. Revisão do orientador
  permanece pendente; não se registra aprovação acadêmica por inferência.
- Assistência de IA: definição da API Express discutida nas entradas anteriores,
  implementação, testes e documentação da Fase 2; nesta fase, leitura/revisão,
  movimentação com Git, correção de links e atualização factual dos registros.
- Código Express integrado em `a1175d5b80c2efff070a5c61ac818ba38e04c192`.
  Entradas anteriores sem commit/arquivos ignorados descrevem seu momento
  histórico. Relatórios agora ficam em `docs/evaluation/reports/` e ADR-EVAL
  em `docs/adr/`; os caminhos antigos nas entradas históricas são preservados.
- Conteúdo redigido/revisado com IA não equivale à decisão do autor ou à revisão
  do orientador. Nesta etapa o autor aprovou o escopo; revisão final é humana.
- Validação do commit documental: links locais, diff e limites de arquivos;
  nenhum fonte, dependência, lockfile ou configuração de workspace alterado.
- Restrição de autoria mantida: após `evaluation-baseline-v1`, a IA não poderá
  implementar, corrigir, refatorar ou sugerir soluções dos patches medidos de
  M1, M2 ou M3. Esta regularização não congela baseline nem prepara soluções.

## 25 de outubro de 2026 — Fase 3 organizacional

- Autorização explícita do autor: somente rename após commit documental,
  dois commits separados e push da branch, sem merge, PR ou Fase 4.
- Partida: `e7ce90daeae60bf6e0cc754f89dd3cb6b705691b`; base inicial
  `a1175d5b80c2efff070a5c61ac818ba38e04c192`, conferida com origin/main.
- IA executou `git mv` para a raiz `packages/evaluation`, atualizou nome NPM,
  nome Vitest, referências root, importer pelo pnpm e documentação viva.
- Produção e testes mantidos byte a byte; duas edições locais limitadas aos
  nomes em package.json/vitest.config.ts. Exemplo do adapter Express intacto.
- Instalação congelada, 309 testes, ambos os typechecks, lint/formatação e
  build local passaram; detalhes no
  [relatório da Fase 3](./reports/phase-3-package-rename.md).
- Nenhuma variante, benchmark, solução de cenário, tag ou resultado criado.
  Proibição de assistência na solução dos patches M1–M3 após congelamento
  permanece integral. Revisão do orientador continua pendente.

## 19 de novembro de 2026 — Preparação do baseline v2

- Autorização: preparação documental e construção do baseline com quatro
  aplicações, com commits independentes e sem merge, tag ou cenários medidos.
- Base: `305798d1a062e92107e4b6b20b6c1cb7a2989d21`; a correção de
  confidencialidade está incluída.
- O pacote de referência foi fornecido extraído em `docs/`; os contratos v2
  prevalecem sobre versões anteriores. Revisão do orientador permanece pendente.
- Esta entrada registra somente a preparação documental. Nenhuma conclusão
  experimental ou aprovação acadêmica é atribuída à assistência de IA.

## 19 de novembro de 2026 — Implementação e validação das Fases 4 e 5

- Autor autorizou continuar na branch `feat/four-apps-baseline` até concluir as
  quatro aplicações e sua validação, preservando contratos v2/protocolo v0.2.
- Estado retomado na última continuação: `eb4fbbc`; os commits `818d7df`,
  `cbed116`, `003c269` e `eb4fbbc` já registravam documentos, movimento e EF.
- Assistência de IA: FN com composição manual e Zod; EE derivada de EF e EN de FN;
  ciclo de vida/CLI; suíte HTTP comum e equivalência bruta B1–B3; manifestos,
  auditoria de imports e seus testes; documentação e atualização factual das specs.
- Commits da continuação: `a4b6c4e`, `02180be`, `a80cf10`, `d6b6830`, `c8672d8`.
  O relatório final integra este commit documental, sem squash ou merge.
- Fronteira funcional: nenhum pacote central do Elyum foi alterado. Todas as
  aplicações usam Zod e não há produção importada entre tratamentos.
- Validação: 658 testes Vitest e 20 testes Node aprovados, ambos os typechecks,
  lint/formatação, build, instalação congelada, diff check e verificação histórica
  dos hashes. Detalhes, ambiente, precedência documental e decisões estão no
  [relatório das Fases 4 e 5](./reports/phase-4-and-5-baseline.md).
- Não houve coleta, benchmark oficial, resultado experimental, cenário M1–M3,
  mudança medida P1, tag ou interpretação. A autoria assistida fica declarada;
  revisão/compreensão final do autor e revisão do orientador permanecem pendentes.

## 27 de novembro de 2026 — Revisão documental de P1 e E3

- Autor solicitou correções documentais no rascunho 0.3 e um plano operacional
  AWS separado. Este registro não atribui aprovação do protocolo ao autor;
  não houve congelamento ou coleta oficial.
- Assistência de IA: correção do escopo de P1 para a aplicação de referência
  completa no protocolo, contrato e README; classificação do HTTP 400 esperado
  de B3; análise descritiva e pareada sem bootstrap; contenção da VM em lugar do
  critério térmico do notebook; esclarecimento da política de IA; plano AWS e
  diff documental para revisão.
- Versões anteriores do protocolo e relatórios históricos preservados. Scripts
  e manifestos de P1 ainda precisam de alinhamento ao novo escopo; nenhuma
  implementação, métrica ou conclusão de P1 foi produzida nesta revisão.
- Nenhum código de aplicação/executor ou recurso AWS alterado, nenhum patch
  M1–M3 implementado, nenhuma tag criada e nenhuma coleta executada. O protocolo,
  as versões e os parâmetros finais continuam pendentes de revisão e congelamento.

## 27 de novembro de 2026 — Executor E3 e correções posteriores

- Autor solicitou corrigir as afirmações de aprovação no protocolo/log, distinguir
  controles HTTP antes/depois dos contadores do oha durante a carga, remover
  frequência como gate obrigatório e aplicar critérios de contenção simétricos
  definidos no piloto. Não há aprovação do protocolo ou congelamento registrado.
- Assistência de IA nesta etapa: executor local, plano balanceado com seed,
  controles de respostas, integração oha/pidstat, métricas e relatórios dos brutos,
  gates de coleta, checkpoints e interface de entrega externa aguardada; testes
  de falha, comandos/configs e documentação. Não houve alteração das aplicações
  de produção nem implementação de M1–M3.
- Validação: 19 testes do executor; regressão do pacote com 384 testes Vitest e
  20 Node, tipos, lint/formatação; pilotos técnicos de 0,2/3 s e falhas simuladas,
  todos identificados como piloto e preservados, inclusive inválidos. Detalhes e
  IDs no [relatório local](./reports/e3-local-executor-validation.md).
- As iterações do piloto adicionaram validação de integridade e controles salvos,
  conferência de cobertura de amostras/CPU do gerador, estados finais, limpeza de
  processos e callbacks de checkpoint com timeout e inventários de bloco
  restritos a arquivos imutáveis. Cada run preserva o hash do
  executor, configuração, versões e brutos; não é uma série congelada para análise
  oficial. O diff/commit desta implementação ainda depende de revisão do autor.
- Plano AWS reduzido a EC2, gp3, SSM, S3/checkpoints e término pelo SO ou Scheduler
  externo. Lambda reconciliadora, DLQ e alarmes adicionais são opcionais mediante
  falha demonstrada no piloto AWS, que ainda não ocorreu. Estimativa consultada
  em catálogos públicos oficiais, com hipóteses e cálculos preservados em JSON.
- Nenhum recurso AWS criado, nenhuma tag/arquivo de aprovação produzido e nenhuma
  coleta oficial executada. As versões de teste não constituem congelamento.

## 27 de novembro de 2026 — Preparação do piloto AWS autorizado

- Autor solicitou preparar e executar somente piloto E3 na AWS, sem coleta oficial,
  sem alterações M1–M3 e sem corrigir/retomar a mesma campanha após um defeito.
- Estado inicial: SHA 9fb75ca, implementação local/documentos ainda sem commit.
  Divergências, matriz prospectiva, custos e critérios foram registrados no
  [plano prévio](./e3-aws-pilot-plan-2026-11-27.md), antes de provisionar.
- Assistência: provisionador por AWS CLI, guard Scheduler, bootstrap e uploads
  verificados, agregação de relatório, testes de integridade/afinidade/CSV e ordem
  latina para piloto de uma repetição. Código de produção dos tratamentos intacto.
- Matriz planejada: 36 execuções exploratórias e 8 de sensibilidade à afinidade do
  gerador, todas 30/60 s. Canário separado sem benchmark testa término externo.
- A autorização deste piloto não aprova/congela o protocolo, não escolhe cargas
  finais e não permite `perf:collect`. Resultado e recursos serão registrados ao fim.

## 27 de novembro de 2026 — Piloto AWS encerrado com falha

- Autorização: somente piloto E3, campanha `e3p-20261127t061407z`, código
  `4bc3afa70314c42fbf4b8a2794b326a53994f156`, sem tag de baseline oficial.
- Assistência de IA: provisionamento, canário do Scheduler, execução congelada,
  recuperação/conferência de artefatos, contabilidade estimada e relatório
  descritivo. Das 44 células, 15 válidas, 1 inválida por cobertura temporal do
  pidstat e 28 não executadas. HTTP B3 foi verificado como 400 nos controles,
  mas não chegou à medição de carga. Não houve correção/retomada do piloto.
- Falhas adicionais preservadas: término normal do guest não comprovado e VM
  remanescente; falha de conectividade do controlador seguida de término por API;
  limpeza automática com `list index out of range`. Limpeza residual foi feita
  separadamente e conferida por consultas AWS, sem modificar os estados originais.
- Bucket privado e versões dos dados continuam preservados, com custo residual.
  Instâncias, volumes, SG, roles/profile e grupo/agendamentos foram removidos.
  Scheduler encerrou o canário; não se declara sucesso de todos os mecanismos.
- Resultado, matriz completa/parcial, métricas, custos, horários, evidências,
  decisões e caminhos S3 no [relatório do piloto](./reports/e3-aws-pilot-2026-11-27.md).
  O suplemento foi enviado com inventário/checksums e verificação de recuperação.
- Nenhuma coleta oficial, mudança M1–M3, escolha de concorrências finais ou
  aprovação/congelamento do protocolo. Nova campanha depende de revisão das
  falhas e validação das correções em etapa própria; não foi iniciada.

## 27 de novembro de 2026 — Investigação e preparação de nova campanha E3

- Autor autorizou investigar três defeitos da campanha FAILED, corrigir a automação
  e executar um novo piloto completo, com outro ID/SHA, sem aproveitar as 15
  medições válidas anteriores e sem coleta oficial. Nenhuma aprovação de protocolo.
- Assistência de IA: recuperação e conferência de oito objetos/249 arquivos do S3;
  reconstrução dos tempos oha/pidstat/executor; trace monotônico e baseline de
  amostragem; finalizador independente com shutdown absoluto e entrega verificada;
  limpeza idempotente, tratamento de sinal e estados de publicação inequívocos.
- Diagnóstico, limites da reconstrução e validação no
  [relatório de investigação](./reports/e3-aws-pilot-failure-investigation-2026-11-27.md).
  A campanha histórica e o campaign.json não rastreado fornecido foram preservados.
- Validação local: 399 testes Vitest, 20 Node e dez casos Python de ciclo de vida;
  12/12 células do piloto curto corrigido, relatório regenerado idêntico e processos
  recolhidos; tipos/TS6, lint/formatação e sintaxe shell/Python. A tentativa local
  bloqueada por listen EPERM também permaneceu registrada, sem medições válidas.
- Matriz prospectiva de 44 execuções e estimativa de custo revalidadas no
  [novo plano](./e3-aws-pilot-retry-plan-2026-11-27.md). SHA e versões serão fixados
  no spec antes de provisionar. Não foram alteradas aplicações de produção/M1–M3.
- O novo piloto terá proveniência própria. Falha não será corrigida e retomada
  dentro do mesmo ID. Concorrências finais e congelamento dependem do autor.

## 27 de novembro de 2026 — Nova campanha encerrada antes da EC2

- Campanha `e3p-20261127t121300z`, SHA `64ed889`, resultado FAILED na preparação.
  PUT de inputs/pilot-spec.json retornou sucesso, mas o HEAD imediato retornou404.
  Nenhuma chamada RunInstances; zero válidas, zero inválidas,44 não executadas.
- Assistência de IA: conferência posterior somente leitura encontrou uma versão
  do objeto, sem delete markers, com checksum igual ao local; causa do404 não
  estabelecida. Não foi atribuída a consistência eventual normal do S3.
- Controlador publicou estado/relatório parcial e conferiu limpeza automaticamente.
  Limpeza repetida confirmou ausência dos recursos; não houve VM, volume ou
  Scheduler. Persistem o bucket novo e o histórico, com dados separados.
- Relatório/inventários/comprovantes disponibilizados em prefixo review/ da nova
  campanha e no [relatório do desfecho](./reports/e3-aws-pilot-retry-2026-11-27.md).
  Nenhuma correção ou retomada depois dessa falha, nenhum outro ID iniciado.
- As correções dos três problemas anteriores passaram nos testes locais, mas sua
  validação completa na EC2 continua pendente. Não houve medição AWS nova,
  combinação com as 15 medições históricas, escolha de cargas, congelamento do
  protocolo, implementação M1–M3 ou coleta oficial.

## 27 de novembro de 2026 — Preflight S3 auditado antes de nova campanha

- Autor autorizou investigar o HEAD404, corrigir o preflight e executar outro piloto
  completo somente após gates locais e prova real isolada. Campanhas anteriores
  permanecem intactas e suas medições não serão incorporadas à nova matriz.
- Assistência de IA: conferência de bucket/chave/região/ordem/identidade e HEAD/GET
  do objeto histórico; fronteira AWS CLI com metadata HTTP em allowlist, sem debug
  bruto/credenciais; leitura pós-PUT limitada a três tentativas/40s, com SHA-256,
  tamanho e versão. Não se atribui causa ao404 além das evidências disponíveis.
- Primeiro ensaio isolado teve uploads íntegros e reprovação no parser do404 de
  ausência após remover o bucket. Registro FAILED preservado. Parser corrigido e
  testado para a anotação de retry do CLI; novo ensaio s3check-20261127t124100z
  SUCCEEDED, com nove respostas200 e bucket de prova removido. Nenhuma EC2 criada
  durante esses ensaios. Relatório e auditoria serão entradas da nova campanha.
- Gates: 400 Vitest,20 Node, oito casos Python de S3 e dez de ciclo de vida, tipos
  do pacote/TS6, lint/formatação e sintaxe shell/Python. Nenhuma aplicação medida,
  M1–M3 ou critério de desempenho foi alterado. Trace temporal e finalização
  corrigidos continuam sujeitos à validação na nova EC2.
- Plano/SHA/versões registrados antes da VM; relato no
  [diagnóstico S3](./reports/e3-s3-preflight-investigation-2026-11-27.md) e
  [plano prospectivo](./e3-aws-pilot-s3-plan-2026-11-27.md). Protocolo continua
  rascunho e perf:collect não foi executado.

## 27 de novembro de 2026 — Campanha após gate S3 encerrada no lançamento

- Campanha `e3p-20261127t124500z`, SHA `1bd82f5`, estado FAILED,0 válidas,
  0 inválidas,44 não executadas. Gate S3 isolado e entradas normais passaram;
  nenhuma medição anterior foi incorporada e ambas as campanhas anteriores
  permaneceram intactas.
- Scheduler encerrou o canário; CloudTrail registra TerminateInstances às12:50:45
  pelo papel exclusivo do agendamento. Volume e temporários removidos pela
  limpeza automática, repetida e conferida por consultas independentes.
- Nova falha: API400 InvalidParameterValue por UserData. Reprodução offline,
  endpoint localhost, sem assinatura e com dry-run, confirmou que o CLI codifica
  novamente a string já em base64: script13.695 bytes, payload decodificado pelo
  serviço18.260 bytes, acima de16KiB. A checagem local não cobriu esse contrato.
  Não houve chamada AWS nessa reprodução, correção de código, relançamento ou
  outra campanha depois da falha.
- Assistência de IA: recuperação/verificação dos16 objetos originais, diagnóstico
  local, preservação de metadata segura, relatório parcial, inventários/recibos,
  custo estimado e estado final. O preflight S3 foi validado, mas o piloto de carga,
  o trace temporal e o término normal do guest continuam pendentes na EC2.
- Evidências no [relatório desta campanha](./reports/e3-aws-pilot-s3-campaign-2026-11-27.md)
  e no prefixo review/ de seu bucket privado. Nenhum perf:collect, aprovação do
  protocolo, escolha de cargas finais ou mudança medida M1–M3.

## 27 de novembro de 2026 — Correção do contrato nativo de UserData

- Assistência de IA no controlador E3: texto em UserData, builder/argumentos
  compartilhados, captura local do formulário nativo do AWS CLI 2.42.4 sem assinatura
  e sem endpoint AWS; uma decodificação deve recuperar bytes/hash esperados dentro
  do limite de 16.384 bytes. Gate antes dos recursos e repetido no JSON real antes
  de RunInstances, com provas preservadas e sem credenciais/debug bruto.
- Sete testes nativos incluem limite/oversize, dupla codificação pequena e histórica,
  ambos os scripts e bloqueio de lançamento. Gates locais: 401 Vitest, 20 Node,
  12 casos de ciclo de vida e oito de S3, tipos/TS6, lint/formatação e sintaxe.
- Teste real local de serviço transitório concluiu com stop=5/not loaded, embora
  show confirmasse MainPID=0/inactive. Finalizador passa a verificar esse estado
  antes de decidir parar; grupos ativos seguem sujeitos a stop e reconferência.
  Ajuste registrado antes de qualquer nova VM ou medição, sem mudar M1–M3.
- Revalidação inicial de preços/STS e ensaio S3 falharam por transporte sem resposta
  HTTP; registros preservados, sem VM criada. Consulta posterior de preços/AMI/
  identidade passou. Novo gate S3 integral é obrigatório antes da campanha.
- Campanhas anteriores permanecem FAILED/intactas. O novo plano registra matriz44,
  30/60 s, versões, limites e custo; SHA é fixado no spec após commit, antes da VM.
  Protocolo continua rascunho, sem escolha de concorrências ou perf:collect.

- Gate S3 isolado s3check-20261127t140000z SUCCEEDED às13:55:21 UTC: nove
  PUT/HEAD/GET 200, três objetos íntegros na primeira leitura, bucket removido.
  Preços/AMI/identidade revalidados às13:53:51 UTC, mesmas tarifas previstas.

## 27 de novembro de 2026 — Nova campanha após contrato UserData

- Campanha e3p-20261127t135800z, SHA43d7a92, FAILED:0 válidas,0 inválidas,
  44 não executadas. Templates e JSONs exatos passaram no CLI2.42.4: principal
  13.907 bytes após uma decodificação/hash igual; canário186 bytes. A API EC2
  confirmou os mesmos bytes/hash do UserData do canário já lançado.
- Scheduler terminou o canário às14:02:07 UTC, confirmado por CloudTrail/papel
  exclusivo. Antes de RunInstances principal, HEAD da prova de lançamento falhou
  por transporte, sem resposta HTTP. Primeira publicação de falha também falhou.
  O controlador publicou/verificou control/final-state.json FAILED e limpou os
  temporários automaticamente. Nenhuma VM principal ou medição foi iniciada.
- Um HEAD404 em inputs/matrix.json foi preservado e resolvido pela leitura
  limitada seguinte com integridade. Não se atribui causa não comprovada ao404
  nem ao transporte; não houve correção/retomada depois da falha.
- Recuperação verificada dos24 objetos originais; suplemento separado em review/
  registra matriz44 NOT_RUN, brutos de infraestrutura, inventário/recibos/custo,
  Scheduler e limpeza repetida/independente. Nenhum artefato anterior foi alterado.
- Trace temporal e término normal do guest principal continuam sem validação
  completa na EC2. Terminal raiz ausente após falha da primeira publicação;
  estado operacional autoritativo é control/final-state.json, sem reescrever
  snapshot ou inventar terminal de guest. Relato em
  [relatório UserData](./reports/e3-aws-pilot-userdata-campaign-2026-11-27.md).
  Nenhum perf:collect, mudança M1–M3, escolha de cargas ou aprovação do protocolo.

## 27 de novembro de 2026 — Recuperação limitada de transporte S3

- Assistência de IA na investigação de e3p-20261127t135800z: PUT200 e recuperação
  GET200 na mesma versão/1.681bytes; HEAD falhou sem HTTP/request ID. Causa
  subjacente permanece indeterminada. Nenhum objeto/campanha anterior alterado.
- Política compartilhada controlador/wrapper guest: PUT/HEAD/GET até três
  tentativas/40s por chamada, reduzidos pelo chamador, subprocessos até15s,
  backoff1/2s e auditoria de cada resultado sem credenciais. Snapshot dos bytes,
  versão/tamanho/SHA-256 e HEAD/GET obrigatórios. Autorização/divergência falham;
  não se repete benchmark por causa de upload. Bootstrap usa entrega verificada.
- Final-state distingue PUBLISHED, NOT_PRODUCED e UNVERIFIED, sem link ausente.
  O controlador não fabrica terminal de medição e limpa mesmo se o relatório de
  erro não puder ser enviado. Nenhuma alteração nas aplicações/M1–M3.
- Gates:18 casos Python de publicação,16 de ciclo de vida,401 Vitest,20 Node,
  sete casos nativos de lançamento, tipos/TS6, lint/formatação e sintaxe passaram.
- Ensaio real s3retry-20261127t142700z SUCCEEDED às14:26:03 UTC: uma falha
  simulada antes de PUT, HEAD e GET, seguida de requisições reais e integridade;
  três objetos verificados, bucket/versões removidos. Sem EC2 nessa fase.
- Tarifas/identidade/AMI revalidados às14:35:25 UTC, mesmos preços. Plano novo
  registra matriz44, warmup30/medição60s, versões fixadas e limite externo3h;
  SHA/bundle ficam no spec antes da VM. Protocolo continua rascunho, sem perf:collect.

## 27 de novembro de 2026 — Limpeza posterior do piloto de transporte

- Campanha e3p-20261127t143730z executou com SHA c65e5de, sem alterar código durante
  as medições. Controlador falhou em consulta EC2 por transporte às15:15 UTC;
  publicação do erro esgotou três tentativas e a primeira limpeza não confirmou
  término. Causa de transporte continua indeterminada. Nenhuma retomada do ID.
- Parada pelo SSM às15:21:48 UTC; guest publicou INCOMPLETE/Run interrupted e
  finalizador confirmou processos parados, ausência de erros e shutdown aceito.
  Brutos:21 VALID,1 INVALID interrompida,22 NOT_RUN. As21 são válidas pelos gates
  locais:17 anteriores à falha do controlador,1 sobreposta e3 posteriores. Todas
  permanecem preservadas, sinalizadas e sem uso como conclusão do TCC.
- Recuperação verificou58 objetos e manifestos. Relatórios da fase foram
  regenerados com Node24.15.0 e coincidiram byte a byte. Nenhum dado histórico
  de outra campanha foi incorporado.
- A limpeza retomada horas depois revelou defeito adicional: instância expirada
  aparecia ausente, mas o código ainda chamava terminate/waiter. Dois waiters
  expiraram em90s. Correção posterior à medição trata absent como terminal,
  sem ignorar falhas de API.17 testes de ciclo de vida passaram, incluindo o caso
  que rejeita qualquer terminate/waiter de instância comprovadamente ausente.
- Limpeza de recuperação e consultas independentes confirmaram instâncias,
  volumes, SG, IAM/profile e Scheduler ausentes. CloudTrail às17:45:58 UTC já
  registrava a VM principal ausente no alvo do Scheduler. Não se infere horário
  exato de término nem cobrança efetiva. A correção de limpeza não foi usada em
  novas medições. Protocolo segue rascunho; nenhuma coleta oficial ou carga final.

- Suplemento final:21 células válidas locais (17 antes,1 sobreposta,3 após a falha
  do controlador),1 interrompida e22 não executadas, todas sinalizadas no CSV.
  B3=400 passou nos controles HTTP, mas não teve medição; sensibilidade não começou.
  Trace real59–60 amostras/PID, maior intervalo pareado1,001447s; EF/B1/c64 passou
  com60 amostras e borda final~2ms. Não houve relaxamento de critério.
- Após limpeza corrigida/repetida, consulta independente confirmou ausências e
  cinco buckets persistentes. Relatório/custo distinguem shutdown solicitado,
  ausência posterior e horário exato de término não capturado; estimativa~US$0,20,
  cálculo conservador~US$0,64, sem consulta de cobrança efetiva. O suplemento
  de recuperação fica separado dos artefatos originais e da publicação INCOMPLETE
  do guest. Não houve outra campanha nem qualquer coleta oficial.

## 28 de novembro de 2026 — Evidência de suspensão externa e nova tentativa acompanhada

- Nova evidência do journal local: systemd-suspend entrou15:05:05 UTC de27/11 e
  voltou15:15:14; NetworkManager estava CONNECTING na consulta fatal15:15:33 e
  só chegou a CONNECTED_GLOBAL às15:15:49. Isso comprova suspensão/retomada do
  computador controlador, fora das aplicações e da EC2 medida. Não se atribui
  falha ao serviço AWS ou ao código funcional do Elyum; exceção de rede específica
  e origem da solicitação de suspensão não foram preservadas/determinadas.
- Guest continuou medindo; parada do serviço ocorreu depois, por SSM. Campanha
  anterior continua FAILED/intacta; relatórios anteriores não são reescritos.
- monitored.py obtém inibidor nativo temporário sleep:idle:handle-lid-switch/block,
  confere prova antes do controlador e libera ao sair. Spec exige a trava antes
  de operações AWS. Nenhuma configuração permanente do computador ou mudança
  em aplicações/M1–M3/runner medido. Scheduler e critérios permanecem.
- Gates: prova nativa de lock/liberação e recusa sem lock,18 casos de ciclo de
  vida,401 Vitest,20 Node,18 S3 e sete casos nativos de UserData, tipos/TS6,
  lint/formatação/sintaxe passaram. S3 isolado s3mon-20261128t030500z SUCCEEDED
  às03:05:15 UTC, três falhas simuladas antes da rede recuperadas, bucket removido.
  Preços/AMI/identidade renovados às03:04:47 UTC, mesmas tarifas.
- Autor autorizou condicionalmente nova campanha após comprovação externa. Novo
  ID/SHA e matriz44/30–60s ficam registrados antes da VM; sem juntar dados,
  escolher cargas finais, aprovar protocolo ou executar perf:collect.

## 28 de novembro de 2026 — Piloto acompanhado completo

- Campanha e3p-20261128t030900z, SHA a584ec9646959a0795c9d9c5dbb055f395c6d529,
  SUCCEEDED:44 VALID,0 INVALID,0 NOT_RUN; main36 e sensibilidade8. Todas as
  tentativas30/60s, sem juntar dados anteriores ou repetir por upload.
- Aplicações/versões/runner medido mantidos. Proteção nativa local conferida antes
  da VM e periodicamente; zero eventos de suspensão no journal durante campanha,
  97 consultas de estado da principal, maior intervalo47,002308s. Canário terminado
  pelo Scheduler, comprovado no CloudTrail. Fonte/planos/provas preservados.
- Guest concluiu com stage=completed/exit0/errors=[], processos parados e shutdown
  aceito. Principal terminou por Client.InstanceInitiatedShutdown às01:29:44 BRT,
  sem SSM/parada manual. Limpeza automática, repetida e independente confirmadas.
  Trava do controlador liberada ao sair; trava limitada adicional só para finalizar
  a recuperação/publicação local, liberada ao fim, sem settings permanentes.
- Recuperados81 objetos, hashes/versões/arquivos internos conferidos. Relatórios
  regenerados em ambas as fases com Node24.15.0: oito arquivos byte a byte idênticos.
  Nas44 células:50.252.192 respostas esperadas,1.834.695400 de B3, zero transportes
  e status inesperados; CPU pico gerador54%, trace59–60 amostras/PID, maxgap1,001303s.
- Sensibilidade B1/EF e FN teve RPS~18,55%/~21,96% menor na fase posterior. Registro
  descritivo pareado, sem atribuir causalidade, selecionar melhores ou fixar cargas;
  exige revisão antes do congelamento. Nenhum gate foi relaxado.
- Relatório completo em reports/e3-aws-pilot-monitored-campaign-2026-11-28.md;
  custo estimado~US$0,30 com reservas, sem consulta de fatura. Só seis buckets de
  campanhas persistem; dados antigos intactos. Nenhum perf:collect, tag oficial,
  aprovação do protocolo ou alteração M1–M3. Parar após o piloto.

## 30/11/2026 — pacote proposto de coleta oficial E3

Solicitação do autor: preparar um pacote revisável, sem provisionar recursos,
sem perf:collect e sem produzir resultados oficiais. O autor determinou B1/B2
c1/c4 e B3c1, dez repetições/30s+60s; isso não é aprovação do protocolo.

IA leu contratos/protocolos/planos/código e dados do único piloto SUCCEEDED
(e3p-20261128t030900z); FAILED somente como histórico. Ajustou exclusivamente
executor/controlador/configuração/testes/documentação. Nenhuma aplicação medida,
M1–M3 ou manifestação de aprovação humana foi alterada/criada. Commit de automação
830e270258f061f492cab00deba33af81ef0105f: modo oficial condicionado à revisão real,
config/afinidade preservadas, identidade em metadata, tag no snapshot, prazos
completos e estados explícitos mesmo em falha de relatório. PSI permanece
observacional e explícito, sem inventar limiar a partir de diferenças entre hosts.

Gates completos passaram:699 Vitest (406 evaluation),20 casos Node,19 ciclo de
vida Python,18 S3 Python,8 contrato CLI nativo (incluídos na suíte), tipos TS7/TS6,
lint/formatação, boundaries/manifests/origens. Tentativas inicialmente restritas
pelo sandbox (EPERM em loopback/spawnSync git) foram refeitas com acesso nativo;
nenhum gate foi desabilitado. O teste novo de corrupção do relatório identificou
um import ausente, corrigido antes do commit/gates finais. Oito relatórios do piloto
foram regenerados byte a byte dos brutos, sem modificar os originais.

AWS somente leitura: STS/AMI/subnet/routes/instância/preços/policies e HEAD/GET de
três objetos históricos, com versão/tamanho/checksum/bytes; nenhum PUT/criação,
remoção de recurso ou ensaio S3 mutável. Inibidor nativo adquirido/verificado/
liberado em check-only. Configuração/matriz/versões/hashes/duração/custo no pacote
proposto de30/11. Tag técnica após gates não representa aceite humano, não é
movida e não autoriza medir. SHA final no recibo posterior ao commit/tag.

campaign.json não rastreado identifica primeira campanha FAILED; conteúdo/hash
preservados, sem afirmar autoria do download local. Bundle usa somente Git
rastreado; exclusão explícita exige o hash histórico conhecido. Todos os dados de
piloto continuam separados dos futuros finais. Pendentes revisão do autor,
protocolo/registro humano reais e instrução separada de provisionamento/coleta.

## 30/11/2026 — persistência local do controlador, antes de autorizar a coleta

Autor pediu adicionar controlador independente da conversa, sem custo AWS anterior
ao teste. IA implementou persistent.py como serviço transitório systemd do usuário,
com Linger verificado, Restart=no, runtime12h/stop15min, logs/heartbeat/estado local,
repasse de TERM e recusa de restart do mesmo diretório. Não foi criado controlador
cloud nem feita chamada AWS. Ativação real fica para antes da execução autorizada.

Commit de código ed596eb8876b29dd1f90dbb8384c2b6dccf18c36, com13 casos Python de
persistência e novo gate de recusa de AWS fora do serviço. 700 Vitest/20 Node,
20 ciclo de vida,18 S3,8 CLI nativo passaram (subcasos Python incluídos nos wrappers),
tipos TS7/TS6, lint e proveniência;42 testes focados de performance/AWS passaram.
Aplicações, lockfile, critérios de carga e matriz200 não mudaram.

Provas nativas locais (sem SDK/CLI AWS remoto): SIGHUP encerrou sessão lançadora,
serviço continuou e concluiu; stop registrou INCOMPLETE/encerrou processo/liberou
inibidor; unidade com prazo reduzido comprovou RuntimeMax. Propriedades do serviço
real12h foram verificadas; a prova curta de prazo substituiu o comando por processo
inofensivo. Não foi encerrada a sessão gráfica nem reiniciado o computador.
Linger=no foi restaurado em todos os probes. Tentativa de set-property em unidade
já iniciada falhou e foi preservada, sem atribuir causa não registrada; outro ensaio
com prazo curto desde a criação passou. Nenhuma falha de campanha foi retomada.

V1 permanece em d796ffd81ef1e5806154a60a30abc647b75c7517. A proposta atual escolhe
baseline-v2 e transporta a referência configurada no snapshot; a nova tag será
criada depois dos gates, sem mover V1 ou declarar aprovação. Recibo final após
commit em results/persistent-controller-20261130; provas/hashes atuais no diretório
freeze/e3-2026-11-30-persistent. Não há arquivo de aprovação humana, recursos AWS
novos ou dados oficiais. Revisão e instrução de início continuam pendentes.

## 01/12/2026 — preparação do coletor estrutural P1

A pedido do autor, IA preparou o inventário completo e o coletor em branch própria
partindo de evaluation-baseline-v2 (48f5d3a930dbf93badacfddd848884399c936fc8).
Não houve coleta oficial P1, chamada AWS, mudança nas quatro aplicações, M1–M3,
automação/dados E3 ou movimento de tags. campaign.json histórico não rastreado
permanece intacto e fora dos commits/snapshots.

Regras foram registradas antes da validação em p1-structural-collection.md:
mapeamento semântico explícito, cloc2.06 com SHA-256 fixado, numstat Git,
SLOC em arquivos byte-idênticos separado de linhas físicas inalteradas em
arquivos modificados, import de hospedeiro distinto por arquivo e inventário
de integração no destino sem atribuição causal de reescrita obrigatória.
Ausências/duplicações/componentes ambíguos bloqueiam agregados e pedem revisão.

A IA implementou gerador, coletor, relatório e testes sintéticos; auxílio restrito
à ferramenta de avaliação, sem alegação de esforço humano de migração.
Somente fixtures descartáveis foram submetidas a cloc/diff, marcadas
VALIDATION_ONLY, com contagens esperadas manualmente definidas nos testes.
Artefatos de validação e tentativas de gates ficam em results/p1-preparation-20261201.
O instalador foi exercitado contra o arquivo oficial versionado de cloc, com hash
conferido. Não se infere conclusão estrutural das aplicações nesta preparação.

Falhas intermediárias preservadas: sandbox bloqueou spawnSync git e o comando foi
reexecutado com acesso nativo. Um import de cp no teste estava no módulo errado e
foi corrigido antes dos gates finais. O primeiro gate completo descobriu também
suítes na cópia histórica E3 dentro de results/; a resolução de dependências daquela
cópia causou falhas em testes duplicados. Vitest foi limitado aos testes reais do
pacote, sem excluir casos da suíte ou alterar o arquivo histórico. Os gates foram
repetidos; resultados finais estão no relatório de validação desta preparação.

Contrato v2.1 §10 cita V1; instrução atual do autor exige V2. Essa divergência fica
explícita no plano e na futura proveniência, sem reescrever o protocolo E3 aprovado
ou fabricar aprovação de P1/assinatura do orientador. Parar para revisão antes da
coleta oficial, inclusive das regras de denominador e classificação.

## 01/12/2026 — coleta oficial estrutural P1 autorizada pelo autor

Após revisão, o autor autorizou uma coleta EF→EE/FN→EN com produção da V2
48f5d3a930dbf93badacfddd848884399c936fc8 e implementação revisada9f2ee45.
O adendo específico ff69210 registrou a referência normativa V2 antes de medir,
resolvendo a menção histórica V1 somente para P1, sem mudar o protocolo E3.
Nenhuma aprovação do orientador foi fornecida ou fabricada.

IA conferiu162 arquivos/81 mapeamentos, hashes da baseline, cloc2.06/hash fixado,
testes do coletor e gates frescos no checkout. Passaram20 P1,720 Vitest totais,
suíte compartilhada, fronteiras/manifestos/proveniência e lint/formatação.
Executou p1:collect exatamente uma vez, ID p1-20261201t130958z, código0 e estado
COLLECTED_FOR_REVIEW. Auditoria posterior SUCCEEDED; conferiu brutos/somas/CSV,
826 arquivos do inventário e cinco artefatos idênticos após regeneração, sem
nova coleta. Apps/mapeamentos/regras não foram adaptados aos números.

A primeira gravação do comprovante de auditoria auxiliar falhou por variável
Path reutilizada como resultado de processo; a tentativa foi preservada. Somente
o script auxiliar foi corrigido, sem modificar o coletor, repetir a coleta ou
alterar resultados. Regeneração adicional manteve os hashes. Detalhes e números
descritivos em reports/p1-official-2026-12-01.md, sem conclusão do TCC ou esforço
humano atribuído à construção assistida por IA.

Os9.935 arquivos E3 inventariados e as tags permaneceram intactos; campaign.json
histórico manteve seu hash e ficou fora do snapshot/commits. Nenhuma operação
AWS, nova carga E3 ou implementação M1–M3. Dados e comprovantes são locais e
ficam separados dos pilotos e de outras campanhas.
