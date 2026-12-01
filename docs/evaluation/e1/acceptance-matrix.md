# E1 — aceitação comum e adaptações de regressão

Regras propostas antes dos patches; contratos v2.1 M1–M3 e adendo E1. Mesmas
funções e expectativas em EF e FN. Casos executáveis em
scripts/modifiability/contracts.mjs, sem imports de produção ou escolha de
estrutura interna; loader consome somente startApplication do build público.
Cada caso tem servidor novo, loopback/porta efêmera, logger false, controle
GET /health e cleanup. Controles usam ID fixo para não consumir o gerador M3.
HARNESS_ERROR (startup/rede/controle/cleanup) é separado de REQUIREMENT_FAILURE
(asserção funcional). Nenhum erro de harness é aceito como evidência vermelha.

| Cenário | Casos HTTP por tratamento | Matriz comum                                                                                                                                                                                                  |
| ------- | ------------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1      |                        16 | limites 10/200 após trim, normalização, PATCH/GET/lista, pending/confirmed sem cancellation; nove entradas inválidas; três proibições na confirmação; transições, imutabilidade observável                    |
| M2      |                        40 | oito rotas × ausente, inválida, Basic inválida, customer, admin; sucesso/401/403, códigos e source header; instância nova e seed/payload válidos                                                              |
| M3      |                        15 | UUID fornecido inclusive maiúsculo, geração padrão e determinística e gerador de pedidos independente; quatro IDs inválidos; 200/400/404/409/500 e rota ausente;20 requisições concorrentes com IDs distintos |

M1 inválidos: cancellation ausente/null/{}, reason null/vazia/espaços/9/201/
numérica. Os campos normativos de validação continuam campo/código/mensagem
presente; texto da mensagem não é comparado. HTTP400 e code VALIDATION_ERROR
são obrigatórios. M2 públicos ignoram tokens inválidos; protegidos exigem401
para ausente/inválido e403 para customer sem papel. Todos preservam source.
M3 inválidos incluem header vazio, malformado, não UUID e caracteres fora de hex;
o erro precisa de UUID novo válido no header. Erro inesperado é exercitado com
relógio injetado que lança; corpo500 nativo não é tornado normativo.

## Critérios locais congelados — testes escritos e medidos com o patch

### M1: invariável de domínio fora de HTTP

O patch adicionará teste local com título exato `M1 domain invariant contract`,
chamando assertM1Domain de local-criteria.mjs por uma ponte para sua API real.
A ponte não integra produção nem é implementada nesta preparação. Operações:

- pending(): entidade pendente real;
- restoreCancelled(reason): construção/rehidratação de entidade cancelada;
- restoreConfirmed(cancellation): construção confirmada, distinguindo ausência;
- cancel(order, reason), transition(order,status,reason), reason(order);
- tryMutateExposedCancellation(order,newReason): tenta mudar referência exposta,
  capturando apenas eventual erro de atribuição; não substitui a entidade.

O helper exige as operações e erro de domínio com code DOMAIN_VALIDATION_ERROR
para razões inválidas e cancellation proibida em confirmação. Exige limites
normalizados, ausência em pending/confirmed, razão preservada após tentativa de
mutação e erro INVALID_ORDER_STATUS_TRANSITION em novas transições. TypeError
por ponte ausente não satisfaz a invariável. O autor revisará a ponte para
confirmar que acessa o domínio real sem passar por HTTP nem repetir a regra em
um fake. O teste local e sua ponte entram no conjunto de testes medidos.

### M2: posição arquitetural

A matriz HTTP não prova onde a autorização foi aplicada. Revisão do patch deve
confirmar hooks nativos Fastify em EF/FN e ausência de política duplicada em
domínio/usecases. Imports/arquivos são detectáveis; causalidade/conceitos ficam
para o autor. Não se fabrica aprovação dessa revisão por um resultado HTTP.

### M3: contexto em caso de uso com sobreposição real

O patch adicionará teste local com título `M3 asynchronous use-case context contract`,
chamando assertM3UseCaseOverlap. Sua ponte open(probe) instala observação em um
caso de uso real de preview e inicia servidor HTTP real. O probe recebe o input
de negócio e uma função que consulta o contexto corrente da implementação;
não recebe o request ID transportado manualmente pela cadeia de chamadas.

O helper envia dois POST simultâneos com customerIds/UUIDs distintos. Cada caso
de uso lê o contexto antes do await; ambos precisam atingir a barreira antes
de qualquer um prosseguir. Depois do await, cada um lê novamente e deve conservar
seu próprio ID. O timeout de3s detecta falta de sobreposição, não é um sleep para
supor concorrência. Respostas200/source/ID e duas observações distintas são
exigidas. Controle sintético do helper prova passagem com armazenamento isolado
e falha com variável global contaminada; não implementa EF/FN. Revisão do teste
local deve confirmar instrumentação de caso de uso real e ausência de um reader
que apenas devolve o header/payload capturado. A ponte específica será medida
com o patch; sua assinatura não determina biblioteca interna de contexto.

## Adaptações do baseline, declaradas antes das soluções

As fontes dos testes compartilhados são lidas diretamente da V2. O suporte gera
uma cópia de execução, guarda hashes original/adaptado e cada substituição. Não
edita os testes congelados no patch. Qualquer alteração do trecho esperado
bloqueia a adaptação, em vez de mudar silenciosamente expectativas.

- M1: no caso legado de transição cancelled com sucesso e nos pedidos posteriores
  de transição cancelled, incluir cancellation.reason válido fixo. A expectativa
  da resposta cancelled inclui esse objeto. Todas as outras asserções, inclusive
  conflitos409, persistência e parâmetros inválidos, permanecem.
- M2: usar Bearer admin-token no cliente de regressão e na requisição direta de
  JSON malformado. Isso permite testar comportamento funcional antes público que
  passou a exigir autenticação; a nova matriz comum testa separadamente toda
  ausência/negação/papel. Não tornar uma negação401 em sucesso esperado.
- M3: nenhuma expectativa funcional anterior é retirada. Headers adicionais são
  verificados pela nova matriz; corpos B1/B2/B3 continuam normativos e os geradores
  de pedidos/tempo não passam a ser consumidos para request IDs.
- Execução individual restringe a cópia da suíte ao tratamento selecionado;
  baseline completo continua executando as quatro variantes no gate do suporte.

## Regressão local existente

Os testes V2 em tests/domain, tests/application e tests/fastify também devem
passar; e1:verify os executa junto aos testes específicos do patch. Ajustes
legítimos ficam no diff de testes medido, com atribuição cenário/tratamento:

- M1: na tentativa local de cancelar um pedido já confirmado, fornecer razão
  válida para continuar testando o conflito de transição409; manter a asserção
  de InvalidOrderStatusTransitionError. Novas invariáveis têm casos próprios.
- M2: chamadas protegidas via application.inject dos testes funcionais locais
  recebem credencial admin válida. Não retirar suas asserções de preço,
  persistência, validação, erros ou limpeza; negações são cobertas pela matriz40.
- Mudança necessária na configuração/reflection de fixtures por nova composição
  deve ser explícita e medida; não é autorização para relaxar expectativas.
  Testes não afetados não mudam. FN adiciona seus próprios testes de integração;
  testes legados que apontam para EF não demonstram a solução FN.

Esses ajustes locais serão implementados com o patch, não nesta preparação.

## Pontos explícitos para revisão

M3 precisa de substituição do gerador pela inicialização pública. Propõe-se a
mesma opção adicional requestIdGenerator?:{generate():string} em EF/FN, sem
reaproveitar o gerador de pedidos. O contrato original não nomeava a opção;
esta assinatura de teste deve ser revisada antes do patch. Os casos fornecidos
válidos usam UUIDv4; não restringem outros UUIDs válidos. Precedência de dois
erros simultâneos não especificada pelo contrato não é inventada na suíte.

Nenhuma incompatibilidade de API foi demonstrada nesta preparação. A baseline
contém contratos de contexto e escape hatches nativos, mas o desenho das soluções
não foi implementado nem validado. Qualquer impossibilidade real deverá ser
apresentada antes de mudar framework/adaptadores/dependências congelados.
