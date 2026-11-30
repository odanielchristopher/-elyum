# Estimativa E3 para revisão — us-east-1, 30/11/2026

Cálculo determinístico em [JSON](./e3-aws-cost-estimate.json), tarifas consultadas
por AWS Price List GetProducts somente leitura em30/11/2026. Não há cobrança
real consultada nem provisionamento nesta etapa. Preflight/identidade/AMI e hashes
constam no pacote de congelamento proposto. A estimativa anterior está preservada
em history/; campanhas anteriores não entram neste orçamento.

Tarifas: EC2 Linux c6i.xlarge US$0,17/h; gp3 US$0,08/GB-mês;
IPv4 em uso US$0,005/h; S3 Standard US$0,023/GB-mês, PUT/LIST US$0,005/mil,
GET/HEAD US$0,0004/mil. Fontes:
[EC2](https://aws.amazon.com/ec2/pricing/on-demand/),
[EBS](https://aws.amazon.com/ebs/pricing/),
[IPv4](https://aws.amazon.com/vpc/pricing/),
[S3](https://aws.amazon.com/s3/pricing/),
[Scheduler](https://aws.amazon.com/eventbridge/pricing/).

São200×90s =5h nominais de carga. Planejar **7h da principal**, incluindo
instalação/build/gates, inicializações/baselines/controles,50 checkpoints e
finalização/limpeza. Reservar também5min de canário c6i.xlarge/gp3/IPv4.
O teto independente é10h da principal, sujeito à precisão/atraso Scheduler.

Reservas por execução:20GiB gp3,3000IOPS/125MiB/s sem extras; mês EBS730h;
S3 **2GB incluindo todas as versões por um mês**,10.000PUT/LIST e20.000GET/HEAD;
duas invocações Scheduler aUS$1/milhão; download externo2GB aUS$0,09/GB incluído
conservadoramente, sem descontar franquias. Não há NAT/EIP/load balancer/Lambda,
CloudWatch Logs adicional ou agente de upload contínuo: logs locais entram no S3.
CPU detalhada EC2 desabilitada. CloudWatch adicional estimadoUS$0.

O JSON informa custo por componente e soma. Expectativa arredondada **US$1,54**;
reserva de10h **US$2,08** (arredondamento conservador). Não é limite contratual
nem cobrança efetiva: impostos, créditos, franquias, atrasos extremos ou recursos
históricos não estão incluídos. Preços precisam ser rechecados antes do lançamento.

Após término, bucket/versionamento/dados são persistentes: reserva2GB custa
US$0,046/mês mais operações/downloads. Os seis buckets históricos permanecem
separados e não são apagados automaticamente. Retenção/remoção dependem de revisão
explícita, incluindo versões antigas/delete markers. A rede preexistente permanece.
