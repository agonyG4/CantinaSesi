# API de pedidos e retirada

Use `Authorization: Bearer <token>` nas rotas protegidas. O ranking de
produtos é público. Preços e totais são inteiros em centavos.

## Estados do pedido

| Estado | Significado | Próximos estados |
| --- | --- | --- |
| `ready` | Pronto para retirada. É o estado inicial. | `delivered`, `cancelled` |
| `delivered` | Entregue. | Nenhum |
| `cancelled` | Cancelado. | Nenhum |

Pedidos em aberto gravados com estados antigos de preparação são lidos como
`ready`, com os códigos preservados. Transições inválidas retornam
`409 INVALID_STATUS_TRANSITION`.

## Pedidos do cliente

| Rota | Comportamento |
| --- | --- |
| `POST /api/v1/orders` | Cria um pedido. Retorna `201` e o endereço do pedido no cabeçalho `Location`. |
| `GET /api/v1/orders` | Lista os pedidos visíveis à conta, do mais recente ao mais antigo, em `{ "items": [...] }`. |
| `GET /api/v1/orders/{id}` | Retorna um pedido autorizado. Uma tentativa de consultar pedido alheio retorna `404` para aluno ou responsável. |
| `GET /api/v1/orders/popular-products` | Sem login. Retorna `{ "product_ids": [...] }` com até oito produtos disponíveis, por unidades entregues. |

O aluno vê pedidos atribuídos a ele, inclusive os feitos pelo responsável.
O responsável só vê os pedidos que ele próprio fez para o aluno vinculado.
A administração pode criar e listar seus próprios pedidos pela rota do
cliente e consultar qualquer pedido por ID. A equipe do balcão usa as rotas
de retirada, não o histórico do cliente.

Exemplo de corpo para criar um pedido:

```json
{
  "items": [{ "product_id": "product_coxinha", "quantity": 2 }],
  "payment_method": "canteen"
}
```

A API determina a conta, os nomes dos produtos, os preços e o total. Itens
repetidos são consolidados; pedidos vazios e quantidades inválidas retornam
`422`. Produto ausente ou indisponível retorna `409 PRODUCT_UNAVAILABLE`.

| `payment_method` | Forma |
| --- | --- |
| `canteen` | Pagamento no balcão. É o padrão quando omitido. |
| `pix`, `pix_qr` | Pix real por Copia e Cola ou QR; a cantina confere manualmente. |
| `pix_demo`, `pix_qr_demo` | Referência ou QR de apresentação, sem cobrança. |

A resposta inclui `id`, `status`, `total`, `pickup_code`, `student_id` (ID
interno da conta, não a matrícula), `items`, `payment_method`,
`payment_verified` e `created_at_ms`. Cada item inclui `product_id`,
`product_name`, `unit_price` e `quantity`. `closed_at_ms` é incluído quando
disponível. Os horários usam milissegundos desde a época Unix.
`student_name` pode acompanhar a resposta para a equipe quando disponível.

## Retirada no balcão

Exige perfil de equipe ou administrador. A busca não registra entrega.

| Rota | Corpo e resposta |
| --- | --- |
| `POST /api/v1/canteen/pickup/lookup` | `{"code":"WQ86"}`. Retorna somente o pedido pronto com esse código exato. |
| `POST /api/v1/canteen/pickup/search` | `{"name":"Ana"}`. Retorna até 20 pedidos prontos de alunos cadastrados como criança em `{ "items": [...] }`. A busca ignora maiúsculas e acentos e exige pelo menos dois caracteres úteis. |
| `POST /api/v1/canteen/pickup/deliver` | `{"code":"WQ86","payment_verified":true}`. Registra a entrega e retorna o pedido atualizado. Envie `true` só depois de conferir um pagamento real; para o Pix de apresentação, omita o campo. |

Código inexistente, ambíguo ou de pedido encerrado retorna `404`. As consultas
e entregas têm limite de tentativas por conta. Para Pix real, a entrega
exige que a conferência do pagamento já tenha sido registrada ou seja
informada nessa solicitação.

## Fila administrativa e CLI

- `GET /api/v1/canteen/orders`: lista os pedidos prontos, dos mais antigos
  aos mais recentes. Passe `closed_since_ms` para incluir também pedidos
  entregues ou cancelados desde o horário informado.
- `PATCH /api/v1/canteen/orders/{id}/status`: registra entrega ou
  cancelamento por ID. Exemplo: `{"status":"delivered","payment_verified":true}`.
  Retorna `200` com o pedido, `404` se não existir, `409` se a transição
  for inválida ou `422 INVALID_ORDER_STATUS` se o estado for desconhecido.

Essas rotas exigem perfil de administrador. A conta de equipe não tem acesso à
lista geral. Veja o [guia da CLI](../operacao.md#operar-pela-cli) e o
[contrato OpenAPI](../../README.md#documentação).
