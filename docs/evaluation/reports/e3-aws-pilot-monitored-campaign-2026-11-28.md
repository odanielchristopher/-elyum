# Piloto E3 acompanhado — SUCCEEDED

Campanha **e3p-20261128t030900z**, SHA
**a584ec9646959a0795c9d9c5dbb055f395c6d529**. Execução técnica **SUCCEEDED**:
**44 VALID,0 INVALID,0 NOT_RUN**, incluindo B3 e sensibilidade do gerador.
Guest terminou normalmente, sem parada manual, e o controlador publicou estado
final SUCCEEDED e removeu os temporários. Dados de campanhas anteriores não foram
incorporados; todas continuam preservadas nos respectivos estados FAILED.

Não houve coleta oficial, escolha de concorrências finais, aprovação/congelamento
do protocolo, tag de baseline oficial ou alteração das aplicações/M1–M3.

## Validação da causa anterior

A [investigação posterior](./e3-controller-host-suspend-2026-11-28.md) encontrou
no journal do computador controlador a suspensão de27/11,12:05:05 a12:15:14 BRT.
A consulta EC2 fatal ocorreu às12:15:33, com rede ainda em CONNECTING; CONNECTED_GLOBAL
só apareceu às12:15:49. O guest continuou medindo. Sua parada posterior foi comandada
por SSM às12:21:48, não uma queda espontânea do Elyum.

O evento desencadeador foi externo às aplicações/VM medida: suspensão e retomada
da rede do host controlador. A automação tratava a falha de consulta como fatal e
não impedia suspensão. A exceção específica de rede e quem solicitou a suspensão
não são determinados pelos registros; não se atribui uma indisponibilidade à AWS.
Essa evidência nova não reescreve os relatórios históricos, antes indeterminados.

Nova proteção operacional: monitored.py segura systemd-inhibit em modo block,
what=sleep:idle:handle-lid-switch. O spec exige prova nativa antes de operações AWS;
sem ela, o controlador recusa iniciar. A prova foi publicada nos inputs. Nenhuma
configuração permanente foi alterada. O journal não registrou suspensão durante
esta campanha. Houve97 consultas de estado da principal, maior intervalo47,002308s.
A trava do controlador foi liberada ao sair; uma trava temporária adicional, limitada
a30min, protegeu apenas a recuperação/publicação local e foi liberada ao concluir.

## Gates e matriz

[Plano prospectivo](../e3-aws-pilot-monitored-plan-2026-11-28.md), registrado antes
da VM:401 Vitest,20 casos Node,18 de publicação S3,18 de ciclo de vida e sete casos
nativos de serialização UserData passaram, além de tipos/TS6, lint/formatação e
sintaxe. Provas nativas confirmaram lock ativo, liberação e recusa sem lock.

Preflight S3 real s3mon-20261128t030500z SUCCEEDED às00:05:15 BRT: três falhas
simuladas antes do despacho PUT/HEAD/GET, seguidas de operações reais com
versão/tamanho/SHA-256/bytes conferidos; bucket/versões removidos. Preços, AMI,
identidade e checksums foram revalidados às00:04:47 BRT. Source/bundle/SHA,
versões, configuração, seed e matriz foram preservados antes do provisionamento.

Uma repetição por célula, EF/FN/EE/EN, seeds20261127/20261128; cada tentativa teve
30s de aquecimento e60s de medição:

| Fase                  | Cenário                  | c         | Planejadas | VALID | INVALID | NOT_RUN |
| --------------------- | ------------------------ | --------- | ---------: | ----: | ------: | ------: |
| main                  | B1 GET /health           | 1,4,16,64 |         16 |    16 |       0 |       0 |
| main                  | B2 preview válido        | 1,4,16,64 |         16 |    16 |       0 |       0 |
| main                  | B3 inválido,400 esperado | 1         |          4 |     4 |       0 |       0 |
| generator-sensitivity | B1                       | 64        |          4 |     4 |       0 |       0 |
| generator-sensitivity | B2                       | 64        |          4 |     4 |       0 |       0 |
| Total                 |                          |           |         44 |    44 |       0 |       0 |

Nenhuma tentativa foi repetida ou substituída por falha de upload. Ordem pareada/
balanceada e reinício do servidor por célula foram preservados. Instalação/build/
testes ficaram fora das janelas medidas; checkpoints foram enviados entre blocos.

## Ambiente e controles

EC2 c6i.xlarge em us-east-1/us-east-1a, AMI ami-0a951420c495183dc, gp3 criptografado
20GiB/3.000IOPS/125MiB/s com DeleteOnTermination; IMDSv2, SG sem ingresso e nenhum
SSH/HTTP público. Servidor sem logging e oha em processos separados em loopback.
UserData real recebido pela EC2 conferiu14.705bytes/hash após uma decodificação.

Node24.15.0, pnpm10.28.2, oha1.17.0, sysstat12.6.1, util-linux2.39.3, CLI2.42.4;
kernel7.0.0-1018-aws, Xeon Platinum8375C. Metadata confirma SHA correto/dirty=false,
sem tag oficial. Topologia guest rotula os grupos[0,2] e[1,3]; servidor0, gerador1
na principal e1,3 na sensibilidade. Um worker/capacidade declarada de uma CPU em
ambas. Rótulos do guest não provam isolamento físico no host. Frequência contextual
e temperatura não invalidam; critérios prévios de contenção não foram relaxados.

Equivalência de corpos/headers normativos B1–B3 passou antes/depois das44 células.
Durante carga, oha observa contadores de status/transporte, throughput e latências;
não há verificação do corpo/header de cada resposta. HTTP400 de B3 é esperado e
integra suas latências/throughput, separado de transporte/status inesperado.

## Métricas e sensibilidade

Foram50.252.192 respostas esperadas, incluindo1.834.695 HTTP400 de B3; **zero**
status inesperado e **zero** falhas de transporte. CPU média do gerador9,07–48,16%,
pico máximo54%, abaixo do gate95%. Steal máximo0,004216%, abaixo do gate2%; PSI
permanece observacional. Nenhum descarte técnico ou amostra perdida foi registrado.

As44 linhas completas estão em review/summary.csv e review/metrics.md, por fase,
cenário, tratamento e concorrência: RPS, latência média/p50/p95/p99, erros, CPU média
do servidor, RSS mediana/máxima e CPU média/pico do gerador. Todos os resultados,
sem seleção dos melhores, estão preservados.

Sensibilidade descritiva em c64, mesma VM, gerador1 →1,3:

| Cenário | Trat. | RPS principal | RPS sensibilidade | Variação RPS | Pico CPU gerador principal/sens. |
| ------- | ----- | ------------: | ----------------: | -----------: | -------------------------------: |
| B1      | EF    |      34162,13 |          27825,55 |      −18,55% |                           41/33% |
| B1      | FN    |      44307,01 |          34577,02 |      −21,96% |                           54/41% |
| B1      | EE    |      16784,89 |          16725,96 |       −0,35% |                           22/22% |
| B1      | EN    |      26568,00 |          26534,61 |       −0,13% |                           32/33% |
| B2      | EF    |      13038,73 |          13002,16 |       −0,28% |                           18/17% |
| B2      | FN    |      15750,20 |          15690,13 |       −0,38% |                           21/21% |
| B2      | EE    |      10776,57 |          10787,73 |       +0,10% |                           14/15% |
| B2      | EN    |      15649,38 |          15797,10 |       +0,94% |                           22/22% |

B1/EF e B1/FN exigem revisão da sensibilidade antes de congelar o desenho. Não se
atribui a variação à afinidade: é uma observação por configuração em fase posterior,
com confundimento temporal possível, sem repetição/intercalação capaz de identificar
causa. CPU abaixo95% não prova ausência de todo gargalo. Não se aplica corte
arbitrário de ganho nem se escolhem as concorrências finais com esses números.

## Trace, integridade e regeneração

Todas as44 células passaram pelo schema temporal2: baseline pareado, PIDs corretos,
59–60 amostras/PID. Recomputação das recepções monotônicas: maior intervalo pareado
1,001303s, maior borda inicial0,999111s e final1,000538s, abaixo de1,5s. O maior
fechamento posterior do processo foi0,964180s, separado da janela oha. O gate não
foi aumentado e a quantização de timestamps não foi tratada como perda automática.
Prova por célula em review/temporal-proof.json.

Recuperados **81 objetos originais**, com checksums, tamanho/versões e manifestos;
arquivos internos dos checkpoints e vínculo terminal/manifesto conferidos.
Regeneração com Node24.15.0 em cópias separadas produziu summary.md, summary.csv,
manifest.json e terminal.json **byte a byte idênticos nas duas fases** (oito arquivos).
Brutos originais não foram modificados. Comprovante em review/report-regeneration-proof.json.

## Finalização e recursos

Canário i-05e817e46f0c2cb20: lançamento00:10:37 BRT, prazo00:14:37; CloudTrail
confirma TerminateInstances pelo Scheduler às00:14:57, evento
acbd3606-a1b0-4642-8a1b-b8f976a4edce. Término observado00:15:22.764294;
volume vol-0bdf6a036dd96d5f4 ausente depois. O limite independente foi validado.

Principal i-0e2b492acb014b2f9: lançamento00:15:40 BRT, prazo externo03:15:40.
Terminal do guest SUCCEEDED/S3_VERIFIED às01:27:45.452. Finalizador às01:28:08.381367:
stage=completed, guestExitCode=0, errors=[], processesStopped=true, MainPID=0/
inactive/dead e shutdown=ACCEPTED_BY_OS. Nenhuma parada SSM ou término manual foi
usado. Término observado **01:29:44.996069**, motivo **Client.InstanceInitiatedShutdown**.

Limpeza automática verificada01:30:28.072166 BRT, sem erros. Scheduler principal foi
cancelado após o término; roles/profile, SG sg-0adcae3bb2508aa7d e volume principal
vol-01cee9eb3270b01b2 removidos. Limpeza repetida e consultas independentes confirmam
ausência dos temporários, inclusive canário expirado, sem waiter indevido.
Bucket de prova ausente. Rede existente não foi alterada. Apenas S3 persiste.

terminal.json e control/final-state.json são SUCCEEDED; o estado operacional aponta
para terminal de medição produzido/verificado. campaign.json continua snapshot
pré-publicação/delivery=PENDING explicitamente rotulado, não o desfecho.
O suplemento review/final-state.json confirma inventário/recuperação sem sobrescrever
os estados originais. Scheduler permaneceu como proteção independente até a limpeza.

## Duração e custo estimado

Do início do controlador00:08:55.901113 à limpeza automática01:30:28.072166 BRT:
**81min32,171s**. Fase principal00:17:12.671–01:14:23.667; sensibilidade
01:14:38.279–01:27:31.023. Carga/aquecimento nominais somaram66min; demais intervalos
foram prontidão, baseline, controles, checkpoints e finalização. Vida observada das
VMs: canário4min45,764s, principal74min4,996s, limites superiores conservadores.

Tarifas verificadas antes da VM: EC2 US$0,17/h, gp3 US$0,08/GB-mês, IPv4 US$0,005/h,
S3 US$0,023/GB-mês, PUT/LIST US$0,005/mil, GET/HEAD US$0,0004/mil e reserva Scheduler
US$1/milhão. Fontes: [EC2](https://aws.amazon.com/ec2/pricing/on-demand/),
[S3](https://aws.amazon.com/s3/pricing/), [IPv4](https://aws.amazon.com/vpc/pricing/)
e preflight AWS Price List preservado. Sem NAT, EIP, Lambda, alarmes ou CloudWatch
Logs adicional; logs locais/S3.

| Componente                                      | USD estimados |
| ----------------------------------------------- | ------------: |
| EC2 pelas vidas observadas                      |      0,223397 |
| gp3                                             |      0,002880 |
| IPv4                                            |      0,006571 |
| S3 original/todas as versões por um mês         |      0,000119 |
| Reserva10.000 PUT/LIST e20.000 GET/HEAD         |      0,058000 |
| Reserva de downloads externos                   |      0,010000 |
| Reserva de duas invocações Scheduler, uma usada |      0,000002 |
| Total antes do pequeno suplemento               |  **0,300969** |

Aproximadamente **US$0,30**, sem consulta de cobrança efetiva; impostos, créditos,
franquias e campanhas anteriores não entram. Reserva de pedidos/downloads é planejamento,
não uso faturado observado. Antes do suplemento havia5.573.940bytes/todas as versões,
cerca de US$0,00012/mês. Recibo final registra os bytes depois da publicação.
Persistem seis buckets privados/versionados de campanhas; armazenamento e novas
operações seguem cobráveis. Não apagar histórico; após revisão/cópia, remover todas
as versões/delete markers antes de excluir um bucket.

## Artefatos e decisões pendentes

[Console S3 da campanha](https://s3.console.aws.amazon.com/s3/buckets/elyum-e3-711387125603-e3p-20261128t030900z?region=us-east-1&prefix=pilot%2Fe3p-20261128t030900z%2Freview%2F).
Entrar em review/ e baixar summary.md, metrics.md e summary.csv. Conferir inventory.json,
publication-receipts.json e final-state.json. Dados originais em
s3://elyum-e3-711387125603-e3p-20261128t030900z/pilot/e3p-20261128t030900z/:

- inputs/: fonte/SHA, matriz/plano, preços/AMI/ferramentas, gate S3, contrato UserData
  e controller-inhibitor.json anterior à VM;
- phases/main/ e phases/generator-sensitivity/: relatórios/manifestos/delivery.json;
  checkpoints/final.tar.gz de cada fase contém todos os brutos oha/pidstat/trace,
  comandos, controles HTTP, metadados, contenção e recursos por execução;
- terminal.json/manifest.json e control/final-state.json: publicação final e limpeza;
- control/guest-finalization.json/bootstrap.log: processo encerrado e shutdown normal;
- review/: métricas44, sensibilidade, trace, custo, regeneração, inventários/recibos,
  prova de ausência dos recursos e continuidade do host, proveniência com journal
  sanitizado da falha anterior e logs dos gates/acompanhamento.

Commit de execução a584ec9646959a0795c9d9c5dbb055f395c6d529; commit documental
posterior registra este resultado. Git mantém apenas docs/evaluation/reports/campaign.json
não rastreado e inalterado, SHA-25625946056b2710bf2c3ba58cb0b8415bbac3448cb9626bb808b042f0ad7d132c7.
Nenhum resultado oficial foi criado. Revisar sensibilidade B1, concorrências, critérios
simétricos de contenção, versões, protocolo e tag/SHA antes de autorizar coleta oficial.
A execução para após este piloto.
