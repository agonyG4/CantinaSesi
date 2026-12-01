//! Invitation-based registration for student accounts.

use std::sync::Arc;

use async_trait::async_trait;
use cantina_core::users::{User, UserRole, UserStatus};
use secrecy::{ExposeSecret, SecretString};

use crate::auth::normalize_email;
use crate::ports::{
    IdGenerator, PasswordService, RepositoryError, StoredPasswordHash, UserRepository,
};
use crate::users::UserDto;

/// Stores a student and their credentials in one operation.
#[async_trait]
pub trait StudentRegistrationRepository: Send + Sync {
    async fn register_student(
        &self,
        student: User,
        student_id: String,
        password_hash: StoredPasswordHash,
    ) -> Result<(), RegistrationError>;
}

#[derive(Debug, thiserror::Error)]
pub enum RegistrationError {
    #[error("invalid invitation code")]
    InvalidCode,
    #[error("invalid registration details")]
    InvalidDetails,
    #[error("email or student number already registered")]
    Duplicate,
    #[error("password processing failed")]
    PasswordProcessing,
    #[error(transparent)]
    Storage(#[from] RepositoryError),
}

pub struct RegisterStudent {
    pub name: String,
    pub email: String,
    pub student_id: String,
    pub password: SecretString,
    pub signup_code: SecretString,
}

pub struct RegistrationService {
    pub invitation: SecretString,
    pub users: Arc<dyn UserRepository>,
    pub accounts: Arc<dyn StudentRegistrationRepository>,
    pub passwords: Arc<dyn PasswordService>,
    pub ids: Arc<dyn IdGenerator>,
}

impl RegistrationService {
    pub async fn register(&self, command: RegisterStudent) -> Result<UserDto, RegistrationError> {
        use subtle::ConstantTimeEq;

        let supplied = command.signup_code.expose_secret().as_bytes();
        let expected = self.invitation.expose_secret().as_bytes();
        if !bool::from(supplied.ct_eq(expected)) {
            return Err(RegistrationError::InvalidCode);
        }
        let name = command.name.trim();
        let email = normalize_email(&command.email);
        let student_id = command.student_id.trim().to_ascii_uppercase();
        let valid_email = email.split_once('@').is_some_and(|(user, host)| {
            !user.is_empty()
                && !host.is_empty()
                && !host.contains('@')
                && !email.chars().any(|c| c.is_whitespace() || c.is_control())
        });
        if name.is_empty()
            || name.len() > 160
            || name.chars().any(char::is_control)
            || !valid_email
            || email.len() > 254
            || student_id.is_empty()
            || student_id.len() > 48
            || !student_id
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-')
            || !(8..=128).contains(&command.password.expose_secret().chars().count())
        {
            return Err(RegistrationError::InvalidDetails);
        }
        if self.users.find_user_by_email(&email).await?.is_some() {
            return Err(RegistrationError::Duplicate);
        }

        let password_hash = self
            .passwords
            .hash_password(command.password)
            .await
            .map_err(|_| RegistrationError::PasswordProcessing)?;
        let user = User::new(
            self.ids.new_user_id(),
            name,
            email,
            UserRole::Student,
            UserStatus::Active,
        );
        let dto = UserDto::from(user.clone());
        self.accounts
            .register_student(user, student_id, password_hash)
            .await?;
        Ok(dto)
    }
}
