//! Student and guardian accounts and their password hashes share one snapshot.
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use cantina_application::ports::{RepositoryError, StoredPasswordHash};
use cantina_application::registration::{
    EnrollmentError, LinkedStudent, RegistrationError, StudentEnrollment,
    StudentRegistrationRepository,
};
use cantina_core::users::{StudentKind, User, UserId, UserRole, UserStatus};
use secrecy::SecretString;
use serde::{Deserialize, Serialize};

use super::snapshot::{DataDirectory, Snapshot};

#[derive(Clone, Deserialize, Serialize)]
struct Account {
    user: User,
    student_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    child_id: Option<UserId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    class_name: Option<String>,
    #[serde(default)]
    student_kind: StudentKind,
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

struct GuardianInvite {
    child_id: UserId,
    expires_at: Instant,
}

#[derive(Default)]
pub struct StudentAccounts {
    accounts: Snapshot<Account>,
    // Pending invites are intentionally ephemeral, hashed and single-use.
    invites: Mutex<HashMap<String, GuardianInvite>>,
}

impl StudentAccounts {
    pub(super) fn load(directory: &DataDirectory) -> Result<Self, RepositoryError> {
        Ok(Self {
            accounts: directory.load("students.json", &Snapshot::default())?,
            invites: Mutex::default(),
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
        student_kind: StudentKind,
        password_hash: StoredPasswordHash,
    ) -> Result<(), RegistrationError> {
        let mut accounts = self.accounts.lock()?;
        if accounts.contains_key(user.id().as_str())
            || accounts.values().any(|account| {
                (account.child_id.is_none() && account.student_id == student_id)
                    || account.user.email() == user.email()
            })
        {
            return Err(RegistrationError::Duplicate);
        }
        let key = user.id().to_string();
        let account = Account {
            user,
            student_id,
            child_id: None,
            class_name: None,
            student_kind,
            password_hash: SecretString::from(password_hash.as_phc()),
        };
        self.accounts.put(&mut accounts, key, account)?;
        Ok(())
    }

    async fn student_kind(&self, student: &UserId) -> Result<Option<StudentKind>, RepositoryError> {
        Ok(self
            .accounts
            .lock()?
            .get(student.as_str())
            .filter(|account| account.user.role() == UserRole::Student)
            .map(|account| account.student_kind))
    }

    async fn save_guardian_invite(
        &self,
        student: &UserId,
        fingerprint: String,
        ttl: Duration,
    ) -> Result<(), RegistrationError> {
        // Keep a single lock order whenever both stores are needed.
        let mut invites = super::lock_store(&self.invites)?;
        let accounts = self.accounts.lock()?;
        let known_student = accounts.get(student.as_str()).is_some_and(|account| {
            account.user.role() == UserRole::Student && account.user.status() == UserStatus::Active
        });
        if !known_student {
            return Err(RegistrationError::InvalidLink);
        }
        if accounts.values().any(|account| {
            account.user.role() == UserRole::Guardian
                && account.user.status() == UserStatus::Active
                && account.child_id.as_ref() == Some(student)
        }) {
            return Err(RegistrationError::AlreadyLinked);
        }
        let now = Instant::now();
        invites.retain(|_, invite| invite.expires_at > now && &invite.child_id != student);
        invites.insert(
            fingerprint,
            GuardianInvite {
                child_id: student.clone(),
                expires_at: now + ttl,
            },
        );
        Ok(())
    }

    async fn register_guardian(
        &self,
        user: User,
        student_id: String,
        fingerprint: String,
        password_hash: StoredPasswordHash,
    ) -> Result<(), RegistrationError> {
        let mut invites = super::lock_store(&self.invites)?;
        let mut accounts = self.accounts.lock()?;
        let now = Instant::now();
        invites.retain(|_, invite| invite.expires_at > now);
        let invite = invites
            .get(&fingerprint)
            .ok_or(RegistrationError::InvalidLink)?;
        let child = accounts
            .get(invite.child_id.as_str())
            .filter(|account| {
                account.student_id == student_id
                    && account.user.role() == UserRole::Student
                    && account.user.status() == UserStatus::Active
            })
            .ok_or(RegistrationError::InvalidLink)?;
        if accounts.contains_key(user.id().as_str())
            || accounts
                .values()
                .any(|account| account.user.email() == user.email())
        {
            return Err(RegistrationError::Duplicate);
        }
        let child_id = child.user.id().clone();
        if accounts.values().any(|account| {
            account.user.role() == UserRole::Guardian
                && account.user.status() == UserStatus::Active
                && account.child_id.as_ref() == Some(&child_id)
        }) {
            return Err(RegistrationError::AlreadyLinked);
        }
        let key = user.id().to_string();
        self.accounts.put(
            &mut accounts,
            key,
            Account {
                user,
                student_id,
                child_id: Some(child_id),
                class_name: None,
                student_kind: StudentKind::default(),
                password_hash: SecretString::from(password_hash.as_phc()),
            },
        )?;
        invites.remove(&fingerprint);
        Ok(())
    }

    async fn linked_student(
        &self,
        guardian: &UserId,
    ) -> Result<Option<LinkedStudent>, RepositoryError> {
        let accounts = self.accounts.lock()?;
        Ok(accounts
            .get(guardian.as_str())
            .filter(|account| {
                account.user.role() == UserRole::Guardian
                    && account.user.status() == UserStatus::Active
            })
            .and_then(|account| {
                let id = account.child_id.as_ref()?;
                let child = accounts.get(id.as_str())?;
                if child.user.role() != UserRole::Student
                    || child.user.status() != UserStatus::Active
                {
                    return None;
                }
                Some(LinkedStudent {
                    user_id: id.clone(),
                    student_id: child.student_id.clone(),
                })
            }))
    }

    async fn linked_guardian(&self, student: &UserId) -> Result<Option<User>, RepositoryError> {
        let accounts = self.accounts.lock()?;
        Ok(accounts
            .values()
            .find(|account| {
                account.user.role() == UserRole::Guardian
                    && account.user.status() == UserStatus::Active
                    && account.child_id.as_ref() == Some(student)
            })
            .map(|account| account.user.clone()))
    }

    async fn list_enrollments(&self) -> Result<Vec<StudentEnrollment>, RepositoryError> {
        Ok(self
            .accounts
            .lock()?
            .values()
            .filter(|account| account.user.role() == UserRole::Student)
            .map(enrollment)
            .collect())
    }

    async fn update_enrollment(
        &self,
        id: &UserId,
        student_id: String,
        class_name: Option<String>,
    ) -> Result<StudentEnrollment, EnrollmentError> {
        let mut invites = super::lock_store(&self.invites)?;
        let mut accounts = self.accounts.lock()?;
        let mut account = accounts
            .get(id.as_str())
            .filter(|account| account.user.role() == UserRole::Student)
            .cloned()
            .ok_or(EnrollmentError::NotFound)?;
        if accounts.values().any(|candidate| {
            candidate.user.role() == UserRole::Student
                && candidate.user.id() != id
                && candidate.student_id == student_id
        }) {
            return Err(EnrollmentError::Duplicate);
        }
        let student_id_changed = account.student_id != student_id;
        account.student_id = student_id;
        account.class_name = class_name;
        let row = enrollment(&account);
        self.accounts.put(&mut accounts, id.to_string(), account)?;
        if student_id_changed {
            // An old invitation should not survive a change to the enrollment it authorized.
            invites.retain(|_, invite| &invite.child_id != id);
        }
        Ok(row)
    }
}

fn enrollment(account: &Account) -> StudentEnrollment {
    StudentEnrollment {
        id: account.user.id().clone(),
        name: account.user.name().to_owned(),
        student_id: account.student_id.clone(),
        class_name: account.class_name.clone(),
        student_kind: account.student_kind,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(id: &str, role: UserRole) -> User {
        User::new(
            UserId::new(id),
            "Conta de teste",
            format!("{id}@example.test"),
            role,
            UserStatus::Active,
        )
    }

    fn hash() -> StoredPasswordHash {
        StoredPasswordHash::new(SecretString::from("test hash, not used for login"))
    }

    #[tokio::test]
    async fn invites_expire_and_only_one_guardian_can_redeem_each_invite() {
        let accounts = StudentAccounts::default();
        let child = user("child-test", UserRole::Student);
        let student_id = "SCHOOL-TEST";
        accounts
            .register_student(child.clone(), student_id.into(), StudentKind::Child, hash())
            .await
            .unwrap();
        accounts
            .save_guardian_invite(child.id(), "expired".into(), Duration::ZERO)
            .await
            .unwrap();
        assert!(matches!(
            accounts
                .register_guardian(
                    user("guardian-expired", UserRole::Guardian),
                    student_id.into(),
                    "expired".into(),
                    hash()
                )
                .await,
            Err(RegistrationError::InvalidLink)
        ));
        accounts
            .save_guardian_invite(child.id(), "one-use".into(), Duration::from_secs(60))
            .await
            .unwrap();
        let (a, b) = tokio::join!(
            accounts.register_guardian(
                user("guardian-a", UserRole::Guardian),
                student_id.into(),
                "one-use".into(),
                hash()
            ),
            accounts.register_guardian(
                user("guardian-b", UserRole::Guardian),
                student_id.into(),
                "one-use".into(),
                hash()
            ),
        );
        assert_ne!(a.is_ok(), b.is_ok());
        assert!(matches!(a.and(b), Err(RegistrationError::InvalidLink)));
    }

    #[tokio::test]
    async fn guardian_link_reopens_but_pending_invites_do_not() {
        let tmp = tempfile::tempdir().unwrap();
        let directory = DataDirectory::open(tmp.path().to_path_buf()).unwrap();
        let accounts = StudentAccounts::load(&directory).unwrap();
        let child = user("child-persist", UserRole::Student);
        let guardian = user("guardian-persist", UserRole::Guardian);
        let student_id = "SCHOOL-TEST";
        accounts
            .register_student(child.clone(), student_id.into(), StudentKind::Child, hash())
            .await
            .unwrap();
        accounts
            .save_guardian_invite(child.id(), "used".into(), Duration::from_secs(60))
            .await
            .unwrap();
        accounts
            .register_guardian(guardian.clone(), student_id.into(), "used".into(), hash())
            .await
            .unwrap();
        assert!(matches!(
            accounts
                .save_guardian_invite(child.id(), "unused".into(), Duration::from_secs(60))
                .await,
            Err(RegistrationError::AlreadyLinked)
        ));
        drop(accounts);
        let reopened = StudentAccounts::load(&directory).unwrap();
        let link = reopened
            .linked_student(guardian.id())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(&link.user_id, child.id());
        assert_eq!(link.student_id, student_id);
        assert_eq!(
            reopened
                .linked_guardian(child.id())
                .await
                .unwrap()
                .unwrap()
                .id(),
            guardian.id()
        );
        assert!(matches!(
            reopened
                .save_guardian_invite(child.id(), "unused".into(), Duration::from_secs(60))
                .await,
            Err(RegistrationError::AlreadyLinked)
        ));
        assert!(matches!(
            reopened
                .register_guardian(
                    user("guardian-extra", UserRole::Guardian),
                    student_id.into(),
                    "used".into(),
                    hash()
                )
                .await,
            Err(RegistrationError::InvalidLink)
        ));
    }
}
