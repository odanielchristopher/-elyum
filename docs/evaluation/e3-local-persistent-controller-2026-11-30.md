# Controlador E3 persistente local — proposta para revisão

Implementado em30/11/2026 por solicitação do autor. **Não houve operação AWS,
provisionamento, coleta oficial ou criação de aprovação humana nesta alteração.**
O controlador usa o computador existente; não requer EC2/Lambda/serviço AWS extra.
Código/configuração ficam preparados agora. A configuração local necessária e o
serviço real serão ativados somente junto ao início autorizado do teste.

## Execução independente da conversa

`persistent.py` cria serviço transitório **do usuário** via systemd-run --user,
Type=exec, Slice=background.slice, stdin=null e stdout em arquivo local0600.
Não usa scope, pipe, PTY, nohup ou o terminal da conversa para manter o processo.
O gerenciador do usuário é o supervisor. Com Linger=yes ele permanece após logout;
sem essa condição o comando recusa iniciar. Não há daemon novo na AWS.

O serviço executa o wrapper monitored.py, que mantém o inibidor temporário de
sleep/idle/tampa e depois executa pilotctl.py. O supervisor continua separado,
escreve heartbeat/estado local a cada5s e coleta o código de saída. O controlador
recusa AWS se não estiver no cgroup/InvocationID esperado, com Linger habilitado,
Restart=no, Slice/limites/KillMode corretos e inibidor ativo. As provas são
preservadas nos inputs da campanha futura. Aprovação humana/config/SHA/hashes
continuam sendo exigidos antes de iniciar o serviço real e novamente no controlador.

Limite local RuntimeMaxSec43200 (12h), mais TimeoutStopSec900 (15min) para cleanup.
O orçamento cobre canário,10h da VM, observação e limpeza; serviço local não altera
os limites guest9h30/Scheduler10h. KillMode=mixed envia TERM primeiro ao supervisor,
que sinaliza o controlador preservando o inibidor durante cleanup. Esgotada a graça,
systemd encerra o grupo. Não há Restart=always nem repetição/retomada automática:
marcador local impede iniciar novamente o mesmo diretório, inclusive após resposta
incerta de start. Logs e estado persistem mesmo se a unidade for descarregada.

O processo usa ambiente explícito: PATH de Node/CLI fixados, HOME do usuário,
locale/UTC e acesso ao bus local. Não copia credenciais AWS para argumentos,
arquivos de unidade ou logs. Usa o perfil/arquivos de credenciais já existentes;
autenticação precisa permanecer válida durante toda a execução. Não usar conta root
para os comandos --user. Manter um checkout dedicado, sem alterações durante a carga.

## Operação futura — não iniciar nesta revisão

Depois de autorização separada, em checkout da referência técnica revisada, com
Node24.15.0/CLI2.42.4 e a campanha preparada pelo procedimento AWS:

```sh
# D é o diretório NOVO da campanha já preparada e autorizada.
# A configuração abaixo é exclusivamente LOCAL, sem AWS:
python3 packages/evaluation/scripts/aws-pilot/persistent.py configure --directory "$D"
python3 packages/evaluation/scripts/aws-pilot/persistent.py plan --directory "$D"

# Este comando futuro inicia o controlador AWS; NÃO executado nesta preparação:
python3 packages/evaluation/scripts/aws-pilot/persistent.py start --directory "$D"

# Pode ser consultado em outra conversa/terminal, sem chamada AWS:
python3 packages/evaluation/scripts/aws-pilot/persistent.py status --directory "$D"
```

configure registra o estado inicial de Linger antes de habilitá-lo. Se a política
local exigir autorização, o comando falha e preserva o registro para recuperação;
não inicia AWS. Neste computador a autorização do próprio usuário foi suficiente
nos ensaios. Não é necessário habilitar serviço no boot, instalar unit permanente
ou manter conversa/terminal abertos. A ativação real ficou para antes da coleta.

Acompanhar `controller-service.log`, `controller-local-state.json`, resources.json
e as provas controller-service-launch/controller-persistence/controller-inhibitor.
`status` consulta apenas systemd/arquivos locais e avisa se um serviço ausente
contradiz estado local ainda RUNNING. S3/terminal.json e control/final-state.json
continuam sendo os comprovantes remotos da medição/publicação/limpeza; estado do
supervisor local não substitui esses artefatos. A coleta pode terminar sem minha
presença na conversa; posteriormente recuperamos/verificamos os comprovantes.

Para interromper deliberadamente o teste autorizado, `persistent.py stop --directory
"$D"` solicita parada sem bloquear o cliente. Isso causa falha/incompletude e
cleanup; **não usar stop somente para fechar a conversa**. Depois, confirmar estado
final da campanha e ausência de processos/recursos temporários. Se o host caiu,
recuperar S3 e executar a limpeza idempotente existente, sem reiniciar medições.

Após terminar, restaurar a configuração local explicitamente:

```sh
python3 packages/evaluation/scripts/aws-pilot/persistent.py deconfigure --directory "$D"
```

O comando recusa serviço ainda ativo, é idempotente e só desabilita Linger se ele
estava desabilitado antes de configure. Linger preexistente não é removido. Em caso
de serviço failed, guardar os comprovantes antes de limpar seu estado com systemctl
--user reset-failed <unidade>. Um usuário com outros serviços deve coordenar a
restauração de Linger; a ferramenta não encerra serviços alheios.

## Limites e custo

O host precisa continuar ligado, com arquivos/credenciais acessíveis e rede.
Persistência de processo não resolve falta de energia, desligamento forçado, falha
de hardware ou indisponibilidade prolongada da rede. Não há retomada após reboot:
a unidade é transitória e reiniciar uma campanha poderia repetir trabalho. Nesses
casos, o guest autônomo/checkpoints/Scheduler externo permanecem as proteções da
EC2; confirmação e limpeza do controlador podem exigir recuperação posterior.
Não prometer sobrevivência do bloco ainda não publicado ou terminal remoto completo.

**Custo AWS adicional do controlador local: nenhum.** Não é provisionado recurso
cloud nesta etapa nem para hospedar esse supervisor. Durante o teste autorizado,
o controlador fará as mesmas operações AWS já previstas no orçamento; dois pequenos
comprovantes extras cabem nas reservas S3. A estimativa existente da campanha não
foi convertida em cobrança efetiva; buckets históricos continuam separados.

## Evidência local e revisão de baseline

Prova nativa em systemd255: sessão lançadora PTY encerrada por SIGHUP; serviço
continuou com heartbeat e terminou SUCCEEDED. Outra prova pediu stop do serviço,
observou INCOMPLETE/processos encerrados/inibidor liberado/sem restart. Prova de
RuntimeMax com2s em processo inofensivo usa a mesma construção de serviço, substitui
apenas comando/prazos para testar o mecanismo; o serviço real continua limitado12h.
Não foi feito logout de toda a sessão gráfica nem reboot do computador do autor.
Linger passou de no→yes→no em todos os ensaios; não ficou serviço real ativo.

Uma tentativa de reduzir propriedades de timeout em unidade já iniciada falhou
no comando set-property; o erro específico não foi preservado no log e não se
atribui uma causa não demonstrada. Foi uma falha do ensaio, sem campanha em execução.
O teste foi refeito criando unidade de prova com limites curtos desde o início.
Registros dessa tentativa também foram mantidos; não foi mascarada como sucesso.
13 testes Python locais, mais gate de recusa de AWS fora do serviço, integram a
suíte compartilhada. Comprovantes em results/persistent-controller-20261130 e
freeze/e3-2026-11-30-persistent, sem misturar medições/campanhas.

A tag evaluation-baseline-v1 aponta para o pacote anterior e **não será movida**.
A proposta atual usa evaluation-baseline-v2, criada depois dos gates e registrada
no recibo posterior ao commit. Árvores de aplicações e matriz200 permanecem iguais.
A nova tag/hashes não aprovam protocolo, não autorizam coleta e não reutilizam um
registro humano anterior. O pacote V1 e suas evidências continuam históricos.

Referências primárias:
[systemd-run](https://www.freedesktop.org/software/systemd/man/latest/systemd-run.html),
[loginctl/linger](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html),
[systemd.service](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html).
