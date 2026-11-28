# Plano do piloto E3 acompanhado — 28/11/2026

Somente piloto. Campanhas anteriores FAILED/intactas, dados separados, protocolo em
revisão e nenhuma aprovação de cargas finais ou coleta oficial.

## Causa externa e proteção do controlador

A [nova evidência](./reports/e3-controller-host-suspend-2026-11-28.md) confirma
suspensão do computador controlador de12:05:05 a12:15:14 BRT em27/11. A consulta
fatal ocorreu enquanto a rede local ainda se restabelecia; a aplicação na EC2
continuou até parada por SSM. Não foi evidenciada falha funcional do Elyum.

Usar exclusivamente:
`python3 packages/evaluation/scripts/aws-pilot/monitored.py --directory <campanha>`.
O invólucro segura systemd-inhibit sleep:idle:handle-lid-switch/block até o controlador
encerrar; verifica e publica a prova antes de criar EC2. Sem trava, recusa antes de
operações AWS. Ela não muda settings permanentes nem substitui Scheduler. Acompanhamento
por checkpoints/control plane e verificação periódica da trava, sem processos adicionais
na VM durante carga. Saída do controlador deve liberar a trava; confirmar ao fim.

As aplicações/runner medido não mudaram. Mantidos UserData nativo verificado, retry
S3 três tentativas/40s com HEAD/GET/hash/versão, distinção de terminal ausente e limpeza
corrigida para IDs expirados. Não se repete medição por upload. Falha termina novo ID
com relatório parcial, proteção externa e limpeza, sem alterar código e retomar.

## Gates e proveniência antes da VM

Prova nativa de inibição/liberação/recusa sem trava passou. Passaram401 Vitest,
20 casos Node,18 S3 e18 ciclo de vida, sete casos nativos CLI, tipos/TS6, lint e
formatação. Preços/AMI/identidade revalidados às03:04:47 UTC. Gate S3 isolado
s3mon-20261128t030500z SUCCEEDED às03:05:15 UTC, bucket removido, com recuperação
real após três falhas simuladas. Exigir SUCCEEDED
recente e hashes compatíveis. Spec registra SHA commitado, bundle, versões, seed,
matriz, orçamento e proteção; nenhuma tag de baseline oficial.

## Matriz, controles e duração

| Fase                  | Cenário                           | c         | Tratamentos | Execuções |
| --------------------- | --------------------------------- | --------- | ----------- | --------: |
| main                  | B1 GET /health                    | 1,4,16,64 | EF,FN,EE,EN |        16 |
| main                  | B2 preview válido                 | 1,4,16,64 | EF,FN,EE,EN |        16 |
| main                  | B3 preview inválido, 400 esperado | 1         | EF,FN,EE,EN |         4 |
| generator-sensitivity | B1                                | 64        | EF,FN,EE,EN |         4 |
| generator-sensitivity | B2                                | 64        | EF,FN,EE,EN |         4 |

Total 44, uma repetição/célula, seeds 20261127/20261128. Cada tentativa: 30 s de
warmup e 60 s de medição. Níveis geométricos exploram pressão crescente, sem corte
arbitrário de ganho para fixar cargas finais. B3 espera HTTP 400. Equivalência de
corpo/headers antes e depois; oha registra status/transporte durante a carga.
Servidor sem logging e gerador em processos separados, loopback, reinício a cada
célula. Trace monotônico e baseline do pidstat; bordas/intervalos 1,5 s, PIDs e
cobertura verificados. Saturação média/pico do gerador >=95%, steal >2%, divergência
HTTP, ferramenta ou amostra perdida encerram o ID como FAILED. PSI observacional;
frequência não invalida. Interrupção sem evidência suficiente: INCOMPLETE.

Topologia/afinidade verificadas na VM, sem presumir independência física; servidor
e gerador em cores distintos do guest. Sensibilidade amplia afinidade do gerador
a siblings do seu core, mantendo um worker/capacidade declarada de uma CPU.
44 válidas, controles/publicação/término/limpeza completos são necessários a SUCCEEDED.
Não corrigir código e retomar medições sob o mesmo ID após uma falha.

66 min nominais de carga; reservar 85–110 min com canário, instalação/build/testes,
baseline, checkpoints e término. Preparação separada da janela medida, uploads
somente entre blocos. Principal: Scheduler externo de 3 h, RuntimeMaxSec 150 min,
fallback local 170 min. Canário: Scheduler 4 min, fallback local 15 min. Reserva
conservadora: 3 h 25 min de VMs, incluindo margens. Controlador observa término;
finalizador verifica publicação, encerra processos e solicita shutdown absoluto.
Scheduler permanece independente. Sem Lambda ou alarmes adicionais.

## Ambiente, custo e saída

us-east-1/us-east-1a, c6i.xlarge, AMI ami-0a951420c495183dc, gp3 criptografado 20 GiB
(3.000 IOPS/125 MiB/s), DeleteOnTermination, IPv4 automático, IMDSv2, sem ingresso
HTTP/SSH e sem chave SSH. Node 24.15.0, pnpm 10.28.2, oha 1.17.0, sysstat 12.6.1,
util-linux 2.39.3, AWS CLI 2.42.4. Versões efetivas são conferidas no guest.

Tarifas revalidadas no preflight antes da VM: EC2 US$0,17/h, gp3 US$0,08/GB-mês, IPv4
US$0,005/h, S3 US$0,023/GB-mês, PUT/LIST US$0,005/mil, GET/HEAD US$0,0004/mil,
Scheduler US$1/milhão. Com 2 GB/mês de S3 (todas as versões), reserva de 10.000
PUT/LIST e 20.000 GET/HEAD: US$0,43 para 110 min e US$0,71 para 205 min de VMs;
orçamento de planejamento US$1. Download externo de 2 GB pode acrescentar US$0,18.
Sem CloudWatch Logs adicional, NAT ou EIP; logs locais/S3. Estimativas não são
cobrança efetiva nem teto garantido; excluem impostos/créditos/franquias.

Checkpoints preservados localmente e no S3, HEAD/GET e SHA-256 verificados.
`terminal.json` é a publicação final de medição; `campaign.json` é snapshot
pré-publicação; `control/final-state.json` registra o desfecho operacional e indica explicitamente
a presença, ausência ou falta de verificação do terminal de medição.
Resumo por célula/fase, manifestos, brutos, descartes, recibos e inventário completo
serão disponibilizados no bucket exclusivo, prefixo pilot/<id>/, indicado por tags.
O controlador remove instâncias/volumes/SG/IAM/profile/Scheduler, verifica ausência
e suporta repetir limpeza. VPC/subnet existentes e buckets históricos ficam intactos.
O novo bucket versionado persiste cobrando armazenamento/operações; após revisão,
remover todas as versões e delete markers antes de excluí-lo. Parar após o piloto.
