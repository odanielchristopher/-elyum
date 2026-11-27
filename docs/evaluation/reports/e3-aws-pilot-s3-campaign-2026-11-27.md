# Campanha E3 após preflight S3 — FAILED no lançamento principal

ID `e3p-20261127t124500z`, SHA `1bd82f5212ec51a90cee633f81bbcac39f93d688`.
Estado global **FAILED**, **0 VALID, 0 INVALID, 44 NOT_RUN**. O preflight S3 passou,
o canário foi encerrado pelo Scheduler, mas a API rejeitou o lançamento da VM
principal por limite de UserData. Nenhuma aplicação, oha ou pidstat foi iniciada.
Não existem métricas de desempenho novas. Não houve correção/retomada desse ID
nem outra campanha após a falha. Coleta oficial, escolha de cargas e aprovação do
protocolo não ocorreram.

As campanhas `e3p-20261127t061407z` e `e3p-20261127t121300z` permanecem intactas.
Nenhuma de suas medições foi incorporada à nova matriz. O snapshot e o JSON
não rastreado fornecido também foram preservados separadamente.

## HEAD 404 histórico: evidência e correção

A causa original continua **indeterminada**. A
[investigação S3](./e3-s3-preflight-investigation-2026-11-27.md) documenta:

- PUT/HEAD históricos usam bucket/chave/região idênticos; PUT retornou 0 e HEAD
  retornou 404. O caminho foi interrompido antes de GET.
- Bucket atual confirmado em us-east-1; HEAD/GET atuais conferem 3.736 bytes,
  SHA-256 `d33e70823b795d0aa6717f69ef20411b263e323644d38adbb7206ff733203371`
  e a versão histórica única, sem delete marker.
- Identidade atual com perfil fixo `default`, conta 711387125603 e usuário
  `daniel-cli`, confere com o preflight histórico. Identidade/endpoint por pedido
  e request IDs originais não estavam registrados; não são reconstruídos por suposição.
- Foram eliminadas divergência textual de destino/região nos comandos, ausência
  persistente, corrupção do objeto recuperado e delete marker registrado.
  Não foi atribuída causa a consistência eventual, autorização ou defeito AWS.

O commit corretivo adicionou registro seguro de horários, códigos HTTP,
request ID/extended request ID, versão, checksum, perfil/identidade e erros.
O debug bruto fica somente em memória; Authorization, tokens e credenciais não
são gravados. Falha de transporte não recebe resposta HTTP inventada.

Há um único PUT, com snapshot dos bytes e SHA-256 explícito; HEAD e GET precisam
concordar em conteúdo, tamanho e versão. Somente 404/NoSuchKey admite até três
leituras em até 40 s, com todas as respostas preservadas. Transporte e divergência
falham. O preparador exige um gate S3 isolado SUCCEEDED recente e hashes dos
scripts iguais aos que foram testados, antes de criar VM.

## Gate real antes da campanha e testes

O ensaio `s3check-20261127t124100z` terminou SUCCEEDED às 12:39:23 UTC, antes do
RunInstances: três objetos, nove pedidos PUT/HEAD/GET 200, IDs e integridade
conferidos. Não houve retentativa de objeto nesse ensaio. Bucket e versões de
prova removidos, com 404 esperado de confirmação após a exclusão. O primeiro
ensaio isolado, FAILED no parser dessa confirmação, também foi preservado;
não foi promovido a sucesso. Ambos são provas de infraestrutura, sem benchmark.

Passaram 400 testes Vitest e 20 Node; oito casos Python de preflight cobrem
sucesso, 404 transitório seguido de integridade, 404 persistente, divergência,
transporte, sanitização, formato de retry do CLI e timeout. Dez casos de ciclo
de vida também passaram. Tipos do pacote/TS6, lint/formatação, Bash e Python
foram conferidos. Nenhuma aplicação medida ou M1–M3 foi alterada.

As nove entradas normais da campanha, incluindo spec/matriz/fonte/gate S3,
foram verificadas por HEAD/GET na primeira tentativa. O 404 anterior não reapareceu
nessa publicação. A falha nova é distinta do problema S3.

## Matriz planejada e efetiva

[Plano prospectivo](../e3-aws-pilot-s3-plan-2026-11-27.md), uma repetição por
célula, EF/FN/EE/EN, seeds 20261127/20261128, 30 s de aquecimento e 60 s de medição:

| Fase                  | Cenário                           | c         | Planejadas | Válidas | Inválidas | Não executadas |
| --------------------- | --------------------------------- | --------- | ---------: | ------: | --------: | -------------: |
| main                  | B1 GET /health                    | 1,4,16,64 |         16 |       0 |         0 |             16 |
| main                  | B2 preview válido                 | 1,4,16,64 |         16 |       0 |         0 |             16 |
| main                  | B3 preview inválido, 400 esperado | 1         |          4 |       0 |         0 |              4 |
| generator-sensitivity | B1                                | 64        |          4 |       0 |         0 |              4 |
| generator-sensitivity | B2                                | 64        |          4 |       0 |         0 |              4 |
| Total                 |                                   |           |         44 |       0 |         0 |             44 |

`review/summary.csv` preserva 44 linhas com motivo NOT_RUN. Não há throughput,
latência, CPU/RSS ou avaliação da sensibilidade nesta campanha; INVALID permanece
zero porque nenhuma tentativa medida começou. O canário não integra essas44 células.

Ambiente previsto: c6i.xlarge, us-east-1/us-east-1a, AMI Canonical
`ami-0a951420c495183dc`, gp3 criptografado de 20 GiB, sem SSH/ingresso HTTP,
IMDSv2, volumes removíveis. Node 24.15.0, pnpm 10.28.2, oha 1.17.0,
sysstat 12.6.1, util-linux 2.39.3, AWS CLI 2.42.4. As versões de carga são planejadas,
pois a VM principal não existiu. Bundle SHA-256:
`49ab2f9278e2ad492aea053a6623c705a157d8e4518b3b7c359c7c047db78581`.

## Nova falha: limite de UserData

Às12:51:27.920877 UTC o RunInstances principal retornou HTTP 400,
`InvalidParameterValue: User data is limited to 16384 bytes`.
Request ID AWS **`81b5ad79-21ed-495f-b1de-f1b2f6b387a0`**, preservado junto a
comando, perfil/região/identidade, horários e resposta de erro. Nenhum ID de
instância principal foi retornado. O controlador entrou em finalização e limpeza.

O gate local verificava o script antes da codificação, 13.695 bytes. O campo
UserData do JSON já estava em base64, com 18.260 bytes. Uma reprodução **offline**
com o CLI 2.42.4 instalado, endpoint exclusivo em 127.0.0.1, sem assinatura e
com dry-run, observou o formulário HTTP serializado: 24.348 caracteres em UserData;
uma decodificação produz exatamente a string de 18.260 bytes do JSON. Isso
confirma codificação duplicada, explicando o limite excedido apesar do script
original menor que 16 KiB. A reprodução não contatou AWS nem criou recursos.

A [documentação do CLI](https://docs.aws.amazon.com/cli/latest/reference/ec2/run-instances.html)
distingue o formato esperado pela API e a codificação realizada pela ferramenta.
O controlador forneceu o valor já codificado a uma camada que o codifica outra
vez. A checagem que implementei não cobriu a representação efetiva no envio.
Não foi alterada após a falha nem usada para relançar a VM sob esse ID.

Correção necessária para outra tentativa: tratar o contrato real de UserData do
CLI, verificar os bytes após a serialização e testar o caminho nativo com o CLI
fixado antes de provisionar. O suporte comprimido reduz o script, mas não elimina
esse erro de contrato. As provas estão em `review/userdata-diagnosis.json`,
`review/userdata-wire-observation.json` e no JSON de lançamento preservado.

## Scheduler, término e limpeza observados

- Início da campanha 12:45:24.541871 UTC.
- Canário `i-0bdbe6199655cc7e7`, lançamento 12:46:35, volume
  `vol-0ecbf64bbb965dca7`, prazo externo 12:50:35.
- CloudTrail confirma TerminateInstances às **12:50:45 UTC** pelo principal
  `arn:aws:sts::711387125603:assumed-role/e3p-20261127t124500z-stop/...`.
  Evento `dcc1c4a8-3c16-489d-b94c-38482eedc566`; comprovante preserva apenas
  campos de diagnóstico, sem access key ID/token.
- Término observado 12:51:22.655800: vida observada de **287,6558 s** (4 min 47,656 s),
  limite superior conservador para custo. O término externo foi validado.
- VM principal rejeitada 12:51:27; nenhuma medição ou finalização normal de guest
  principal chegou a ocorrer. Trace temporal, oha/pidstat e encerramento normal
  corrigidos continuam sem validação completa na EC2 nesta etapa.
- Tratamento original até 12:51:39.252976: 374,711105 s desde início.
  Limpeza automática confirmada 12:52:18.814733: 414,272862 s desde início,
  sem erros. Estado operacional final preparado às 12:52:35.636488 e publicado
  com checksum e recuperação verificados.
- Limpeza repetida e consultas independentes confirmaram canário terminado,
  volume e SG `sg-0a577a685eb4fed26` ausentes, roles/profile e grupo/agendamentos
  Scheduler removidos. Os dois buckets de prova também estão ausentes.
  Sem ação manual corretiva, nova VM ou alteração de código depois da falha.

O gate S3 e a limpeza idempotente funcionaram na AWS; não se confunde isso com
piloto de desempenho completo ou validação do término normal do guest.

## Artefatos e consulta no S3

Bucket privado `elyum-e3-711387125603-e3p-20261127t124500z`, prefixo
`pilot/e3p-20261127t124500z/`. Abrir o
[console da campanha](https://s3.console.aws.amazon.com/s3/buckets/elyum-e3-711387125603-e3p-20261127t124500z?region=us-east-1&prefix=pilot%2Fe3p-20261127t124500z%2F),
selecionar `review/summary.md` e baixar. Principais caminhos:

- `inputs/`: spec, 44 células, fonte/SHA, preços/AMI/assets, plano e gate S3/auditoria;
- `control/final-state.json`: estado operacional final **FAILED**,
  temporaryResourcesRemoved=true, delivery=S3_VERIFIED e recibos dos arquivos;
- `control/canary.json`, `failure.json`, `resources-final.json`, `operations.jsonl`
  e `final-summary.md`: histórico original, sem sobrescrita pelo suplemento;
- `terminal.json`: falha anterior à execução do guest. `campaign.json` é snapshot
  de preparação INCOMPLETE, não desfecho. Os estados históricos das campanhas
  anteriores também não são reinterpretados;
- `review/summary.csv`, `manifest.json`, `outcome.json`, `download-integrity.json`: matriz ausente,
  custo/estado e recuperação; 16 objetos originais recuperados, checksums conferidos;
- `review/canary-termination-proof.json`, `resource-proof.json`: término externo
  e ausência dos temporários;
- `review/provenance.tar.gz`: requisição de lançamento, reprodução offline,
  control logs, gates locais, provas S3 e metadados seguros da investigação;
- `review/inventory.json` e `publication-receipts.json`: SHA-256/tamanhos/versões e
  confirmação de recuperação dos suplementos, excluindo autorreferência.

O suplemento é pós-encerramento, sem retomar benchmark. Arquivos brutos oha e
pidstat não existem nesta campanha. Cópia local ignorada pelo Git:
`packages/evaluation/results/aws/e3p-20261127t124500z/`.

## Duração, custo estimado e recursos persistentes

O período operacional até a limpeza automática foi aproximadamente 6 min 54 s;
a única VM foi o canário durante 4 min 47,656 s. O plano de 66 min de carga e 85–110 min
totais não chegou a executar. A coleta oficial não foi iniciada.

Tarifas revalidadas pelo AWS Price List antes do provisionamento:
EC2 US$0,17/h, gp3 US$0,08/GB-mês, IPv4 US$0,005/h, S3 US$0,023/GB-mês;
PUT/LIST US$0,005/mil e GET/HEAD US$0,0004/mil. Logs locais/S3, sem CloudWatch
Logs adicional, Lambda, alarmes adicionais, NAT ou EIP.

| Componente                                                          | USD estimados |
| ------------------------------------------------------------------- | ------------: |
| EC2 canário até término observado                                   |      0,013584 |
| gp3 20 GiB durante essa vida, proporcional a 730 h/mês              |      0,000175 |
| IPv4 automático                                                     |      0,000400 |
| S3 antes do suplemento, 1.088.904 bytes/todas as versões por um mês |      0,000023 |
| Reserva 10.000 PUT/LIST + 20.000 GET/HEAD                           |      0,058000 |
| Reserva de duas invocações Scheduler (uma observada)                |      0,000002 |
| Total com reserva de requisições, antes do suplemento               |  **0,072184** |

O suplemento acrescenta poucos MiB; total conservador arredondado **US$0,08**
com a reserva de requisições. A reprodução offline não teve custo AWS. Provas S3
isoladas usaram somente pedidos/armazenamento breve, incluídos nessa reserva.
Não foi consultada cobrança efetiva; valores excluem impostos, créditos e franquias.
Bytes/versões finais e comprovantes estão no recibo de publicação.

Canário terminado, volume e IPv4 liberados; SG, IAM/profile e Scheduler removidos.
VPC/subnet/IGW existentes permaneceram. Persistem **três buckets de campanhas**,
versionados, privados, SSE-S3/TLS e Block Public Access; o novo guarda fonte,
planos e evidências, sem métricas. Armazenamento e novas operações continuam
cobrados; poucos MiB ficam abaixo de US$0,001/mês por bucket nessas quantidades.
Após revisão e cópia dos dados, limpar todas as versões/delete markers antes de
excluir os buckets. Os buckets dos ensaios isolados foram removidos.

## Commits, estado do repositório e decisões

Código usado: `1bd82f5212ec51a90cee633f81bbcac39f93d688`.
Commit documental posterior registra este resultado e o log de IA, sem mudar a
automação da tentativa. Nenhuma alteração rastreada de produção/M1–M3 foi feita.
O `docs/evaluation/reports/campaign.json` fornecido continua não rastreado,
inalterado e explicitamente excluído do snapshot com hash registrado.

Pendente: corrigir/testar a serialização do UserData em outra etapa; completar a
matriz na EC2 e validar trace temporal e término normal do guest. A causa do 404
histórico continua não comprovada. Não escolher concorrências finais, aprovar
protocolo ou iniciar perf:collect com estes dados. Esta execução para após o
piloto FAILED conforme solicitado.
