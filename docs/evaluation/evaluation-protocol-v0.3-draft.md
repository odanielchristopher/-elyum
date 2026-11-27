# Protocolo de avaliação do Elyum

## Status

- **Versão:** 0.3 (proposta para revisão)
- **Data:** 27 de novembro de 2026
- **Estado:** rascunho consolidado para revisão final do autor; revisão do orientador pendente
- **Objeto:** modificabilidade, portabilidade estrutural e overhead do Elyum
- **Contrato funcional:** `evaluation-contracts-v2.md`
- **Histórico:** as versões 0.1 e 0.2 permanecem preservadas; esta proposta revisa E3 e corrige o escopo de P1 e a política de IA conforme o registro abaixo

O protocolo deve ser congelado antes da coleta. Mudanças posteriores exigem
nova versão, justificativa e análise de impacto.

### Histórico da proposta 0.3 — 27 de novembro de 2026

- Migração de E3 do notebook para EC2, com contenção da VM em lugar do critério
  térmico do notebook, inclusive nas seções 7 e 8.
- Correção de P1: a unidade é a aplicação de referência completa, não a fatia
  vertical anteriormente descrita. O contrato v2, revisão proposta 2.1, acompanha
  essa correção. Manifestos e scripts do recorte anterior devem ser alinhados e
  validados antes de medir P1; relatórios históricos não são reescritos.
- B3 trata HTTP 400 contratual como resposta esperada; falhas de transporte e
  respostas inesperadas são contabilizadas separadamente.
- Análise de E3 descritiva e pareada, sem bootstrap ou intervalos de confiança;
  dados brutos preservados e disponibilizados.
- Restrição de IA na implementação medida explicitamente limitada a M1–M3;
  ajustes no executor E3 durante o piloto exigem registro antes do congelamento.

Justificativa: alinhar o método ao ambiente EC2 e corrigir ambiguidades de
escopo, erro e autoria antes da coleta. Impacto: revisar o inventário de P1 e
validar o executor, seus contadores e relatórios no piloto. A auditoria é um diagnóstico; este registro não atribui aprovação do protocolo
ao autor. A proposta continua sem aprovação ou congelamento.

## 1. Perguntas de pesquisa

- **RQ1 — Modificabilidade:** como o Elyum afeta tamanho e propagação de
  mudanças funcionais e transversais?
- **RQ2 — Portabilidade:** qual parcela da aplicação de referência é
  preservada na troca Fastify→Express, com e sem Elyum?
- **RQ3 — Desempenho:** qual overhead de latência, throughput, CPU e memória é
  introduzido pelo Elyum em relação ao uso direto do mesmo host?

Não se pretende demonstrar produtividade geral, superioridade universal,
portabilidade de aplicações em geral ou limite universal de overhead.

## 2. Estudos

| Estudo | Tratamentos | Evidência |
| --- | --- | --- |
| E1 — mudanças M1–M3 | EF × FN | correção, churn, arquivos, componentes e propagação |
| E2 — portabilidade P1 | EF→EE × FN→EN | preservação estrutural da aplicação de referência |
| E3 — desempenho B1–B3 | EF×FN e EE×EN | throughput, latência, CPU, RSS e erros |

As quatro aplicações são funcionalmente equivalentes no baseline e possuem
produção independente. Artefatos compartilhados ficam fora das métricas.

## 3. Baseline e equivalência

O baseline é regido por `evaluation-contracts-v2.md`. A suíte externa usa HTTP
real, porta efêmera e estado novo. Uma variante só participa quando:

1. passa integralmente pela suíte comum;
2. passa por testes locais e regressão do monorepo;
3. respeita os contratos e a independência de produção;
4. possui versões, ambiente e origem registrados.

Antes da coleta:

1. revisar aplicações e manifesto;
2. executar gates completos;
3. registrar ambiente e versões;
4. validar scripts em dados descartáveis;
5. criar `evaluation-baseline-v1`;
6. registrar tag e SHA neste protocolo.

Correções posteriores não podem ser silenciosas. Uma nova baseline invalida ou
exige reexecução das coletas afetadas.

## 4. E1 — Modificabilidade

### 4.1 Unidade de análise

```text
cenário × tratamento × implementador
```

M1–M3 partem diretamente da tag e não são cumulativos. Cada patch final precisa
de 100% das asserções obrigatórias. Implementação incompleta é registrada como
falha, nunca interpretada como mudança menor.

### 4.2 Implementador e ordem

Há um implementador: o autor. Serão seis patches:

| Cenário | Primeiro | Segundo |
| --- | --- | --- |
| M1 | EF | FN |
| M2 | FN | EF |
| M3 | EF | FN |

Aprendizado entre tratamentos é ameaça explícita. O tempo ativo é contextual,
com início, pausa, retomada e fim registrados; não fundamenta generalizações de
produtividade.

### 4.3 Recursos e IA durante os patches

As permissões e proibições desta seção aplicam-se à implementação dos patches
medidos M1–M3. A preparação e os ajustes do executor E3 seguem a seção 9.

Permitidos, com registro:

- specs congeladas e documentação oficial ou livre;
- consultas conceituais gerais à IA;
- explicações abstratas de APIs e mecanismos.

Proibidos:

- fornecer cenário, patch, diff ou testes falhando e solicitar solução;
- geração ou reescrita de código/pseudocódigo adaptado;
- diagnóstico contextual do patch;
- indicação de arquivos ou mudanças específicas;
- revisão/correção/refatoração da solução medida.

Prompt, resposta e uso de consulta relevante são preservados. Autocomplete
trivial sem influência material não precisa ser registrado.

### 4.4 Procedimento

1. criar branch limpa diretamente da tag;
2. fornecer requisito e testes congelados;
3. iniciar registro de tempo e consultas;
4. implementar sem assistência proibida;
5. executar aceitação e regressão;
6. encerrar somente com critérios objetivos;
7. produzir commit final do patch;
8. coletar diff e testes em modo somente leitura;
9. arquivar dados brutos e observações.

### 4.5 Métricas

- linhas adicionadas, removidas e churn;
- churn/SLOC do tratamento no baseline;
- arquivos adicionados, removidos, renomeados e modificados;
- dispersão por arquivos;
- componentes afetados;
- imports/conceitos de Elyum ou Fastify introduzidos;
- testes de produção e de aceitação;
- falhas intermediárias e consultas;
- tempo ativo apenas contextual;
- interpretação qualitativa do patch pelo autor.

Produção e testes são separados. Lockfiles, documentação, build, resultados,
formatação não funcional e harness externo são excluídos. Casos ambíguos são
resolvidos antes dos agregados.

`git diff --numstat` é a fonte de churn. `cloc`, em versão fixada e saída JSON,
mede SLOC. Um manifesto prévio classifica arquivos por responsabilidade. Não há
índice composto.

## 5. E2 — Portabilidade P1

P1 mede a aplicação de referência completa definida no contrato: todas as rotas
do baseline e todos os arquivos de produção de cada tratamento, inclusive
composição, integração HTTP e inicialização. Suíte externa, fixtures, scripts,
build gerado e documentação ficam fora das métricas de produção. O manifesto
deve justificar o inventário completo antes da comparação.

O script preserva:

- hashes de arquivos;
- mapeamento semântico EF→EE e FN→EN;
- origem dos arquivos e commits;
- `numstat`, SLOC e componentes;
- imports específicos;
- resultado da suíte comum.

Arquivos byte a byte idênticos são preservados. Similaridade textual auxilia,
mas a classificação final é revisada pelo autor. P1 não mede esforço humano:
os artefatos de baseline foram construídos com assistência de IA.

## 6. E3 — Desempenho

### 6.1 Ambiente

- EC2 Linux x86 `c6i.xlarge` em `us-east-1`, com volume gp3;
- Node.js `24.15.0`;
- servidor e gerador em processos distintos na mesma máquina;
- `oha` em versão fixada, com saída bruta JSON;
- `pidstat` em versão fixada para CPU e RSS;
- logging desabilitado;
- build de produção;
- loopback `127.0.0.1` e keep-alive idêntico;
- processos externos relevantes encerrados e ambiente registrado.

O piloto registra AMI, zona de disponibilidade, tipo de instância, topologia de
CPU, afinidade viável, frequência, RAM, kernel, sistema operacional, versões,
sinais de contenção da VM e risco de saturação do gerador. Não se presume que
vCPUs distintas correspondam a núcleos físicos independentes. A temperatura
do notebook deixa de ser critério: não se dispõe de uma medida térmica física
equivalente e confiável para a VM. Frequência, quando disponível, é apenas
metadado contextual e não é critério obrigatório de invalidação. Os critérios de
contenção serão definidos no piloto e aplicados simetricamente aos tratamentos.

### 6.2 Piloto

Cada tentativa inicial usa:

- 30 segundos de aquecimento descartado;
- 60 segundos de medição;
- concurrencies exploratórias suficientes para escolher duas cargas finais:
  uma baixa e uma próxima da saturação estável;
- verificação de que `oha` não é o gargalo;
- definição de critérios observáveis de saturação e contenção da VM;
- validação de scripts, respostas, CPU e RSS.

Resultados do piloto não entram na análise. Concorrências, versões e critérios
de invalidação são revisados e congelados antes da coleta.

A revisão do executor após o piloto FAILED de 27/11/2026 registra separadamente
a janela informada pelo oha e o fechamento de seu processo; preserva baseline
e trace monotônico da amostragem pidstat. Quantização do timestamp e trabalho
de finalização não são tratados como carga. Gates e limitações devem ser
registrados no plano de cada campanha antes da execução. O
[diagnóstico corretivo](./reports/e3-aws-pilot-failure-investigation-2026-11-27.md)
não reclassifica os dados históricos nem aprova este protocolo.

### 6.3 Coleta final

- B1 e B2: duas cargas × dez repetições por tratamento;
- B3: uma carga escolhida pelo piloto × dez repetições por tratamento;
- total planejado: 200 execuções;
- processo servidor reiniciado por repetição;
- prontidão verificada antes do aquecimento;
- verificar os critérios de contenção definidos no piloto;
- ordem pareada, balanceada e predeterminada por seed;
- respostas verificadas antes de cada bloco;
- descartes somente por critérios prévios; dados descartados permanecem salvos.

B1 e B2 esperam HTTP 200; B3 espera HTTP 400 contratual. Corpo bruto e headers
normativos são verificados por requisições de controle antes e depois da carga,
fora da janela medida. Uma divergência nessas verificações invalida a execução.
Durante a medição, a saída JSON agregada do `oha` observa distribuições de status
HTTP e de falhas de transporte, além de throughput e latências; ela não verifica
corpo e headers de cada resposta. Essa limitação de cobertura deve constar no
relatório. Status 400 de B3 integra throughput e latências e não é falha. Status
inesperados e falhas de transporte observados pelo gerador são contabilizados
separadamente e invalidam a execução, sem alegar verificação integral dos corpos.

### 6.4 Métricas e análise

Por execução:

- requests/s;
- latência média, p50, p95 e p99;
- contagem de respostas esperadas, inclusive HTTP 400 de B3;
- contagem e taxa, separadas, de falhas de transporte e status inesperados
  observáveis pelo `oha`;
- resultado das verificações externas de corpo e headers antes/depois da carga;
- CPU média do servidor;
- RSS mediana e máxima;
- uso do gerador para detectar saturação;
- sinais de contenção e metadados do ambiente.

A análise é descritiva e pareada: para EF×FN e EE×EN, no mesmo cenário, carga e
repetição, calcular a diferença absoluta (Elyum menos nativo) e a relativa
((Elyum / nativo) − 1), preservando o identificador do par próximo no tempo.
Denominador zero gera valor relativo indefinido, com motivo registrado. Relatar
valores individuais e média e mediana dos efeitos relativos, sem eleger uma
única medida principal. Valores negativos são preservados. Não calcular
bootstrap, intervalos de confiança ou testes de hipótese. Se um membro for
invalidado, preservar ambos e registrar o par como incompleto, sem substituição
silenciosa. Todos os dados brutos, não apenas melhores execuções, são
preservados e disponibilizados.

## 7. Invalidação e desvios

Registrar, sem apagar:

- falha do servidor, harness ou gerador;
- diferença funcional;
- falhas de transporte ou respostas inesperadas, separadas do HTTP 400 esperado
  de B3;
- mudança de dependência;
- contenção da VM fora dos critérios definidos no piloto, aplicados
  simetricamente aos quatro tratamentos; frequência não é critério obrigatório;
- processo externo relevante;
- aplicação incorreta do cenário;
- mudança do protocolo após observação dos resultados.

Cada desvio contém data, combinação, commit, justificativa, decisão e impacto.

## 8. Ameaças à validade

- **Construção:** churn/SLOC são proxies; mitigar com correção, componentes e
  interpretação qualitativa.
- **Interna:** experiência do autor, aprendizado e autoria dos testes; mitigar
  com ordem alternada, cenários independentes e registro explícito.
- **Assistência:** uso desigual de IA; mitigar com fronteira operacional e log.
- **Portabilidade:** P1 avalia uma aplicação de referência e artefatos assistidos
  por IA; não representa aplicações em geral.
- **Desempenho:** mesma VM, competição de CPU, contenção do host e variação de
  frequência; mitigar com piloto, monitoramento, afinidade quando validada,
  ordem balanceada, critérios de contenção definidos no piloto e múltiplas
  repetições. A topologia
  deve distinguir vCPUs e núcleos físicos; não se usa temperatura do notebook.
- **Externa:** um domínio, um autor, duas versões de framework, uma configuração
  EC2 em uma região e cargas sintéticas; não generalizar automaticamente.
- **Conclusão:** poucas observações; preservar valores individuais e efeitos
  pareados, com análise descritiva e sem inferência estatística ou generalizações
  de produtividade.

## 9. Política de IA antes e depois da coleta

Antes da tag, IA pode auxiliar adapter, scaffolding, quatro baselines, testes,
scripts, documentação e diagnóstico, com revisão humana e registro.

Na implementação medida de M1–M3, depois da tag, IA não pode implementar,
corrigir, refatorar, revisar ou sugerir soluções. Após o commit final do patch
informado pelo autor, pode apenas executar scripts determinísticos somente
leitura e registrar saídas; falhas desses patches não podem ser corrigidas ou
diagnosticadas pela IA.

A restrição de implementação medida de M1–M3 não impede assistência na
preparação ou nos ajustes do executor E3 durante o piloto. Cada ajuste deve
registrar data, motivo, participação de IA, diff/commit, versões, testes e impacto
nos dados de piloto antes do congelamento. Dados de piloto ficam separados dos
finais. O executor e seus parâmetros devem ser revisados e congelados antes da
coleta oficial; mudanças posteriores exigem registro de desvio, nova revisão e
avaliação de reexecução dos dados afetados.

IA pode apoiar revisão linguística de texto escrito pelo autor. Não pode fabricar,
selecionar ou embelezar dados, inventar referências, substituir interpretação ou
produzir conclusões em nome do autor.

## 10. Prontidão

### E1

- [ ] contratos e testes congelados;
- [ ] quatro aplicações equivalentes;
- [ ] baseline tagueado;
- [ ] política de IA aceita;
- [ ] `cloc` e coleta de diff validados;
- [ ] branches limpas preparadas.

### E2

- [ ] manifesto da aplicação de referência completa alinhado e revisado antes dos resultados;
- [ ] hashes e origem registrados;
- [ ] suíte comum verde;
- [ ] scripts estruturais validados.

### E3

- [ ] respostas B1–B3 byte a byte equivalentes;
- [ ] ambiente e versões registrados;
- [ ] piloto concluído;
- [ ] concorrências, versões e critérios de contenção congelados;
- [ ] CPU/RSS e gerador monitorados;
- [ ] ordem final gerada e salva;
- [ ] armazenamento bruto validado.

## 11. Referências essenciais

- BASILI, V. R.; CALDIERA, G.; ROMBACH, H. D. *The Goal Question Metric
  Approach*. 1994.
- BENGTSSON, P. O. et al. Architecture-Level Modifiability Analysis (ALMA).
  *Journal of Systems and Software*, 2004.
- GEORGES, A.; BUYTAERT, D.; EECKHOUT, L. Statistically Rigorous Java
  Performance Evaluation. OOPSLA, 2007.
- KALIBERA, T.; JONES, R. E. Rigorous Benchmarking in Reasonable Time. ISMM,
  2013.
- RUNESON, P.; HÖST, M. Guidelines for Conducting and Reporting Case Study
  Research in Software Engineering. *Empirical Software Engineering*, 2009.
- ISO/IEC 25010:2023. Systems and Software Quality Models.
