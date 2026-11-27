# Investigação e correção do piloto E3 FAILED — 27/11/2026

Campanha histórica `e3p-20261127t061407z`, código `4bc3afa`, permanece FAILED:
15 VALID, 1 INVALID e 28 NOT_RUN. Seus objetos, estados, relatórios e inventários
não foram modificados. Nenhum valor dessa campanha integra a nova campanha.
Esta investigação e suas correções foram autorizadas após o encerramento anterior.
O protocolo permanece rascunho, sem congelamento ou coleta oficial.

## Evidência consultada

Foram recuperados novamente do S3 `campaign.json`, `terminal.json`, `manifest.json`,
o checkpoint FINAL/recibo, bootstrap e operações/estado final do controlador.
SHA-256 de oito objetos e 249 arquivos internos conferidos. Cópia e inventário:
`packages/evaluation/results/aws/investigation-20261127/` (ignorado pelo Git).
O JSON não rastreado `docs/evaluation/reports/campaign.json` fornecido no checkout
foi preservado; corresponde ao snapshot anterior à publicação. Ele não entra no
snapshot Git enviado à nova VM, e seu hash fica registrado na preparação.

## 1. Janela temporal do pidstat

Para `016-r1-B1-l4-EF`:

| Evento                                            |        Epoch / duração |
| ------------------------------------------------- | ---------------------: |
| Executor envia start ao gate                      |       1795761991,863 s |
| pidstat, primeiro registro de cada PID            |           1795761992 s |
| pidstat, último registro de cada PID              |           1795762051 s |
| oha `summary.total`                               |         60,004307992 s |
| Fim de carga estimado pelo start + duração do oha | 1795762051,867307992 s |
| Executor observa fechamento do processo           |       1795762052,552 s |
| Fechamento menos janela do oha                    |          0,684692008 s |
| Último timestamp até fechamento                   |                1,552 s |
| Último timestamp até fim estimado da carga        |          0,867307992 s |

Há 60 registros por PID, contíguos, com diferença inteira de 1 s entre cada par.
A reconstrução das outras 15 tentativas encontrou entre aproximadamente 0,211 e
0,994 s entre a duração do oha e o fechamento observado. O dado histórico não tem
âncora interna do oha nem relógio de recepção das amostras: o fim estimado acima
é aproximação, não um timestamp interno exato. Não é possível demonstrar cobertura
contínua de cada milissegundo ou ausência absoluta de um trecho final não amostrado.
Não há evidência de perda interna de registros que justifique a mensagem antiga.

O [código do oha 1.17.0](https://github.com/hatoo/oha/blob/v1.17.0/src/main.rs)
mede a duração antes da impressão/saída do resultado. O
[código do pidstat 12.6.1](https://github.com/sysstat/sysstat/blob/v12.6.1/pidstat.c)
obtém os horários por `struct tm` e imprime `mktime` como inteiro em `-H`; os
relatórios são emitidos com stdout sem buffer. O gate anterior comparava essa
quantização com o fechamento do processo, confundindo carga com finalização.
Isso explica a reprovação sem indicar 1,552 s de carga efetivamente sem amostras.
Não se reclassifica a tentativa antiga: o critério vigente a invalidou.

Correção para novas tentativas, schema temporal 2:

- uma amostra inicial completa dos dois PIDs antes de liberar o gerador;
- âncora wall/monotônica enviada pelo gate imediatamente antes de `execve`;
- raw stdout preservado e trace de recepção de cada relatório, com relógio
  monotônico, timestamp inteiro original e inventário de PIDs;
- janela de carga alinhada à âncora de execução e à duração informada pelo oha;
  tempo até fechamento mantido separadamente, sem estender a janela de métricas;
- CPU/RSS calculados dos endpoints amostrados dentro dessa janela, sem o baseline
  ocioso nem relatórios posteriores de serialização/saída;
- limite existente de 1,5 s aplicado à cadência monotônica e às bordas da carga;
  reprovar trace ausente/incompatível, relatório duplicado/atrasado, ausência de
  PID, ausência de baseline e cobertura insuficiente;
- o intervalo parcial final pode não fornecer um endpoint dentro da carga.
  Exigem-se pelo menos `floor(duração) - 1` endpoints (e no mínimo dois), com
  bordas verificadas, PIDs pareados e nenhum intervalo observado acima de 1,5 s.
  Não se usa igualdade entre segundos inteiros como prova de cadência exata;
- a âncora antecede a inicialização interna do binário por um pequeno intervalo.
  Esse alinhamento é uma aproximação explícita; não se reivindica instrumentação
  interna do oha nem cobertura contínua das frações entre amostras. Demoras na
  recepção também invalidam a observabilidade, ainda que a ferramenta tenha lido
  `/proc` antes delas. O orçamento de finalização do processo é limitado a 7 s.

Testes incluem intervalos de 1,499999/1,5/1,500001 s, salto inteiro normal com
cadência real regular, perda interna de relatório, borda final descoberta,
trace/baseline ausente e preservação do caminho histórico de validação.

## 2. Finalização normal do guest

O bootstrap fixava PATH sem `/sbin` e `/usr/sbin`, mas seu trap EXIT chamava
`shutdown -h now` sem caminho absoluto. Com esse PATH, `command -v shutdown`
falta, enquanto `/sbin/shutdown` existe no Linux usado. O log histórico é enviado
antes da chamada; portanto não preservou a mensagem posterior de comando ausente.
O encadeamento estático e a reprodução explicam o defeito. Não há log tardio da
VM já removida que permita excluir toda outra falha simultânea.

Correção: PATH completo, `/sbin/shutdown` absoluto, trap com `set +e` e finalizador
Python independente do serviço de benchmark, embutido no user-data do mesmo SHA.
O finalizador para a unidade com KillMode=control-group, verifica MainPID/estado,
publica o log, recupera o terminal e confere o hash do manifesto. Se isso falhar,
publica arquivo emergencial com todos os brutos locais e relatório/estado de falha.
Uploads recebem SHA-256 explícito e verificação HEAD e GET. Falhas de upload não
impedem o bloco finally de solicitar shutdown absoluto, com fallback poweroff.

O SO agenda término em um minuto; o comprovante da solicitação aceita é publicado
antes desse prazo em `control/guest-finalization.json`. O controlador exige esse
comprovante, a entrega terminal e término observado. A confirmação de aceite do
SO não é confundida com comprovação de término da EC2. O Scheduler externo de
três horas continua independente, e o canário testa seu disparo separadamente.

## 3. Limpeza do controlador

O acesso incondicional a `Reservations[0].Instances[0]` gerava IndexError quando a
consulta de uma instância já terminada retornava lista vazia. A limpeza saía antes
de remover IAM/profile, security group e grupo Scheduler. Outro problema era
poder interromper tratamento/relato ao falhar uma publicação de erro.

Correção: estado `absent` explícito, manutenção do inventário de volumes mesmo
quando a EC2 desaparece, redescoberta por tag para respostas de criação perdidas,
tratamento específico de NotFound e operações de exclusão idempotentes. A limpeza
é conferida novamente em chamadas repetidas; erros de autorização/conectividade
não contam como ausência. Há verificação de volumes, roles/profile, SG e Scheduler;
se término/volumes não puderem ser confirmados, preserva-se o guard e registra-se
falha em vez de declarar remoção. Sinais SIGTERM/SIGINT chegam ao finally, mesmo
com publicação incompleta; SIGKILL/travamento continua coberto pelo Scheduler.

## Estados e publicação

Na campanha antiga, `campaign.json` foi escrito com delivery PENDING antes dos
uploads; `terminal.json` imutável foi publicado depois, com S3_VERIFIED e hash do
inventário. Não há contradição de entrega: são momentos distintos, mal rotulados.
Seu conteúdo histórico permanece intacto.

Novas campanhas distinguem explicitamente:

- `campaign.json`: PRE_PUBLICATION_SNAPSHOT, aponta para `terminal.json`;
- `terminal.json`: FINAL_CAMPAIGN_PUBLICATION; estado da medição e da publicação,
  com SHA-256 dos bytes exatos de `manifest.json` e uploads recuperados;
- `control/guest-finalization.json`: parada dos processos e aceite do shutdown;
- `control/final-state.json`: FINAL_OPERATIONAL_STATE após término e limpeza,
  com relatório operacional e inventário verificados. É o estado final global.

Um terminal de medição bem publicado não mascara falha posterior de encerramento
ou limpeza. Em falha de publicação normal, `emergency/` conserva o estado parcial.
Se o S3 estiver indisponível, os dados permanecem locais enquanto a VM vive;
o controlador recupera o último checkpoint disponível e declara FAILED/INCOMPLETE,
sem alegar garantia de entrega em uma indisponibilidade permanente do serviço.

## Validação antes de provisionar

- 399 testes Vitest do pacote e 20 testes Node de fronteiras/manifestos.
- Dez casos Python de ciclo de vida, incluídos pelo teste de automação: guest
  falho, upload corrupto/indisponível, trap cujo finalizador falha, SIGTERM real
  do controlador, resposta EC2 vazia, limpeza repetida, provisionamento parcial
  e AccessDenied preservado como erro.
- Piloto local `pilot-20261127T120405293Z-85fb3bd1`: 12/12 válidas, B1–B3 × quatro
  tratamentos, aquecimento 0,2 s e medição 3 s, identificado como piloto.
  A primeira tentativa local no sandbox falhou com listen EPERM, sem medição;
  ela também foi preservada. Reexecução usou autorização de loopback existente.
- Pilotos técnicos de falha: `pilot-20261127T121102050Z-d6db8144` confirmou
  FAILED por saturação simulada e `pilot-20261127T121106858Z-f2b2bfdb` confirmou
  INCOMPLETE por prazo; ambos preservados separadamente, sem reuso de medições.
- Tipos do pacote, compatibilidade TS6, lint/formatação, bash -n e py_compile;
  conferência de inventário e regeneração dos relatórios registrada na preparação.
- O SHA final será gravado no spec antes do provisionamento. Nenhuma aplicação
  de produção foi alterada; código de automação não será corrigido durante a
  próxima campanha. Nova falha encerra o ID e exige outra proveniência.
