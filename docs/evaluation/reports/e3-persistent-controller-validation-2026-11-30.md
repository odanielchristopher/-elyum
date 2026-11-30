# Controlador persistente — validação local

Revisão do pacote E3 de30/11/2026, **sem iniciar coleta, AWS ou controlador real**.
Código em ed596eb8876b29dd1f90dbb8384c2b6dccf18c36. [Operação futura](../e3-local-persistent-controller-2026-11-30.md),
[plano atualizado](../e3-official-execution-plan-2026-11-30.md) e
[comprovantes](../freeze/e3-2026-11-30-persistent/README.md).

- Serviço transitório do usuário fora da sessão/terminal, Linger verificado,
  background.slice, stdin=null, logs0600, Restart=no, RuntimeMax12h/stop15min.
- Wrapper mantém monitored.py/inibidor até o controlador concluir cleanup;
  heartbeat/terminal local independente. Fora do cgroup/InvocationID/limites
  previstos, gate impede operações AWS. Config/SHA/revisão humana também exigidos.
- Start incerto/falha não é retomado; marker preservado. Stop encaminha TERM para
  permitir cleanup; depois do timeout systemd encerra o grupo. Não há reboot/resume.
- Configurar/iniciar serviço real ficou para a etapa autorizada. Nenhum daemon
  cloud, gasto de hospedagem AWS ou alteração permanente de energia foi criado.

## Gates e provas

| Gate                                                | Resultado                                                                      |
| --------------------------------------------------- | ------------------------------------------------------------------------------ |
| pnpm test:ci                                        | 700 Vitest,407 evaluation;20 casos Node                                        |
| Foco executor/AWS                                   | 42 testes, incluindo wrappers Python                                           |
| Persistência Python                                 | 13 casos sem AWS ou alteração real de configurações                            |
| Lifecycle/S3/CLI                                    | 20/18/8 casos; chamadas nativas de lançamento somente localhost unsigned       |
| typecheck / typecheck:ts6 / ci:lint / check:origins | passaram                                                                       |
| Python/Bash / diff                                  | passaram                                                                       |
| Sessão PTY/SIGHUP                                   | lançador encerrado; heartbeat continuou; serviço SUCCEEDED                     |
| Stop nativo                                         | supervisor INCOMPLETE, processos parados, inibidor liberado, sem restart       |
| Prazo nativo                                        | mesma construção de serviço, processo inofensivo, RuntimeMax2s; TERM observado |
| Restauração                                         | Linger no→yes→no; sem serviço/inibidor de prova ativo ao concluir              |

Provas de sessão/stop incluem hashes exatos de persistent.py/monitored.py.
Não foi realizado logout gráfico completo nem reboot; a continuidade após logout
apoia-se no gerente Linger verificado e na documentação systemd. O computador
precisa permanecer ligado/com rede. Scheduler externo10h/guest9h30 continuam
protegendo a EC2 se o host morrer; recuperação/limpeza posterior pode ser necessária.
Não se promete monitoramento contínuo do assistente ou failover de computador.

A tentativa de set-property em unidade existente falhou, sem erro específico
preservado; o arquivo permanece no pacote de evidência. O mecanismo foi testado
por unidade de prova criada com duração curta. Não houve medição ou campanha AWS
interrompida por esse ensaio. Unidades/provas não executam ferramentas de carga.

## Congelamento proposto e estado

V1 preservada em d796ffd81ef1e5806154a60a30abc647b75c7517; referência atual proposta
V2 criada somente após gates, com SHA no recibo final local. O snapshot passa a
transportar a tag configurada, em vez de usar V1 fixa. Não reutilizar aprovação
anterior: config/campaign/protocol/executor/automation hashes mudaram. Nenhuma
aprovação humana foi fabricada; protocolo0.3 continua rascunho para revisão.

As quatro aplicações, manifests, lockfile e matriz de200 posições foram comparados
com V1 e permaneceram iguais. docs/evaluation/reports/campaign.json segue não
rastreado e inalterado, excluído do snapshot. Dados de piloto/FAILED não foram
alterados ou combinados. Custo previsto da campanha permaneceUS$1,54/reservaUS$2,08;
supervisor local não cria recurso AWS extra. Buckets históricos não foram tocados.
