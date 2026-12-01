# Validação da preparação de P1 — 01/12/2026

**Somente preparação e exemplos controlados. Não houve medição oficial P1,
interpretação de portabilidade, AWS ou nova coleta E3.**

Branch `feat/p1-structural-collector` criada diretamente de
`evaluation-baseline-v2^{commit}` =
`48f5d3a930dbf93badacfddd848884399c936fc8`.
Implementação: `50cbccbc67804ca241b441bab1fdac13471c738b`.
As regras estão na [proposta de contagem](../p1-structural-collection.md),
registrada antes dos primeiros dados de validação. Não se moveu tag nem se
fabricou registro de aprovação humana ou do orientador.

## Inventário e implementação

`manifests.mjs` e component-map schema2 incluem toda produção, independentemente
de rotas/reachability, inclusive index.ts/main.ts em initialization. Permanecem
os sete componentes, os hashes atuais, a proveniência e os mapeamentos EF→EE e
FN→EN, com grafo explícito de imports/importedBy. `applications.json` e
`provenance.json` ficaram byte a byte iguais à V2. Não há mudança nas aplicações.

O coletor usa correspondências explícitas; lado nulo é adição/remoção declarada.
Renomeação não vira churn integral automaticamente. Ausência, duplicação, hash
obsoleto ou componentes divergentes gera ambiguities.json sem agregados. Não há
similaridade opaca. O relatório separa SLOC em arquivos integralmente idênticos de
linhas físicas inalteradas em arquivos modificados e mantém denominadores zero
como null. Integração existente não é rotulada como reescrita causalmente obrigatória.

Saídas previstas: inputs/snapshot/mapeamento/proveniência, raw/cloc JSON e Git
numstat/patch/versões/comandos/códigos, data.json por arquivo/componente/par,
files.csv, components.csv, summary.md e inventory.json com SHA-256/tamanho.
Regeneração confere inventário e relê contadores cloc/numstat preservados, sem
chamar ferramentas de contagem ou ler aplicações. Diretório existente é recusado;
ferramenta inválida e falha de processo não geram sucesso. Testes têm inventário
separado e não entram em SLOC/churn de produção.

## Ensaio sintético, sem medir as aplicações

20 casos P1 passaram, incluindo integração real com Perl/cloc/Git e os casos:

- arquivo idêntico e arquivo idêntico com caminho diferente;
- modificação e imports Fastify→Express;
- adição e remoção explícitas;
- testes/fixtures/docs/dependências/build fora da produção;
- comentários alterados e arquivo vazio;
- mapeamento ausente/duplicado/fora do escopo/componente divergente;
- SHA obsoleto e ferramenta com bytes incorretos;
- totais por componente versus registros por arquivo;
- regeneração idêntica e recusa de bruto corrompido/agregado inconsistente;
- inclusão de index.ts/main.ts e ausência da antiga seleção de rotas.

**Exclusivamente no exemplo controlado**, cada par contém dois IDENTICAL, um
MODIFIED, um ADDED e um REMOVED; SLOC origem/destino 6/6, SLOC em arquivos
idênticos 2, A/D/churn 3/3/6. No arquivo modificado ficam duas linhas físicas
inalteradas dentre quatro, sendo uma comentário; isso demonstra por que não
contar essas linhas como SLOC estritamente preservado. São expectativas definidas
manualmente no teste, não valores das aplicações de referência.

Brutos locais em
`packages/evaluation/results/p1-preparation-20261201/controlled-fixture-run/`,
com `mode=VALIDATION_ONLY`; dez registros sintéticos, um inventário de teste
separado, hashes/versões/comandos e CSV/Markdown. Relatório regenerado também
pelo comando público p1:report; não se executou p1:collect. O ensaio persistido
usou Node24.22.2, Git2.43.0 e Perl5.38.2; a suíte final repetiu toda a integração
P1 com Node24.15.0. cloc2.06 foi o mesmo em ambos, SHA-256:
`ed9fbdd081a2ceb933ea490b3c1cfacc87d3898ae2650d0d6756439695a836c8`.
Instalador público testado, com bytes idênticos aos obtidos inicialmente de
[cloc v2.06](https://github.com/AlDanial/cloc/tree/v2.06).

## Gates finais

Executados com ELYUM_P1_CLOC definido: nenhum teste de integração P1 pulado.

| Gate                                  | Resultado                                            |
| ------------------------------------- | ---------------------------------------------------- |
| test:p1                               | 20/20, somente fixtures controladas                  |
| pnpm test:ci                          | 720 Vitest; 427 evaluation, incluindo 20 P1          |
| Suíte compartilhada dentro de test:ci | 328 contrato, 12 smoke, 3 equivalência, todos verdes |
| Casos Node de boundaries/manifests    | 17+3, verdes                                         |
| pnpm typecheck                        | TS7, passou                                          |
| pnpm typecheck:ts6                    | passou                                               |
| pnpm ci:lint                          | lint e formatação, passou                            |
| check:origins                         | passou                                               |
| pnpm build                            | passou                                               |
| git diff --check                      | passou                                               |

Logs, comandos, horários e códigos em
`packages/evaluation/results/p1-preparation-20261201/gates.json` e arquivos .log.
São evidências locais ignoradas pelo Git, separadas dos resultados oficiais.

Tentativas intermediárias preservadas: sandbox recusou spawnSync git; execução
nativa resolveu a restrição. Import de cp do teste foi corrigido antes dos gates.
O primeiro test:ci incluiu testes na cópia histórica dentro de results/ e encontrou
11 falhas nesses testes duplicados. A descoberta de Vitest passou a apontar para
`tests/**/*.spec.{ts,mjs}`, mantendo todos os testes reais. O gate final inteiro
passou, sem apagar a cópia de E3 ou enfraquecer as asserções.

## Preservação e revisão pendente

Verificação Git: nenhuma diferença da V2 nas quatro aplicações, nos executores
performance/aws-pilot, benchmarks ou protocolo v0.3. Nenhum dado E3 foi alterado.
Arquivo histórico `docs/evaluation/reports/campaign.json` permanece não rastreado,
SHA-256 `25946056b2710bf2c3ba58cb0b8415bbac3448cb9626bb808b042f0ad7d132c7`;
não foi apagado, alterado ou incluído em commit/snapshot.

Pendências concretas antes de medir: revisão do autor das regras/denominadores,
do mapeamento semântico e dos rótulos de integração. A referência V2 de P1 foi
determinada pela instrução desta preparação e prevalece sobre a menção histórica
V1 em contrato §10/protocolo §3. Essa divergência documental é registrada pelo
coletor, sem exigir nova decisão sobre a tag nem alterar o protocolo aprovado para E3. Qualquer
futura correspondência de um-para-muitos/muitos-para-um ou troca de componente
exigirá regra explícita e nova revisão; os agregados não são calculados nesses
casos. A classificação observada não prova o que seria obrigatório reescrever.

Comando proposto, **não executado**:

```sh
pnpm --filter @elyum/evaluation p1:collect \
  --cloc /caminho/absoluto/cloc-2.06.pl \
  --out results/p1/ID-NOVO
```

Executar futuramente no checkout limpo desta preparação, após gates/revisão,
comparando os bytes das aplicações exclusivamente à tag V2. O comando não mede
tempo/produtividade, não roda benchmarks E3 e preserva o snapshot completo.
