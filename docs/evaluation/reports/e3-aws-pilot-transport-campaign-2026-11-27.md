# Piloto E3 com recuperação S3 — FAILED, dados parciais preservados

Campanha **e3p-20261127t143730z**, código de todas as medições
**c65e5de2bb0181833428072fa4be0e153087c488**. Resultado global **FAILED**:
**21 VALID pelos gates locais,1 INVALID,22 NOT_RUN**, das44 células planejadas.
O guest terminou INCOMPLETE/Run interrupted após parada por SSM. A falha inicial
ocorreu no controlador, em DescribeInstances por transporte, sem resposta HTTP.
Nenhuma medição foi retomada ou executada com outro SHA sob esse ID.

Todas as campanhas anteriores permanecem intactas e separadas. Não houve
perf:collect, aprovação/congelamento do protocolo, escolha de concorrências finais,
tag de baseline oficial ou alteração das aplicações medidas/M1–M3.

## Diagnóstico, política e Fase1

O [diagnóstico da campanha anterior](./e3-s3-transport-recovery-2026-11-27.md)
comprova PUT200, HEAD sem resposta HTTP e recuperação GET200 na mesma versão.
A causa subjacente continua indeterminada; o debug histórico sensível foi descartado.
A correção implementa recuperação limitada, não uma alegação de causa de rede corrigida.

PUT/HEAD/GET têm até três tentativas de transporte por chamada, limite de40s
incluindo subprocessos e backoff1/2s, reduzido ao orçamento do chamador, subprocessos
até15s e AWS_MAX_ATTEMPTS=1. Cada tentativa preserva horário/operação/destino/
resultado e metadados HTTP quando disponíveis, sem tokens/Authorization/debug bruto.
PUT congela bytes/checksum; resposta perdida pode gerar outra versão igual. Depois
de PUT reconhecido, apenas leituras são repetidas. HEAD e GET precisam confirmar
versão, tamanho, SHA-256 e bytes. Autorização, divergência e esgotamento falham.
Nenhuma medição é repetida por falha de upload. A leitura404 mantém seu limite
próprio de três ciclos/40s e registra cada falha.

O wrapper do guest, controlador e uploads de metadados usam essa política. Uploaders
Node/finalizador também conferem versões e congelam os bytes. Checkpoints continuam
entre blocos. A política não repete mutações EC2/IAM nem consultas EC2.

Fase1 passou antes de qualquer VM:401 testes Vitest,20 casos Node,18 casos Python
S3,16 de ciclo de vida, sete testes nativos do CLI de lançamento, tipos/TS6,
lint/formatação e sintaxe. Cobertura inclui transporte transitório em PUT/HEAD/GET,
persistência, divergência, autorização, deadline, snapshot, relatório de erro
indisponível, SIGTERM e limpeza parcial/repetida.

Ensaio real isolado **s3retry-20261127t142700z SUCCEEDED**,14:25:20 a14:26:03 UTC:
uma falha simulada antes do despacho de PUT, HEAD e GET, seguida de requisições
reais; três objetos/nove respostas200, versões/tamanhos/SHA-256/bytes conferidos;
bucket e versões removidos. As falhas simuladas são identificadas, sem atribuí-las
à AWS. Preços/identidade/AMI revalidados14:35:25 UTC. Fonte, hashes, plano, matriz e
versões foram registrados antes do provisionamento.

## Matriz e ambiente

[Plano prospectivo](../e3-aws-pilot-transport-plan-2026-11-27.md), uma repetição por
célula, EF/FN/EE/EN, seeds20261127/20261128, warmup30s/medição60s:

| Fase                  | Cenário         | c   | Planejadas | VALID | INVALID | NOT_RUN |
| --------------------- | --------------- | --- | ---------: | ----: | ------: | ------: |
| main                  | B1              | 1   |          4 |     4 |       0 |       0 |
| main                  | B1              | 4   |          4 |     0 |       0 |       4 |
| main                  | B1              | 16  |          4 |     4 |       0 |       0 |
| main                  | B1              | 64  |          4 |     4 |       0 |       0 |
| main                  | B2              | 1   |          4 |     0 |       0 |       4 |
| main                  | B2              | 4   |          4 |     4 |       0 |       0 |
| main                  | B2              | 16  |          4 |     1 |       1 |       2 |
| main                  | B2              | 64  |          4 |     4 |       0 |       0 |
| main                  | B3,400 esperado | 1   |          4 |     0 |       0 |       4 |
| generator-sensitivity | B1              | 64  |          4 |     0 |       0 |       4 |
| generator-sensitivity | B2              | 64  |          4 |     0 |       0 |       4 |
| Total                 |                 |     |         44 |    21 |       1 |      22 |

B2/c16: FN foi VALID, EF foi INVALID/Run interrupted, EE/EN não executadas.
A sensibilidade não começou. Controles HTTP B1/B2/B3, incluindo400 esperado de B3,
passaram antes/depois das21 células válidas nas quatro variantes; B3 não chegou
à medição de carga. Esses controles verificam corpos/headers normativos; oha mede
contadores de status/transporte durante a carga, sem conferir cada corpo/header.

EC2 c6i.xlarge, us-east-1/us-east-1a, AMI ami-0a951420c495183dc, gp3 criptografado
20GiB/3.000IOPS/125MiB/s e DeleteOnTermination. SG sem ingresso, IMDSv2 e loopback;
servidor/gerador separados, logging desligado, servidor novo por célula. SSM Online
confirmado sem sessão na janela medida. Node24.15.0, pnpm10.28.2, oha1.17.0,
sysstat12.6.1, util-linux2.39.3, AWS CLI2.42.4; kernel7.0.0-1018-aws,
Xeon Platinum8375C. Metadata do guest: SHA correto, dirty=false, tag oficial=null.

Topologia guest: cores rotulados[0,2] e[1,3]; servidor0, gerador1, sensibilidade
prevista1,3 com um worker/capacidade declarada de uma CPU. Isso não prova isolamento
físico do host. Frequência contextual/temperatura não invalidam; steal>2% ou CPU
média/pico do gerador>=95% eram gates prévios, PSI observacional.

UserData nativo passou antes dos recursos e no JSON real antes de RunInstances.
DescribeInstanceAttribute confirmou uma decodificação=14.705bytes/hash esperado
na principal; SG sem ingresso conferido. Nenhuma dupla codificação reapareceu.

## Resultados e trace temporal

Todas as44 linhas estão em review/summary.csv e na tabela review/metrics.md,
por fase/cenário/tratamento/c, incluindo inválida e não executadas. Latências
média/p50/p95/p99, throughput, CPU, RSS mediana/máxima, contadores e CPU média/pico
do gerador estão no CSV; não há seleção dos melhores resultados.

Nas21 células tecnicamente VALID:24.589.509 respostas esperadas,0 status inesperado,
0 falhas de transporte observáveis pelo oha. CPU média do gerador12,47–39,45%,
pico máximo43%; steal máximo0,004181%. Não houve gate de saturação do gerador
nessas células. Esses resultados parciais não validam a sensibilidade não executada.

Trace schema2:59–60 amostras por PID nas células válidas, com baseline/PIDs pareados.
Recomputação independente das recepções monotônicas: maior intervalo1,001447s,
maior borda inicial0,999007s e final0,999861s. Todos abaixo de1,5s, sem aumentar gate.
EF/B1/c64 teve60 amostras, janela oha60,003447s, borda final0,001971s; fechamento
posterior do processo0,645102s foi registrado separadamente. O maior custo de
fechamento entre as21 células foi0,777610s. Quantização/finalização não viraram carga.
Provas e timestamps em review/temporal-proof.json.

Os58 objetos originais foram recuperados, com checksum/tamanho/versão; arquivos
internos e acoplamento terminal/manifesto foram conferidos. O relatório foi
regenerado dos brutos com Node24.15.0, em cópia separada. summary.md, summary.csv,
manifest.json e terminal.json coincidiram **byte a byte**. Prova em
review/report-regeneration-proof.json; brutos não foram modificados.

## Falha, continuidade autônoma e interrupção

Início do controlador14:37:54.925240 UTC. Fase medida iniciou14:47:17.738 UTC.
Às15:15:32.295102 começou DescribeInstances; terminou15:15:33.289156 com
TRANSPORT_ERROR, sem HTTP/request ID. A política de S3 não cobre essa consulta.
A causa de transporte segue indeterminada. O PUT do relatório de falha encontrou
transporte em três tentativas às15:15:33/35/38 e falhou explicitamente; não foi
promovido a entrega bem-sucedida. A primeira limpeza também falhou em consultas
EC2 e na confirmação do volume. O guard externo permaneceu.

O guest não depende de heartbeat do controlador e continuou até a intervenção.
Entre as21 células VALID pelos gates locais: **17 terminaram antes da falha,1 a
atravessou e3 começaram depois**. A coluna controlPlaneFailureRelation sinaliza
cada uma, sem ocultá-las ou tratá-las como recuperação da campanha. Globalmente
este ID é FAILED; a continuidade após falha exige revisão antes de outra execução.

SSM executou systemctl stop --no-block elyum-benchmark.service às15:21:48.914 UTC,
código0. A célula022-r1-B2-l3-EF foi interrompida e preservada como INVALID.
Run encerrou INCOMPLETE/Run interrupted às15:21:48.943; terminal do guest publicado
às15:22:04.748, delivery=S3_VERIFIED. Finalizador confirmou processesStopped=true,
MainPID=0/inactive, errors=[], guestExitCode=1 e shutdown=ACCEPTED_BY_OS às
15:22:27.706223. Foi finalização após intervenção, não conclusão autônoma das44.

control/final-state.json é o snapshot FAILED de15:17:30, com
measurementTerminalProduced=false/measurementTerminal=null/NOT_PRODUCED: o
terminal ainda não existia naquele instante. O terminal posterior INCOMPLETE é
preservado. review/recovery-final-state.json registra o desfecho operacional
posterior FAILED, terminal agora produzido/verificado e limpeza concluída.
Não se reescreve o snapshot original nem campaign.json/delivery=PENDING.

## Scheduler e limpeza posterior

Canário i-0a99bc4a924107009: lançamento14:39:44, prazo14:43:45, TerminateInstances
14:44:28 pelo papel exclusivo do Scheduler; evento be49fc1d-e0c4-4706-a0ab-b39bcd83945c.
Término observado14:45:21.545944, volume vol-0fed3921997ad0b13 depois ausente.

Principal i-0d4635ef34604121b: lançamento14:45:40, prazo17:45:41. Às17:45:58 UTC,
Scheduler tentou TerminateInstances e recebeu Client.InvalidInstanceID.NotFound:
a VM já não existia, evento675bc795-cef0-472b-bcd2-1e5eabda50ed. O instante exato
em que passou a terminated não foi capturado. Shutdown aceito não é apresentado
como prova de término ao segundo; a ausência foi confirmada depois por consulta.

A recuperação foi interrompida antes de concluir a limpeza e retomada posteriormente.
Instâncias expiradas apareciam ausentes, mas a limpeza ainda chamava terminate e
waiter; dois waiters expiraram em90s. Correção **posterior à coleta**, commit
4da143c3498db0301af86b1f3664b7ec34140e3c, trata absent como terminal, sem omitir erros
de API.17 testes de ciclo de vida passaram; caso novo rejeita terminate/waiter de
ID ausente. Não houve medição com essa correção ou retomada do piloto.

Limpeza posterior concluída e repetida sem erros; consultas independentes confirmam
instâncias sem registros ativos, volumes ausentes, SG sg-090f6b4b42fead0d1, roles,
instance profile e Scheduler removidos. Volume principal vol-0d1b13b57e3d31ace
confirmado ausente. Prova independente às02:49:06 UTC de28/11 (23:49:06 BRT de27/11),
limpeza repetida às02:52:16 UTC (23:52:16 BRT). Bucket de prova também ausente.
VPC/subnet existentes e os buckets históricos permanecem intactos.

## Duração, custo e recursos persistentes

Fase medida aberta por34min31,205s até interrupção; houve21 medições completas de
60s, cada uma precedida de30s de warmup, e uma tentativa interrompida. Do início do
controlador ao terminal do guest: aproximadamente44min10s. A confirmação de limpeza
foi tardia; esse intervalo não equivale à vida das VMs.

[Tarifas de EC2](https://aws.amazon.com/ec2/pricing/on-demand/),
[S3](https://aws.amazon.com/s3/pricing/) e [IPv4](https://aws.amazon.com/vpc/pricing/):
preflight AWS Price List antes da VM registrou EC2 US$0,17/h, gp3 US$0,08/GB-mês,
S3 US$0,023/GB-mês, PUT/LIST US$0,005/mil e GET/HEAD US$0,0004/mil; plano usa
IPv4 US$0,005/h e Scheduler US$1/milhão. Sem CloudWatch Logs adicional, NAT, EIP,
Lambda ou alarmes adicionais. Logs locais/S3 e SSM/CloudTrail de gerenciamento.

| Componente                              | Estimativa pontual USD |
| --------------------------------------- | ---------------------: |
| EC2                                     |               0,123026 |
| IPv4                                    |               0,003618 |
| gp3                                     |               0,001586 |
| S3 original/todas as versões por um mês |               0,000064 |
| Reserva10.000 PUT/LIST e20.000 GET/HEAD |               0,058000 |
| Duas invocações Scheduler               |               0,000002 |
| Reserva para downloads externos         |               0,010000 |
| Total antes do pequeno suplemento       |           **0,196296** |

**Aproximadamente US$0,20**, supondo término principal cerca de um minuto após o
shutdown aceito e usando o término observado do canário como limite superior.
Essa suposição não substitui observação de término. Um cálculo conservador com VM
principal ausente até17:45:58 e volumes até suas primeiras ausências comprovadas
dá **US$0,64**. Detalhamento/hipóteses em review/cost.json. Não foi consultada cobrança
efetiva; impostos, créditos/franquias e campanhas anteriores ficam fora da conta.

Antes do suplemento havia2.966.885bytes/todas as versões neste bucket, cerca de
US$0,000064/mês. Inventário final registra bytes após publicação. Persistem cinco
buckets privados/versionados de campanhas, cobrando armazenamento/operações;
nenhuma VM/volume ou outro temporário desta campanha permanece. Após revisão e
cópia, remover versões/delete markers antes de excluir buckets; nada é apagado agora.

## Artefatos, commits e decisões

[Console S3](https://s3.console.aws.amazon.com/s3/buckets/elyum-e3-711387125603-e3p-20261127t143730z?region=us-east-1&prefix=pilot%2Fe3p-20261127t143730z%2Freview%2F).
Abrir review/summary.md, summary.csv e metrics.md; depois recovery-final-state.json,
inventory.json e publication-receipts.json. Prefixo exclusivo
s3://elyum-e3-711387125603-e3p-20261127t143730z/pilot/e3p-20261127t143730z/.

- inputs/: spec/matriz/fonte/planos, preços/AMI/ferramentas, gate S3 e contrato UserData;
- phases/main/checkpoints/final.tar.gz: brutos das21 válidas e da interrompida,
  incluindo oha/pidstat/trace, comandos, respostas de controle e CPU/contenção;
- phases/main/{summary.md,summary.csv,manifest.json,delivery.json}: relatório e entrega;
- terminal.json/manifest.json: publicação INCOMPLETE do guest, hashes íntegros;
- control/final-state.json: snapshot original FAILED antes do terminal de guest;
- control/guest-finalization.json/bootstrap.log: finalização, aceite do shutdown e logs;
- review/: relatório/matriz44, métricas, sinalização temporal da falha, custo,
  inventários/recibos, regeneração, término/ausências e proveniência da recuperação.

SHA da coleta piloto c65e5de; correção posterior de limpeza4da143c; commit documental
posterior registra este relatório. Git mantém apenas docs/evaluation/reports/campaign.json
não rastreado e inalterado, SHA-25625946056b2710bf2c3ba58cb0b8415bbac3448cb9626bb808b042f0ad7d132c7.
Não se declara git limpo enquanto essa evidência existir.

Pendências para revisão: transporte no control plane EC2 e sua causa não comprovada;
coordenação para parar guest quando controlador falha; quatro células válidas locais
sobrepostas/posteriores à falha; B3 de carga, sensibilidade e conclusão autônoma ainda
não validados. Não escolher cargas finais ou interpretar diferenças de desempenho
como conclusão do TCC. A execução para neste piloto FAILED.
