# Piloto E3 após correção de UserData — FAILED antes da VM principal

Campanha `e3p-20261127t135800z`, código
`43d7a92ded31a62369c1b9f814a77fc7a8576a8d`. **FAILED: 0 VALID, 0 INVALID,
44 NOT_RUN**. O contrato nativo de serialização passou e o canário foi lançado e
terminado pelo Scheduler. Uma falha de transporte no HEAD da prova de lançamento
principal impediu seu RunInstances. Nenhuma aplicação, oha ou pidstat foi iniciada.
A campanha não foi retomada; nenhuma correção posterior de código foi usada nela.

Todas as campanhas anteriores e seus objetos permanecem intactos. Nenhuma medição
anterior foi incorporada. O protocolo continua rascunho; não houve escolha de
concorrências finais, aprovação do protocolo, alteração M1–M3 ou perf:collect.

## Diagnóstico e correção de UserData

Na campanha e3p-20261127t124500z, o controlador codificava o script em Base64
antes de preencher UserData no JSON. O handler `base64_encode_user_data` do
AWS CLI 2.42.4 codificava esse texto outra vez. Script original: 13.695 bytes;
string do JSON: 18.260 bytes; campo serializado: 24.348 caracteres. A única
decodificação da API recuperava 18.260 bytes, acima do limite de 16.384.
A reprodução histórica e o relatório anterior permanecem preservados.

A correção fornece texto no JSON. `launch_contract.py` compartilha o builder e os
argumentos de lançamento com produção. O CLI fixado envia o JSON a um receptor
HTTP local, sem assinatura e com dry-run; o receptor decodifica UserData uma vez
e compara bytes, tamanho e SHA-256 com o script esperado. O gate registra também
hash do JSON, versão/comando e ausência de headers de autenticação. Debug bruto e
credenciais não são gravados. O endpoint local não contata a API AWS.

Ambos os templates são verificados antes de criar recursos; o mesmo gate é repetido
sobre o JSON exato com SG/profile reais antes de cada RunInstances. Esse JSON é
reconferido por hash após a publicação das provas. O critério utiliza a representação
serializada, não apenas o tamanho do script original.

| Script desta campanha | Bytes esperados | Bytes após uma decodificação | Caracteres no campo HTTP | Resultado |
| --------------------- | --------------: | ---------------------------: | -----------------------: | --------- |
| canário               |             186 |                          186 |                      248 | SUCCEEDED |
| principal             |          13.907 |                       13.907 |                   18.544 | SUCCEEDED |

SHA-256 do canário, esperado e observado:
`8bb303fb896652b91ab1d2f8b2fcca94bc8dad84fbaecb4d3f55dd3a4217f6ac`.
SHA-256 principal, esperado e observado:
`82c74e0d54f6527aae41a7d0a2a2fa771c8f8df796f8aa6b11c331fcb5ed6d06`.
As provas pré-recursos e pré-chamada concordam. O canário foi aceito pela API;
a chamada principal nunca foi feita, pois a publicação verificada falhou antes.
Uma leitura posterior de DescribeInstanceAttribute recuperou o UserData do canário
da própria EC2: uma decodificação devolveu os mesmos186 bytes/hash do script
esperado, conforme review/userdata-api-proof.json.

Um ensaio local real com systemd-run --wait --pipe também mostrou que um serviço
transitório concluído pode retornar stop=5/not loaded, embora show retorne
MainPID=0/inactive. O finalizador agora consulta esse estado antes de decidir
parar, mantendo stop e reconferência de grupos ativos. Erros reais não são
suprimidos. A correção e seus testes antecedem este ID; seu caminho completo no
guest principal ainda não foi validado na EC2.

## Gates antes do provisionamento

- 401 testes Vitest e 20 casos Node passaram. Sete casos Python nativos do CLI
  cobrem limite exato 16.384, excesso 16.385, dupla codificação pequena e histórica,
  canário, bootstrap e bloqueio de RunInstances. O wrapper está entre os 401 testes.
- Oito casos Python de S3 e 12 de ciclo de vida passaram, incluindo transporte,
  404 transitório/persistente, divergência, falha de guest/upload, SIGTERM, recursos
  parcialmente criados, limpeza repetida e serviço já inativo/grupo ativo.
- Tipos do pacote/TS6, lint, formatação, sintaxe Python/Bash e diff --check passaram.
  As aplicações medidas e seus manifests não mudaram.
- As primeiras consultas de preço/STS e o primeiro ensaio S3 encontraram falhas
  de transporte sem resposta HTTP. Permanecem registradas; nenhuma VM existia.
  Nova consulta integral de preços/AMI/identidade passou às 13:53:51 UTC.
- Gate isolado s3check-20261127t140000z: SUCCEEDED às 13:55:21 UTC, nove
  PUT/HEAD/GET 200, três objetos íntegros na primeira leitura, bucket removido.
  O identificador é rótulo; os horários acima são os efetivos registrados.
- [Plano prospectivo](../e3-aws-pilot-userdata-plan-2026-11-27.md), SHA/versões,
  preços e 44 células foram preservados antes do primeiro RunInstances.
  Bundle SHA-256 `0ccd8b5c1997e5b043d0232b680f3fda7f35ce84ee93a833b09e6f483a35fbe3`.

## Matriz planejada e efetiva

Uma repetição/célula, EF/FN/EE/EN, seeds 20261127/20261128, warmup30/medição60 s:

| Fase                  | Cenário                        | c         | Planejadas | Válidas | Inválidas | Não executadas |
| --------------------- | ------------------------------ | --------- | ---------: | ------: | --------: | -------------: |
| main                  | B1 GET /health                 | 1,4,16,64 |         16 |       0 |         0 |             16 |
| main                  | B2 preview válido              | 1,4,16,64 |         16 |       0 |         0 |             16 |
| main                  | B3 inválido, HTTP 400 esperado | 1         |          4 |       0 |         0 |              4 |
| generator-sensitivity | B1                             | 64        |          4 |       0 |         0 |              4 |
| generator-sensitivity | B2                             | 64        |          4 |       0 |         0 |              4 |
| Total                 |                                |           |         44 |       0 |         0 |             44 |

O CSV tem 44 linhas NOT_RUN, sem métricas inventadas. Não há throughput, latência,
CPU/RSS, contagem HTTP de carga, avaliação de sensibilidade ou descarte de tentativa
medida. INVALID é zero porque nenhuma tentativa começou. B3=400 esperado e os
controles HTTP antes/depois estavam configurados, mas não chegaram a executar.
O canário não conta entre essas 44 células.

Ambiente planejado: c6i.xlarge, us-east-1/us-east-1a, AMI Canonical
ami-0a951420c495183dc, gp3 criptografado20 GiB/3.000IOPS/125MiB/s,
DeleteOnTermination, IMDSv2, sem HTTP/SSH de entrada. Node24.15.0, pnpm10.28.2,
oha1.17.0, sysstat12.6.1, util-linux2.39.3, CLI2.42.4. Versões de carga, topologia
e afinidade continuam planejadas, pois não existiu guest principal.

## Falha nova e publicação parcial

Início efetivo 13:56:12.699129 UTC. Um HEAD de inputs/matrix.json retornou404 às
13:56:39, request ID `EZGPT8BFCMQAD4RS`; a retentativa limitada recuperou o mesmo
objeto íntegro, com tamanho/SHA-256/versão conferidos. Esse 404 está preservado e
não foi atribuído a uma causa não comprovada.

Às14:02:55 o gate nativo principal passou. O PUT de
control/benchmark-launch-proof.json foi aceito; seu HEAD, iniciado14:02:58.098634,
falhou14:03:02.194887 com TRANSPORT_ERROR, sem resposta HTTP/request ID. Não foi um
HTTP404, nem erro de tamanho/UserData. O motivo de transporte subjacente não é
comprovável a partir do debug descartado; não se atribui a falha à AWS, DNS ou rede
específica. O objeto foi posteriormente recuperado íntegro pela investigação.
A política vigente não repete transporte nem prossegue com publicação não verificada.

A primeira publicação de control/failure.json também falhou por transporte.
A finalização do controlador publicou/verificou control/final-state.json, com
FAILED, delivery=S3_VERIFIED e temporaryResourcesRemoved=true. Esse é o **estado
operacional final autoritativo**. O terminal.json de medição na raiz não foi criado;
a referência measurementTerminal do estado final aponta para esse caminho ausente.
Não se cria retrospectivamente um terminal de guest. review/terminal.json é um
suplemento explícito pós-falha, com contagem/motivo e referência ao estado operacional.
campaign.json permanece snapshot pré-execução, sem reinterpretá-lo como final.

Foram recuperados e verificados os 24 objetos originais (1.194.131 bytes em todas
as versões antes do suplemento). O suplemento tem inventário próprio, hashes,
versões e recibos de HEAD/GET; preserva os comandos, provas de lançamento,
gates, fonte, saídas do controlador e motivo parcial. Não existem brutos oha/pidstat.

## Término, limpeza e custo

Canário i-0523f924333e2fd6b lançado13:58:02 UTC, Scheduler para14:02:03.
CloudTrail confirma TerminateInstances às14:02:07 pelo papel exclusivo
`e3p-20261127t135800z-stop`, evento `98ecfd11-a970-4eb3-ae38-7a4df39087c4`,
request ID `4de04efc-da87-41c1-970c-40f8caca48b9`. Término observado14:02:50.846114:
288,846114 s de vida como limite superior conservador para custo.

Limpeza automática verificada14:03:55.644106 (7min42,945s desde início), sem erros.
Estado final publicado às14:04:07.787608, aproximadamente7min55s desde início.
Limpeza repetida às14:05:28 e consultas independentes confirmam instância terminada,
volume vol-0c6c8bfd532ed3c21 e SG sg-038e904fa2e70a388 ausentes, IAM/profile e
Scheduler removidos; ambos os buckets de prova também ausentes. Não houve
intervenção para terminar a VM, nova tentativa ou retomada de medições.

Preços AWS Price List reconsultados antes da VM: EC2 US$0,17/h, gp3 US$0,08/GB-mês,
S3 US$0,023/GB-mês, PUT/LIST US$0,005/mil e GET/HEAD US$0,0004/mil. IPv4
US$0,005/h e Scheduler US$1/milhão conforme estimativa operacional. Sem CloudWatch
Logs adicional, NAT, EIP, Lambda ou alarmes adicionais.

| Componente                                          | USD estimados |
| --------------------------------------------------- | ------------: |
| EC2 canário até término observado                   |      0,013640 |
| gp3 20GiB nessa vida, mês proporcional730h          |      0,000176 |
| IPv4 automático                                     |      0,000401 |
| S3 original/todas as versões por um mês             |      0,000026 |
| Reserva10.000 PUT/LIST +20.000 GET/HEAD             |      0,058000 |
| Reserva de duas invocações Scheduler, uma observada |      0,000002 |
| Total com reserva de pedidos, antes do suplemento   |  **0,072245** |

O suplemento acrescenta poucos MiB; arredondamento conservador **US$0,08** com a
reserva de pedidos. Não se consultou cobrança efetiva. Excluem impostos, créditos,
franquias e custos de campanhas anteriores. Os ensaios locais não consumiram EC2.
Persistem quatro buckets privados/versionados de campanhas, inclusive o novo;
fonte/evidências continuam cobrando armazenamento e operações. VPC/subnet existentes
não foram alteradas. Nenhum temporário deste ID permanece ativo.

## Consulta dos artefatos e pendências

[Console S3 da nova campanha](https://s3.console.aws.amazon.com/s3/buckets/elyum-e3-711387125603-e3p-20261127t135800z?region=us-east-1&prefix=pilot%2Fe3p-20261127t135800z%2F).
Abrir o bucket, entrar em pilot/e3p-20261127t135800z/review e baixar summary.md;
summary.csv contém a matriz44 e manifest.json/inventory.json os hashes/inventário.

- inputs/: spec/matriz/plano/fonte, preços/AMI/versões, gate S3 e launch-preflight/;
- control/final-state.json e resources-final.json: estado original, limpeza e recibos;
- control/operations.jsonl: comandos e metadados HTTP seguros, incluindo o404 e
  transporte; canary.json e canary-launch-proof.json: contrato/lançamento;
- review/provenance.tar.gz: provas locais exatas principal/canário, scripts/JSONs,
  gates, estados/auditorias e logs do controlador, sem retomar benchmark;
- review/canary-termination-proof.json, resource-proof.json: Scheduler e ausências;
- review/download-integrity.json, manifest.json, inventory.json e
  publication-receipts.json: recuperação/publicação verificada, versões e hashes;
- review/terminal.json: suplemento FAILED explicitamente posterior à falha.

Cópia local ignorada: packages/evaluation/results/aws/e3p-20261127t135800z/.
Commit de código43d7a92; um commit documental posterior registra este desfecho.
Git mantém apenas docs/evaluation/reports/campaign.json não rastreado, inalterado
(SHA-25625946056b2710bf2c3ba58cb0b8415bbac3448cb9626bb808b042f0ad7d132c7),
explicitamente excluído do bundle. Os demais arquivos rastreados ficam commitados.

Pendentes de revisão: falhas de transporte do controlador, ausência do terminal
raiz quando a primeira publicação falha, e validação completa da carga/trace/
finalização normal na EC2. Não há evidência de nova falha de dupla codificação.
Parar após este piloto FAILED; não escolher concorrências ou iniciar coleta oficial.
