# Plano prévio do piloto E3 na AWS — 27 de novembro de 2026

Esta execução foi solicitada somente como piloto. O protocolo 0.3 permanece em
rascunho, sem aprovação ou congelamento. Não executar `perf:collect`, criar tag
oficial, alterar M1–M3 ou escolher automaticamente as concorrências finais.

## Conferência antes de alterar/provisionar

O checkout inicial estava em `feat/four-apps-baseline`, SHA
`9fb75ca6f966c4725462b9d73b72015fb96e8710`, com a implementação local e documentos
anteriores ainda sem commit. As quatro aplicações de produção permanecem intactas.

Divergências identificadas antes da implementação desta etapa:

- O plano ainda não tinha provisionador, upload S3, supervisão da VM ou limpeza.
- O exemplo `pilot.json` usa duas repetições e não constitui a matriz deste piloto.
- O relatório local não mostra CPU/RSS no quadro principal; o agregador AWS deve
  mostrar essas métricas e os contadores por cenário/tratamento/concorrência.
- Uma repetição não balanceava orientações no executor anterior. A opção específica
  de piloto `pilotBalancedOrder` usa um ciclo latino para equilibrar posições entre
  blocos; dentro de cada célula existe só uma observação, sem inferência estatística.
- O callback existente já pausa entre blocos, mas entrega local não significa S3.
  A camada AWS deve verificar transferência, recuperar arquivos e confirmar término.

Código, plano e configs serão commitados antes do bundle enviado à VM. Registrar
SHA do commit de preparação, checksum do snapshot (somente HEAD e metadados Git rasos) e identidade/recursos no preflight.
Não registrar esse commit como baseline aprovado.

## Matriz prospectiva

Fonte executável: `packages/evaluation/benchmarks/aws-pilot.json`.

| Fase | Cenário | Concorrências | Tratamentos | Repetições | Execuções |
| --- | --- | --- | --- | ---: | ---: |
| main | B1 GET /health | 1, 4, 16, 64 | EF, FN, EE, EN | 1 | 16 |
| main | B2 POST /orders/preview válido | 1, 4, 16, 64 | EF, FN, EE, EN | 1 | 16 |
| main | B3 POST /orders/preview inválido | 1 | EF, FN, EE, EN | 1 | 4 |
| generator-sensitivity | B1 | 64 | EF, FN, EE, EN | 1 | 4 |
| generator-sensitivity | B2 | 64 | EF, FN, EE, EN | 1 | 4 |

Total: **44 execuções**, cada uma com **30 s de aquecimento e 60 s de medição**.
A sequência exata será salva em `matrix.json` antes de provisionar, com seeds
`20261127` e `20261128`. Pares EF/FN e EE/EN ficam adjacentes. O ciclo equilibra
posições entre blocos; uma observação por célula não permite repetibilidade ou
balanceamento interno de cada célula. Isso é limitação do piloto, não evidência
comparativa de overhead.

Os níveis 1/4/16/64 cobrem desde uma conexão até maior pressão concorrente em uma
progressão geométrica, mantendo o piloto pequeno. São candidatos exploratórios,
não níveis finais. Não aplicar corte percentual de ganho de throughput para
selecionar cargas. As observações completas, erros e recursos serão revisados pelo
usuário junto com a viabilidade do gerador.

## Topologia e sensibilidade do gerador

Uma VM de benchmark `c6i.xlarge` anuncia quatro vCPUs, dois cores e SMT2. Conferir
`lscpu -J -e=CPU,CORE,SOCKET,ONLINE` dentro do guest. Escolher uma CPU lógica do
primeiro core para o servidor e uma do segundo para o gerador. Não inferir
independência física do host a partir desses rótulos. Se a topologia não suportar
esse plano, parar como inconclusivo antes da carga.

A fase de sensibilidade mantém o servidor na mesma CPU e permite ao gerador as
duas vCPUs do segundo core. O `oha` continua com um worker; a capacidade normalizada
permanece conservadoramente em uma CPU, pois dar dois siblings a um worker não
cria dois cores físicos. Essa comparação documenta sensibilidade à afinidade;
não comprova isoladamente ausência de gargalo. Não modificar o código ou refazer
células após observar os dados. A fase não começa se `main` falhar.

## HTTP, métricas e critérios de encerramento

Servidor novo por execução, logging desligado, loopback, HTTP/1.1 e keep-alive
idênticos. Antes/depois da carga, controles B1–B3 verificam corpo bruto, status e
headers normativos. Durante a medição, oha observa status e falhas de transporte,
sem verificar corpo/headers de todas as respostas. B1/B2 esperam 200; **B3 espera
400**, incluído em throughput/latências e separado dos erros inesperados.

Preservar CPU média do servidor, RSS mediana/máxima, CPU média/pico do gerador,
contadores HTTP/transporte, latências, CPU steal, PSI e amostras brutas. Frequência
é contextual. Critérios operacionais prospectivos, idênticos para os tratamentos:

- `FAILED`: qualquer diferença nos controles; status inesperado ou erro de
  transporte; versão diferente da fixada; ferramenta/processo falho; perda ou
  parsing inválido de amostras; checksum divergente; entrega não confirmada;
  CPU do gerador média/pico amostrado >=95% de uma CPU; CPU steal médio >2%.
- PSI é observado sem limiar de descarte neste piloto, pois afinidade e espera
  por CPU também o influenciam; revisar dados para definir um critério final.
- `INCOMPLETE`: prazo/interrupção impede conclusão, topologia não permite o teste
  planejado ou VM termina sem marcador final verificável. Preservar o último
  checkpoint, identificar lacunas e não promover a coleta a sucesso.
- `SUCCEEDED`: ambas as fases completas, 44 execuções válidas, arquivos e uploads
  verificados e término/limpeza confirmados. Não significa concorrências escolhidas,
  protocolo aprovado ou prova de overhead/ausência universal de gargalo.

Não corrigir e retomar uma execução que revele defeito. Preservar ID, motivos,
dados inválidos e células não executadas, encerrar e submeter o ocorrido à revisão.

## Ambiente, duração e custo conferidos antes do provisionamento

Região `us-east-1`; AMI Canonical
`ami-0a951420c495183dc` (`ubuntu-noble-24.04-amd64-server-20261120`, proprietário
`099720109477`); uma VM de benchmark, gp3 criptografado de 20 GiB, 3.000 IOPS,
125 MiB/s; exclusão do volume no término. Usar rede pública existente com nenhum
ingresso no security group, sem chave SSH, sem NAT ou balanceador. SSM e IMDSv2.

Node 24.15.0, pnpm 10.28.2, oha 1.17.0, sysstat 12.6.1, util-linux 2.39.3 e
AWS CLI 2.42.4. SHA-256 dos instaladores salvo no preflight; verificar Node também
contra SHASUMS256 oficial. Instalação, build e suíte funcional terminam antes da
medição. Nenhum upload, instalação, relatório ou compactação durante carga.

Antes da VM principal, usar **uma VM canário sem benchmark**, mesma AMI/tipo/gp3,
para demonstrar término por Scheduler externo em quatro minutos, com limite local
de quinze minutos. A VM de benchmark prova o término normal após entrega. As VMs
não medem cargas simultaneamente; a canário precisa terminar antes do benchmark.
Esse teste custa aproximadamente alguns minutos de instância e não é um tratamento.

Aquecimento/medição: 66 min. Reservas: 20 min para preparar/buildar, 10 min para
verificações/envios e 5 min para canário. Previsão total: **101 min**. Limites por
fase do executor: 75 min e 25 min. Timer local da VM principal aos 170 min desde o
boot; Scheduler externo em aproximadamente **três horas desde lançamento**.
Precisão de um minuto e retentativas do serviço impedem prometer corte ao segundo.
O controle local encerra e reporta falha se o prazo externo não se confirmar.

Preços consultados pela API Price List antes de provisionar: Linux c6i.xlarge
US$0,17/h; gp3 US$0,08/GB-mês; S3 Standard US$0,023/GB-mês; PUT/LIST US$0,005/1.000;
GET/HEAD US$0,0004/1.000. IPv4 US$0,005/h e duas invocações Scheduler a
US$1/milhão. Logs operacionais no S3; sem CloudWatch Logs, Lambda, DLQ ou alarmes.

[Memória de cálculo](./e3-aws-pilot-cost-2026-11-27.json): **US$0,40 previstos**;
**US$0,68** para VM principal de três horas mais canário de quinze minutos,
incluindo reserva de 2 GB S3 por um mês (todas as versões), 10 mil PUT/LIST e
20 mil GET/HEAD. Download externo de 2 GB acrescentaria aproximadamente US$0,18.
Orçamento de planejamento: **US$1,00**, sem impostos, créditos ou Free Tier. Não é
um teto de cobrança garantido; atrasos excepcionais e retenção posterior alteram
custos. Revalidar se o provisionamento mudar essas hipóteses.

## Checkpoints, supervisão e limpeza

S3 privado, versionado, SSE-S3, ACLs desabilitadas e TLS. Papel da VM só lê/grava
objetos no prefixo da campanha e lista esse prefixo; possui apenas registro/canais
SSM, sem EC2/IAM/Scheduler. Papel do Scheduler só termina as instâncias da campanha.
Trust do Scheduler restrito à conta e ao schedule-group específico. Testar escrita
fora do prefixo como negada antes da primeira medição.

Callbacks `READY`, `BLOCK`, `FINAL` aguardados. Cada bloco envia arquivo tar.gz com
brutos imutáveis e inventário; validar checksum no PutObject, no HeadObject e após
GetObject. Guardar versões/checksums em recibo enviado por último; resubmissão
idêntica é aceita e conteúdo conflitante é falha. Relatórios legíveis ficam em
chaves diretas; brutos em `phases/<fase>/checkpoints/*.tar.gz`. Um arquivo final
por fase contém a árvore completa daquela fase. Dados locais ficam até o término.

O bootstrap instala e compila, confere SHA do bundle/checkout, versões e guard
externo e só então inicia o guest. Trap envia log/estado em falhas tratáveis e pede
shutdown (`InstanceInitiatedShutdownBehavior=terminate`). Timer local e Scheduler
não dependem do Node. O provisionador só libera carga após GetSchedule confirmar
ID/role/alvo. O controlador local observa APIs externas e limpa após o término;
a VM não depende dessa observação contínua para parar.

Encerrar/remover VMs, volumes, security group, profiles, roles, inline policies,
agendamentos e schedule group exclusivos. Preservar bucket/versionamento e dados,
com custo contínuo proporcional ao armazenamento. Não alterar VPC/subnet/IGW
existentes. Sem Lambda reconciliadora: em perda abrupta de terminal, o controle
registra INCOMPLETE e conserva os checkpoints para relatório parcial/revisão.

Saídas: `summary.md`, CSVs por fase, `campaign.json`, `manifest.json`,
`terminal.json`, recibos de entrega, brutos compactados, identidade, topologia,
versões de pacotes, operações de provisionamento e `control/resources-final.json`.
Guardar localmente também todos os inputs, matriz exata e operações do controlador.

## Fontes operacionais

- [Scheduler e precisão](https://docs.aws.amazon.com/scheduler/latest/UserGuide/schedule-types.html).
- [Trust por schedule group](https://docs.aws.amazon.com/scheduler/latest/UserGuide/cross-service-confused-deputy-prevention.html).
- [Checksums S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/checking-object-integrity-upload.html).
- [Preços públicos IPv4](https://aws.amazon.com/vpc/pricing/).
- [Catálogo regional EC2](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/us-east-1/index.csv).
