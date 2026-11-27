# Investigação do HEAD 404 e preflight isolado — 27/11/2026

A causa do HEAD 404 de `e3p-20261127t121300z` continua **indeterminada**. As duas
campanhas FAILED anteriores foram consultadas somente por leitura e permanecem
separadas da próxima tentativa. Nenhum dado anterior entra na nova matriz.

## Evidências e limites

- Os comandos preservados usam exatamente o mesmo bucket
  `elyum-e3-711387125603-e3p-20261127t121300z`, chave
  `pilot/e3p-20261127t121300z/inputs/pilot-spec.json` e região `us-east-1`.
  O PUT retornou 0 às 12:12:51.561386 UTC; o HEAD seguinte retornou 254/404
  às 12:12:52.670939. Não houve GET nesse caminho, pois o HEAD interrompeu o fluxo.
- O bucket foi confirmado em `us-east-1` (LocationConstraint nulo). HEAD e GET
  atuais retornaram 200, 3.736 bytes e SHA-256
  `d33e70823b795d0aa6717f69ef20411b263e323644d38adbb7206ff733203371`, igual ao local.
  Versão `7Sh6OPBGe2Vrp2dT1cX0lbOtkxt1JoAZ`, única versão da chave, sem delete marker.
- A identidade atual, com perfil explicitamente fixado em `default`, é
  `arn:aws:iam::711387125603:user/daniel-cli`, mesma identidade do preflight
  histórico recuperado de `review/provenance.tar.gz`. O perfil/endpoint e os
  IDs de requisição de cada chamada histórica não foram preservados; não se
  afirma que essa comparação reconstrói a autenticação exata daquele HEAD.
- Eliminados nos registros disponíveis: divergência textual bucket/chave/região
  entre os comandos, região atual diferente, ausência persistente do objeto,
  corrupção do conteúdo recuperado e delete marker registrado na chave.
  Permanecem sem comprovação o endpoint/encaminhamento e a identidade por pedido
  original, assim como qualquer causa interna do 404. A ordem é sequencial no
  código e no log, mas não há resposta HTTP original completa ou request ID.
- O [S3 documenta consistência forte](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html#ConsistencyModel),
  inclusive metadados. O [HEAD retorna erros genéricos](https://docs.aws.amazon.com/AmazonS3/latest/API/API_HeadObject.html)
  sem corpo. Não se atribui a ocorrência a consistência eventual, região errada,
  autorização ou defeito do serviço sem evidência suficiente.

Novos comprovantes estão em
`packages/evaluation/results/aws/s3-investigation-20261127/`: leitura histórica,
comparação de identidade, operações originais e auditoria dos novos pedidos.
Os resultados históricos não foram reescritos nem reclassificados.

## Correção de observabilidade e verificação

`aws_trace.py` usa o AWS CLI 2.42.4 existente, sem SDK/dependência de aplicação nova.
Captura debug somente em memória e retém uma allowlist: horários de início/fim,
duração, comando, perfil/região, identidade conhecida, hosts, códigos HTTP,
request ID/extended request ID, versão, tamanho/checksum e erro sanitizado.
Authorization, chaves, tokens, canonical request e ambiente não são persistidos.
Falhas de transporte não recebem código HTTP ou request ID inventados.

O controlador fixa o perfil e confere a conta novamente antes de provisionar.
O wrapper do guest aplica o mesmo registro aos pedidos AWS, fora da carga;
seu log fechado é preservado pelo finalizador. O suporte Python é empacotado
comprimido no user-data do mesmo commit, abaixo do limite de 16 KiB. Não há upload
contínuo, nova permissão IAM ou mudança em M1–M3/aplicações de produção.

O upload congela os bytes locais, faz um único PUT com SHA-256 e só confirma
entrega após HEAD e GET da chave atual: tamanho, SHA-256 e versão devem concordar.
São permitidas até três tentativas de leitura, em até 40 s, com esperas de 1/2 s,
registrando cada resposta e cada tentativa. Somente 404/NoSuchKey é retentável;
transporte, checksum/conteúdo ou versão divergentes falham. O PUT não é repetido
para esconder a ocorrência. A operação individual também tem prazo limitado.

`prepare` exige um relatório de preflight isolado SUCCEEDED recente, com a mesma
conta/região e hashes iguais dos scripts testados. Esse relatório e sua auditoria
entram nas entradas da próxima campanha. Ausência/desvio desse gate impede VM.

## Preflight real, antes da VM

- Primeiro ensaio isolado `s3check-20261127t124000z`: os três objetos passaram
  por PUT/HEAD/GET íntegros; a confirmação de ausência do bucket já removido
  encontrou uma variante de mensagem do CLI, com `(reached max retries: 0)`.
  O parser inicial registrou CLI_ERROR em vez do 404 esperado. O ensaio ficou
  FAILED e não foi retomado. O bucket foi efetivamente removido; a evidência
  HTTP404 e seu ID foram preservados. Não houve EC2.
- O parser passou a reconhecer essa anotação e a preservar o status HTTP quando
  HEAD não fornece corpo de erro. Acrescentado teste específico.
- Novo ensaio `s3check-20261127t124100z`: **SUCCEEDED**, de 12:38:57.762167 a
  12:39:23.568164 UTC. Três objetos (JSON de spec, JSON de matriz e binário),
  nove respostas PUT/HEAD/GET 200 com IDs, tamanhos/checksums/versões verificados.
  Cada objeto passou na primeira leitura; nenhum 404 de objeto foi observado.
  O 404 posterior de HeadBucket é a confirmação esperada após exclusão.
  O bucket privado de prova e todas as versões foram removidos. Auditoria e
  bytes de prova permanecem localmente para envio junto à campanha.
- Auditoria do gate SUCCEEDED:
  `394a8fc5379e1eb8a24446525b450354a89288a5cabf08c2a6e45d90f7c65eb0`.

## Testes e impacto

400 testes Vitest do pacote e 20 Node passaram; oito casos Python de preflight
cobrem sucesso, 404 transitório seguido de integridade sem repetir PUT, 404
persistente, GET divergente, transporte, sanitização/IDs, anotação de retry do CLI
e timeout sem HTTP fabricado. Dez casos Python de ciclo de vida também passaram.
Tipos do pacote/TS6, lint/formatação, sintaxe Bash e Python conferidos.

A mudança está restrita à preparação/auditoria e ao empacotamento do suporte AWS.
Trace temporal, critérios HTTP, versões, matriz de 44 e limites externos da EC2
permanecem os já planejados. O protocolo permanece rascunho. O SHA final será
registrado antes de iniciar outra VM. Se a campanha falhar, não será corrigida
ou retomada sob o mesmo ID.
