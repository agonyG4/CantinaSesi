# ADR 0002: Sessões opacas e controle de acesso por perfil

- **Estado:** aceito, com adendo
- **Data:** 6 de agosto de 2026

## Contexto

A [fundação](0001-foundation-decisions.md) tinha apenas contratos preliminares de
autenticação. A cantina precisava encerrar sessões imediatamente, controlar
permissões no servidor e evitar guardar tokens utilizáveis em claro.

## Decisão

- **Sessão opaca:** o login emite um token aleatório de 32 bytes, codificado em
  Base64 compatível com URLs, sem preenchimento. Só a impressão digital SHA-256
  é mantida no registro da sessão.
- **Senhas com Argon2id:** a derivação usa o formato PHC. A verificação roda
  fora das tarefas assíncronas de rede. Quando o e-mail não existe, o serviço
  verifica contra um hash de referência para reduzir a diferença de tempo;
  e-mail desconhecido e senha incorreta retornam `401 INVALID_CREDENTIALS`.
- **Permissões no servidor:** o perfil vem do cadastro, não da requisição.
  Os casos de uso aplicam a política via `AuthorizationService`.
- **Segredos:** `secrecy::SecretString` guarda senhas e tokens no código.
  Representações de depuração ocultam segredos. A CLI não grava o token no
  disco e permite senha por prompt oculto ou por `--password-stdin`.
- **Prazo de sessão:** a inatividade tem limite padrão de 30 minutos e a
  duração absoluta, de oito horas. Ambos são configuráveis; ver
  [API de autenticação](../api/authentication.md#validade-e-revogação).

JWT sem estado foi descartado porque a revogação imediata exigiria estado no
servidor ou tokens de vida curta. Guardar senhas em claro, usar hash rápido
para senha e aceitar perfis definidos pelo cliente também foram descartados.

## Adendo: renovação atômica e revogação

`SessionRepository::rotate_session` invalida a sessão antiga e cria a nova
em uma única operação. Se a anterior não existir, já estiver revogada ou
se houver conflito na nova impressão digital, nada é inserido. Uma segunda
renovação do mesmo token não emite outro token.

O logout revoga a sessão atual; o registro pode permanecer em memória até
a limpeza, sem voltar a ser válido. O adaptador HTTP resolve a sessão uma vez
por requisição e entrega o contexto `AuthenticatedSession` ao caso de uso.
A verificação de referência do login reutiliza um hash por instância do
serviço, sem gerar um novo a cada tentativa para um e-mail desconhecido.

## Consequências

A revogação é imediata e a troca do adaptador de sessões não exige mudar os
casos de uso. As sessões ficam em memória e não sobrevivem ao reinício da API.
Uma cópia dos registros da sessão não contém os tokens originais.
