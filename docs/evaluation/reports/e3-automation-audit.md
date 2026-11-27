# Auditoria inicial — automação E3

Data: 27 de novembro de 2026. Esta auditoria não constitui coleta nem aprovação do protocolo.

## Existente

- Quatro árvores independentes EF, FN, EE e EN e respectivos entrypoints compilados; `pnpm --filter @elyum/evaluation... build` constrói o pacote e dependências.
- Os entrypoints públicos aceitam `logger: false`, host e porta; as instâncias têm estado novo e fechamento explícito.
- A suíte externa de equivalência usa HTTP real e verifica B1–B3: status, corpo bruto, media type normalizado e `X-Request-Source` contra o contrato e entre variantes.
- O protocolo define 30 s de aquecimento, 60 s de medição, dez repetições por tratamento, duas cargas para B1/B2 e uma para B3, totalizando 200 execuções, além de análise pareada e retenção de dados brutos.

## Lacunas e divergências

- Os quatro comandos `start:*` chamam `main.ts` com `logger: true`; não atendem à condição de logging desligado. É necessário um lançador de benchmark que invoque o entrypoint público com `logger: false`.
- A suíte de equivalência não é um gate executado antes de cada bloco de medição. Não há orquestração de prontidão, aquecimento, reinício, ordem pareada, seed ou isolamento de piloto.
- Não há integração `oha`/`pidstat`, verificação de saturação do gerador, tratamento de respostas esperadas 400 de B3, validação de perda de amostras, ou métricas CPU/RSS.
- Não há armazenamento de comandos, saídas brutas, versões, SHA/tag, metadados da máquina, descartes ou geração de relatório e intervalos pareados.
- Não há provisionamento EC2/S3/IAM, checkpoints, estado final, limite independente de duração, limpeza ou instruções operacionais.
- A versão 0.2 pressupõe notebook e temperatura. A proposta 0.3 altera E3 para EC2 e substitui esse critério por sinais de contenção, sujeitos à definição e revisão no piloto. As menções históricas ao notebook fora de E3 permanecem como no original e precisam ser consideradas na revisão antes do congelamento.
- A tag e o SHA de baseline, versões das ferramentas, critérios quantitativos de saturação e concorrências finais ainda precisam ser registrados e aprovados; não devem ser inferidos desta auditoria.
