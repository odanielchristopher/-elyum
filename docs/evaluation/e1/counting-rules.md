# E1 — regras de coleta estrutural propostas

Registradas antes dos patches. Baseline V2 fixa. Unidade: cenário × tratamento;
seis conjuntos independentes. Não coletar resultados oficiais nesta preparação.

- Produção: todos os arquivos-fonte da raiz src do tratamento, incluindo
  composição, HTTP, index.ts e main.ts; domínio/aplicação/infraestrutura/
  apresentação/composição/http/inicialização separados. Mesmas exclusões P1:
  testes, fixtures, docs, scripts, dependências, lockfile e build. Arquivo novo ou
  responsabilidade nova exige classificação explícita prévia no JSON da execução.
- Testes: alterações de testes locais são contadas separadamente; testes comuns,
  suporte e expectativas congeladas não integram o patch medido. Cada arquivo de
  teste tocado exige atribuição explícita a cenário/tratamento/responsabilidade.
- A/D e churn: Git numstat, Myers, no-indent-heuristic, no-ext-diff, no-textconv,
  text e no-renames explícitos. Por correspondência antes/depois; lado ausente
  usa arquivo vazio. Churn=A+D, incluindo brancos/comentários/formatação.
- Denominador: SLOC de **toda produção** do tratamento na V2, code do cloc2.06,
  SHA-256 ed9fbdd081a2ceb933ea490b3c1cfacc87d3898ae2650d0d6756439695a836c8.
  Churn de produção / SLOC de produção V2. Não dividir pelo SLOC só dos arquivos
  tocados; não misturar linhas físicas Git com SLOC cloc. Zero => null. Testes
  não entram no numerador nem no denominador de produção.
- Arquivos: ADDED, REMOVED, MODIFIED e RENAMED. Renomeação é correspondência
  explícita source→target, um-para-um, nunca limiar de similaridade automático.
  Renomeado pode ter edição: numstat compara bytes alinhados, não remoção+adição
  integral. Sem declaração, remoção/adição permanecem registradas e requerem
  revisão; candidatos byte-idênticos são apontados sem decisão automática.
  Cópia não é renomeação. Diff completo sem renames também é preservado, inclusive
  seu numstat original; diferenças em relação ao churn alinhado ficam explícitas.
- Totais por componente são somas por arquivo; responsabilidade é registrada por
  arquivo e nova função exige rótulo explícito. Troca de componente numa renomeação
  exige classificação revista, sem duplicar contagens. Componentes afetados são
  os de arquivos tocados, incluindo renomeação sem edição; não são pontuação.
- Imports detectáveis: módulos literais distintos por arquivo extraídos pelo AST
  TypeScript; @elyum/_, fastify, fastify/_ e @fastify/\*. Não contam símbolos nem
  inferem conceitos arquiteturais. Conceitos/propagação causal ficam para o autor.
- Formatação: tokenização sem trivia igual indica apenas CANDIDATE_FORMATTING_OR_COMMENT;
  o churn permanece integral e deve ser revisado. Não é prova de equivalência
  semântica (incluindo ASI). Evitar alterações alheias; não removê-las dos totais.
- Guardas: inventários/hashes V2 ficam imutáveis como referência histórica.
  O checker de patch compara manifestos ao objeto Git V2, valida arquivos atuais
  com as fronteiras existentes e produz inventário de patch separado. Não usar
  manifests:update para ocultar alterações legítimas nem desligar boundaries.
  Apenas produção do tratamento e testes locais atribuídos podem mudar; EE/EN,
  framework, dependências, contratos comuns e suporte permanecem congelados.

Saídas: snapshots before/after, diff bruto completo, numstat bruto, cloc JSON,
comandos/versões/códigos, hashes, classificação e registros por arquivo; data.json,
files.csv, components.csv, summary.md e inventory.json. Relatório regenerado sem
chamar Git/cloc nem ler aplicações. Falha/ambiguidade não recebe estado completo.
Prova de correção inclui aceitação comum, regressão adaptada e testes locais do
patch (M1 domínio; M3 contexto com sobreposição real), mais revisão arquitetural.

O denominador exibido por componente de produção repete o SLOC total do
tratamento na V2; não deve ser somado entre componentes. A/D, churn e arquivos
são aditivos; proporções não são. Uma razão de componente usa esse mesmo
denominador total, permitindo conferir sua contribuição ao churn normalizado.
