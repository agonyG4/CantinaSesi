//! CantinaSesi administrative CLI.
//!
//! The CLI is an HTTP client of the running `cantina-api`. It never touches
//! the database, never instantiates infrastructure repositories and never
//! bypasses application rules. Everything it knows about the system arrives
//! as structured JSON over HTTP.

pub mod api;
pub mod commands;
pub mod output;

use clap::{Args, Parser, Subcommand};

use crate::output::OutputFormat;

/// Development fallback API base URL.
pub const DEFAULT_API_URL: &str = "http://127.0.0.1:8080";

/// A command-line secret value whose `Debug` never reveals the plaintext.
///
/// Used for the global `--token` argument so a derived `Debug` on [`Cli`] can
/// never leak the bearer token into logs, error messages or help text.
#[derive(Clone, Default)]
pub struct SecretArg(Option<secrecy::SecretString>);

impl SecretArg {
    /// The underlying secret, if the flag was supplied.
    pub fn as_secret(&self) -> Option<&secrecy::SecretString> {
        self.0.as_ref()
    }
}

impl std::fmt::Debug for SecretArg {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("SecretArg([REDACTED])")
    }
}

impl std::str::FromStr for SecretArg {
    type Err = std::convert::Infallible;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        Ok(Self(Some(secrecy::SecretString::from(value.to_string()))))
    }
}

/// Root command-line interface.
#[derive(Debug, Parser)]
#[command(name = "cantina", version, about = "CantinaSesi administrative client")]
pub struct Cli {
    /// Base URL of the running cantina-api service.
    #[arg(long, global = true)]
    pub api_url: Option<String>,

    /// Access token for authenticated commands.
    ///
    /// Takes precedence over `CANTINA_ACCESS_TOKEN`. The value is held in
    /// memory only, never persisted, and is redacted from any `Debug` output.
    #[arg(long, global = true)]
    pub token: Option<SecretArg>,

    /// Output format.
    #[arg(long, global = true, value_enum, default_value_t = OutputFormat::Human)]
    pub format: OutputFormat,

    #[command(subcommand)]
    pub command: Command,
}

/// Administrative command tree.
#[derive(Debug, Subcommand)]
pub enum Command {
    Auth(AuthCmd),
    Users(UsersCmd),
    Products(ProductsCmd),
    Categories(CategoriesCmd),
    Orders(OrdersCmd),
    Health,
    Version,
}

#[derive(Debug, Args)]
pub struct AuthCmd {
    #[command(subcommand)]
    pub sub: AuthSub,
}

#[derive(Debug, Subcommand)]
pub enum AuthSub {
    /// Authenticate and print a new access token.
    Login(AuthLoginArgs),
    /// Print the authenticated user.
    Me,
    /// Issue a new session from the current access token.
    Refresh,
    /// Revoke the current session.
    Logout,
}

/// Arguments accepted by `auth login`.
#[derive(Debug, Args)]
pub struct AuthLoginArgs {
    /// E-mail address of the account.
    #[arg(long)]
    pub email: String,

    /// Read the password from standard input instead of prompting.
    ///
    /// Reads exactly one line, strips the trailing line ending and fails on
    /// an empty line. The value is never echoed.
    #[arg(long)]
    pub password_stdin: bool,
}

#[derive(Debug, Args)]
pub struct UsersCmd {
    #[command(subcommand)]
    pub sub: UsersSub,
}

#[derive(Debug, Subcommand)]
pub enum UsersSub {
    List,
    Import,
}

#[derive(Debug, Args)]
pub struct ProductsCmd {
    #[command(subcommand)]
    pub sub: ProductsSub,
}

#[derive(Debug, Subcommand)]
pub enum ProductsSub {
    List(ProductsListArgs),
    Show(ProductShowArgs),
    Create(ProductsCreateArgs),
    Update(ProductsUpdateArgs),
    Enable(ProductIdArgs),
    Disable(ProductIdArgs),
}

/// Filters accepted by `products list`.
#[derive(Debug, Args)]
pub struct ProductsListArgs {
    /// Restrict the results to a single category.
    #[arg(long)]
    pub category_id: Option<String>,

    /// Case-insensitive substring match against the name or description.
    #[arg(long)]
    pub search: Option<String>,

    /// Include unavailable products in the listing.
    #[arg(long, visible_alias = "include-unavailable")]
    pub all: bool,
}

/// Identifier accepted by `products show`.
#[derive(Debug, Args)]
pub struct ProductShowArgs {
    /// Product identifier.
    pub id: String,
}

/// Arguments accepted by `products create`.
#[derive(Debug, Args)]
pub struct ProductsCreateArgs {
    /// Product name (required).
    #[arg(long)]
    pub name: String,

    /// Product description; empty by default.
    #[arg(long, default_value = "")]
    pub description: String,

    /// Price in integer centavos (required).
    #[arg(long)]
    pub price_cents: u64,

    /// Identifier of the category that contains the product.
    #[arg(long)]
    pub category_id: String,

    /// Create the product as unavailable; it is available by default.
    #[arg(long)]
    pub unavailable: bool,
}

/// Arguments accepted by `products update`.
#[derive(Debug, Args)]
pub struct ProductsUpdateArgs {
    /// Product identifier.
    pub product_id: String,

    /// New product name.
    #[arg(long)]
    pub name: Option<String>,

    /// New product description.
    #[arg(long)]
    pub description: Option<String>,

    /// New price in integer centavos.
    #[arg(long)]
    pub price_cents: Option<u64>,

    /// New category identifier.
    #[arg(long)]
    pub category_id: Option<String>,
}

/// A single product identifier, used by `enable` and `disable`.
#[derive(Debug, Args)]
pub struct ProductIdArgs {
    /// Product identifier.
    pub product_id: String,
}

#[derive(Debug, Args)]
pub struct CategoriesCmd {
    #[command(subcommand)]
    pub sub: CategoriesSub,
}

#[derive(Debug, Subcommand)]
pub enum CategoriesSub {
    List,
    Create(CategoriesCreateArgs),
    Update(CategoriesUpdateArgs),
}

/// Arguments accepted by `categories create`.
#[derive(Debug, Args)]
pub struct CategoriesCreateArgs {
    /// Category name (required).
    #[arg(long)]
    pub name: String,
}

/// Arguments accepted by `categories update`.
#[derive(Debug, Args)]
pub struct CategoriesUpdateArgs {
    /// Category identifier.
    pub category_id: String,

    /// New category name.
    #[arg(long)]
    pub name: String,
}

#[derive(Debug, Args)]
pub struct OrdersCmd {
    #[command(subcommand)]
    pub sub: OrdersSub,
}

#[derive(Debug, Subcommand)]
pub enum OrdersSub {
    /// List active orders in arrival order.
    List,
    /// Show one order, including its items and pickup code.
    Show(OrderIdArgs),
    /// Accept a pending order.
    Confirm(OrderIdArgs),
    /// Start preparing a confirmed order.
    Prepare(OrderIdArgs),
    /// Mark an order ready for pickup.
    Ready(OrderIdArgs),
    /// Record that an order was handed to the student.
    Deliver(OrderIdArgs),
    /// Cancel a pending or confirmed order.
    Cancel(OrderIdArgs),
}

#[derive(Debug, Args)]
pub struct OrderIdArgs {
    /// Full order identifier printed by `orders list`.
    pub id: String,
}

/// Resolves the API base URL.
///
/// Precedence: explicit CLI value, then `CANTINA_API_URL`, then the
/// development default.
pub fn resolve_api_url(cli_value: Option<&str>, env_value: Option<&str>) -> String {
    cli_value
        .or(env_value)
        .unwrap_or(DEFAULT_API_URL)
        .trim_end_matches('/')
        .to_string()
}

/// Resolves the API base URL from the CLI flag and environment.
fn api_url(cli_value: Option<&str>) -> String {
    resolve_api_url(cli_value, std::env::var("CANTINA_API_URL").ok().as_deref())
}

/// Resolves the access token from the CLI flag and environment.
///
/// Precedence: explicit `--token`, then `CANTINA_ACCESS_TOKEN`. The token is
/// held in memory only and never persisted.
fn access_token(
    cli_value: Option<&secrecy::SecretString>,
) -> Result<secrecy::SecretString, api::CliError> {
    use secrecy::ExposeSecret;
    match cli_value {
        Some(value) if !value.expose_secret().is_empty() => Ok(value.clone()),
        Some(_) => Err(api::CliError::MissingAccessToken),
        None => match std::env::var("CANTINA_ACCESS_TOKEN") {
            Ok(value) if !value.is_empty() => Ok(secrecy::SecretString::from(value)),
            _ => Err(api::CliError::MissingAccessToken),
        },
    }
}

/// Executes the given command.
pub async fn run(cli: Cli) -> Result<(), api::CliError> {
    match cli.command {
        Command::Health => {
            commands::health::run(&api_url(cli.api_url.as_deref()), cli.format).await
        }
        Command::Version => {
            commands::version::run();
            Ok(())
        }
        Command::Products(cmd) => match cmd.sub {
            ProductsSub::List(args) => {
                let query = api::ProductsQuery {
                    category_id: args.category_id,
                    search: args.search,
                    include_unavailable: args.all,
                };
                commands::products::list(&api_url(cli.api_url.as_deref()), cli.format, &query).await
            }
            ProductsSub::Show(args) => {
                commands::products::show(&api_url(cli.api_url.as_deref()), cli.format, &args.id)
                    .await
            }
            ProductsSub::Create(args) => {
                let token = access_token(cli.token.as_ref().and_then(SecretArg::as_secret))?;
                let request = api::CreateProductRequest {
                    name: args.name,
                    description: args.description,
                    price: args.price_cents,
                    category_id: args.category_id,
                    available: !args.unavailable,
                };
                commands::products::create(
                    &api_url(cli.api_url.as_deref()),
                    cli.format,
                    &token,
                    &request,
                )
                .await
            }
            ProductsSub::Update(args) => {
                let token = access_token(cli.token.as_ref().and_then(SecretArg::as_secret))?;
                if args.name.is_none()
                    && args.description.is_none()
                    && args.price_cents.is_none()
                    && args.category_id.is_none()
                {
                    return Err(api::CliError::EmptyUpdate);
                }
                let request = api::UpdateProductRequest {
                    name: args.name,
                    description: args.description,
                    price: args.price_cents,
                    category_id: args.category_id,
                };
                commands::products::update(
                    &api_url(cli.api_url.as_deref()),
                    cli.format,
                    &token,
                    &args.product_id,
                    &request,
                )
                .await
            }
            ProductsSub::Enable(args) => {
                let token = access_token(cli.token.as_ref().and_then(SecretArg::as_secret))?;
                commands::products::set_availability(
                    &api_url(cli.api_url.as_deref()),
                    cli.format,
                    &token,
                    &args.product_id,
                    true,
                )
                .await
            }
            ProductsSub::Disable(args) => {
                let token = access_token(cli.token.as_ref().and_then(SecretArg::as_secret))?;
                commands::products::set_availability(
                    &api_url(cli.api_url.as_deref()),
                    cli.format,
                    &token,
                    &args.product_id,
                    false,
                )
                .await
            }
        },
        Command::Categories(cmd) => match cmd.sub {
            CategoriesSub::List => {
                commands::categories::list(&api_url(cli.api_url.as_deref()), cli.format).await
            }
            CategoriesSub::Create(args) => {
                let token = access_token(cli.token.as_ref().and_then(SecretArg::as_secret))?;
                let request = api::CreateCategoryRequest { name: args.name };
                commands::categories::create(
                    &api_url(cli.api_url.as_deref()),
                    cli.format,
                    &token,
                    &request,
                )
                .await
            }
            CategoriesSub::Update(args) => {
                let token = access_token(cli.token.as_ref().and_then(SecretArg::as_secret))?;
                let request = api::UpdateCategoryRequest { name: args.name };
                commands::categories::update(
                    &api_url(cli.api_url.as_deref()),
                    cli.format,
                    &token,
                    &args.category_id,
                    &request,
                )
                .await
            }
        },
        Command::Auth(cmd) => match cmd.sub {
            AuthSub::Login(args) => {
                commands::auth::login(
                    &api_url(cli.api_url.as_deref()),
                    cli.format,
                    &args.email,
                    args.password_stdin,
                )
                .await
            }
            AuthSub::Me => {
                let token = access_token(cli.token.as_ref().and_then(SecretArg::as_secret))?;
                commands::auth::me(&api_url(cli.api_url.as_deref()), cli.format, &token).await
            }
            AuthSub::Refresh => {
                let token = access_token(cli.token.as_ref().and_then(SecretArg::as_secret))?;
                commands::auth::refresh(&api_url(cli.api_url.as_deref()), cli.format, &token).await
            }
            AuthSub::Logout => {
                let token = access_token(cli.token.as_ref().and_then(SecretArg::as_secret))?;
                commands::auth::logout(&api_url(cli.api_url.as_deref()), &token).await
            }
        },
        Command::Users(_) => Err(api::CliError::NotImplemented { command: "users" }),
        Command::Orders(cmd) => {
            let token = access_token(cli.token.as_ref().and_then(SecretArg::as_secret))?;
            commands::orders::run(
                &api_url(cli.api_url.as_deref()),
                cli.format,
                &token,
                cmd.sub,
            )
            .await
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Cli, Command, SecretArg, resolve_api_url};
    use crate::output::OutputFormat;

    #[test]
    fn cli_debug_redacts_the_global_token() {
        use secrecy::SecretString;
        let cli = Cli {
            api_url: None,
            token: Some(SecretArg(Some(SecretString::from(
                "known-secret-token-123".to_string(),
            )))),
            format: OutputFormat::Human,
            command: Command::Version,
        };
        let debug = format!("{cli:?}");
        assert!(
            !debug.contains("known-secret-token-123"),
            "Debug must never leak the token: {debug}"
        );
        assert!(
            debug.contains("[REDACTED]"),
            "Debug must redact the token: {debug}"
        );
    }

    #[test]
    fn cli_flag_wins_over_environment() {
        assert_eq!(
            resolve_api_url(Some("http://example.test:9000"), Some("http://env.test")),
            "http://example.test:9000"
        );
    }

    #[test]
    fn environment_wins_over_default() {
        assert_eq!(
            resolve_api_url(None, Some("http://env.test")),
            "http://env.test"
        );
    }

    #[test]
    fn falls_back_to_development_default() {
        assert_eq!(resolve_api_url(None, None), super::DEFAULT_API_URL);
    }

    #[test]
    fn trims_trailing_slashes() {
        assert_eq!(
            resolve_api_url(Some("http://example.test/"), None),
            "http://example.test"
        );
    }
}
