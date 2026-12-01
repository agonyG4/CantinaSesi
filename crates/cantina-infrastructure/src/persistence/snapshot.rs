//! Atomic, single-process JSON snapshots for a small canteen installation.

use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use cantina_application::ports::RepositoryError;
use serde::{Serialize, de::DeserializeOwned};

use super::{Store, lock_store};

/// Holds the data directory lock for the lifetime of the API.
pub struct DataDirectory {
    path: PathBuf,
    _lock: File,
}

impl DataDirectory {
    pub fn open(path: PathBuf) -> Result<Self, RepositoryError> {
        fs::create_dir_all(&path).map_err(|error| storage_error(&path, error))?;
        let lock_path = path.join(".lock");
        let lock = OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(&lock_path)
            .map_err(|error| storage_error(&lock_path, error))?;
        lock.try_lock()
            .map_err(|error| storage_error(&lock_path, error))?;
        Ok(Self { path, _lock: lock })
    }

    /// Once real accounts are configured, restarting without credentials is an error.
    pub fn keep_admin_mode(&self, configured: bool) -> Result<(), RepositoryError> {
        let marker = self.path.join(".configured-admin");
        if configured {
            OpenOptions::new()
                .create(true)
                .truncate(false)
                .write(true)
                .open(&marker)
                .and_then(|file| file.sync_all())
                .map_err(|error| storage_error(&marker, error))
        } else if marker
            .try_exists()
            .map_err(|error| storage_error(&marker, error))?
        {
            Err(RepositoryError::new(
                "set CANTINA_ADMIN_PASSWORD for this data directory",
            ))
        } else {
            Ok(())
        }
    }

    pub(super) fn load<T>(
        &self,
        name: &str,
        seed: &Snapshot<T>,
    ) -> Result<Snapshot<T>, RepositoryError>
    where
        T: Clone + DeserializeOwned,
    {
        let path = self.path.join(name);
        let records = match File::open(&path) {
            Ok(file) => serde_json::from_reader(BufReader::new(file))
                .map_err(|error| storage_error(&path, error))?,
            Err(error) if error.kind() == io::ErrorKind::NotFound => seed.lock()?.clone(),
            Err(error) => return Err(storage_error(&path, error)),
        };
        Ok(Snapshot {
            path: Some(path),
            records: Mutex::new(records),
        })
    }
}

pub(super) struct Snapshot<T> {
    path: Option<PathBuf>,
    records: Store<T>,
}

impl<T> Default for Snapshot<T> {
    fn default() -> Self {
        Self {
            path: None,
            records: Mutex::new(HashMap::new()),
        }
    }
}

impl<T> Snapshot<T> {
    pub fn lock(&self) -> Result<MutexGuard<'_, HashMap<String, T>>, RepositoryError> {
        lock_store(&self.records)
    }
}

impl<T: Serialize> Snapshot<T> {
    pub fn put(
        &self,
        records: &mut MutexGuard<'_, HashMap<String, T>>,
        id: String,
        value: T,
    ) -> Result<(), RepositoryError> {
        let previous = records.insert(id.clone(), value);
        if let Some(path) = &self.path
            && let Err(error) = write_snapshot(path, &**records)
        {
            if let Some(previous) = previous {
                records.insert(id, previous);
            } else {
                records.remove(&id);
            }
            return Err(storage_error(path, error));
        }
        Ok(())
    }
}

fn write_snapshot(path: &Path, data: &impl Serialize) -> io::Result<()> {
    let temporary = path.with_extension("json.tmp");
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&temporary)?;
    serde_json::to_writer(&mut file, data)?;
    file.sync_all()?;
    drop(file);
    fs::rename(&temporary, path)
}

fn storage_error(path: &Path, error: impl std::fmt::Display) -> RepositoryError {
    RepositoryError::new(format!("{}: {error}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reopen_recovers_saved_values() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().to_path_buf();
        let seed = Snapshot::<String>::default();
        {
            let directory = DataDirectory::open(path.clone()).unwrap();
            let snapshot = directory.load("records.json", &seed).unwrap();
            let mut records = snapshot.lock().unwrap();
            snapshot
                .put(&mut records, "product_1".into(), "Pão de mel".into())
                .unwrap();
        }
        let directory = DataDirectory::open(path).unwrap();
        let snapshot = directory.load("records.json", &seed).unwrap();
        assert_eq!(
            snapshot.lock().unwrap().get("product_1").unwrap(),
            "Pão de mel"
        );
    }

    #[test]
    fn failed_write_rolls_back_the_in_memory_value() {
        let temp = tempfile::tempdir().unwrap();
        let directory = DataDirectory::open(temp.path().to_path_buf()).unwrap();
        let snapshot = directory
            .load("records.json", &Snapshot::<String>::default())
            .unwrap();
        let mut records = snapshot.lock().unwrap();
        snapshot
            .put(&mut records, "existing".into(), "original".into())
            .unwrap();
        fs::create_dir(temp.path().join("records.json.tmp")).unwrap();

        assert!(
            snapshot
                .put(&mut records, "existing".into(), "updated".into())
                .is_err()
        );
        assert_eq!(records.get("existing").unwrap(), "original");
    }
}
