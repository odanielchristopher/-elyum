# Preparação e validação de E1 — 01/12/2026

Estado: **PREPARATION_VALIDATED**, pronto para revisão anterior aos seis patches.
Nenhum cenário M1–M3 foi implementado; nenhuma coleta oficial E1 foi executada.
Não há conclusões experimentais, estimativa de produtividade ou operações AWS.

## Política, baseline e suporte

- Branch de suporte: feat/e1-preparation, preservando os resultados P1/E3.
- Adendo anterior aos patches: b3ca39058b074c7ad4e3ca97b12e186260756fcf,
  [política E1](../e1/policy-addendum-2026-12-01.md).
- Implementação de suporte:71263ba094c75075582c240e419c76608e043116.
- Baseline dos seis patches: evaluation-baseline-v2,
  48f5d3a930dbf93badacfddd848884399c936fc8.
- IA permitida simetricamente para implementar/revisar/diagnosticar/corrigir,
  sob supervisão/validação do autor. Sem arquivamento obrigatório de prompts,
  respostas ou diários; declaração única no TCC posteriormente.
- Protocolo preservado de E3 não foi reescrito. Nenhuma aprovação do orientador
  foi fornecida ou registrada por esta preparação.

[Plano de execução](../e1/execution-plan.md),
[matriz e adaptações](../e1/acceptance-matrix.md),
[regras de contagem](../e1/counting-rules.md).

## Aceitação comum e prova no baseline

Casos executáveis iguais para ambos os tratamentos, carregando somente o startup
público compilado. Servidores novos, estado isolado, HTTP real, controle de health,
logging false e cleanup. Falha de requisito é separada de erro do harness.

| Cenário | Casos por tratamento | PASS no baseline | REQUIREMENT_FAILURE esperada | HARNESS_ERROR |
| ------- | -------------------: | ---------------: | ---------------------------: | ------------: |
| M1      |                   16 |                1 |                           15 |             0 |
| M2      |                   40 |               23 |                           17 |             0 |
| M3      |                   15 |                0 |                           15 |             0 |

Os mesmos números foram observados em EF e FN. O critério não é simplesmente
"algum teste falhou": cada caso possui resultado esperado de baseline e todas
as classificações conferiram. Exemplos de ausência: cancellation não preservada,
entrada inválida aceita, rotas protegidas ainda públicas e header request ID
inexistente. Não foram aceitos erros de import/startup/rede/cleanup como prova.

Regressão existente em cópia congelada V2:88 testes passaram em EF e88 em FN
(82 contrato,3 smoke,3 equivalência por execução individual). O gate integral do
suporte manteve também as quatro variantes. Os testes comuns originais não foram
editados. A cópia adaptada futura registra substituições/hash e recusa desvio.

M1 cobre limites após trim, dados inválidos, confirmação, persistência/GET/lista
e transições/imutabilidade HTTP. M2 cobre8 rotas ×5 formas de credencial,
401/403/códigos/source e públicos. M3 cobre UUID padrão/injetado/preservado,
gerador independente, IDs inválidos,200/400/404/409/500 e20 requisições simultâneas.

Critérios locais adicionais, congelados agora mas implementados e medidos com
cada patch:

- M1: teste de domínio real fora de HTTP, chamando assertM1Domain; ponte deve
  somente adaptar a API, sem repetir trim/validação em um fake. Construtores,
  restauração, ausência em pending/confirmed, mutação e transições são cobertos.
- M3: teste com caso de uso real e duas requisições HTTP; barreira exige entrada
  simultânea antes de liberar, com consulta ao contexto antes/depois do await.
  Helper validado em servidor controlado: contexto isolado passou, variável
  global contaminada foi rejeitada. Isso valida o critério, não implementa M3
  nas aplicações. A ponte e sua instrumentação real serão parte do patch.
- M2: revisão arquitetural confirma hooks Fastify e ausência de política duplicada
  em domínio/usecases; sucesso HTTP não é prova dessa posição arquitetural.

O fluxo e1:verify exige aceitação comum, regressão adaptada, testes locais
existentes e os títulos obrigatórios M1/M3. Ausência do teste específico não vira
sucesso. O autor revisará as fontes dos testes locais, não apenas seus títulos.

## Seis execuções independentes preparadas

| Ordem | Branch   | Worktree sob results/e1-preparation-20261201/worktrees/ |
| ----: | -------- | ------------------------------------------------------- |
|     1 | e1/m1-ef | M1-EF                                                   |
|     2 | e1/m1-fn | M1-FN                                                   |
|     3 | e1/m2-fn | M2-FN                                                   |
|     4 | e1/m2-ef | M2-EF                                                   |
|     5 | e1/m3-ef | M3-EF                                                   |
|     6 | e1/m3-fn | M3-FN                                                   |

Todos HEAD=48f5d3a930dbf93badacfddd848884399c936fc8 e Git limpo.
Não foram instaladas dependências nesses worktrees nem implementadas soluções.
Suporte, testes comuns e documentos ficam na branch de preparação, fora do diff
medido de produção. Os seis e1:check passaram com manifests históricos V2 e
fronteiras atuais; nenhum hash histórico foi atualizado para aceitar um patch.

## Coletor e validação controlada

Reutiliza pin cloc2.06, hash, IO/escopo e verificação de inventário de P1, sem
alterar o coletor P1. Hash cloc:
ed9fbdd081a2ceb933ea490b3c1cfacc87d3898ae2650d0d6756439695a836c8.
Git numstat com opções explícitas, snapshots before/after, diff completo e
numstat completo preservados; correspondências de rename são explícitas.
Responsabilidades novas exigem classificação; imports Elyum/Fastify são extraídos
por AST; conceitos arquiteturais não são inferidos. Tokens iguais sem trivia
sinalizam apenas revisão de formatação/comentário, sem excluir churn.

**Somente no exemplo sintético**:baseline de6 SLOC de produção, churn de
produção9 e de testes2; renomeação sem edição tem churn0; adição/remoção e
alterações em vários componentes reconciliadas. O denominador é toda produção
da baseline, não apenas arquivos tocados; testes permanecem separados.

11 testes de preparação passaram, cobrindo harness, critérios locais,
classificação, isolamento assíncrono, mudança localizada/distribuída,
adição/remoção/rename, formatação, somas, integridade e rejeição de drift no
framework/dependências/outro tratamento/testes comuns/suporte sujo. O último
ensaio persistido está em controlled-collector-freeze, mode VALIDATION_ONLY.
O relatório público foi regenerado sem Git/cloc: summary.md, files.csv,
components.csv, data.json e inventory.json ficaram byte a byte iguais.

## Gates e preservação

- pnpm test:ci:731 testes Vitest, incluindo438 evaluation (20 P1 e11 E1);
- fronteiras17 casos Node e manifestos3 casos, mais check:boundaries/manifests;
- pnpm typecheck (TS7) e typecheck:ts6 passaram;
- lint/formatação, check:origins, formato dos documentos e diff --check passaram;
- teste dedicado test:e1:11/11, cloc real, sem integrações puladas;
- Git2.43.0, cloc2.06, Perl5.38.2. Gates completos e prova vermelha final usaram
  Node24.15.0; ensaio controlado persistido usou Node24.22.2, explicitado em metadata.

Validação objetiva/logs em
packages/evaluation/results/e1-preparation-20261201/:
validation-proof.json, gates-final.json, baseline-gates.json,
baseline-red-final-schema/baseline-red.json, execution-setup.json,
controlled-collector-freeze/ e logs. Dados de validação são locais, ignorados no
Git e separados dos resultados oficiais.

Tentativas intermediárias de preparação ficaram preservadas. Houve ajustes de
imports/lint e de script auxiliar de edição antes dos gates finais; não houve
falha de implementação de cenário, flexibilização por tratamento ou resultado
oficial descartado/selecionado. As verificações finais usaram o código revisto.

As quatro aplicações, framework, adaptadores, dependências/lockfile, coletor e
relatórios versionados P1, código/protocolo E3 e tags permaneceram intactos.
Foram conferidos10.786 arquivos locais de evidência P1/E3 sem alteração de
hash/tamanho (dependências/build/caches fora desse inventário). O arquivo
histórico não rastreado docs/evaluation/reports/campaign.json permanece excluído,
SHA-256 25946056b2710bf2c3ba58cb0b8415bbac3448cb9626bb808b042f0ad7d132c7.

## Revisão necessária antes dos patches

Revisar matriz/adaptações, os drivers locais previstos e regras/denominadores,
inclusive a opção pública proposta requestIdGenerator para M3. O contrato
original exige substituição do gerador, mas não nomeava essa opção. Nenhuma
incompatibilidade concreta com APIs da baseline foi demonstrada; soluções não
foram implementadas. Se aparecer incompatibilidade, apresentar antes de propor
alteração do framework. Sem decisão adicional inventada para precedência de
múltiplos erros não especificada ou aceitação de outras versões de UUID.

Comandos por execução para instalar/build, implementar, verificar, classificar,
coletar e regenerar estão no plano. **Parar aqui para revisão.** Não há patch
M1–M3, coleta oficial E1 ou conclusão experimental nesta entrega.
