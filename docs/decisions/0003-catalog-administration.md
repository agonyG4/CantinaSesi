# ADR 0003: Produtos são desativados, não excluídos

- **Estado:** aceito
- **Data:** 7 de agosto de 2026

## Contexto

O primeiro catálogo permitia apenas consultas. Para editar o cardápio sem
perder o histórico de pedidos, era preciso definir como retirar itens do ar e
quem poderia alterar produtos e categorias.

## Decisões

- **Produtos são marcados como indisponíveis.** `available = false` remove
  o produto do cardápio público, sem apagar sua referência no histórico.
  O mesmo endpoint de disponibilidade permite reativá-lo.
- **Categorias podem ser renomeadas, não excluídas.** A ausência de exclusão
  evita deixar produtos sem categoria. Os nomes são únicos, sem diferenciar
  maiúsculas ou espaços nas pontas.
- **Equipe e administração gerenciam produtos.** A criação e a alteração de
  categorias ficam restritas à administração.
- **Permissões fazem parte do caso de uso.** Os adaptadores autenticam a
  sessão e convertem os dados; a aplicação valida o acesso.

## Consequências

A consulta pública omite produtos indisponíveis por padrão. A persistência
deve preservar referências, unicidade e a distinção entre criar e atualizar,
sem sobrescrever registros implicitamente. O projeto começou com dados em
memória; a operação atual usa [armazenamento local](../operacao.md#dados-e-cópias-de-segurança).

Veja as [rotas de administração](../api/catalog-administration.md) para
os detalhes do contrato HTTP.
