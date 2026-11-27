# Estimativa de custo E3 — us-east-1

Consulta: 27 de novembro de 2026. USD, On-Demand Linux, tenancy compartilhada, sem impostos, descontos, créditos ou franquias. Esta é uma estimativa de planejamento; não houve criação de recursos.

## Tarifas verificadas

| Item | Tarifa | Fonte |
| --- | ---: | --- |
| EC2 c6i.xlarge Linux | US$ 0,17/h | [Catálogo público regional EC2](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/us-east-1/index.csv) |
| EBS gp3 | US$ 0,08/GB-mês | Mesmo catálogo EC2 |
| IPv4 público | US$ 0,005/h | [VPC](https://aws.amazon.com/vpc/pricing/) |
| S3 Standard, primeiro nível | US$ 0,023/GB-mês | [Catálogo regional S3](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/us-east-1/index.json) |
| S3 PUT/COPY/POST/LIST | US$ 0,005/1.000 | Mesmo catálogo S3 |
| S3 GET/HEAD | US$ 0,0004/1.000 | Mesmo catálogo S3 |
| Scheduler | US$ 1,00/milhão de invocações | [EventBridge](https://aws.amazon.com/eventbridge/pricing/) |
| Logs CloudWatch opcionais | US$ 0,50/GB ingerido e US$ 0,03/GB-mês armazenado | [CloudWatch](https://aws.amazon.com/cloudwatch/pricing/) |

O catálogo EC2 confirma o SKU `JPN4K2NQVRWGTQGS` (Linux, Shared, Used, sem software adicional) e o SKU gp3 `JG3KUJMBRGHV3N8G`, com vigência em 1º de novembro de 2026. O catálogo S3 consultado foi publicado em 25 de novembro de 2026. Os identificadores, taxas, hipóteses e cálculos decimais estão no [JSON da estimativa](./e3-aws-cost-estimate.json).

## Hipóteses por execução de VM

Uma instância; 20 GB gp3 com desempenho incluído; um IPv4; 2 GB S3 somando todas as versões, conservados por um mês; 10.000 operações PUT/LIST e 20.000 GET/HEAD; uma invocação Scheduler. EBS proporcional ao tempo, usando 730 h/mês para planejamento. Tempo inclui instalação, build, medições, checkpoints e finalização. Não é apenas a janela de carga.

Logs do plano mínimo ficam locais e no S3, incluídos nos 2 GB. Sem Lambda, alarmes adicionais, NAT, endpoints de interface, balanceador, snapshots ou AMI paga.

## Totais

| Duração da VM | EC2 | EBS | IPv4 | S3 e requisições | Scheduler | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 h | 0.3400 | 0.0044 | 0.0100 | 0.1040 | 0.000001 | **US$ 0.46** |
| 6 h | 1.0200 | 0.0132 | 0.0300 | 0.1040 | 0.000001 | **US$ 1.17** |
| 10 h | 1.7000 | 0.0219 | 0.0500 | 0.1040 | 0.000001 | **US$ 1.88** |

Exemplo: piloto de 2 h e coleta de 6 h em VMs/execuções separadas, cada qual com a retenção acima, somam **US$ 1.63**. As durações são hipóteses, não resultados do piloto EC2. O teto operacional de dez horas não elimina cobranças persistentes do S3.

CloudWatch opcional com 0,01 GB de logs e sete dias de retenção acrescenta cerca de US$ 0.00507. Download externo de 2 GB pode acrescentar US$ 0.18, usando US$ 0,09/GB sem descontar franquias; confirmar o destino/tier em [transferência S3](https://aws.amazon.com/s3/pricing/). No cenário de 10 h com ambos, o total estimado é **US$ 2.06**; reservar **US$ 2,20 por VM/execução** para essas hipóteses.

Uploads EC2/S3 na mesma região não têm transferência regional cobrada neste desenho. O número de requisições inclui as verificações e a navegação no console dentro da reserva indicada. Retentativas, novas versões, mais downloads, maior duração ou outra topologia mudam a conta.

Após o término, EBS deve ser removido e IPv4 liberado. S3 continua em aproximadamente US$ 0,046 por mês adicional para cada conjunto de 2 GB, além das operações; contar também versões antigas. Logs opcionais seguem sua retenção. Revalidar tarifas antes de provisionar e atualizar volumes/requisições com os dados reais do piloto.
