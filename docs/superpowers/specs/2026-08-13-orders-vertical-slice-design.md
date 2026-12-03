# Desenho inicial da API de pedidos

**Data:** 13 de agosto de 2026

> Registro histórico. Os estados de preparo, o formato planejado do código
> e as permissões originais não descrevem a versão atual. Consulte a
> [API de pedidos e retirada](../../api/orders.md).

## Objetivo

Entregar um fluxo de pedidos para a cantina, mantendo a arquitetura hexagonal
e a persistência em memória da época. A autorização passaria para os casos de
uso, com a conta do aluno identificada pela sessão e nunca pelo corpo do pedido.

## Desenho proposto

- O aluno podia criar e consultar seus próprios pedidos; equipe e administração
  teriam acesso à fila e às transições. Pedidos alheios apareceriam como
  inexistentes para um aluno.
- A aplicação consolidaria itens repetidos, validaria limites e consultaria
  todos os produtos únicos de uma vez pelo repositório. Os itens gravariam
  nomes e preços do catálogo; o cálculo do total verificaria estouro.
- O plano previa códigos de retirada de seis caracteres, gerados com o
  gerador aleatório criptográfico do sistema. A gravação verificaria a
  unicidade em uma operação atômica, com novas tentativas em caso de conflito.
- O ciclo planejado ainda era `pending → confirmed → preparing → ready →
  delivered`, com cancelamento de `pending` ou `confirmed`. A versão atual
  começa em `ready` e não passa pelas etapas de preparo.
- A API exporia criação, histórico, detalhe, fila da cantina e atualização
  de estado. O adaptador HTTP se limitaria a autenticar, validar a entrada,
  chamar a aplicação e mapear respostas e erros. O OpenAPI descreveria as
  rotas, o formato dos dados e os requisitos de autenticação.

## Verificação prevista

Os testes de domínio e de aplicação cobririam titularidade, permissões,
limites, totais, colisões e transições. Os testes HTTP verificariam a
integração, incluindo tentativas não autorizadas e o contrato OpenAPI.

Pagamentos, estoque, notificações, mudanças de interface e adoção de
PostgreSQL não faziam parte dessa entrega. Veja o [plano original](../plans/2026-08-13-secure-orders-vertical-slice.md).
