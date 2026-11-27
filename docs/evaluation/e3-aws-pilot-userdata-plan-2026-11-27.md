# Plano do novo piloto E3 após correção de UserData

27/11/2026. Apenas piloto; protocolo ainda em revisão, sem congelamento ou coleta
oficial. Todas as campanhas anteriores, inclusive e3p-20261127t124500z, permanecem
FAILED e intactas. Nenhuma medição anterior integra esta tentativa.

## Correção e gates antes de provisionar

O controlador anterior fornecia Base64 em UserData no JSON. O handler
`base64_encode_user_data` do AWS CLI 2.42.4 codificava novamente: script de
13.695 bytes → string de 18.260 bytes → 24.348 caracteres no formulário HTTP.
A API decodificava uma vez e recebia 18.260 bytes, acima de 16.384. O controlador
agora fornece texto; o CLI é a única camada de codificação.

`launch_contract.py` compartilha com produção a construção integral do JSON,
os argumentos `ec2 run-instances --cli-input-json file://...` e os globais do CLI.
Antes de criar recursos, ambos os scripts são serializados pelo CLI fixado para
um servidor HTTP em loopback, sem assinatura e com dry-run. O receptor decodifica
uma vez e exige igualdade byte a byte, SHA-256 e tamanho dentro do limite da API.
A prova registra tamanho/hash esperados e observados, hash do JSON, versão,
comando e ausência de headers de autenticação; o debug bruto é descartado.
O mesmo gate é repetido sobre o JSON exato com SG/profile reais imediatamente
antes de cada chamada AWS, e o hash do JSON é reconferido após publicar as provas.
Não basta medir o script antes da serialização. A simulação não é um dry-run AWS.

Sete testes nativos cobrem 16.384 bytes, 16.385 bytes, dupla codificação pequena,
regressão histórica de 18.260 bytes decodificados, bootstrap/canário e bloqueio de
RunInstances ao falhar. Os demais gates incluem equivalência B1–B3, trace pidstat,
publicação incompleta, falha de guest, SIGTERM do controlador e limpeza repetida.
Um teste local real systemd-run --wait --pipe demonstrou que um serviço transitório
já concluído pode retornar stop=5 (not loaded) e show=0/PID=0/inactive. O finalizador
agora consulta esse estado antes de decidir parar; grupos ativos ainda são parados
e reconferidos, sem mascarar erros. Essa correção antecede a nova campanha.

Preflight S3 isolado deve concluir SUCCEEDED com PUT/HEAD/GET, tamanho/hash/versão
conferidos, auditoria segura e bucket de prova removido. Falhas de transporte dos
ensaios de gates de 13:52 UTC ficam preservadas localmente, sem VM criada; não são
promovidas a sucesso. Só um novo gate integral e recente autoriza preparar o ID.
Identidade, AMI e preços também precisam de consulta válida recente.

Gate real `s3check-20261127t140000z`: SUCCEEDED às 13:55:21 UTC, nove
PUT/HEAD/GET 200, três objetos íntegros na primeira leitura e bucket removido.
Identificador é rótulo do ensaio; horários autoritativos estão no resultado.
Preços/AMI/identidade revalidados às 13:53:51 UTC, tarifas abaixo confirmadas.
Os sete testes nativos passaram novamente após conferir o JSON próprio do canário.

O SHA commitado, bundle SHA-256, versões, configuração e matriz serão registrados
em pilot-spec.json antes do provisionamento. Sem tag de baseline oficial.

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

Referência a revalidar no preflight: EC2 US$0,17/h, gp3 US$0,08/GB-mês, IPv4
US$0,005/h, S3 US$0,023/GB-mês, PUT/LIST US$0,005/mil, GET/HEAD US$0,0004/mil,
Scheduler US$1/milhão. Com 2 GB/mês de S3 (todas as versões), reserva de 10.000
PUT/LIST e 20.000 GET/HEAD: US$0,43 para 110 min e US$0,71 para 205 min de VMs;
orçamento de planejamento US$1. Download externo de 2 GB pode acrescentar US$0,18.
Sem CloudWatch Logs adicional, NAT ou EIP; logs locais/S3. Estimativas não são
cobrança efetiva nem teto garantido; excluem impostos/créditos/franquias.

Checkpoints preservados localmente e no S3, HEAD/GET e SHA-256 verificados.
`terminal.json` é a publicação final de medição; `campaign.json` é snapshot
pré-publicação; `control/final-state.json` registra o desfecho operacional.
Resumo por célula/fase, manifestos, brutos, descartes, recibos e inventário completo
serão disponibilizados no bucket exclusivo, prefixo pilot/<id>/, indicado por tags.
O controlador remove instâncias/volumes/SG/IAM/profile/Scheduler, verifica ausência
e suporta repetir limpeza. VPC/subnet existentes e buckets históricos ficam intactos.
O novo bucket versionado persiste cobrando armazenamento/operações; após revisão,
remover todas as versões e delete markers antes de excluí-lo. Parar após o piloto.
