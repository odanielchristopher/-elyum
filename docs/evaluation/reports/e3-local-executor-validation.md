# Validação local do executor E3

27 de novembro de 2026. Validação técnica local, sem coleta oficial, piloto EC2, aprovação do protocolo ou congelamento. Não interpreta overhead ou portabilidade.

## Implementação

- Comandos `perf:pilot`, `perf:collect` e `perf:report`, separados de build/instalação e da suíte funcional.
- Quatro tratamentos preservados, um processo servidor por execução, logging desligado e controles HTTP antes/depois da carga.
- Durante carga, apenas status/erros de transporte observáveis pelo oha; 400 de B3 esperado. CPU/RSS por pidstat, pressão de CPU/steal por snapshots, sem frequência como gate.
- Plano de 200 execuções com seed, pares adjacentes, balanceamento e recusa de coleta sem revisão explícita, baseline limpo/tagueado, hashes e versões compatíveis.
- Brutos, falhas, checkpoints, relatórios descritivos pareados e inventário com SHA-256; interface de callback aguardada entre blocos, sem chamadas AWS no executor.

## Verificações executadas

| Comando/verificação | Resultado |
| --- | --- |
| `pnpm --filter @elyum/evaluation test:ci` | 384 testes Vitest, incluindo 19 do executor, e 20 testes Node; fronteiras/manifestos aprovados |
| `pnpm --filter @elyum/evaluation typecheck` | Passou |
| `pnpm typecheck:ts6` | Passou |
| `pnpm --filter @elyum/evaluation lint` e `format:check` | Passaram |
| Prettier dos novos configs/scripts/testes | Passou |
| `git diff --check` | Passou |

Os testes funcionais do executor exercitam desenho balanceado, gates de coleta, B3 esperado, status/transportes separados, saturação, contenção, perda de amostras, corpo/headers divergentes, reset TCP, interrupção, ferramenta ausente, limpeza de processos, entrega simulada negada, callback travado e regeneração/integridade dos relatórios. Não executam benchmark na suíte comum.

## Pilotos curtos reais

Executados com Node 24.15.0, oha 1.17.0, sysstat 12.6.1 e util-linux 2.39.3, todos registrados nos metadados. As execuções completas usam 0,2 s de aquecimento, 3 s de medição, concorrência 1 e uma repetição por B1–B3/tratamento: 12 execuções cada. São validações técnicas; não substituem o piloto de 30/60 s na EC2.

| Run ID | Estado | Finalidade |
| --- | --- | --- |
| `pilot-20261127T051151071Z-7a5650aa` | `SUCCEEDED` | Primeira validação, antes dos reforços de integridade |
| `pilot-20261127T052106805Z-0bba3d01` | `SUCCEEDED` | Validação com hashes e estado terminal |
| `pilot-20261127T052240363Z-aa3b41a0` | `FAILED` | Falha de saturação simulada com limite artificial de 0,001% |
| `pilot-20261127T052244066Z-2af1c0ca` | `INCOMPLETE` | Prazo artificial de um segundo; interrupção e limpeza |
| `pilot-20261127T052718915Z-8b13d884` | `SUCCEEDED` | Interface de checkpoints e regeneração, antes do inventário imutável |

| `pilot-20261127T053232615Z-c334bd33` | `SUCCEEDED` | Inventário imutável e referências de todos os checkpoints verificadas após regeneração |

Todos os diretórios estão preservados em `packages/evaluation/results/pilot/` (ignorados pelo Git), inclusive os `FAILED` e `INCOMPLETE`. As cópias originais em `/tmp/elyum-runner-*` também foram mantidas. O histórico inclui iterações do executor, identificadas pelo hash de cada run; não juntar essas observações como um experimento congelado.

Na última validação, `pilot-20261127T053232615Z-c334bd33`, foram confirmadas as fases `READY`, três `BLOCK` e `FINAL`. Nenhum PID de servidor/gerador continuava ativo durante os callbacks de bloco. As 12 execuções passaram nos critérios técnicos locais; 165 arquivos tiveram tamanho e SHA-256 verificados. CSV e manifesto permaneceram byte a byte idênticos após regeneração; o marcador terminal referenciava o hash correto do manifesto. Todas as referências dos três checkpoints também permaneceram válidas após o término e a regeneração. Os inventários anteriores eram snapshots do momento; a última iteração restringe os checkpoints a arquivos imutáveis.

Nos dois pilotos de falha, os estados esperados foram obtidos, os relatórios parciais foram preservados e os PIDs de servidor/gerador foram verificados como encerrados. A saturação foi simulada por limiar artificialmente baixo; não é evidência de saturação física da máquina ou falha AWS.

SHA observado do checkout: `9fb75ca6f966c4725462b9d73b72015fb96e8710`; `dirty=true`; tag de baseline ausente. Esse registro rastreia a validação local e não registra um baseline aprovado. Kernel observado: `7.0.0-43-generic`. CPU/topologia, comandos, versões, horários e hashes estão no `metadata.json` e nos brutos.

## Pendências antes da coleta oficial

Executar piloto na EC2, conferir AMI/AZ/topologia/afinidade, testar headroom do gerador, escolher concorrências e critérios simétricos de contenção, rever tolerâncias do pidstat e drain do oha, fixar versões, revisar protocolo, registrar tag/SHA e revisão humana explícita. A infraestrutura e o upload S3 ainda são plano; o executor local declara `LOCAL_ONLY` e não afirma entrega remota. Lambda reconciliadora e alarmes adicionais dependem de falha demonstrada no piloto AWS.

A auditoria anterior permanece um diagnóstico histórico do estado anterior à implementação. Nenhuma aplicação de produção foi modificada e nenhuma conclusão experimental foi produzida.
