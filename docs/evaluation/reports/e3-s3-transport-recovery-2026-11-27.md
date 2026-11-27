# Recuperação limitada da publicação S3 — E3 em revisão

27/11/2026. Diagnóstico e ensaio anteriores a uma nova campanha, sem reclassificar
ou modificar e3p-20261127t135800z e sem aprovar o protocolo.

## O que os registros demonstram

O PUT de control/benchmark-launch-proof.json iniciou14:02:56.503035 e terminou
14:02:58.098359 UTC, HTTP200, request ID8A7N411MSGSDFMG9, versão
ZrMbaG5E4KFjaHVJ1CHXZFhkC.3zdVqv e checksum SHA-256 reconhecido. O HEAD seguinte
iniciou14:02:58.098634 e falhou14:03:02.194887, TRANSPORT_ERROR, sem resposta HTTP
ou request ID. O PUT do relatório de falha também encontrou transporte indisponível.

O GET de recuperação às14:04:42–14:04:43 retornou HTTP200, request ID
8G6MR05PVF4HTGV4, a mesma versão e os1.681 bytes/checksum esperados. O objeto foi
preservado íntegro. Não há evidência de novo erro de UserData, conteúdo divergente,
HTTP404 ou AccessDenied no HEAD que encerrou a campanha. A causa subjacente do
transporte continua **indeterminada**: o debug original foi descartado por conter
informações sensíveis; não se inventa causa de DNS, rede ou serviço AWS.

A política anterior encerrava no primeiro transporte. A falha operacional comprovada
é a ausência de recuperação limitada nessa fronteira, mesmo depois de PUT aceito.
Os registros seguros foram reunidos em historical-diagnosis.json, com os comandos,
horários, checksums, versão e IDs originais, sem escrever no bucket histórico.

## Política implementada

O mesmo AuditedCli é usado pelo controlador e pelo wrapper do guest. Apenas
s3api put-object/head-object/get-object recebem até três tentativas de transporte
por chamada, esperas de1 e2s, prazo total máximo40s incluindo subprocessos/esperas,
reduzido ao orçamento do chamador, e até15s por subprocesso. AWS_MAX_ATTEMPTS=1
impede retentativas internas ocultas. EC2/IAM não recebem essa política.

Cada tentativa registra início/fim, operação/comando, bucket/chave, perfil/região,
identidade quando conhecida, resultado, HTTP/IDs/versão quando disponíveis e índice
da tentativa. A espera registra tentativa falha/próxima e possível PUT já aceito.
Debug bruto, Authorization e tokens não são persistidos. Somente TRANSPORT_ERROR
é repetido; autorização, erro HTTP, CLI/parse e conteúdo divergente falham. A leitura
404 pós-PUT mantém até três ciclos/40s, preservando as respostas anteriores.

O PUT usa snapshot imutável dos bytes/checksum. Uma resposta perdida pode gerar
outra versão dos mesmos bytes; todas ficam preservadas e a versão reconhecida é
conferida com HEAD e GET. Transporte após PUT reconhecido só repete leitura.
Publicação exige igualdade de versão/tamanho/SHA-256 e dos bytes recuperados;
nenhuma tentativa medida é repetida ou substituída por falha de upload.
Os uploaders Node/finalizador também conferem versões e usam snapshots. Metadados
do bootstrap passam pelo uploader verificado. Uploads continuam fora da medição.

control/final-state.json agora usa measurementTerminal=null quando ausente, com
measurementTerminalProduced=false e status NOT_PRODUCED. Falha de consulta recebe
produced=null/status UNVERIFIED, sem link publicado. Só terminal de guest válido
recebe PUBLISHED/chave/hash. O controlador não fabrica terminal de medição quando
não houve guest; um sucesso prévio não encobre perda da verificação final.
Relatório/estado operacional continuam sendo tentados depois da limpeza, mesmo
se a primeira publicação de erro falhar. Falha persistente de S3 permanece explícita
localmente; não se promete entrega remota durante indisponibilidade total.

A [orientação AWS sobre retentativas](https://docs.aws.amazon.com/AmazonS3/latest/userguide/optimizing-performance-guidelines.html)
fundamenta a recuperação limitada; a
[API PutObject](https://docs.aws.amazon.com/AmazonS3/latest/API/API_PutObject.html)
documenta novas versões por escrita e condições de gravação. Isso não identifica
a causa histórica nem autoriza aceitar dados diferentes.

## Testes e ensaio real

18 casos Python de publicação passaram: transporte transitório em PUT/HEAD/GET,
recuperação íntegra, transporte persistente em cada operação, autorização, divergência,
versão diferente, snapshot estável após mutação do original, deadline incluindo
backoff, ausência de retry em RunInstances,404 e sanitização.16 casos de ciclo de
vida passaram, incluindo erro no relatório de falha, guest/upload indisponível,
SIGTERM, provisionamento parcial, limpeza repetida e terminal ausente/indeterminado.

Ensaio isolado s3retry-20261127t142700z: **SUCCEEDED**,14:25:20.627491 a
14:26:03.271864 UTC. Três falhas de transporte foram **simuladas antes do despacho
à rede**, uma por operação PUT/HEAD/GET, e registradas como SIMULATED_TRANSPORT_FAULT.
As retentativas fizeram as operações reais no S3: três objetos, nove respostas200,
HEAD/GET confirmaram versões/tamanhos/SHA-256 e bytes. Todas as versões e o bucket
de prova foram removidos e a ausência conferida. Nenhuma EC2 ou medição existiu.
O ensaio não atribui uma falha simulada à AWS.

Resultado/auditoria em packages/evaluation/results/aws/s3retry-20261127t142700z/;
logs/gates em packages/evaluation/results/aws/transport-gates-20261127/.
O preparador exige SUCCEEDED recente e hashes dos helpers idênticos antes de VM.
Protocolo segue rascunho; coleta oficial e cargas finais dependem da revisão humana.
