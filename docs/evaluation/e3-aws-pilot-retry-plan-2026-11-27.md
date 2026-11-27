# Nova campanha piloto E3 — plano anterior ao provisionamento

27/11/2026. Somente piloto, autorizado após investigação da campanha
`e3p-20261127t061407z`, que permanece FAILED e separada. Não escolher concorrências
finais, aprovar/congelar protocolo, alterar M1–M3 ou executar perf:collect.

O [diagnóstico e as correções](./reports/e3-aws-pilot-failure-investigation-2026-11-27.md)
foram apresentados antes de iniciar outra VM. Fontes, testes e evidências ficam
registrados, sem reclassificar ou incorporar as 15 medições válidas anteriores.

## Matriz e ferramentas

Fonte executável: `packages/evaluation/benchmarks/aws-pilot.json`. Uma repetição,
quatro tratamentos EF/FN/EE/EN, **30 s aquecimento + 60 s medição** por tentativa:

| Fase                  | Cenário               | c         | Execuções |
| --------------------- | --------------------- | --------- | --------: |
| main                  | B1                    | 1,4,16,64 |        16 |
| main                  | B2                    | 1,4,16,64 |        16 |
| main                  | B3, HTTP 400 esperado | 1         |         4 |
| generator-sensitivity | B1                    | 64        |         4 |
| generator-sensitivity | B2                    | 64        |         4 |
| Total                 |                       |           |        44 |

Os níveis geométricos exploram desde uma conexão até maior pressão, sem corte
arbitrário de ganho. Seeds 20261127/20261128 preservadas; pares adjacentes e ciclo
latino entre blocos. `inputs/matrix.json` fixa a sequência antes de provisionar.
Não há dez repetições nem conclusões sobre overhead neste piloto.

Node 24.15.0, pnpm 10.28.2, oha 1.17.0, sysstat 12.6.1, util-linux 2.39.3 e
AWS CLI 2.42.4. AMI Canonical `ami-0a951420c495183dc`, c6i.xlarge, Linux x86_64,
gp3 criptografado de 20 GiB, DeleteOnTermination. Mesmo ambiente para todos.
Versões reais, hashes, SHA Git limpo e snapshot conferidos antes da carga.
O SHA é do commit corretivo, não uma tag de baseline aprovada. Identificador
próprio e bucket/prefixo próprios serão definidos em `pilot-spec.json`.

## Medição e observabilidade

Build/instalação/testes antes da janela. Servidor novo, logger false, loopback,
HTTP/1.1, gerador separado. B1/B2 esperam 200 e B3 espera 400. Corpo e headers
normativos controlados antes/depois; oha observa contadores de status/transporte
na carga, sem alegar inspeção de todos os corpos. Saídas, comandos, versões,
SHA, horários, CPU/RSS, PIDs/afinidade e contenção são preservados.

Topologia conferida no guest; servidor e gerador em cores distintos conforme
rótulos do guest, sem alegar isolamento físico. Sensibilidade amplia a afinidade
do gerador aos siblings de seu core, mantendo um worker e capacidade declarada 1.

Schema temporal 2: baseline pidstat antes de liberar oha, trace monotônico,
janela baseada na duração do oha, fechamento separado. Gate de intervalo/bordas
1,5 s, contagem compatível com fase de amostragem e inventário pareado de PIDs;
a justificativa e as limitações estão no diagnóstico. Não muda retrospectivamente
os critérios da campanha antiga. CPU média/pico do gerador >=95% de uma CPU
ou steal médio >2% falham; PSI observacional. Frequência não invalida.

FAILED: diferença HTTP, transporte/status inesperado, ferramenta falha,
versão/hash divergente, amostra ausente/observabilidade insuficiente, saturação,
contenção acima do critério, checksum/upload/recuperação falhos, finalização ou
limpeza não comprovadas. INCOMPLETE: interrupção/prazo ou topologia inviável,
sem alegar conclusão. SUCCEEDED requer 44 válidas e publicação, término e limpeza
conferidos. Não corrigir/reiniciar o mesmo ID depois de uma falha.

## Publicação, término e limpeza

S3 privado, SSE-S3/TLS, Block Public Access, versionamento, guest com acesso ao
prefixo da campanha e canais SSM mínimos. Sem ingressos HTTP/SSH, sem chave SSH,
sem EIP/NAT/Lambda/alarmes adicionais. Bucket histórico somente leitura nesta etapa.

Checkpoints READY, cada bloco completo e FINAL, com tar dos brutos e inventários;
SHA-256, HEAD e download GET verificados. Nenhum upload/compactação na carga.
`campaign.json` é snapshot pré-publicação; `terminal.json` é a publicação final;
`control/final-state.json` registra o desfecho operacional após limpeza.

O finalizador independente do benchmark para/verifica os processos, verifica a
publicação normal ou envia emergência, solicita `/sbin/shutdown -h +1` e publica
comprovante de aceite. Falha de upload não suprime a solicitação de término.
O controlador confirma EC2 terminada, volumes removidos e recursos temporários
removidos, tolerando ausências e verificando novamente ao repetir a limpeza.

Guard externo Scheduler de três horas para a VM principal, armado antes da
carga. Canário sem carga testa um deadline de 4 min, com fallback local 15 min.
Na principal, fallback local 170 min e RuntimeMaxSec 150 min. Scheduler pode disparar
até aproximadamente um minuto após o horário, além de retentativas; reservar 10 min
para observação/término. Falha de verificação preserva guard e sinaliza problema.
Nenhuma dependência do processo benchmark para o limite externo.

## Duração, custo e persistência

44 × 90 s = 66 min nominais de carga/aquecimento. Somar aproximadamente 44 s de
baseline de amostragem, preparação/build/testes, canário, checkpoints e término.
Planejamento: 85–110 min totais. Principal com prazo 3 h, canário até 15 min;
reserva operacional conservadora total de 3 h 25 min incluindo margem de 10 min.

Preços AWS Price List conferidos às 12:05 UTC em 27/11/2026:
EC2 US$0,17/h; gp3 US$0,08/GB-mês; IPv4 US$0,005/h;
S3 Standard US$0,023/GB-mês; PUT/LIST US$0,005/mil e GET/HEAD US$0,0004/mil.
Scheduler US$1/milhão. Logs locais/S3, sem CloudWatch Logs adicional.

Para 110 min somadas de VMs, 20 GiB por VM durante sua vida, 2 GB S3 (todas as
versões) por um mês, 10.000 PUT/LIST, 20.000 GET/HEAD e duas invocações:
**US$0,428854**. Reserva de 3 h 25 min: **US$0,709407**. Download externo de 2 GB
pode acrescentar US$0,18. Orçamento de planejamento: **US$1**, sem impostos,
créditos/franquias. Não é teto absoluto nem cobrança efetiva. JSON decimal
preservado junto ao preflight; contabilizar duração/bytes efetivos ao terminar.

VMs/IPv4/volumes e IAM/profile/SG/Scheduler são temporários. Buckets/versões das
duas campanhas persistem cobrando armazenamento e operações, sem misturar dados.
Console: S3 → bucket específico → `pilot/<id>/summary.md`, `summary.csv`,
`phases/*/checkpoints/` e `control/final-state.json`. ID e URI nas tags da EC2.
Após revisão, remover todas as versões/delete markers antes de excluir o bucket.
