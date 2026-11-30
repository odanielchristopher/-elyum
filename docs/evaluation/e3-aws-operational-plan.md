# Plano operacional AWS E3 — proposta vigente para revisão

30/11/2026. **Não aprovado, não congelado e não autorizado a executar.**
O [pacote exato de execução](./e3-official-execution-plan-2026-11-30.md) é a
instrução operacional proposta; contém comandos futuros, critérios, publicação,
consulta e limpeza. Não usar planos históricos de piloto para iniciar coleta.

- B1/B2 c=1,4; B3 c=1/HTTP400 esperado; EF/FN/EE/EN; dez repetições;
  200 posições, 30/60 s, seed20261130. Configuração única aws-official.json.
- c1 menor nível do piloto; c4 primeiro nível testado com CPU do servidor próxima
  da capacidade nos quatro tratamentos. Sensibilidade B1/c64 é limitação do piloto.
  Nenhuma medição de campanha FAILED integra essa justificativa ou dados finais.
- EC2 c6i.xlarge Linux x86 us-east-1/us-east-1a; AMI/pacotes/versões/assets
  concretos no pacote. Loopback, logging false, build fora da carga, um servidor
  por vez, um worker oha, afinidade CPU0/1 validada contra topologia do guest.
- Critérios simétricos: steal >2% e gerador >=95%; PSI obrigatório observacional,
  sem limiar de invalidação não validado. Frequência contextual; sem gate térmico.
  Corpos/headers normativos antes/depois; durante carga somente status/transporte
  agregados do oha. HTTP400 B3 não é erro. Trace temporal schema2 e gates mantidos.
- Ordem balanceada 5/5 por par/host em cada célula; preservar VALID, INVALID,
  NOT_RUN, todos os brutos e pares incompletos, sem repetição automática ou seleção.
- Carga nominal 5 h; previsão total principal7 h. Runner8h30, serviço8h45,
  timer guest9h30, Scheduler externo10 h; controlador observa até prazo+15 min.
  READY/50blocos/FINAL têm callbacks limitados180 s. Margens e custo no pacote.
- S3 privado/versionado/SSE-S3/TLS, final/<id> separado de pilot/. Sem ingresso
  HTTP/SSH, IMDSv2, volumes removíveis, VM restrita ao prefixo e Scheduler a IDs.
  SSM de baixo volume, logs locais/S3, sem upload na janela medida.
- Checkpoints com upload/head/get verificados entre blocos. Retentativas limitadas
  3/40s por chamada, sem mascarar divergência/autorização nem repetir medição.
  terminal.json registra medição/publicação; control/final-state.json registra
  limpeza/desfecho operacional. Snapshot campaign.json não é estado final.
- Finalizador do guest para processos, envia dados/estado possível e solicita
  shutdown/terminate. Scheduler externo é caminho independente; controlador
  verifica término/limpeza idempotente mesmo sem publicação completa. Sem prometer
  sobrevivência do volume apagado ou terminal completo em indisponibilidade S3.
- persistent.py executa o controlador em serviço local do usuário com Linger
  verificado, Restart=no e limite12h+15min; não há supervisor adicional na AWS.
  A configuração local e o serviço real só serão ativados no início autorizado.
  monitored.py mantém inibidor temporário sleep/idle/tampa do controlador, com
  prova antes de AWS e liberação ao sair. Não substitui Scheduler. Lambda
  reconciliadora/alarmes adicionais seguem opcionais, sem implantação nesta etapa.

Antes de futura AWS: revisão humana real do protocolo/piloto/pacote; tag/SHA e
hashes compatíveis, gates e preflights frescos, autorização separada. Prepare/run
recusam modo oficial sem registro real compatível. Não foi criado tal registro.
Checkpoints e estado final ficam descobríveis por tag Report/ID no console EC2 e
pelo bucket/prefixo em S3; caminhos e comandos estão no pacote.

Instâncias/volumes/SG/roles/profile/agendamentos exclusivos são temporários.
Bucket/objetos/versões persistem com cobrança até remoção explícita. Não apagar
campanhas históricas. Reconsultar tarifas/identidade antes de execução autorizada.

O [plano operacional anterior](./history/e3-aws-operational-plan-2026-11-28.md)
e os planos/relatórios de piloto permanecem como histórico operacional. A v0.2
é histórica; a [v0.3 proposta](./evaluation-protocol-v0.3-draft.md) substitui suas
instruções de E3 apenas após revisão, sem atribuir aprovação ao autor.

Detalhes de sessão, provas e restauração local no [plano de persistência](./e3-local-persistent-controller-2026-11-30.md). A revisão usa evaluation-baseline-v2 sem mover V1; hashes atuais no pacote persistent. Protocolo continua sem aprovação.
