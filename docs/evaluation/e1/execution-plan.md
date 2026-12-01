# E1 — execução futura dos seis patches

Preparação para revisão, sem implementações. Baseline, política e ordem no
[adendo](./policy-addendum-2026-12-01.md). Aceitação comum em
[matriz](./acceptance-matrix.md), métricas em [regras](./counting-rules.md).

| Ordem | Branch   | Cenário/tratamento |
| ----: | -------- | ------------------ |
|     1 | e1/m1-ef | M1-EF              |
|     2 | e1/m1-fn | M1-FN              |
|     3 | e1/m2-fn | M2-FN              |
|     4 | e1/m2-ef | M2-EF              |
|     5 | e1/m3-ef | M3-EF              |
|     6 | e1/m3-fn | M3-FN              |

Todas criadas diretamente na V2, não a partir da branch de preparação. Worktrees
locais em packages/evaluation/results/e1-preparation-20261201/worktrees/ID.
Não mesclar/cherry-pick suporte ou outro cenário nessas branches. EE/EN e pacotes
Elyum permanecem na baseline. O suporte versionado mora nesta branch; é chamado
por caminho absoluto e não integra o diff de produção dos patches. Não copiar o
campaign.json histórico para os worktrees. Resultados P1/E3 são preservados.

Para cada linha, **depois da revisão**, usar terminais/variáveis próprios:

```sh
# A partir do checkout de suporte revisado:
SUPPORT="$PWD"
SCENARIO=M1
TREATMENT=EF
PATCH="$SUPPORT/packages/evaluation/results/e1-preparation-20261201/worktrees/$SCENARIO-$TREATMENT"
CLOC="$SUPPORT/packages/evaluation/results/p1-preparation-20261201/tools/cloc-2.06.pl"
# CLASS é JSON específico fora do patch, com papéis/renomes decididos antes de coletar.
CLASS=/caminho/absoluto/classification.json
VERIFY=/caminho/novo/verificacao
RESULT=/caminho/novo/resultado

# Instalação/build fora da medição estrutural; Node24.15.0 e lockfile V2:
pnpm -C "$PATCH" install --frozen-lockfile
pnpm -C "$PATCH" --filter @elyum/evaluation... build
# Implementar SOMENTE a produção do tratamento e seus testes locais atribuídos.
# Ferramenta de IA permitida sob supervisão do autor; sem diário obrigatório.
# M1/M3: escrever a ponte/teste local conforme critério congelado.
# Classificar cada arquivo novo e teste alterado. Evitar formatação alheia.
# Commit do patch, antes da verificação final:
git -C "$PATCH" add -- packages/evaluation/applications packages/evaluation/tests
git -C "$PATCH" commit -m "feat(evaluation): implement the reviewed scenario patch"

pnpm --filter @elyum/evaluation e1:check --target "$PATCH" \
  --scenario "$SCENARIO" --treatment "$TREATMENT" --classification "$CLASS" --out "$VERIFY/check"
pnpm -C "$PATCH" typecheck
pnpm -C "$PATCH" typecheck:ts6
pnpm -C "$PATCH" ci:lint
pnpm --filter @elyum/evaluation e1:verify --target "$PATCH" \
  --scenario "$SCENARIO" --treatment "$TREATMENT" --classification "$CLASS" --out "$VERIFY/final"
# Depois dos testes e da revisão de classificação/alterações de formatação:
pnpm --filter @elyum/evaluation e1:collect --target "$PATCH" \
  --scenario "$SCENARIO" --treatment "$TREATMENT" --classification "$CLASS" \
  --verification "$VERIFY/final/verification.json" --cloc "$CLOC" --out "$RESULT"
pnpm --filter @elyum/evaluation e1:report --run "$RESULT"
```

Os comandos de implementação/coleta acima não foram executados nesta preparação.
Substituir cenário/tratamento segundo a ordem. Resultados e diretórios de
verificação devem ser novos, sem sobrepor tentativas. Cada patch parte da V2,
mesmo que o suporte esteja em commit posterior. A coleta exige suporte versionado limpo (exceto campaign.json histórico),
patch commitado e limpo e prova de verificação para o mesmo SHA de patch, suporte e classificação.

O comando e1:verify executa aceitação comum, cópia adaptada da regressão e os
testes locais obrigatórios M1/M3 com título congelado, além da regressão local
existente de domain/application/fastify. Não aceita ausência de
ponte como sucesso. Os relatórios Vitest locais e as fontes continuam sujeitos
à revisão do autor; o nome de um teste aprovado não prova sozinho seu conteúdo.
M2 mantém revisão arquitetural pendente explícita. Resultado coletado não é
aprovação automática da metodologia ou conclusão do TCC.

**Inventário não é apagado pelo patch:** manifests da V2 devem continuar iguais
aos objetos Git; e1:check valida isso e executa auditRepository nas fontes atuais,
inclusive arquivos novos. Não usar manifests:update. O check:manifests tradicional
contra os bytes atuais deve acusar um patch; não é o gate substituto de correção
da implementação. O fluxo de cenário usa o inventário histórico congelado e um
ledger novo, mantendo a checagem de fronteiras integral. Bibliotecas/lockfile,
manifestos e testes comuns alterados são recusados, não ignorados.

JSON de classificação, caminhos relativos a packages/evaluation:

```json
{
  "renames": [],
  "newComponents": [],
  "files": {
    "applications/elyum-fastify/src/fastify/example-new-concern.ts": {
      "component": "http",
      "responsibility": "reviewed new concern"
    },
    "tests/e1-local/M1-EF/domain.integration.spec.mjs": {
      "component": "tests",
      "responsibility": "domain invariant",
      "scenario": "M1",
      "treatment": "EF"
    }
  }
}
```

É exemplo de classificação, não arquivo de produção a criar. Renomeações usam
source/target completos; adição/remoção idêntica intencional usa confirmedAddRemove
com source/target para declarar essa decisão. Novos componentes precisam ser
nomeados explicitamente e papéis novos em arquivos existentes requerem revisão
no mesmo JSON. Documentação, suporte e mudanças fora das raízes não entram nas
métricas de produção; o diff Git bruto do repositório permanece completo.

Não há execução M1–M3 nem interpretação experimental nesta etapa. As condições de
IA são simétricas; não se exigem prompts/respostas/diários. Revisão do pacote e
instrução de início dos patches ficam para a próxima etapa.
