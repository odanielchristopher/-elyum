# Pacote proposto para coleta oficial E3 — 30/11/2026

**Para revisão; não autorizado a executar.** Nenhuma VM, bucket, role ou campanha
foi criado nesta preparação. Nenhum `perf:collect` foi executado, nem arquivo de
aprovação humana fabricado. Protocolo [v0.3](./evaluation-protocol-v0.3-draft.md)
continua proposto, sem aprovação/congelamento. A v0.2 e o rascunho anterior estão
preservados como histórico. A decisão do autor sobre cargas não aprova o protocolo.

## Fonte exata e escopo

- [Validação da persistência local](./reports/e3-persistent-controller-validation-2026-11-30.md) e [inventário atual](./freeze/e3-2026-11-30-persistent/README.md).
- Configuração única: [aws-official.json](../../packages/evaluation/benchmarks/aws-official.json).
  A única fase é `official`, modo `collect`; nenhum caminho oficial usa o perfil piloto.
- [Matriz JSON](./freeze/e3-2026-11-30/matrix.json),
  [CSV](./freeze/e3-2026-11-30/matrix.csv) e [ordem dos 50 blocos](./freeze/e3-2026-11-30/order.md).
- [Versões/assets](./freeze/e3-2026-11-30/toolchain.json),
  [evidência do piloto](./freeze/e3-2026-11-30/pilot-evidence.json),
  [consultas AWS somente leitura](./freeze/e3-2026-11-30/aws-readiness.json).
- O recibo técnico `packages/evaluation/results/persistent-controller-20261130/freeze-receipt.json`
  registra SHA final, tag e hashes; é regenerável com `review.mjs`, sem iniciar
  aplicações, geradores ou chamadas AWS. Não contém campo de aprovação.
- `evaluation-baseline-v2` deve resolver ao HEAD do checkout de execução. O recibo
  posterior ao commit evita autorreferência do SHA. Nenhuma tag é movida/sobrescrita
  automaticamente. A tag técnica não autoriza medir nem altera M1–M3.

As quatro aplicações, seus manifests de produção, entrypoints públicos e lockfile
não são alterados nesta preparação. FN/EN não importam Elyum, tratamentos não
importam produção de outro tratamento, e a suíte usa somente inicialização pública.
Não há execução de M1–M3, modificabilidade ou portabilidade.

## Matriz e justificativa

| Cenário             | Concorrência |  EF |  FN |  EE |  EN |   Total |
| ------------------- | -----------: | --: | --: | --: | --: | ------: |
| B1 GET /health      |            1 |  10 |  10 |  10 |  10 |      40 |
| B1 GET /health      |            4 |  10 |  10 |  10 |  10 |      40 |
| B2 preview válido   |            1 |  10 |  10 |  10 |  10 |      40 |
| B2 preview válido   |            4 |  10 |  10 |  10 |  10 |      40 |
| B3 preview inválido |            1 |  10 |  10 |  10 |  10 |      40 |
| Total               |              |  50 |  50 |  50 |  50 | **200** |

Cada tentativa tem 30 s de aquecimento e 60 s de medição. HTTP 400 de B3 é
esperado e integra throughput/latências. B1/B2 esperam 200. Não há sensibilidade
adicional nem células c16/c64 na coleta oficial.

O único piloto usado como evidência de carga é `e3p-20261128t030900z`, 44 VALID.
c1 foi a menor concorrência avaliada. c4 foi o primeiro nível testado em que o
servidor ficou próximo da capacidade da CPU atribuída nos quatro tratamentos:
B1 99,57–99,85%, B2 99,83–99,88%. Não se usaram efeitos EF–FN/EE–EN na escolha.
B1/c64 teve queda na fase posterior de sensibilidade (EF −18,55%, FN −21,96%);
é achado/limitação, sem identificação causal e sem extrapolação para resultado
oficial. Campanhas FAILED são apenas histórico operacional e não fornecem medições.

Seed `20261130`, algoritmo determinístico existente: dez rodadas, embaralhamento
das cinco células por rodada, dois pares adjacentes por bloco. Para **cada**
cenário/carga: EF antes FN cinco vezes e FN antes EF cinco; EE antes EN cinco e
EN antes EE cinco; Fastify primeiro cinco e Express primeiro cinco. São 50 blocos,
100 pares, uma única variante/processo novo por posição. As posições têm IDs
únicos e não são renumeradas após falhas. A análise preserva cada efeito absoluto
(Elyum−nativo) e relativo (Elyum/nativo−1), média/mediana descritivas das repetições;
sem intervalos, bootstrap, testes de hipótese ou limite universal de overhead.

## Validade e brutos

- Build de produção, logger false, servidor e gerador separados, HTTP/1.1,
  keep-alive igual, um worker oha, loopback/porta efêmera. Servidor CPU0, gerador
  CPU1; validar lscpu/core/SMT e taskset antes de carga, exigindo os grupos guest [0,2]/[1,3] observados no piloto. Topologia guest não prova
  independência física do host. Sem ampliar afinidade durante a coleta.
- Prontidão e controles de B1–B3 antes/depois **de cada tentativa** verificam
  status, corpo bruto e headers normativos. Durante carga, oha só observa
  status/transporte agregados; não verifica cada corpo/header. Essa limitação
  acompanha os relatórios.
- Erro de transporte, status inesperado (exceto 400 esperado B3), divergência de
  controle, erro de ferramenta e perda de amostra invalidam e interrompem.
- CPU média/pico amostrado do gerador >=95% da capacidade declarada de uma CPU
  falha. CPU steal >2% falha; os mesmos critérios foram usados no piloto. PSI é
  obrigatório como telemetria, **observacional**, com `cpuPressureObservationOnly`
  explícito; não há limiar causal validado a inventar. Não comprovar gargalo pelo
  gate não prova ausência de todo gargalo. Frequência é contexto, sem gate térmico.
- pidstat/trace schema2: baseline anterior, PIDs pareados, >=59 amostras/PID em
  60 s, sem duplicatas, intervalos e bordas monotônicos <=1,5 s. Duração oha
  58,8–63 s; trabalho de fechamento separado (até 7 s) não amplia janela medida.
- Todas as 200 posições aparecem no CSV/manifest: VALID, INVALID ou NOT_RUN.
  Interrupção não repete medição, par incompleto não entra como par completo.
  Erro de relatório retém evidência/estado registrado e marca tentativas sem
  validação como INVALID, posições não iniciadas como NOT_RUN; nunca sucesso.
- Preservar raw oha/pidstat/trace, warmup, controles, PIDs, comandos, horários,
  config/seed/plano, SHA/tag, hashes de tools/build/lock, AMI/AZ/CPU/kernel/serviços,
  recursos, motivos de descarte, desvio e falha. Summary/CSV/manifest regeneráveis;
  não selecionar melhores resultados nem mesclar piloto/final.

## Duração e orçamento

`200 × (30+60) = 18.000 s = 5 h` é **mínimo nominal**, não orçamento total.
Previsão: **7 h** para a principal, mais canário de aproximadamente 5 min.
Reserva: 20 min instalação/build/gates, 45 min prontidão/baselines/controles/
fechamentos, 35 min checkpoints/relatórios, 10 min finalização/limpeza. Somados
às 5 h dão 6 h 50 min; orçamento esperado arredondado conservador de **7 h** é
adotado na estimativa atualizada. O piloto levou 81min32 com 66 min nominais,
mas extrapolação não é garantia. O limite protege também envio de contingência.

| Limite        |              Valor | Escopo e margem                                                                                   |
| ------------- | -----------------: | ------------------------------------------------------------------------------------------------- |
| Runner        |  30.600 s (8 h 30) | iniciado antes de metadata; inclui carga, controles e callbacks durante execução                  |
| Callback      |         180 s cada | READY + 50 BLOCK + FINAL: teto orçado 9.360 s (2 h 36)                                            |
| Serviço guest |  31.500 s (8 h 45) | TimeoutStop 180 s; iniciado após instalação/build; margem runner 15 min                           |
| Timer guest   |  34.200 s (9 h 30) | desde início do bootstrap, independente de Node; preservar até 45 min para preparação/finalização |
| Scheduler     |    36.000 s (10 h) | desde lançamento principal, proteção externa; mínimo 30 min após timer local                      |
| Controlador   | deadline VM +900 s | observação de término; depois tenta término/limpeza, chamadas limitadas                           |

O gate local exige runner >=5 h +52×180 s +40 min de controles, serviço >=runner+10 min,
timer >=serviço+30 min, Scheduler >=timer+30 min. A preparação real também deve
terminar com margem suficiente ao timer; esgotamento é INCOMPLETE/FAILED, sem
continuação sob o mesmo ID. Retentativas S3 não repetem medições. Precisão Scheduler
é de minuto, com atraso/retries possíveis; não prometer término ao segundo.

Custos em [JSON](./e3-aws-cost-estimate.json) e [texto](./e3-aws-cost-estimate.md):
EC2, gp3, IPv4, S3 versões/requests/download e Scheduler; logs locais/S3, sem
CloudWatch adicional, NAT, EIP, Lambda ou alarmes. Estimativa não é cobrança.
Reconsultar preço/identidade imediatamente antes de um lançamento autorizado.

## Infraestrutura preparada, não provisionada

Região us-east-1, AZ us-east-1a; AMI Canonical
`ami-0a951420c495183dc` (owner099720109477, x86_64 disponível na consulta);
c6i.xlarge, gp3 20 GiB criptografado/3000 IOPS/125 MiB/s, DeleteOnTermination.
Rede existente `vpc-0a360633a7725b5b3`/`subnet-09b2c03af6ea43be2`, IPv4 automático
para saída, SG sem ingresso, nenhum SSH/HTTP público, IMDSv2/hop1. SSM preservado.
Identidade consultada default: `arn:aws:iam::711387125603:user/daniel-cli`.

Node24.15.0, pnpm10.28.2, oha1.17.0, sysstat12.6.1, util-linux2.39.3,
CLI2.42.4; versões do runtime são conferidas antes de qualquer medição. Downloads
executáveis têm tamanho/SHA-256 registrados; pnpm usa lockfile frozen. APT usa
AMI e inventário observado, não é alegado snapshot binário de todos os pacotes.
Kernel/CPU reais devem ser registrados; mudança metodológica exige revisão.

UserData é texto no JSON; o handler nativo do CLI codifica uma vez. O gate
localhost/unsigned usa **a construção de requisição de produção**, decodifica uma
vez e compara bytes/SHA/tamanho <=16.384 antes de operações de provisionamento e
novamente antes de RunInstances. Casos de limite/excesso/dupla codificação testados.
O JSON final contém ID/bucket específicos; repetir o contrato com ele antes de lançar.

S3 privado/versionado/SSE-S3/TLS obrigatório e prefixo novo `final/e3f-<id>/`.
VM lê/grava somente esse prefixo, lista com condição, não apaga objetos nem altera
IAM; SSM somente registro/canais. Teste negativo de escrita fora do prefixo no guest.
Scheduler só termina IDs exatos; trust por conta/schedule-group. Provisionador
precisa das operações EC2/IAM/S3/Scheduler e PassRole restrito às roles previstas;
a política ampla existente do operador não é apresentada como privilégio mínimo da VM.

O controlador exige [serviço local persistente](./e3-local-persistent-controller-2026-11-30.md)
com Linger verificado, Restart=no e limite12h+15min, independente da sessão
lançadora. Configure/start ficam para o início autorizado; nenhum recurso AWS
extra será usado. Ele também exige inibidor nativo temporário sleep/idle/tampa em modo block,
verificado antes de AWS. Sem alterar energia permanentemente; liberar ao sair.
Scheduler externo permanece armado mesmo se computador/controlador parar.

## Publicação, consulta e término

READY publica INCOMPLETE antes da carga. Ao fechar bloco: parar processos,
compactar arquivos fechados, upload e HEAD/GET verificados antes do próximo bloco.
PUT/HEAD/GET até três tentativas/40 s por chamada, backoff1/2 s, orçamento menor do
chamador prevalece. Registrar horários/operação/destino/status HTTP/request IDs/
versões/erros, nunca credenciais. Versão, tamanho, checksum e bytes devem coincidir;
autorização/divergência/esgotamento falham. Entrega não repete uma célula.

Terminal de medição/manifesto e terminal operacional são distintos:
`terminal.json` é FINAL_CAMPAIGN_PUBLICATION/S3_VERIFIED após inventário;
`control/final-state.json` é FINAL_OPERATIONAL_STATE após limpeza. Sem terminal
produzido: produced=false/key=null/NOT_PRODUCED; consulta indisponível:
produced=null/key=null/UNVERIFIED. `campaign.json` é snapshot PRE_PUBLICATION,
jamais comprovação de entrega. Raw por fase em
`phases/official/checkpoints/final.tar.gz`; summary/CSV/manifest e checkpoints
parciais no mesmo prefixo. Recuperar e conferir inventário antes da interpretação.

Normal/falha tratável: finalizador para control-group, verifica publicação, envia
logs/estado, solicita `/sbin/shutdown`, fallback poweroff; shutdown da EC2 termina
a instância. Se publicação falhar, preservar parcial possível sem afirmar entrega.
Scheduler é caminho independente de término, validado por canário no piloto e
retestado antes da principal. Controlador redescobre recursos tagueados e limpa
instâncias/volumes/SG/roles/profile/agendamentos de forma idempotente; não ignora
AccessDenied. Confirmar estados finais e repetir limpeza. Buckets/versões ficam
persistentes e cobráveis; não apagar histórico. Rede existente permanece intacta.
Lambda reconciliadora/alarmes adicionais continuam opcionais, sem ampliação nesta etapa.

## Operação de uma página — somente após nova autorização

1. **Revisar:** autor revisar protocolo/pacote/limites/critério PSI, registrar revisão
   humana real e instrução separada para AWS; revisão do orientador pendente ou
   declarada. Não gerar `approved:true` a partir desta preparação ou da tag.
2. **Preparar:** checkout limpo da tag (HEAD deve coincidir), Node24.15.0/CLI2.42.4;
   calcular `review.mjs --campaign packages/evaluation/benchmarks/aws-official.json`.
   Registro humano fornecido separadamente precisa de approved/reviewedBy/reviewedAt,
   pilotRunId=e3p-20261128t030900z, baselineTag/baselineSha, configHash,
   protocolHash, executorHash, automationHash e campaignHash compatíveis. Não é
   assinatura criptográfica; autorização humana continua sendo requisito do processo.
3. **Iniciar:** reconsultar preflight.py (somente leitura) e realizar s3_preflight.py
   em ID isolado (cria/remove bucket de prova; **não executado nesta etapa**).
   Gates frescos <=2 h. Só então usar os comandos abaixo, **não executados agora**:

```sh
# Exemplos para execução FUTURA AUTORIZADA; substituir ID/caminhos.
python3 packages/evaluation/scripts/aws-pilot/pilotctl.py prepare \
  --directory packages/evaluation/results/aws/e3f-YYYYMMDDtHHMMSSz \
  --campaign-config packages/evaluation/benchmarks/aws-official.json \
  --approval /caminho/registro-humano-real.json \
  --preflight packages/evaluation/results/aws/preflight/preflight.json \
  --s3-preflight /caminho/prova-S3-recente/result.json \
  --untracked-evidence docs/evaluation/reports/campaign.json
python3 packages/evaluation/scripts/aws-pilot/persistent.py configure \
  --directory packages/evaluation/results/aws/e3f-YYYYMMDDtHHMMSSz
python3 packages/evaluation/scripts/aws-pilot/persistent.py start \
  --directory packages/evaluation/results/aws/e3f-YYYYMMDDtHHMMSSz
```

Omitir --untracked-evidence num checkout novo onde o arquivo histórico não existe.
Prepare usa clone/fetch de arquivos rastreados, copia tag explicitamente ao bundle,
exclui e registra hash da evidência avulsa. Run revalida aprovação/config/SHA antes
de AWS, testa UserData, arma canário/Scheduler e só depois principal. Nenhum
comando `perf:collect` foi executado nesta preparação; o guest futuro chamará
runEvaluation em modo collect somente após todos os gates.

4. **Acompanhar:** `persistent.py status --directory ...`, controller-service.log
   e controller-local-state.json, sem depender de terminal/conversa;
   console EC2 por tag/Report e Scheduler pelo ID. Sem atividade invasiva na janela
   medida. Status não promete consultas AWS em tempo real: consultar console se necessário.
5. **Ver resultados:** S3 → bucket `elyum-e3-<conta>-e3f-<id>` → final/<id>/;
   abrir summary.md/summary.csv, terminal.json, control/final-state.json e manifesto.
   Baixar checkpoints, conferir versões/hash e regenerar com perf:report --run DIR.
   Sem terminal verificado, recuperar explicitamente como INCOMPLETE/FAILED.
6. **Limpar:** controlador faz cleanup automaticamente; se necessário repetir
   `pilotctl.py cleanup --directory ...`. Verificar terminated/volumes ausentes,
   SG/profile/roles/Scheduler removidos. Preservar buckets/versões e documentar
   custos de retenção; remoção posterior somente por instrução explícita.

**Parar para revisão.** Alterar código/config após este pacote invalida os hashes
e exige nova revisão/proveniência. Não retomar um ID após alteração ou repetir uma
medição inválida silenciosamente.

## Revisão de persistência local — 30/11/2026

A proposta atual requer o supervisor local descrito no documento de persistência.
Não foi ativado controlador real nem criado recurso AWS. A tag V1 e o inventário
freeze/e3-2026-11-30 são históricos e devem ser verificados no checkout V1. A nova
referência de execução é evaluation-baseline-v2; recibos/hashes atuais ficam em
freeze/e3-2026-11-30-persistent. A matriz e as aplicações são byte a byte iguais.
Após confirmar término/limpeza, executar persistent.py deconfigure para restaurar
Linger quando habilitado por esta execução. A configuração atual do computador
foi restaurada a Linger=no depois dos probes; ativação real só antes da coleta.
