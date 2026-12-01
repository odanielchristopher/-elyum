# Adendo P1 — referência normativa da coleta de 01/12/2026

O autor revisou a preparação de P1 e, em instrução expressa nesta sessão,
autorizou uma coleta oficial estrutural dos pares EF→EE e FN→EN.
**A referência normativa de produção desta coleta é exclusivamente
`evaluation-baseline-v2`, SHA `48f5d3a930dbf93badacfddd848884399c936fc8`.**
A instrução resolve, para esta coleta P1, a menção histórica à V1 no §10 do
contrato v2.1 e no procedimento anterior. Não se altera nenhuma tag nem o
protocolo ou resultados preservados de E3. Não há registro de aprovação do
orientador; essa aprovação não foi fornecida.

A implementação revisada é a da branch `feat/p1-structural-collector` no commit
`9f2ee45b707f2040f87fe995d7e704a4608db68f`. As regras são exatamente as de
[p1-structural-collection.md](./p1-structural-collection.md) nesse commit,
sem alteração de critérios, aplicações ou mapeamentos em função dos resultados.
Este adendo é o único ajuste documental anterior à medição. O SHA do checkout
de execução incluirá este commit documental; os hashes da implementação,
regras, manifestos e aplicações devem continuar iguais aos revisados.
O campo collectorSha do executor registra esse checkout, e a evidência de
pré-coleta registra separadamente o commit revisado e sua igualdade de conteúdo.

Escopo congelado: todos os 162 arquivos de produção das quatro aplicações,
81 correspondências semânticas um-para-um, incluindo index.ts/main.ts,
classificados nos sete componentes. O cloc exigido é 2.06, SHA-256
`ed9fbdd081a2ceb933ea490b3c1cfacc87d3898ae2650d0d6756439695a836c8`.
Contagens por arquivo, componente e par, snapshots e brutos serão preservados;
regeneração de relatório não repete a coleta. Falha ou ambiguidade deve ser
registrada, sem afirmar conclusão integral.

O arquivo histórico não rastreado `docs/evaluation/reports/campaign.json`
permanece intacto e explicitamente fora do snapshot e dos commits. Gates locais
do coletor, manifestos, limites de imports, proveniência e suíte compartilhada
precisam passar no checkout utilizado. Não há operações AWS, implementação de
M1–M3, alegação de produtividade ou interpretação dos dados como conclusão do TCC.
Inventário de integração observado não significa reescrita obrigatória.
