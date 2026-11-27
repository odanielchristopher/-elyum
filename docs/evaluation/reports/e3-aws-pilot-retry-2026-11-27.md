# Nova campanha E3 de 27/11/2026 — FAILED antes da EC2

Estado global: **FAILED**. ID `e3p-20261127t121300z`, SHA
`64ed889b7a0f2d33d213b1310e70101a3cb7fc06`. A preparação foi interrompida por um
HEAD 404 após PUT de um arquivo de entrada. **Nenhuma EC2 foi criada**: zero
chamadas RunInstances. Não houve medição AWS, alteração de código ou retomada
dentro deste ID. Não foi iniciada outra campanha depois da falha.

Resultado: **0 VALID, 0 INVALID, 44 NOT_RUN**. INVALID classifica uma tentativa
medida; aqui nenhuma tentativa chegou a iniciar. A matriz completa ficou
preservada, com motivo por linha, em `review/summary.csv`. Não existem throughput,
latências, CPU ou RSS medidos nesta campanha; não são substituídos pelos dados
antigos nem pelos pilotos locais. A coleta oficial não foi executada, as
concorrências finais não foram escolhidas e o protocolo não foi aprovado.

## Diagnóstico e correções dos três problemas anteriores

A [investigação anterior ao provisionamento](./e3-aws-pilot-failure-investigation-2026-11-27.md)
contém evidências, fontes e limites da reconstrução. A campanha histórica
`e3p-20261127t061407z` permanece FAILED com 15 VALID, 1 INVALID e 28 NOT_RUN;
nenhum objeto histórico foi reescrito nesta etapa.

| Problema    | Diagnóstico                                                                                                                                                                      | Correção implementada e testada localmente                                                                                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pidstat     | Fechamento do processo incluía 684,692 ms além dos 60,004308 s informados pelo oha; timestamp pidstat inteiro. Há 60 amostras contíguas por PID, sem evidência de perda interna. | Baseline anterior à carga, âncora de execve, trace monotônico pareado e janela de carga separada da saída; mantém gate de 1,5 s para lacunas/bordas, com testes próximos do limite e perdas reais. |
| Guest       | PATH não continha sbin, mas trap chamava shutdown sem caminho absoluto; reprodução confirma que o comando não era encontrado.                                                    | Finalizador independente, shutdown absoluto e fallback, parada da unidade/processos, publicação verificada e arquivos emergenciais; erros de publicação não suprimem shutdown.                     |
| Controlador | Indexação de Reservations vazia causava IndexError; falha de publicação também podia interromper tratamento.                                                                     | Ausência explícita, inventário/redescoberta por tag, exclusões idempotentes e verificadas, finally alcançado por SIGTERM/SIGINT, preservação do guard se não for possível confirmar remoção.       |

As correções estão no commit `64ed889`. Seu funcionamento completo **ainda não foi
validado na EC2**, porque a preparação desta campanha parou antes de criar o
canário. O teste local e a limpeza desta falha não demonstram o término normal de
uma nova VM sob carga. Essa pendência não é apresentada como sucesso.

## Plano registrado antes de provisionar

[Plano prospectivo](../e3-aws-pilot-retry-plan-2026-11-27.md) e
[estimativa decimal](../e3-aws-pilot-retry-cost-2026-11-27.json).
Cada tentativa usaria 30 s de aquecimento e 60 s de medição, uma repetição,
EF/FN/EE/EN, seeds 20261127/20261128. Nenhuma carga final foi selecionada.

| Fase                  | Cenário               | Concorrências | Planejadas | Válidas | Inválidas | Não executadas |
| --------------------- | --------------------- | ------------- | ---------: | ------: | --------: | -------------: |
| main                  | B1                    | 1,4,16,64     |         16 |       0 |         0 |             16 |
| main                  | B2                    | 1,4,16,64     |         16 |       0 |         0 |             16 |
| main                  | B3, HTTP 400 esperado | 1             |          4 |       0 |         0 |              4 |
| generator-sensitivity | B1                    | 64            |          4 |       0 |         0 |              4 |
| generator-sensitivity | B2                    | 64            |          4 |       0 |         0 |              4 |
| Total                 |                       |               |         44 |       0 |         0 |             44 |

Ambiente planejado: us-east-1, AMI Canonical `ami-0a951420c495183dc`, c6i.xlarge,
gp3 criptografado de 20 GiB, sem ingressos/SSH. Node 24.15.0, pnpm 10.28.2, oha 1.17.0,
sysstat 12.6.1, util-linux 2.39.3, AWS CLI 2.42.4. SHA-256 do snapshot preparado:
`38db74d833a3b752c21253b2e02f03574808f27fb4421c5d1b1febabc7c5a3e0`.
Versões previstas e hashes dos instaladores constam no spec/preflight; não há
versões observadas dentro de EC2 nesta tentativa. O JSON não rastreado fornecido
foi preservado e excluído explicitamente do snapshot, com hash registrado.

Prazo externo previsto de 3 h, canário 4 min, fallback local 170 min e RuntimeMaxSec 150 min.
Matriz nominal 66 min; planejamento total 85–110 min. Nenhum Scheduler precisou ser
criado, já que não houve VM. Não se declara que o canário novo passou.

## Falha nova e evidências de publicação

Linha do tempo UTC do controlador:

- 12:12:32.884060: início, estado INCOMPLETE durante preparação.
- 12:12:51.561386: PutObject de `inputs/pilot-spec.json` retorna código 0.
- 12:12:52.670939: HeadObject da mesma chave retorna 404; controle falha fechado.
- 12:12:54–12:13:05: publicação de falha, terminal FAILED e relatório parcial.
- 12:13:13.654200: limpeza automática verifica ausência dos recursos temporários.
- 12:13:28.490852: último GET de verificação do estado operacional final.

O tratamento da falha terminou 32,293967 s após o início; a primeira confirmação de
limpeza levou 40,770140 s; até o último comprovante de publicação foram 55,606792 s.
Esses tempos são de preparação/encerramento, não duração de medição.

Na consulta posterior, a chave estava presente: versão
`7Sh6OPBGe2Vrp2dT1cX0lbOtkxt1JoAZ`, 3.736 bytes, SHA-256
`d33e70823b795d0aa6717f69ef20411b263e323644d38adbb7206ff733203371`.
HEAD e download posteriores conferiram com o arquivo local. A listagem mostrou
uma única versão dessa chave e nenhum delete marker. O registro original só
conserva returncode/stderr dos comandos, sem request IDs/headers de resposta;
não permite estabelecer a causa do 404 intermediário.

Não se atribui o ocorrido a consistência eventual normal do S3: a
[documentação AWS](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html#ConsistencyModel)
especifica consistência forte após escrita, inclusive para HEAD. O 404 é uma
observação inesperada, não diagnóstico comprovado de defeito do serviço.
Não houve retentativa para apagar a falha nem reenviar o spec e continuar o ID.
Uma investigação adicional precisará preservar identificadores de requisição e
respostas de transporte, sem expor credenciais. Não foi feita uma nova alteração
no controlador depois dessa falha.

## Estado final e artefatos

Bucket privado: `elyum-e3-711387125603-e3p-20261127t121300z`.
Prefixo: `pilot/e3p-20261127t121300z/`. Abrir o
[console S3 desta campanha](https://s3.console.aws.amazon.com/s3/buckets/elyum-e3-711387125603-e3p-20261127t121300z?region=us-east-1&prefix=pilot%2Fe3p-20261127t121300z%2F),
selecionar `review/summary.md` e usar Download.

- `control/final-state.json`: **estado operacional final**, FAILED,
  temporaryResourcesRemoved=true e delivery=S3_VERIFIED; contém inventário e
  comprovantes dos arquivos operacionais.
- `terminal.json`: FAILED da preparação, sem execução do guest. `campaign.json`
  é o snapshot anterior, INCOMPLETE/Preparation in progress, e não é o desfecho.
  Na campanha histórica, seu PENDING também era pré-publicação; terminal histórico
  S3_VERIFIED continua intacto. O novo caminho normal do guest usa papéis explícitos
  de snapshot/publicação, mas esse caminho não chegou a executar aqui.
- `control/failure.json`, `operations.jsonl`, `resources-final.json` e
  `final-summary.md`: falha e limpeza originais, sem sobrescrita pelo suplemento.
- `inputs/pilot-spec.json`: objeto que falhou na verificação imediata e foi
  recuperado posteriormente. Outras entradas não chegaram ao upload normal.
- `review/`: relatório completo, 44 linhas NOT_RUN, outcome, versões observadas,
  integridade da recuperação, limpeza repetida e suplemento de proveniência com
  snapshot Git, matriz, plano, preflight/custos e evidências dos testes locais.
  Esses arquivos são explicitamente posteriores ao encerramento, não retomada.
- `review/inventory.json` e `review/publication-receipts.json`: hashes, tamanhos,
  versões e downloads verificados do suplemento; o inventário exclui a si mesmo.

Foram recuperados os nove objetos atuais originais com SHA-256 verificado,
incluindo o spec, terminal e estado final. O suplemento recebe checksum explícito,
HEAD e GET conferidos. Cópia local ignorada pelo Git:
`packages/evaluation/results/aws/e3p-20261127t121300z/`.
Não há arquivos brutos oha/pidstat dessa campanha porque não houve carga.

## Recursos e custo estimado

Não foram criadas instâncias, volumes, IPv4, roles/profile, SG ou Scheduler.
A limpeza automática confirmou ausência; a repetição da limpeza fez novas
consultas, sem tentar iniciar ou retomar uma VM. A verificação suplementar registra
horário, comandos e resultados. Nenhuma remoção de dados do bucket foi feita.

EC2, EBS, IPv4, Scheduler e CloudWatch Logs desta campanha: **US$0**.
Antes do suplemento, havia 23.262 bytes somando versões, custo S3 Standard mensal
estimado de US$0,0000004983. Arquivos posteriores acrescentam poucos MiB; o recibo
final registra o total de bytes/versionamento. Uma reserva de 1.000 PUT/LIST e
1.000 GET/HEAD custa US$0,0054; com poucos MiB por um mês e downloads pequenos,
**estimativa conservadora inferior a US$0,01**, sem impostos/créditos/franquias.
Não foi consultada cobrança efetiva. O planejamento de US$0,43–0,71 não foi gasto
em VMs. Operações registradas pelo controlador: 10 PUT, 11 HEAD e 9 GET, além da
configuração do bucket; recuperação, revisão e retentativas entram na reserva.

Persiste o bucket novo versionado, privado, SSE-S3/TLS e Block Public Access, além
do bucket histórico preservado. Ambos continuam cobrando armazenamento/novas
operações. A campanha anterior mantém seu custo histórico separado; nenhuma de
suas 15 medições foi incorporada aqui. Para excluir os buckets depois de revisar
e preservar os dados, remover todas as versões/delete markers e depois o bucket.

## Testes, commits e pendências

Commit corretivo: `64ed889b7a0f2d33d213b1310e70101a3cb7fc06`.
399 testes Vitest e 20 Node do pacote passaram; 34 testes específicos foram repetidos
após os últimos ajustes, incluindo dez casos Python no teste de automação.
Typecheck do pacote, TS6, lint/formatação, bash -n e py_compile passaram.
Piloto local de 12 células: 12/12 válidas; CSV regenerado idêntico, processos
recolhidos. Pilotos técnicos de saturação/prazo deram FAILED/INCOMPLETE esperados.
Tentativas locais bloqueadas por EPERM foram preservadas, não contabilizadas como
sucesso. Evidências completas acompanham o suplemento.

Pendências para revisão: causa do HEAD 404; avaliação das correções e de seus
limites; validação efetiva na EC2 do trace temporal, finalização normal e matriz
completa. Não se escolhem cargas nem se propõe congelamento com esses dados.
O commit documental posterior registra somente o desfecho e o log de IA.
O arquivo fornecido `docs/evaluation/reports/campaign.json` continua não rastreado,
inalterado e separado dos arquivos criados nesta tarefa.
