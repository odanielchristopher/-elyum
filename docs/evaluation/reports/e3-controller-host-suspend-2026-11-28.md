# Evidência posterior: suspensão externa do controlador E3

28/11/2026. Investigação de e3p-20261127t143730z sem modificar seu estado FAILED,
as21 células válidas locais, a interrompida ou os22 itens não executados. Os relatórios
anteriores registravam causa indeterminada com a evidência disponível naquele momento.
Este documento acrescenta o journal do computador controlador, não reescreve o histórico.

## Sequência comprovada

Horários de27/11, UTC e BRT(UTC−3):

| Evento                                                          | UTC          | BRT          |
| --------------------------------------------------------------- | ------------ | ------------ |
| Última consulta EC2 bem-sucedida                                | 15:04:40.905 | 12:04:40.905 |
| systemd-suspend: Performing sleep operation 'suspend'           | 15:05:05.898 | 12:05:05.898 |
| systemd-suspend: System returned from sleep operation 'suspend' | 15:15:14.012 | 12:15:14.012 |
| NetworkManager: CONNECTING                                      | 15:15:18.438 | 12:15:18.438 |
| DescribeInstances falha sem resposta HTTP                       | 15:15:33.289 | 12:15:33.289 |
| NetworkManager: CONNECTED_SITE                                  | 15:15:43.670 | 12:15:43.670 |
| NetworkManager: CONNECTED_GLOBAL                                | 15:15:49.186 | 12:15:49.186 |
| SSM para o serviço do benchmark, código0                        | 15:21:48.914 | 12:21:48.914 |

O journal confirma suspensão do **host local do controlador** por cerca de10min8s.
O intervalo sem consultas é compatível com essa pausa. Na retomada, a consulta fatal
e as três tentativas de publicar erro ocorreram enquanto a rede local ainda se
restabelecia. Não há evidência de parada espontânea da aplicação ou indisponibilidade
AWS nessa sequência: o guest continuou medindo e publicou seu estado após a parada
por SSM. A única tentativa inválida tem motivo Run interrupted.

Classificação: o evento desencadeador está fora do código do Elyum e da VM medida,
na disponibilidade/suspensão do computador controlador. A exceção de transporte
específica não foi preservada em detalhe, portanto não se afirma se foi DNS, socket
ou outro estágio. Também não se infere quem/qual política solicitou a suspensão.
A automação tinha comportamento fatal para uma consulta EC2 malsucedida e não tinha
proteção contra suspensão do host. Isso explica o aborto de campanha; não é evidência
de defeito funcional ou de desempenho das aplicações.

## Proteção operacional e verificação

A nova entrada monitored.py executa o controlador sob systemd-inhibit, mode=block,
what=sleep:idle:handle-lid-switch. A trava é obtida antes do processo e liberada
quando ele sai; nenhuma configuração permanente é alterada. Trata suspensão
solicitada pelo sistema/tampa/idle, sem garantir proteção contra desligamento forçado
ou intervenção privilegiada. [Manual do systemd](https://www.freedesktop.org/software/systemd/man/latest/systemd-inhibit.html).

O script consulta a trava nativa e registra prova antes de executar o controlador.
O spec exige essa proteção; pilotctl também a confere antes de iniciar operações
AWS. A prova é publicada em inputs/controller-inhibitor.json. O Scheduler externo
continua independente; critérios de carga, descarte e publicação não foram relaxados.

Prova real local SUCCEEDED: lock ativo com sleep/idle/handle-lid-switch/block,
liberação após saída e recusa sem lock. Teste de ciclo de vida confirma nenhuma
operação AWS quando a proteção requerida falta. systemd local255.4-1ubuntu8.18.
Journal sanitizado guarda apenas horários, unidades e estados, sem SSID, endereços,
credenciais ou debug bruto, em results/aws/external-cause-20261128/.

Nova campanha só usa ID próprio, mesmo plano44,30/60s, versões fixadas e novos
preflights. A autorização condicional do autor aplica-se à nova tentativa após esta
verificação externa; não aprova o protocolo, cargas finais ou coleta oficial.
