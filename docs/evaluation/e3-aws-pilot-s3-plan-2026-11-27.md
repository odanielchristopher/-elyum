# Plano da campanha E3 após preflight S3 — 27/11/2026

Somente piloto, sem aprovação/congelamento do protocolo ou coleta oficial.
As campanhas `e3p-20261127t061407z` e `e3p-20261127t121300z` permanecem FAILED,
separadas e intactas. A [investigação S3](./reports/e3-s3-preflight-investigation-2026-11-27.md)
registra a causa ainda indeterminada do 404 e a verificação corrigida.

## Gate antes da VM

Preflight isolado `s3check-20261127t124100z` SUCCEEDED às 12:39:23 UTC: nove pedidos
PUT/HEAD/GET 200, tamanho/SHA-256/versão íntegros, IDs preservados e bucket de prova
removido. O preflight inicial FAILED continua arquivado. O provisionador exige
resultado recente, identidade/região e hashes dos scripts compatíveis.

400 testes Vitest, 20 Node e oito casos Python de preflight/dez de ciclo de vida
passaram antes de provisionar, além de tipos/TS6, lint/formatação e sintaxe.
O snapshot será commitado e seu SHA, bundle SHA-256, versões e matriz registrados
no spec antes do primeiro RunInstances. Não há tag de baseline oficial.

## Matriz fixa desta tentativa

| Fase                  | Cenário                           | Concorrências | Tratamentos | Repetições | Execuções |
| --------------------- | --------------------------------- | ------------- | ----------- | ---------: | --------: |
| main                  | B1 GET /health                    | 1,4,16,64     | EF,FN,EE,EN |          1 |        16 |
| main                  | B2 preview válido                 | 1,4,16,64     | EF,FN,EE,EN |          1 |        16 |
| main                  | B3 preview inválido, 400 esperado | 1             | EF,FN,EE,EN |          1 |         4 |
| generator-sensitivity | B1                                | 64            | EF,FN,EE,EN |          1 |         4 |
| generator-sensitivity | B2                                | 64            | EF,FN,EE,EN |          1 |         4 |

Total 44. Cada tentativa usa 30 s de aquecimento e 60 s de medição. Seeds 20261127 e
20261128; pares próximos e ciclo latino entre blocos. Os níveis geométricos
exploram pressão crescente; não se usa corte de ganho para escolher cargas finais.
Não se incorporam medições anteriores ou locais à matriz desta campanha.

## Ambiente, gates e término

Mesma EC2 c6i.xlarge Linux x86 em us-east-1/us-east-1a, AMI Canonical
`ami-0a951420c495183dc`, gp3 criptografado de 20 GiB, DeleteOnTermination; sem ingresso
HTTP/SSH, sem chave SSH, IMDSv2 e SSM. Servidor e gerador separados em loopback,
logging falso, processo novo por tentativa, instalação/build/testes antes da carga.

Node 24.15.0; pnpm 10.28.2; oha 1.17.0; sysstat 12.6.1; util-linux 2.39.3;
AWS CLI 2.42.4. Verificar topologia real e afinidade: cores do guest distintos,
sem alegar independência física. Sensibilidade permite siblings do core do gerador,
com um worker e capacidade declarada de uma CPU. B1/B2 esperam 200; B3 espera 400.
Corpo/headers controlados antes/depois; oha observa status/transporte na carga.

Mantidos os gates anteriores: trace monotônico/baseline, intervalo/bordas 1,5 s,
contagem compatível com fase de amostragem e PIDs pareados; CPU média/pico do
load generator >=95% ou steal >2% falham, PSI observacional, frequência contextual.
Diferença HTTP, ferramenta, perda de observabilidade, integridade/publicação,
finalização ou limpeza falhas encerram o ID. Interrupção/prazo sem comprovação
completa gera INCOMPLETE. SUCCEEDED exige 44 válidas e todos os controles verificados.

Checkpoints entre blocos, sem upload/compactação/instalação na carga. SHA-256,
HEAD e recuperação GET conferidos; todos os pedidos AWS auditados sem credenciais.
Leituras 404 pós-PUT podem ser repetidas até três vezes/40 s, preservando cada resposta.
Conteúdo divergente e transporte falham. Não se repete PUT nem se muda código para
continuar a mesma campanha. S3/conta/perfil e versões ficam no spec/relatório.

Término normal: finalizador para/verifica o grupo de processos, confirma entrega,
solicita shutdown absoluto e preserva o aceite do SO. Scheduler externo de 3 h na
principal, armado antes da carga; canário sem carga testa deadline 4 min e tem
fallback local 15 min. Principal com fallback local 170 min e RuntimeMaxSec 150 min.
Controlador confirma término/volumes/limpeza idempotente; conserva guard se não
conseguir verificar remoção. Sem Lambda, DLQ ou alarmes adicionais.

## Duração, custo e consulta

66 min nominais de aquecimento/carga; reservar preparação, baseline de amostras,
canário, checkpoints/auditoria e término: 85–110 min. Limite externo 3 h mais margem
operacional 10 min e canário até 15 min: 3 h 25 min somadas de VMs como reserva conservadora.

Preços reconsultados em 27/11/2026, registrados no preflight: EC2 US$0,17/h,
gp3 US$0,08/GB-mês, IPv4 US$0,005/h, S3 Standard US$0,023/GB-mês,
PUT/LIST US$0,005/mil e GET/HEAD US$0,0004/mil; Scheduler US$1/milhão.
Com 20 GiB por VM durante a vida, 2 GB S3/todas as versões por um mês,
10.000 PUT/LIST e 20.000 GET/HEAD, estimativa US$0,43 para 110 min e US$0,71
para 3 h 25 min. Download externo de 2 GB pode acrescentar US$0,18. Orçamento de
planejamento US$1, sem impostos/créditos/franquias; não é cobrança efetiva nem
teto garantido. Logs locais/S3, sem CloudWatch Logs adicional, NAT ou EIP.

Ao fim, publicar estado de medição `terminal.json`, estado operacional final
`control/final-state.json`, summary.md/csv e manifestos/recibos. S3 → bucket próprio
→ `pilot/<id>/`; tags da EC2 indicam relatório/prazo. Não apagar dados históricos.
Buckets/versionamento persistem cobrando armazenamento/operações; buckets de
prova foram removidos. Instâncias, volumes, roles/profile, SG e Scheduler são
removidos após verificação. Não escolher cargas finais; parar após o piloto.
