//! Registration and verified account linking for students and guardians.

use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use cantina_core::auth::Principal;
use cantina_core::users::{StudentKind, User, UserId, UserRole, UserStatus};
use secrecy::{ExposeSecret, SecretString};

use crate::auth::normalize_email;
use crate::ports::{
    IdGenerator, PasswordService, RepositoryError, SessionTokenService, StoredPasswordHash,
    UserRepository,
};
use crate::users::UserDto;

pub const GUARDIAN_INVITE_TTL: Duration = Duration::from_secs(15 * 60);

#[derive(Debug, Clone)]
pub struct LinkedStudent {
    pub user_id: UserId,
    pub student_id: String,
}

#[derive(Debug, Clone)]
pub struct StudentEnrollment {
    pub id: UserId,
    pub name: String,
    pub student_id: String,
    pub class_name: Option<String>,
    pub student_kind: StudentKind,
}

#[derive(Debug, thiserror::Error)]
pub enum EnrollmentError {
    #[error("administrator access required")]
    Forbidden,
    #[error("invalid enrollment details")]
    Invalid,
    #[error("student enrollment not found")]
    NotFound,
    #[error("student number already in use")]
    Duplicate,
    #[error(transparent)]
    Storage(#[from] RepositoryError),
}

/// Stores a student or guardian and their credentials in one operation.
#[async_trait]
pub trait StudentRegistrationRepository: Send + Sync {
    async fn register_student(
        &self,
        student: User,
        student_id: String,
        student_kind: StudentKind,
        password_hash: StoredPasswordHash,
    ) -> Result<(), RegistrationError>;

    async fn student_kind(&self, student: &UserId) -> Result<Option<StudentKind>, RepositoryError>;

    async fn save_guardian_invite(
        &self,
        student: &UserId,
        fingerprint: String,
        ttl: Duration,
    ) -> Result<(), RegistrationError>;

    async fn register_guardian(
        &self,
        guardian: User,
        student_id: String,
        fingerprint: String,
        password_hash: StoredPasswordHash,
    ) -> Result<(), RegistrationError>;

    async fn linked_student(
        &self,
        guardian: &UserId,
    ) -> Result<Option<LinkedStudent>, RepositoryError>;

    async fn linked_guardian(&self, student: &UserId) -> Result<Option<User>, RepositoryError>;

    async fn list_enrollments(&self) -> Result<Vec<StudentEnrollment>, RepositoryError>;

    async fn update_enrollment(
        &self,
        id: &UserId,
        student_id: String,
        class_name: Option<String>,
    ) -> Result<StudentEnrollment, EnrollmentError>;
}

#[derive(Debug, thiserror::Error)]
pub enum RegistrationError {
    #[error("invalid registration details")]
    InvalidDetails,
    #[error("email or student number already registered")]
    Duplicate,
    #[error("guardian link or invite is invalid")]
    InvalidLink,
    #[error("student already has a linked guardian")]
    AlreadyLinked,
    #[error("guardian invitation could not be issued")]
    InvitationProcessing,
    #[error("password processing failed")]
    PasswordProcessing,
    #[error(transparent)]
    Storage(#[from] RepositoryError),
}

pub struct RegisterStudent {
    pub name: String,
    pub email: String,
    pub student_id: String,
    pub student_kind: StudentKind,
    pub password: SecretString,
}

pub struct RegistrationService {
    pub users: Arc<dyn UserRepository>,
    pub accounts: Arc<dyn StudentRegistrationRepository>,
    pub passwords: Arc<dyn PasswordService>,
    pub ids: Arc<dyn IdGenerator>,
    pub tokens: Arc<dyn SessionTokenService>,
}

pub struct RegisterGuardian {
    pub name: String,
    pub email: String,
    pub student_id: String,
    pub password: SecretString,
    pub invite_code: SecretString,
}

impl RegistrationService {
    pub async fn list_enrollments(
        &self,
        principal: &Principal,
    ) -> Result<Vec<StudentEnrollment>, EnrollmentError> {
        if principal.role() != UserRole::Admin {
            return Err(EnrollmentError::Forbidden);
        }
        let mut rows = self.accounts.list_enrollments().await?;
        rows.sort_by_cached_key(|row| (row.name.to_lowercase(), row.student_id.clone()));
        Ok(rows)
    }

    pub async fn update_enrollment(
        &self,
        principal: &Principal,
        id: &UserId,
        student_id: &str,
        class_name: Option<&str>,
    ) -> Result<StudentEnrollment, EnrollmentError> {
        if principal.role() != UserRole::Admin {
            return Err(EnrollmentError::Forbidden);
        }
        let student_id = student_id.trim().to_ascii_uppercase();
        let class_name = class_name.map(str::trim).filter(|value| !value.is_empty());
        if !valid_student_id(&student_id)
            || class_name
                .is_some_and(|name| name.chars().count() > 80 || name.chars().any(char::is_control))
        {
            return Err(EnrollmentError::Invalid);
        }
        self.accounts
            .update_enrollment(id, student_id, class_name.map(str::to_owned))
            .await
    }

    pub async fn issue_guardian_invite(
        &self,
        principal: &Principal,
    ) -> Result<SecretString, RegistrationError> {
        if principal.role() != UserRole::Student {
            return Err(RegistrationError::InvalidLink);
        }
        let code = self
            .tokens
            .generate_token()
            .map_err(|_| RegistrationError::InvitationProcessing)?;
        let fingerprint = self
            .tokens
            .fingerprint(&code)
            .map_err(|_| RegistrationError::InvitationProcessing)?;
        self.accounts
            .save_guardian_invite(principal.user_id(), fingerprint, GUARDIAN_INVITE_TTL)
            .await?;
        Ok(code)
    }

    pub async fn register_guardian(
        &self,
        command: RegisterGuardian,
    ) -> Result<UserDto, RegistrationError> {
        let name = command.name.trim();
        let email = normalize_email(&command.email);
        let student_id = command.student_id.trim().to_ascii_uppercase();
        validate_account(name, &email, &student_id, &command.password)?;
        if command.invite_code.expose_secret().len() != 43 {
            return Err(RegistrationError::InvalidLink);
        }
        if self.users.find_user_by_email(&email).await?.is_some() {
            return Err(RegistrationError::Duplicate);
        }
        let fingerprint = self
            .tokens
            .fingerprint(&command.invite_code)
            .map_err(|_| RegistrationError::InvalidLink)?;
        let password_hash = self
            .passwords
            .hash_password(command.password)
            .await
            .map_err(|_| RegistrationError::PasswordProcessing)?;
        let user = User::new(
            self.ids.new_user_id(),
            name,
            email,
            UserRole::Guardian,
            UserStatus::Active,
        );
        let dto = UserDto::from(user.clone());
        self.accounts
            .register_guardian(user, student_id, fingerprint, password_hash)
            .await?;
        Ok(dto)
    }

    pub async fn guardian_child(
        &self,
        principal: &Principal,
    ) -> Result<(UserDto, String), RegistrationError> {
        if principal.role() != UserRole::Guardian {
            return Err(RegistrationError::InvalidLink);
        }
        let linked = self
            .accounts
            .linked_student(principal.user_id())
            .await?
            .ok_or(RegistrationError::InvalidLink)?;
        let user = self
            .users
            .find_user_by_id(&linked.user_id)
            .await?
            .filter(|student| {
                student.role() == UserRole::Student && student.status() == UserStatus::Active
            })
            .ok_or(RegistrationError::InvalidLink)?;
        Ok((user.into(), linked.student_id))
    }

    pub async fn linked_guardian(
        &self,
        principal: &Principal,
    ) -> Result<Option<UserDto>, RegistrationError> {
        if principal.role() != UserRole::Student {
            return Err(RegistrationError::InvalidLink);
        }
        Ok(self
            .accounts
            .linked_guardian(principal.user_id())
            .await?
            .map(Into::into))
    }

    pub async fn register(&self, command: RegisterStudent) -> Result<UserDto, RegistrationError> {
        let name = command.name.trim();
        let email = normalize_email(&command.email);
        let student_id = command.student_id.trim().to_ascii_uppercase();
        validate_account(name, &email, &student_id, &command.password)?;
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
            .register_student(user, student_id, command.student_kind, password_hash)
            .await?;
        Ok(dto)
    }
}

fn validate_account(
    name: &str,
    email: &str,
    student_id: &str,
    password: &SecretString,
) -> Result<(), RegistrationError> {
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
        || !valid_student_id(student_id)
        || !(8..=128).contains(&password.expose_secret().chars().count())
    {
        return Err(RegistrationError::InvalidDetails);
    }
    Ok(())
}

fn valid_student_id(student_id: &str) -> bool {
    !student_id.is_empty()
        && student_id.len() <= 48
        && student_id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-')
}
