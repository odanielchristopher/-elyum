# Adendo E1 — baseline e assistência de IA

Em 01/12/2026, o autor determinou que os patches M1–M3 de EF e FN podem receber
assistência de IA para implementação, revisão, diagnóstico e correção, sob sua
supervisão e validação. Esta decisão substitui, **somente em E1**, as proibições
anteriores do protocolo §4.3. As mesmas condições valem para ambos os tratamentos.
Não há exigência de arquivar prompts, respostas ou diários de interação. O uso
efetivo será informado posteriormente no TCC em uma única declaração.

A baseline normativa dos seis patches é `evaluation-baseline-v2`, SHA
`48f5d3a930dbf93badacfddd848884399c936fc8`. Cada cenário/tratamento começa
independentemente dessa tag; não incorpora outro patch. Ordem: M1-EF, M1-FN,
M2-FN, M2-EF, M3-EF, M3-FN. Pacotes Elyum, adaptadores, dependências e lockfile
permanecem na baseline. Uma incompatibilidade de API deve ser apresentada ao
autor antes de proposta de mudança no framework.

Continuam valendo contratos comuns, seis patches, separação entre produção e
testes e avaliação por correção, volume e propagação das alterações. Não se mede
produtividade humana nem se gera índice único de modificabilidade. Este adendo
não altera as tags, o protocolo preservado de E3 ou as evidências de P1/E3.
Não constitui autorização para implementar os patches nesta etapa: contratos,
testes, organização e coletor ficam preparados para revisão anterior às soluções.
