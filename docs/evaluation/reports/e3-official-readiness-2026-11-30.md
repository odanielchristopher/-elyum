# Preparação E3 oficial — pacote para revisão

30/11/2026. **Não é resultado oficial, aprovação do protocolo ou autorização AWS.**
O [plano e procedimento](../e3-official-execution-plan-2026-11-30.md),
[protocolo proposto](../evaluation-protocol-v0.3-draft.md),
[configuração exata](../../../packages/evaluation/benchmarks/aws-official.json) e
[ordem completa](../freeze/e3-2026-11-30/order.md) compõem a entrega.

## Diagnóstico e correções

Antes das mudanças: wrapper forçava pilot, prazos ativos3h não comportavam5h
nominais, gate oficial exigia limiar PSI não definido pelo piloto, snapshot não
trazia tag e identidade runtime alterava hash do config. Não havia configuração
oficial exata. Corrigidos em830e270258f061f492cab00deba33af81ef0105f, sem alterar
aplicações/lockfile/manifests de produção. Controle oficial exige registro humano
compatível antes de preparar/rodar AWS e no guest antes da carga; configurações e
hashes da automação/deadlines são vinculados. Fonte rastreada e tag explícita no
snapshot; original avulso excluído. Afinidade/cpu groups do piloto são exigidos,
sem assumir independência física. VM/serviço/runner/checkpoints têm prazos compatíveis.

PSI obrigatório observacional foi tornado explícito, preservando critério de steal

> 2% e gerador >=95% usados no piloto. Não foi inventado limiar de pressão, frequência,
> temperatura ou overhead. Report failure retém todas as posições INVALID/NOT_RUN,
> com estado registrado separado, sem UNVERIFIED como substituto de execução.

## Gates observados

| Verificação                                        | Resultado                                                                          |
| -------------------------------------------------- | ---------------------------------------------------------------------------------- |
| pnpm test:ci (Node24.15.0)                         | 699 Vitest, incluindo406 evaluation;20 casos Node de boundaries/manifests          |
| Suíte comum                                        | 328 casos baseline +12 smoke;3 equivalências B1–B3; HTTP real/entrypoints públicos |
| Executor                                           | 30 testes: desenho200, balanço5/5,400 esperado, falhas/transporte/trace/relatório  |
| AWS wrapper                                        | 11 testes;19 casos Python ciclo de vida,18 S3 e8 CLI nativo; sem AWS real mutável  |
| pnpm typecheck / typecheck:ts6                     | passaram TS7/TS6                                                                   |
| pnpm ci:lint                                       | passou lint/formatação de todo monorepo                                            |
| check:boundaries / check:manifests / check:origins | passaram; independência/imports e hashes históricos preservados                    |
| Bash / Python / git diff --check                   | passaram                                                                           |
| Recomputação do piloto                             | 44 brutos válidos;8 arquivos de relatório byte a byte idênticos, em cópias         |
| AWS leitura                                        | STS/AMI/preços/rede/tipo/policies e HEAD/GET de3 objetos históricos íntegros       |
| Trava do controlador                               | check-only nativo adquiriu/verificou/liberou; sem mudança permanente               |

Logs em packages/evaluation/results/readiness-20261130/; o inventário
freeze/e3-2026-11-30 registra hashes dos comprovantes. Primeiras tentativas com
sandbox restrito produziram EPERM em portas/spawn Git; foram repetidas nativamente,
sem afrouxar testes. Um import ausente no novo fallback foi encontrado e corrigido
antes do commit e gates finais; não há falha remanescente alegada como passada.
Aviso Node de module type de fixture é preexistente ao preparo e não é falha de gate.

## Inventário funcional e do piloto

B1 GET /health200; B2 POST /orders/preview200 válido; B3 mesma rota inválida400.
Corpos e headers normativos usam fixtures compartilhadas, iguais antes/depois
da carga. Durante carga somente contadores observáveis do oha. Três objetos
recuperados em30/11 confirmaram versão/bytes/SHA-256 contra a cópia preservada.
Oito summary/CSV/manifest/terminal foram regenerados nos dois recortes do piloto;
nenhum dado FAILED ou resultado oficial entra nesta evidência.

Justificativa de carga usa somente CPU/mínimo testado: c1 menor, c4 primeiro com
servidor próximo da capacidade da CPU atribuída nos quatro tratamentos. B1c64
sensibilidade posterior −18,55%EF/−21,96%FN é limitação, sem atribuição causal.
Não foi usado overhead Elyum/nativo para escolher carga.

200 posições únicas,50 blocos,100 pares EF–FN/EE–EN; dez repetições e ordem5/5
por cenário/carga/host com seed20261130. Falha interrompe e mantém INVALID e
NOT_RUN; não preenche lacunas com medições novas. Relatório contém todos os pares,
inclusive incompletos, efeitos descritivos individuais e média/mediana, sem IC.

## Arquivo avulso e baseline

`docs/evaluation/reports/campaign.json` está não rastreado e descreve
`e3p-20261127t061407z`, FAILED15 válidas/44 planejadas, snapshot deliveryPENDING.
SHA-25625946056b2710bf2c3ba58cb0b8415bbac3448cb9626bb808b042f0ad7d132c7.
Seu conteúdo identifica a origem da campanha; registros disponíveis não comprovam
quem criou a cópia local. Não foi apagado/alterado/adicionado ao Git. Prepare exige
exclusão explícita/registrada; o bundle só contém checkout Git rastreado. A verificação
read-only também recusa se esse conteúdo mudar ou houver outro untracked.

Tag evaluation-baseline-v1 criada somente após gates, apontando ao commit documental
final desta entrega; não é declaração de aprovação nem foi enviada ao remoto.
SHA completo final resolvido no recibo técnico local e na entrega ao autor. Este
arquivo não grava o próprio SHA do commit para evitar autorreferência. Mudanças
posteriores exigem revisão e nova proveniência; não mover baseline silenciosamente.

## Pendências antes de AWS

1. Revisão humana do protocolo/pacote e política PSI, com registro verdadeiro;
   revisão do orientador pendente ou declarada. Esta preparação não cria aprovação.
2. Instrução separada para provisionar/iniciar, ID final novo e preflights frescos
   <=2h: preços/identidade e ensaio isolado PUT→HEAD→GET. O ensaio que cria/remove
   bucket foi deliberadamente deixado para a etapa autorizada.
3. Confirmar checkout/tag/SHA/hashes; se necessário disponibilizar a tag no remoto
   mediante instrução, sem atribuir publicidade remota a uma tag local.
4. Rever condições reais da VM/topologia/versões antes da primeira carga, contrato
   nativo do JSON UserData definitivo, Scheduler e negativa de IAM no guest.

Nominal5h de carga, previsão principal7h, limite externo10h; custo estimado
US$1,54 esperado/US$2,08 reserva conservadora, hipóteses no JSON, sem cobrança
real consultada. Nenhum recurso AWS criado, nenhuma publicação/medição oficial.
Os seis buckets históricos continuam persistentes; retenção explicitamente separada.
