# Operação da Cantina SESI

## Testar no seu computador

A partir da raiz do projeto, rode um comando em cada terminal.

```bash
cargo run -p cantina-api
```

```bash
npm --prefix frontend start
```

Abra [Sabor Digital](http://127.0.0.1:4173). A API escuta em `127.0.0.1:8080` e o frontend encaminha as chamadas por `/api`.

| Acesso de demonstração | E-mail | Senha |
| --- | --- | --- |
| [Administrador](http://127.0.0.1:4173/cantina?acesso=admin) | `admin@example.com` | `AdminDemo!2026` |
| [Equipe da cantina](http://127.0.0.1:4173/cantina) | `cantina@example.com` | `CanteenDemo!2026` |
| [Aluno](http://127.0.0.1:4173/login) | `ana@example.com` | `StudentDemo!2026` |

> **Conta administrativa própria muda o acesso de demonstração.** Se o
> ambiente tiver `CANTINA_ADMIN_EMAIL`/`CANTINA_ADMIN_PASSWORD` (por exemplo,
> no `.env` carregado pelo `scripts/serve-lan.sh`), as contas de **equipe** e
> **aluno** da tabela deixam de existir e a linha **Administrador** passa a
> valer o e-mail e a senha configurados no `.env`.

Use essas contas em demonstrações locais. Para fazer um teste completo, abra a sessão da cantina e a sessão do aluno em janelas com armazenamento separado, como uma janela normal e uma privativa. Envie um pedido como aluno, confirme no painel, marque como pronto e compare o código exibido nas duas telas.

## Configurar uma conta administrativa própria

Abra **Entrar como administrador** no rodapé ou acesse `/cantina?acesso=admin`. Esse formulário aceita contas com perfil de administrador. Contas de equipe entram pelo **Acessar painel** do mesmo rodapé.

Preencha `CANTINA_ADMIN_EMAIL` e `CANTINA_ADMIN_PASSWORD` em um arquivo `.env` privado. Use uma senha de 12 a 128 caracteres. Para abrir o cadastro de alunos, configure também um `CANTINA_STUDENT_SIGNUP_CODE` separado. Veja o [.env.example](../.env.example). A API usa a conta própria no lugar das contas de demonstração quando recebe a senha de administrador no ambiente.

```bash
set -a
source ./.env
set +a
./scripts/serve-lan.sh start
```

Se a API já estiver rodando, a configuração passa a valer na próxima inicialização. Em uma versão anterior ao armazenamento persistente, conclua os pedidos ativos antes de reiniciar.

Distribua o código de cadastro aos alunos autorizados. O formulário em `/cadastro` pede nome, e-mail, matrícula, código e senha. A matrícula deve ser única e pode conter letras, números e hífens. O aluno entra por e-mail. A escola distribui o código de acesso, e o servidor verifica se o código corresponde e se a matrícula está disponível.

Dados de cardápio, pedidos e contas de aluno ficam em `.run/data` por padrão. Configure `CANTINA_DATA_DIR` com um caminho absoluto para manter o mesmo armazenamento ao mudar o diretório de execução. Uma instância da API usa esse diretório por vez. Após a primeira configuração de um administrador próprio, esse diretório exige a senha administrativa no ambiente em cada reinício. As senhas de alunos são armazenadas como hashes Argon2id. Sessões expiram ao reiniciar a API e os usuários entram novamente. Para acesso fora de um ambiente local de testes, configure HTTPS no proxy que serve o site.

## Operar no navegador

- O aluno escolhe os itens, envia o pedido e acompanha o status em **Meus pedidos**.
- A equipe acompanha a fila por etapa em `/cantina`. Cada pedido mostra os itens, o tempo de espera e a ação da etapa. A administração pode usar o mesmo painel após o login dedicado.
- Em **Retirada**, digite o código apresentado pelo aluno. Confira o nome, os itens e o recebimento quando indicado. Use **Entregar pedido** quando estiver pronto. Entregas e cancelamentos ficam em **Concluídos hoje**.
- Em **Gerenciar cardápio**, a equipe vê as imagens disponíveis e altera nome, preço, descrição, categoria e disponibilidade.
- A equipe confirma o pedido, inicia o preparo, marca como pronto e registra a entrega quando o aluno mostra o código. Para pedidos via Pix, confira o recebimento na conta da cantina antes de confirmar o pedido.

## Configurar Pix e promoções

Defina `CANTINA_STOREFRONT_CONFIG` com o caminho absoluto para um arquivo JSON fora da pasta `frontend`. Exporte a variável antes de iniciar `./scripts/serve-lan.sh start`. Depois de alterar a configuração, reinicie o frontend.

```json
{
  "pix": {
    "code": "SUBSTITUA_PELO_PIX_COPIA_E_COLA_DA_CANTINA",
    "qrFile": "pix-cantina.png"
  },
  "promotions": [
    { "productId": "product_coxinha", "previousPrice": 800 }
  ]
}
```

Use um QR Pix estático **sem valor fixo**, emitido pelo banco da cantina. O arquivo PNG e o código Copia e Cola devem ser da mesma emissão. O caminho do PNG é relativo ao JSON. O aluno vê o total do pedido e informa esse valor no banco. O checkout registra a forma escolhida e a equipe confere o pagamento manualmente. Sem `pix`, o pagamento fica disponível no balcão. Sem `qrFile`, o Pix Copia e Cola continua disponível.

Para cadastrar uma promoção, atualize primeiro o preço final no painel da cantina. Informe em `previousPrice` o preço anterior em centavos. A vitrine mostra a diferença quando o produto está disponível e o preço final é menor. A API usa o preço atual do cardápio ao criar o pedido. O ranking **Mais pedidos** conta unidades de pedidos entregues.

## Operar pela CLI

Abra um shell e use o e-mail da conta de administração. O comando solicita a senha sem exibi-la. Os exemplos com extração de token usam `jq`.

```bash
export CANTINA_ACCESS_TOKEN="$(
  cargo run -q -p cantina-cli -- --format json auth login --email cantina@escola.example |
    jq -er .access_token
)"
cargo run -q -p cantina-cli -- categories list
cargo run -q -p cantina-cli -- categories create --name "Combos"
cargo run -q -p cantina-cli -- products create --name "Pão de mel" \
  --description "Coberto com chocolate" --price-cents 850 --category-id category_sweets
cargo run -q -p cantina-cli -- products list --all
cargo run -q -p cantina-cli -- orders list
```

Use o ID completo mostrado por `orders list` nos comandos `orders show ID`, `orders confirm ID`, `orders prepare ID`, `orders ready ID` e `orders deliver ID`. `orders cancel ID` se aplica a pedidos recebidos ou confirmados. Use `--format json` para ler as respostas em scripts e `--api-url` para conectar a outra instância.

```bash
cargo run -q -p cantina-cli -- auth logout
unset CANTINA_ACCESS_TOKEN
```
