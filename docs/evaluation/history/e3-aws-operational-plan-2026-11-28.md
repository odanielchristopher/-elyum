# Plano operacional AWS mínimo para E3 — proposta

27 de novembro de 2026. O protocolo continua em revisão. Este plano não é
infraestrutura já implantada, aprovação de protocolo ou autorização de coleta.
O executor local vem primeiro; a execução EC2 só começa após os testes locais.

## Escopo mínimo e gates

| Etapa          | Critério de conclusão                                                                                                                                             |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local          | Piloto curto nas quatro variantes; verificação de B1–B3; falhas simuladas; limpeza dos processos; relatório regenerado dos brutos                                 |
| Piloto AWS     | SSM acessível, HTTP/SSH inacessíveis externamente; uploads verificados; término normal e término por prazo testados; topologia/afinidade e gerador avaliados      |
| Revisão        | Autor revisar o piloto, escolher concorrências e critérios simétricos de contenção, fixar ferramentas, aprovar o protocolo e registrar tag/SHA e hash do executor |
| Coleta oficial | Todos os gates anteriores documentados; diretório/prefixo final novo; aprovação compatível com configuração, baseline e ferramentas; 200 execuções planejadas     |

As condições de revisão acima são futuras e ainda não estão cumpridas. Dados de
piloto nunca completam ou substituem dados finais. Alterações de executor durante
o piloto são registradas com data, motivo, diff/commit, testes e impacto.

## Recursos a preparar

- Uma EC2 Linux x86 `c6i.xlarge`, On-Demand em `us-east-1`; mesma AMI concreta,
  AZ e configuração para EF, FN, EE e EN. Registrar kernel, CPU e topologia.
- Um gp3 raiz criptografado, inicialmente 20 GiB, 3.000 IOPS e 125 MiB/s; todos
  os volumes com `DeleteOnTermination=true`. Sem snapshots automáticos.
- Security group sem ingresso, sem chave SSH e sem exposição HTTP. Subnet com
  Internet Gateway e IPv4 público autoatribuído para saída; sem NAT, Elastic IP
  ou balanceador. Servidor e `oha` usam exclusivamente loopback.
- SSM para administração, instance profile e IMDSv2 obrigatório. Conferir saída
  HTTPS aos endpoints; não abrir sessões na janela medida.
  [Pré-requisitos do Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-prerequisites.html).
- Um bucket S3 privado na região, Block Public Access, ACLs desabilitadas,
  SSE-S3 e TLS obrigatório. Prefixos exclusivos `pilot/<run-id>/` e
  `final/<run-id>/`. Versionamento protege sobrescritas e permanece cobrável.
- Um agendamento externo EventBridge Scheduler por instância, de disparo único,
  para término por prazo. Ele não depende de um processo dentro da VM.

O papel da VM só lê entradas necessárias e lista/lê/grava seu prefixo S3, com
condição de prefixo e ARNs de objetos específicos; não apaga objetos, altera IAM,
administra bucket ou cria agendamentos. Acrescentar somente canais SSM necessários.
O papel do Scheduler só permite `ec2:TerminateInstances` sobre a instância da
execução. O provisionador recebe `PassRole` apenas para os papéis previstos.
Testar acesso negado fora do prefixo. Não há chaves AWS estáticas na VM.

Logs operacionais de baixo volume ficam em journal/arquivo local e entram nos
checkpoints S3. Nenhum agente envia brutos continuamente. CloudWatch Logs pode
receber poucos eventos entre blocos; não é necessário ao plano mínimo. Saídas do
provisionamento e tags registram run ID, instance ID, AMI, AZ, bucket/prefixo, URI
do relatório e agendamento/prazo UTC para descoberta pelo console.

## Preparação e piloto

Instalar e compilar antes da janela medida. Fixar Node `24.15.0` e versões
verificadas de `oha`, sysstat/`pidstat`, util-linux e ferramentas de build/upload.
O executor local foi validado com `oha 1.17.0`, sysstat `12.6.1` e util-linux
`2.39.3`; isso é evidência de teste, não congelamento. Registrar lockfile, hashes
de binários/build, SHA/tag, configuração e horários. Desabilitar jobs e atualizações
concorrentes e registrar os serviços residentes.

Começar com 30 s de aquecimento e 60 s de medição; durações de 0,2/3 s são apenas
validação técnica local. No piloto, explorar cargas e submeter dois níveis de
B1/B2 e um de B3 à revisão. Registrar `lscpu -e`, siblings SMT e CPUs permitidas;
provar a viabilidade de `taskset` e comparar o gerador com mais capacidade sem
alterar o servidor. Não presumir núcleos físicos independentes a partir de vCPUs.

Critérios de contenção (CPU steal e pressão de CPU), tolerâncias de amostragem e
limiar de saturação do gerador serão definidos no piloto e aplicados simetricamente
aos quatro tratamentos. Limiares nulos no piloto significam observação exploratória,
não ausência de contenção; a coleta oficial os exige definidos. Frequência, se
observável, é contextual; não é critério obrigatório de invalidação. Temperatura
do notebook não se aplica à EC2.

## Medição e cobertura observável

Usar um servidor por vez, build de produção, logging desligado e processo novo
por execução. Salvar antecipadamente a ordem pareada, balanceada e sua seed.
B1/B2 em dois níveis e B3 em um, dez repetições por tratamento, dão 50 blocos de
quatro tratamentos e 200 execuções. Aquecimento/medição somam cinco horas; instalação,
prontidão, checkpoints e relatório entram no orçamento adicional de duração.

Antes e depois de cada carga, requisições de controle verificam B1–B3: status,
corpo bruto e headers normativos. Durante a carga, `oha` fornece distribuições de
status e erros de transporte, throughput e latências. Seu JSON agregado não
verifica corpo/headers de cada resposta; o relatório declara essa limitação.
HTTP 400 de B3 é esperado e participa das métricas. Status inesperados e falhas
de transporte são contados separadamente. Divergências nos controles, saturação,
contenção fora dos critérios ou amostras perdidas fazem a execução falhar.

Servidor e gerador são processos separados, amostrados por `pidstat`. Nenhuma
instalação, compilação, compactação, geração de relatório ou upload acontece no
aquecimento/medição. Ao fechar um bloco, encerrar processos antes do checkpoint.
Não substituir tentativas inválidas ou escolher apenas os melhores resultados.

## Checkpoints, upload e relatório

O executor local preserva brutos, comandos, versões, configuração, respostas de
controle, PIDs, horários, SHA/tag, recursos e motivos de falha. Fecha um checkpoint
local por bloco com referências aos brutos e metadados imutáveis; relatórios
regeneráveis e marcadores de estado não integram esse inventário de bloco. O adaptador AWS a implementar usa o callback aguardado
`onCheckpoint` nas fases `READY`, `BLOCK` e `FINAL`: na primeira, envia metadados e
um relatório inicial `INCOMPLETE` antes de liberar carga; nos blocos, envia os
arquivos fechados, confere checksums/tamanhos e grava por último o marcador remoto do bloco.
Chaves existentes só podem ser reutilizadas se o conteúdo for idêntico. Não usar
`sync --delete`. Nenhum bloco seguinte começa enquanto o upload não for confirmado.
[Verificação de integridade S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/checking-object-integrity-upload.html).

Gerar `summary.md`, `summary.csv` e `manifest.json` dos brutos; preservar linhas
planejadas ausentes/inválidas, pares incompletos e motivos. Análise descritiva e
pareada, sem bootstrap ou inferência. O inventário registra caminho, tamanho e
SHA-256; `terminal.json`, enviado por último após verificar os demais arquivos,
referencia o inventário sem se incluir nele. O adaptador grava um recibo remoto
de entrega verificada sem alterar os brutos. Estado local e entrega S3 são campos
distintos: o executor local não afirma ter feito upload.

| Estado       | Significado                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SUCCEEDED`  | Plano completo e válido, sem lacunas; para coleta oficial, 200 execuções; relatório e inventário consistentes; na AWS, entrega confirmada separadamente |
| `FAILED`     | Erro conhecido de processo, resposta, gerador, amostragem, relatório ou entrega; salvar relatório parcial com motivo                                    |
| `INCOMPLETE` | Interrupção/prazo impede comprovar conclusão; marcar lacunas e indicar o último checkpoint confirmado                                                   |

Falha de upload interrompe a coleta; retentar com prazo limitado e registrar a
falha. Preservar os arquivos locais até a terminação, sem prometer sobrevivência
deles após apagar o volume. Se o término por prazo ocorrer sem upload final,
tratar ausência de terminal remoto como execução incompleta. O operador então
reconstrói relatório parcial dos checkpoints disponíveis, registra explicitamente
a origem da recuperação e envia `INCOMPLETE` e inventário real, sem inventar dados.

## Dois caminhos de término

1. **Normal ou falha tratável, dentro da VM:** supervisor trata saída/erro e
   sinais capturáveis, interrompe os processos, gera relatório e tenta upload final
   com prazo limitado. Confirmada a entrega, executa shutdown. Configurar
   `InstanceInitiatedShutdownBehavior=terminate`, proteção contra término desligada
   e volumes removíveis. Usar serviço systemd com `KillMode=control-group` para
   limpar descendentes. Um timer local aos 9 h 30 min reserva tempo para finalizar.
   [Ciclo de vida EC2](https://docs.aws.amazon.com/us_en/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html).
2. **Independente do executor:** antes de liberar carga, o provisionador arma e
   confere um Scheduler para `ec2:TerminateInstances` sobre o ID exato, dez horas
   após lançamento, UTC, sem janela flexível e com retentativas limitadas. Se não
   conseguir armar a proteção, termina a VM e falha a preparação. Esse caminho
   funciona mesmo se o executor/guest travar; não espera upload indefinidamente.
   [Alvos universais](https://docs.aws.amazon.com/scheduler/latest/UserGuide/managing-targets-universal.html).
   O Scheduler tem precisão de 60 s e a API pode atrasar; não há garantia de término
   ao segundo. Conferir no console a instância `terminated` e a remoção dos volumes.
   [Precisão do Scheduler](https://docs.aws.amazon.com/scheduler/latest/UserGuide/schedule-types.html).

Uma falha persistente de rede/S3 pode perder o bloco ainda não enviado. O término
por prazo prevalece sobre tentativas ilimitadas. Não prometer relatório remoto
completo após `SIGKILL`, VM inacessível ou indisponibilidade do S3.

**Etapa opcional:** Lambda reconciliadora, segundo agendamento, DLQ e alarmes
adicionais só entram após uma falha demonstrada no piloto (por exemplo, falta de
terminal após término abrupto ou falha do alvo Scheduler sem detecção operacional).
Registrar evidência, ação manual necessária, benefício, novas permissões, custo e
teste de aceite antes de propor essa ampliação. Não são pré-requisitos do plano
mínimo e nenhuma dessas falhas é alegada como já demonstrada.

## Operação em uma página

- **Iniciar:** validar localmente, revisar recursos/custo, provisionar com run ID
  novo, conferir SSM/prefixo/prazo, instalar/buildar e iniciar somente piloto. A
  coleta oficial exige revisão explícita e configuração congelada.
- **Acompanhar:** S3 → bucket → `pilot/<run-id>/checkpoints/`; journal por SSM
  entre blocos. Verificar também o agendamento e o estado da EC2. Não abrir HTTP.
- **Ver resultados:** no mesmo prefixo, abrir/baixar `summary.md`, `summary.csv`,
  `manifest.json`, `terminal.json` e `executions/`. Conferir hashes e entrega,
  regenerar relatório e confirmar término. Sem terminal, recuperar como incompleto.
- **Limpar:** após verificar término/entrega, remover agendamento, instance profile,
  papéis/policies e security group exclusivos, além da rede criada para a execução.
  Bucket, versões e dados continuam persistentes e cobrados até remoção explícita;
  documentar retenção. Não apagar checkpoints automaticamente.

## Aceite antes de usar AWS

Testar permissões fora do prefixo, upload/download com checksum, retomada de upload
idempotente e ausência de ingresso HTTP/SSH. Em piloto descartável, reduzir prazos
e demonstrar os dois términos: primeiro após entrega e depois com executor travado.
Conferir volume removido e recuperação manual de relatório parcial pelo console/S3.
Falha nesse teste impede coleta e pode justificar os controles opcionais acima.

A [estimativa de custo](./e3-aws-cost-estimate.md) usa tarifas públicas consultadas
em 27 de novembro de 2026; atualizar se configuração, duração ou retenção mudarem.

## Revisão após o piloto FAILED de 27/11/2026

A campanha histórica permanece preservada. A nova tentativa segue o
[plano corretivo](./e3-aws-pilot-retry-plan-2026-11-27.md), após
[investigação e testes](./reports/e3-aws-pilot-failure-investigation-2026-11-27.md).
O finalizador usa shutdown absoluto, recebe falhas de publicação em bloco finally
e fornece comprovante separado de parada/solicitação. O controlador verifica
limpeza idempotente, inclusive recursos ausentes e provisionamento parcial.
`campaign.json` é snapshot pré-publicação; `terminal.json` é o estado da medição
e publicação; `control/final-state.json` é o desfecho operacional após limpeza.
Todos os uploads são conferidos também por recuperação. Scheduler continua
independente e não foi substituído por Lambda/alarmes adicionais. Protocolo
e coleta oficial continuam pendentes de revisão humana.

## Gate S3 antes da próxima campanha

A próxima tentativa segue o [plano após preflight S3](./e3-aws-pilot-s3-plan-2026-11-27.md).
Exigir prova isolada de PUT/HEAD/GET, tamanho/SHA-256/versão, identidade/região e
metadados HTTP sem credenciais. Verificações pós-PUT têm até três tentativas de
leitura/40 s, sem repetir PUT, com cada resposta preservada. Ausência persistente,
transporte ou conteúdo divergente falham. O histórico das duas campanhas FAILED
não é reescrito. Diagnóstico e resultado real no
[relatório S3](./reports/e3-s3-preflight-investigation-2026-11-27.md).

## Ajuste de lançamento — 27/11/2026, após e3p-20261127t124500z

A campanha FAILED é preservada. O [novo plano de piloto](./e3-aws-pilot-userdata-plan-2026-11-27.md)
exige o contrato nativo do CLI 2.42.4: UserData em texto no JSON, uma codificação
pelo handler do CLI e conferência dos bytes após uma decodificação da requisição
serializada. Teste local sem assinatura/endpoint loopback antes de criar recursos,
repetido com JSON exato antes de cada RunInstances; tamanhos/hashes e prova são
preservados. Não usar apenas o tamanho do script original como gate.

Teste real do ciclo de serviço transitório também demonstrou stop=5/not loaded
após sucesso, com show=0/MainPID=0/inactive. O finalizador verifica esse estado antes
de parar e reconfere grupos ativos após stop. Falhas reais não são ignoradas.
Gates, preflight S3 e nova proveniência antecedem outra VM. Scheduler e demais
limites permanecem; este registro não aprova o protocolo nem autoriza coleta oficial.

## Recuperação de transporte — após e3p-20261127t135800z

O [diagnóstico e ensaio isolado](./reports/e3-s3-transport-recovery-2026-11-27.md)
e o [novo plano](./e3-aws-pilot-transport-plan-2026-11-27.md) substituem, para a
próxima campanha, a interrupção imediata por transporte descrita no gate S3 anterior.
PUT/HEAD/GET têm até três tentativas/40s por chamada (orçamento do chamador pode
reduzir esse prazo), com backoff1/2s e auditoria de cada resultado. PUT congela os
bytes; resposta perdida pode gerar outra versão igual. HEAD/GET precisam confirmar
versão/tamanho/SHA-256/bytes. Autorização, divergência e esgotamento falham; não se
repete medição. Os registros históricos não são reescritos.

Sem terminal de guest, final-state declara NOT_PRODUCED/produced=false/key=null;
consulta indisponível declara UNVERIFIED/produced=null/key=null. O controlador
não cria terminal de medição retrospectivo nem publica link ausente como entregue.
Limpeza, finalização e Scheduler continuam independentes de entrega bem-sucedida.
Nenhuma Lambda/alarmes adicionais; protocolo continua em revisão.

## Controlador acompanhado — 28/11/2026

[Nova evidência do host](./reports/e3-controller-host-suspend-2026-11-28.md) confirma
suspensão local durante o piloto anterior, seguida de rede em retomada. A próxima
campanha segue o [plano acompanhado](./e3-aws-pilot-monitored-plan-2026-11-28.md),
com monitored.py e inibidor nativo temporário sleep/idle/tampa em modo block.
A prova é exigida antes das operações AWS e preservada nos inputs. Confirmar a
liberação da trava no encerramento; sem configurações permanentes. Isso trata a
causa externa observada, sem relaxar gates ou substituir Scheduler, S3 ou limpeza.
