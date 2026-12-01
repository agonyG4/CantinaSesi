//! Student accounts and their password hashes share one snapshot.

use async_trait::async_trait;
use cantina_application::ports::{RepositoryError, StoredPasswordHash};
use cantina_application::registration::{RegistrationError, StudentRegistrationRepository};
use cantina_core::users::{User, UserId};
use secrecy::SecretString;
use serde::{Deserialize, Serialize};

use super::snapshot::{DataDirectory, Snapshot};

#[derive(Clone, Deserialize, Serialize)]
struct Account {
    user: User,
    student_id: String,
    #[serde(serialize_with = "serialize_hash")]
    password_hash: SecretString,
}

fn serialize_hash<S: serde::Serializer>(
    hash: &SecretString,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    use secrecy::ExposeSecret;
    serializer.serialize_str(hash.expose_secret())
}

#[derive(Default)]
pub struct StudentAccounts {
    accounts: Snapshot<Account>,
}

impl StudentAccounts {
    pub(super) fn load(directory: &DataDirectory) -> Result<Self, RepositoryError> {
        Ok(Self {
            accounts: directory.load("students.json", &Snapshot::default())?,
        })
    }

    pub(super) fn find_user(&self, id: &UserId) -> Result<Option<User>, RepositoryError> {
        Ok(self
            .accounts
            .lock()?
            .get(id.as_str())
            .map(|account| account.user.clone()))
    }

    pub(super) fn find_by_email(&self, email: &str) -> Result<Option<User>, RepositoryError> {
        Ok(self
            .accounts
            .lock()?
            .values()
            .find(|account| account.user.email() == email)
            .map(|account| account.user.clone()))
    }

    pub(super) fn password_hash(
        &self,
        id: &UserId,
    ) -> Result<Option<StoredPasswordHash>, RepositoryError> {
        Ok(self
            .accounts
            .lock()?
            .get(id.as_str())
            .map(|account| StoredPasswordHash::new(account.password_hash.clone())))
    }
}

#[async_trait]
impl StudentRegistrationRepository for StudentAccounts {
    async fn register_student(
        &self,
        user: User,
        student_id: String,
        password_hash: StoredPasswordHash,
    ) -> Result<(), RegistrationError> {
        let mut accounts = self.accounts.lock()?;
        if accounts.contains_key(user.id().as_str())
            || accounts.values().any(|account| {
                account.student_id == student_id || account.user.email() == user.email()
            })
        {
            return Err(RegistrationError::Duplicate);
        }
        let key = user.id().to_string();
        let account = Account {
            user,
            student_id,
            password_hash: SecretString::from(password_hash.as_phc()),
        };
        self.accounts.put(&mut accounts, key, account)?;
        Ok(())
    }
}
