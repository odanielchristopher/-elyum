# Preparação do coletor estrutural P1

Proposta de regras de contagem registrada antes da validação em exemplos
controlados, em 01/12/2026. Esta preparação não executa a medição oficial, não
aprova métricas e não produz conclusões de portabilidade. Aplicações construídas
com assistência de IA: nenhuma medida de tempo de migração ou produtividade.

## Escopo e classificação

Pares independentes EF→EE e FN→EN, todos os arquivos de produção das quatro
raízes `applications/*/src`, inclusive `index.ts` e `main.ts`. Componentes:
domain, application, infrastructure, presentation, composition, http e
initialization. O manifesto registra hashes, proveniência histórica e grafo de
imports; sua regeneração não calcula métricas. Testes (`tests`, `test`, `__tests__`,
`*.spec.*`, `*.test.*`), fixtures, scripts, docs, documentação, lockfiles,
node_modules, dist/build, resultados e declarações geradas ficam excluídos.
Atualmente a produção é TypeScript; arquivo de produção com extensão não
suportada deve bloquear a coleta, sem desaparecer do inventário.

Correspondência é exclusivamente `semanticMappings`: origem/destino explícitos,
um para um, mesmo com caminhos distintos. `source:null` significa adição
explicitamente revisada; `target:null` significa remoção explicitamente revisada.
Não se usa detecção automática de renomeação, limiar de similaridade ou melhor
candidato. Mapeamento ausente, duplicado, fora do escopo, com componentes distintos
ou hash obsoleto bloqueia a coleta e gera `ambiguities.json`, sem agregados.
A classificação exige revisão do autor; alteração textual não prova necessidade
causal de reescrita. Não se afirma que todo arquivo HTTP ou de composição mudou.

## Métricas e denominadores

- **IDENTICAL:** hashes SHA-256 e bytes iguais no par explícito; conta como um
  arquivo de origem e um de destino, inclusive mudança de caminho. **MODIFIED:**
  par explícito com bytes diferentes. **ADDED/REMOVED:** somente por mapeamento
  explícito com lado nulo. `pathChanged` é atributo, não adição+remoção automática.
- **SLOC origem/destino:** campo `code` do cloc 2.06, por arquivo; comentários e
  brancos separados. Somar por componente e par. `--skip-uniqueness` impede a
  supressão de arquivos idênticos entre tratamentos. cloc é heurístico, não um
  parser semântico. Fonte de cada SLOC: arquivo/entrada JSON bruta do cloc.
- **SLOC estritamente preservado:** soma de SLOC da origem somente em IDENTICAL.
  Fração = esse valor / SLOC total de produção na origem. É conservadora:
  não incorpora trechos de arquivos modificados. Denominador zero produz `null`.
- **Arquivos preservados:** número de IDENTICAL / arquivos da origem
  (IDENTICAL+MODIFIED+REMOVED). Adições integram apenas o destino.
- **Adicionadas/removidas/churn:** campos de `git diff --no-index --numstat`
  entre o par explícito; lados ausentes usam arquivo vazio. `churn = A+D` e
  `churn/sourceSloc` é razão, pode exceder 1. Myers, sem indent heuristic,
  sem detecção de renomeação, sem filtros externos/textconv; preservar patch e
  numstat. A/D incluem comentários, brancos e formatação: **não são SLOC**.
- **Linhas físicas inalteradas em MODIFIED:** linhas da origem segundo a
  convenção de linhas do Git (última linha sem LF também conta) menos D.
  Fração = soma dessas linhas / linhas físicas da origem dos arquivos MODIFIED.
  Registrar também total físico inalterado em todos os pares. Esta medida
  inclui comentários/brancos e não representa SLOC preservado. Mudança de LF,
  whitespace ou formatação é alteração; não normalizar bytes antes dos hashes.
- **Imports do hospedeiro:** dependências literais distintas por arquivo,
  extraídas pelo AST TypeScript, incluindo import type/re-export/require/dynamic
  import literal; Fastify: `fastify`, `fastify/*`, `@fastify/*`, `@elyum/fastify`;
  Express: `express`, `express/*`, `@elyum/express`. Diferença dos conjuntos por
  par de arquivo registra removidos/adicionados com specifier e lado; contagem
  é de dependências distintas **por arquivo**, não de símbolos nem statements.
  Repetições entre arquivos contam; imports neutros Elyum/Node/Zod não contam.
- **Composição/glue/inicialização no destino:** inventário completo dos arquivos
  de composition/http/initialization, estado e SLOC por arquivo/componente,
  inclusive os idênticos. Isto identifica integração presente no destino, não
  código inevitável nem esforço humano. Não gera índice composto.

Totais aditivos são somas dos registros por arquivo. Proporções dos componentes
usam os mesmos denominadores restritos ao componente; total do par usa somas,
sem média de percentuais. Testes externos têm inventário e hashes separados,
sem SLOC/churn incluídos na produção. Não se distribuem testes compartilhados
artificialmente entre tratamentos.

## Artefatos e reprodutibilidade

`inputs/` contém snapshot dos bytes de produção, inventário, mapeamento,
proveniência e hashes; `raw/` contém JSON cloc por arquivo, patch e numstat por
mapeamento, comandos/saídas/códigos e versões. `data.json` contém registros por
arquivo/import/componente/par e fontes de contagem. `summary.md` e CSVs são
regenerados somente desses dados, após conferir hashes de todo o inventário.
`inventory.json` inclui SHA-256/tamanho de cada artefato (exceto ele próprio).
Relatórios não selecionam arquivos favoráveis. Baseline de aplicação deve ser
exatamente a tag V2/SHA fixados, com arquivos idênticos ao objeto Git; código do
coletor, regras, manifesto atualizado e versões recebem proveniência separada.
A tag V2 e o protocolo aprovado E3 não são alterados.

O gate de produção exige checkout limpo (somente o campaign.json histórico
permitido e explicitamente excluído), tag correta, manifesto fresco, baseline de
produção intacta, cloc com versão **e hash** fixados e saída nova. Regeneração de
relatório não chama cloc/Git nem lê aplicações. Dados de validação são marcados
`VALIDATION_ONLY`, mantidos separados de P1 oficial.

## Operação proposta — NÃO executar a coleta nesta preparação

```sh
# Instala somente ferramenta local, conferindo SHA-256; sem AWS:
pnpm --filter @elyum/evaluation p1:tools --out results/tools/cloc-2.06.pl
# Testa só exemplos controlados; não compara as aplicações:
ELYUM_P1_CLOC=/caminho/absoluto/cloc-2.06.pl pnpm --filter @elyum/evaluation test:p1
# Futuro, SOMENTE após revisão do autor; diretório precisa ser novo:
pnpm --filter @elyum/evaluation p1:collect --cloc /caminho/absoluto/cloc-2.06.pl --out results/p1/ID-NOVO
# Reproduz relatório a partir de dados preservados, sem nova coleta:
pnpm --filter @elyum/evaluation p1:report --run results/p1/ID-NOVO
```

O contrato v2.1 §10 ainda cita a tag V1, enquanto esta preparação solicita
explicitamente a V2. O coletor exige V2 e registra esse override do autor; não
move V1/V2 e não reescreve a história nem o protocolo E3 aprovado. Antes da coleta
oficial, revisar esta regra e os exemplos de validação e registrar autorização
específica de P1. Nenhum arquivo de aprovação humana é fabricado.
