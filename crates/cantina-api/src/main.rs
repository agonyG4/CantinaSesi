//! Process startup: loads configuration, composes the application and
//! serves it with graceful shutdown.

use std::path::PathBuf;
use std::sync::Arc;

use anyhow::Context;
use cantina_api::app;
use cantina_api::bootstrap;
use cantina_application::auth::normalize_email;
use cantina_application::registration::RegistrationService;
use cantina_infrastructure::config::Config;
use cantina_infrastructure::identifiers::Generator;
use cantina_infrastructure::persistence::{DataDirectory, InMemoryRepositories};
use cantina_infrastructure::security::passwords::Argon2PasswordService;
use secrecy::SecretString;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    init_tracing();

    let config = Config::from_env().context("failed to load configuration")?;
    let data_path = std::env::var_os("CANTINA_DATA_DIR")
        .map_or_else(|| PathBuf::from(".run/data"), PathBuf::from);
    let directory = DataDirectory::open(data_path).context("failed to open the data directory")?;
    let admin_password = optional_env("CANTINA_ADMIN_PASSWORD")?;
    let invitation = optional_env("CANTINA_STUDENT_SIGNUP_CODE")?;
    if let Some(code) = &invitation {
        anyhow::ensure!(
            admin_password.is_some(),
            "set CANTINA_ADMIN_PASSWORD before enabling student registration"
        );
        anyhow::ensure!(
            code.trim() == code && (12..=128).contains(&code.len()),
            "CANTINA_STUDENT_SIGNUP_CODE must contain 12 to 128 bytes without leading or trailing whitespace"
        );
    }
    if admin_password.is_none() {
        directory.keep_admin_mode(false)?;
    }
    let repositories = if let Some(password) = &admin_password {
        let email =
            optional_env("CANTINA_ADMIN_EMAIL")?.unwrap_or_else(|| "admin@example.com".into());
        let email = normalize_email(&email);
        tracing::info!(%email, "administrator account configured; demo accounts disabled");
        InMemoryRepositories::with_admin(email, SecretString::from(password.as_str())).await
    } else {
        InMemoryRepositories::with_seed_data().await
    }
    .context("failed to seed repositories")?
    .persist(&directory)
    .context("failed to load saved accounts, catalog and orders")?;

    if admin_password.is_some() {
        directory.keep_admin_mode(true)?;
    }
    let registration = invitation.map(|invitation| {
        Arc::new(RegistrationService {
            invitation: SecretString::from(invitation),
            users: repositories.users.clone(),
            accounts: repositories.students.clone(),
            passwords: Arc::new(Argon2PasswordService::new()),
            ids: Arc::new(Generator::new()),
        })
    });
    let mut state = bootstrap::build_state(repositories, &config);
    state.registration = registration;
    let router = app(state, &config);

    let address = config.bind_address().to_string();
    let listener = TcpListener::bind(&address)
        .await
        .with_context(|| format!("failed to bind to {address}"))?;
    tracing::info!(%address, "cantina-api listening");
    axum::serve(listener, router)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    Ok(())
}

fn optional_env(name: &str) -> anyhow::Result<Option<String>> {
    match std::env::var(name) {
        Ok(value) => Ok(Some(value)),
        Err(std::env::VarError::NotPresent) => Ok(None),
        Err(std::env::VarError::NotUnicode(_)) => anyhow::bail!("{name} must be valid UTF-8"),
    }
}

fn init_tracing() {
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info"));
    tracing_subscriber::fmt().with_env_filter(filter).init();
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut stream) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            stream.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
