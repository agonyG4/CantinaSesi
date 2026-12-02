//! Repository adapters with in-memory reads and optional on-disk snapshots.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use secrecy::SecretString;

use cantina_application::ports::{
    CatalogWriteError, CategoryRepository, OrderRepository, PasswordService, ProductRepository,
    RepositoryError, UserRepository,
};
use cantina_core::catalog::{Category, CategoryId, Product, ProductId};
use cantina_core::orders::{Order, OrderId, OrderStatus};
use cantina_core::users::{User, UserId, UserRole, UserStatus};

use super::snapshot::{DataDirectory, Snapshot};
use super::{
    InMemoryCredentialRepository, InMemorySessionRepository, Store, StudentAccounts, lock_store,
};

/// In-memory adapter for the `UserRepository` port.
pub struct InMemoryUserRepository {
    users: Store<User>,
    pub(super) students: Arc<StudentAccounts>,
}

impl InMemoryUserRepository {
    /// Creates an empty in-memory user repository.
    pub fn new() -> Self {
        Self::with_students(Arc::default())
    }

    pub(super) fn with_students(students: Arc<StudentAccounts>) -> Self {
        Self {
            users: Mutex::new(HashMap::new()),
            students,
        }
    }

    /// Inserts or replaces a user.
    pub fn insert(&self, user: User) -> Result<(), RepositoryError> {
        lock_store(&self.users)?.insert(user.id().as_str().to_string(), user);
        Ok(())
    }
}

impl Default for InMemoryUserRepository {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl UserRepository for InMemoryUserRepository {
    async fn find_user_by_id(&self, id: &UserId) -> Result<Option<User>, RepositoryError> {
        let user = lock_store(&self.users)?.get(id.as_str()).cloned();
        match user {
            Some(user) => Ok(Some(user)),
            None => self.students.find_user(id),
        }
    }

    async fn find_user_by_email(&self, email: &str) -> Result<Option<User>, RepositoryError> {
        let user = lock_store(&self.users)?
            .values()
            .find(|user| user.email() == email)
            .cloned();
        match user {
            Some(user) => Ok(Some(user)),
            None => self.students.find_by_email(email),
        }
    }
}

/// In-memory adapter for the `ProductRepository` port.
pub struct InMemoryProductRepository {
    products: Snapshot<Product>,
}

impl InMemoryProductRepository {
    /// Creates an empty in-memory product repository.
    pub fn new() -> Self {
        Self {
            products: Snapshot::default(),
        }
    }

    /// Inserts or replaces a product.
    pub fn insert(&self, product: Product) -> Result<(), RepositoryError> {
        let mut records = self.products.lock()?;
        self.products
            .put(&mut records, product.id().as_str().to_string(), product)
    }
}

impl Default for InMemoryProductRepository {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl ProductRepository for InMemoryProductRepository {
    async fn find_product_by_id(&self, id: &ProductId) -> Result<Option<Product>, RepositoryError> {
        Ok(self.products.lock()?.get(id.as_str()).cloned())
    }

    async fn list_products(&self) -> Result<Vec<Product>, RepositoryError> {
        Ok(self.products.lock()?.values().cloned().collect())
    }

    async fn create_product(&self, product: Product) -> Result<(), CatalogWriteError> {
        let mut products = self
            .products
            .lock()
            .map_err(|_| CatalogWriteError::Internal("product store lock poisoned".to_string()))?;
        if products.contains_key(product.id().as_str()) {
            return Err(CatalogWriteError::IdentifierConflict);
        }
        self.products
            .put(&mut products, product.id().as_str().to_string(), product)
            .map_err(|error| CatalogWriteError::Internal(error.to_string()))
    }

    async fn update_product(&self, product: Product) -> Result<(), CatalogWriteError> {
        let mut products = self
            .products
            .lock()
            .map_err(|_| CatalogWriteError::Internal("product store lock poisoned".to_string()))?;
        if !products.contains_key(product.id().as_str()) {
            return Err(CatalogWriteError::NotFound);
        }
        self.products
            .put(&mut products, product.id().as_str().to_string(), product)
            .map_err(|error| CatalogWriteError::Internal(error.to_string()))
    }
}

/// In-memory adapter for the `CategoryRepository` port.
pub struct InMemoryCategoryRepository {
    categories: Snapshot<Category>,
}

impl InMemoryCategoryRepository {
    /// Creates an empty in-memory category repository.
    pub fn new() -> Self {
        Self {
            categories: Snapshot::default(),
        }
    }

    /// Inserts or replaces a category.
    pub fn insert(&self, category: Category) -> Result<(), RepositoryError> {
        let mut records = self.categories.lock()?;
        self.categories
            .put(&mut records, category.id().as_str().to_string(), category)
    }
}

impl Default for InMemoryCategoryRepository {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl CategoryRepository for InMemoryCategoryRepository {
    async fn find_category_by_id(
        &self,
        id: &CategoryId,
    ) -> Result<Option<Category>, RepositoryError> {
        Ok(self.categories.lock()?.get(id.as_str()).cloned())
    }

    async fn list_categories(&self) -> Result<Vec<Category>, RepositoryError> {
        Ok(self.categories.lock()?.values().cloned().collect())
    }

    async fn create_category(&self, category: Category) -> Result<(), CatalogWriteError> {
        let mut categories = self
            .categories
            .lock()
            .map_err(|_| CatalogWriteError::Internal("category store lock poisoned".to_string()))?;
        if categories.contains_key(category.id().as_str()) {
            return Err(CatalogWriteError::IdentifierConflict);
        }
        if categories
            .values()
            .any(|c| c.normalized_name() == category.normalized_name())
        {
            return Err(CatalogWriteError::NameConflict);
        }
        self.categories
            .put(
                &mut categories,
                category.id().as_str().to_string(),
                category,
            )
            .map_err(|error| CatalogWriteError::Internal(error.to_string()))
    }

    async fn update_category(&self, category: Category) -> Result<(), CatalogWriteError> {
        let mut categories = self
            .categories
            .lock()
            .map_err(|_| CatalogWriteError::Internal("category store lock poisoned".to_string()))?;
        if !categories.contains_key(category.id().as_str()) {
            return Err(CatalogWriteError::NotFound);
        }
        let conflict = categories
            .values()
            .any(|c| c.id() != category.id() && c.normalized_name() == category.normalized_name());
        if conflict {
            return Err(CatalogWriteError::NameConflict);
        }
        self.categories
            .put(
                &mut categories,
                category.id().as_str().to_string(),
                category,
            )
            .map_err(|error| CatalogWriteError::Internal(error.to_string()))
    }
}

/// In-memory adapter for the `OrderRepository` port.
pub struct InMemoryOrderRepository {
    orders: Snapshot<Order>,
}

impl InMemoryOrderRepository {
    /// Creates an empty in-memory order repository.
    pub fn new() -> Self {
        Self {
            orders: Snapshot::default(),
        }
    }

    /// Inserts or replaces an order.
    pub fn insert(&self, order: Order) -> Result<(), RepositoryError> {
        let mut records = self.orders.lock()?;
        self.orders
            .put(&mut records, order.id().as_str().to_string(), order)
    }
}

impl Default for InMemoryOrderRepository {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl OrderRepository for InMemoryOrderRepository {
    async fn save_order(&self, order: &Order) -> Result<(), RepositoryError> {
        self.insert(order.clone())
    }

    async fn find_order_by_id(&self, id: &OrderId) -> Result<Option<Order>, RepositoryError> {
        Ok(self.orders.lock()?.get(id.as_str()).cloned())
    }

    async fn list_orders_for_student(
        &self,
        student_id: &UserId,
    ) -> Result<Vec<Order>, RepositoryError> {
        Ok(self
            .orders
            .lock()?
            .values()
            .filter(|order| order.student_id() == student_id)
            .cloned()
            .collect())
    }

    async fn list_active_canteen_orders(&self) -> Result<Vec<Order>, RepositoryError> {
        Ok(self
            .orders
            .lock()?
            .values()
            .filter(|order| order.status().is_active())
            .cloned()
            .collect())
    }

    async fn list_delivered_orders(&self) -> Result<Vec<Order>, RepositoryError> {
        Ok(self
            .orders
            .lock()?
            .values()
            .filter(|order| order.status() == OrderStatus::Delivered)
            .cloned()
            .collect())
    }

    async fn list_closed_canteen_orders(
        &self,
        since: std::time::SystemTime,
    ) -> Result<Vec<Order>, RepositoryError> {
        Ok(self
            .orders
            .lock()?
            .values()
            .filter(|order| {
                !order.status().is_active()
                    && order.closed_at().unwrap_or_else(|| order.created_at()) >= since
            })
            .cloned()
            .collect())
    }
}

/// All in-memory repositories wired together for composition and tests.
#[derive(Clone)]
pub struct InMemoryRepositories {
    pub users: Arc<InMemoryUserRepository>,
    pub credentials: Arc<InMemoryCredentialRepository>,
    pub sessions: Arc<InMemorySessionRepository>,
    pub products: Arc<InMemoryProductRepository>,
    pub categories: Arc<InMemoryCategoryRepository>,
    pub orders: Arc<InMemoryOrderRepository>,
    pub students: Arc<StudentAccounts>,
}

impl InMemoryRepositories {
    /// Creates empty repositories.
    pub fn new() -> Self {
        let students = Arc::new(StudentAccounts::default());
        Self {
            users: Arc::new(InMemoryUserRepository::with_students(students.clone())),
            credentials: Arc::new(InMemoryCredentialRepository::with_students(
                students.clone(),
            )),
            sessions: Arc::new(InMemorySessionRepository::new()),
            products: Arc::new(InMemoryProductRepository::new()),
            categories: Arc::new(InMemoryCategoryRepository::new()),
            orders: Arc::new(InMemoryOrderRepository::new()),
            students,
        }
    }

    /// Creates repositories pre-loaded with a demonstration catalog and demo
    /// accounts.
    ///
    /// Demo users are development-only, clearly labeled in the documentation,
    /// and their passwords are hashed exactly once at seed time with the real
    /// Argon2id adapter. Never deploy these accounts.
    pub async fn with_seed_data() -> Result<Self, RepositoryError> {
        Self::seed(None).await
    }

    /// Seeds the catalog and configures a single administrative account.
    pub async fn with_admin(
        email: String,
        password: SecretString,
    ) -> Result<Self, RepositoryError> {
        use secrecy::ExposeSecret;
        if !email.contains('@')
            || email.chars().any(char::is_whitespace)
            || !(12..=128).contains(&password.expose_secret().chars().count())
        {
            return Err(RepositoryError::new(
                "invalid admin email or password length (12 to 128 characters required)",
            ));
        }
        Self::seed(Some((email, password))).await
    }

    async fn seed(admin: Option<(String, SecretString)>) -> Result<Self, RepositoryError> {
        let repos = Self::new();

        repos
            .categories
            .insert(seed_category("category_snacks", "Snacks"))?;
        repos
            .categories
            .insert(seed_category("category_drinks", "Drinks"))?;
        repos
            .categories
            .insert(seed_category("category_bakery", "Bakery"))?;
        repos
            .categories
            .insert(seed_category("category_sweets", "Sweets"))?;
        repos
            .categories
            .insert(seed_category("category_healthy", "Healthy"))?;

        for (id, name, description, price, category, available) in [
            (
                "product_hamburgao_duplo",
                "Hamburgão duplo",
                "Pão macio, dois hambúrgueres, queijo e molho da casa.",
                900,
                "category_snacks",
                true,
            ),
            (
                "product_coxinha",
                "Coxinha de frango",
                "Massa crocante com recheio cremoso de frango.",
                650,
                "category_snacks",
                true,
            ),
            (
                "product_pao_de_queijo",
                "Pão de queijo",
                "Porção quentinha com aquele sabor mineiro.",
                450,
                "category_bakery",
                true,
            ),
            (
                "product_pastel",
                "Pastel de carne",
                "Pastel sequinho recheado com carne temperada, temporariamente indisponível.",
                700,
                "category_snacks",
                false,
            ),
            (
                "product_misto_quente",
                "Misto quente",
                "Pão tostado com presunto e queijo derretido.",
                600,
                "category_snacks",
                true,
            ),
            (
                "product_tapioca",
                "Tapioca de queijo",
                "Tapioca preparada na hora com queijo branco.",
                550,
                "category_snacks",
                true,
            ),
            (
                "product_suco_laranja",
                "Suco de laranja",
                "Suco natural gelado, 300 ml.",
                400,
                "category_drinks",
                true,
            ),
            (
                "product_suco_goiaba",
                "Suco de goiaba",
                "Bebida de goiaba gelada, 300 ml.",
                400,
                "category_drinks",
                true,
            ),
            (
                "product_agua_mineral",
                "Água mineral",
                "Garrafa de 500 ml sem gás.",
                300,
                "category_drinks",
                true,
            ),
            (
                "product_achocolatado",
                "Achocolatado",
                "Bebida láctea de chocolate, 200 ml.",
                350,
                "category_drinks",
                true,
            ),
            (
                "product_bolo_cenoura",
                "Bolo de cenoura",
                "Fatia fofinha com cobertura de chocolate.",
                500,
                "category_sweets",
                true,
            ),
            (
                "product_brigadeiro",
                "Brigadeiro",
                "Doce brasileiro de chocolate com granulado.",
                250,
                "category_sweets",
                true,
            ),
            (
                "product_salada_frutas",
                "Salada de frutas",
                "Mix gelado de frutas da estação.",
                550,
                "category_healthy",
                true,
            ),
            (
                "product_sanduiche_natural",
                "Sanduíche natural",
                "Pão integral, frango, queijo, tomate e salada.",
                700,
                "category_healthy",
                true,
            ),
        ] {
            repos.products.insert(seed_product(
                id,
                name,
                description,
                price,
                category,
                available,
            ))?;
        }

        if let Some((email, password)) = admin {
            repos
                .insert_account(
                    "user_admin_1",
                    "Administração da cantina",
                    &email,
                    UserRole::Admin,
                    UserStatus::Active,
                    password,
                )
                .await?;
            return Ok(repos);
        }
        repos
            .insert_demo_user(
                "user_student_1",
                "Ana Souza",
                "ana@example.com",
                UserRole::Student,
                UserStatus::Active,
                "StudentDemo!2026",
            )
            .await?;
        repos
            .insert_demo_user(
                "user_canteen_1",
                "Maria Canteen",
                "cantina@example.com",
                UserRole::Canteen,
                UserStatus::Active,
                "CanteenDemo!2026",
            )
            .await?;
        repos
            .insert_demo_user(
                "user_admin_1",
                "Admin Root",
                "admin@example.com",
                UserRole::Admin,
                UserStatus::Active,
                "AdminDemo!2026",
            )
            .await?;
        repos
            .insert_demo_user(
                "user_inactive_1",
                "Inactive Student",
                "inactive@example.com",
                UserRole::Student,
                UserStatus::Inactive,
                "InactiveDemo!2026",
            )
            .await?;

        Ok(repos)
    }

    /// Reopens saved catalog and orders, using this bundle's seed for missing files.
    pub fn persist(mut self, directory: &DataDirectory) -> Result<Self, RepositoryError> {
        self.products = Arc::new(InMemoryProductRepository {
            products: directory.load("products.json", &self.products.products)?,
        });
        self.categories = Arc::new(InMemoryCategoryRepository {
            categories: directory.load("categories.json", &self.categories.categories)?,
        });
        self.orders = Arc::new(InMemoryOrderRepository {
            orders: directory.load("orders.json", &self.orders.orders)?,
        });
        let students = Arc::new(StudentAccounts::load(directory)?);
        Arc::get_mut(&mut self.users)
            .ok_or_else(|| {
                RepositoryError::new("users must be configured before sharing repositories")
            })?
            .students = students.clone();
        Arc::get_mut(&mut self.credentials)
            .ok_or_else(|| {
                RepositoryError::new("credentials must be configured before sharing repositories")
            })?
            .students = students.clone();
        self.students = students;
        Ok(self)
    }

    /// Inserts a demo user and hashes its password once at seed time.
    async fn insert_demo_user(
        &self,
        id: &str,
        name: &str,
        email: &str,
        role: UserRole,
        status: UserStatus,
        password: &str,
    ) -> Result<(), RepositoryError> {
        self.insert_account(id, name, email, role, status, SecretString::from(password))
            .await
    }

    async fn insert_account(
        &self,
        id: &str,
        name: &str,
        email: &str,
        role: UserRole,
        status: UserStatus,
        password: SecretString,
    ) -> Result<(), RepositoryError> {
        let passwords = crate::security::passwords::Argon2PasswordService::new();
        let hash = passwords
            .hash_password(password)
            .await
            .map_err(|_| RepositoryError::new("failed to hash seed account password"))?;
        self.users
            .insert(User::new(UserId::new(id), name, email, role, status))?;
        self.credentials.insert(&UserId::new(id), hash)?;
        Ok(())
    }
}

impl Default for InMemoryRepositories {
    fn default() -> Self {
        Self::new()
    }
}

/// Builds a valid seeded product, mapping validation errors onto storage
/// errors (seed data is known to be valid).
fn seed_product(
    id: &str,
    name: &str,
    description: &str,
    price: u64,
    category: &str,
    available: bool,
) -> Product {
    Product::new(
        ProductId::new(id),
        name,
        description,
        price,
        CategoryId::new(category),
        available,
    )
    .expect("seed product data must be valid")
}

/// Builds a valid seeded category.
fn seed_category(id: &str, name: &str) -> Category {
    Category::new(CategoryId::new(id), name).expect("seed category data must be valid")
}

#[cfg(test)]
mod tests {
    use cantina_application::ports::{CategoryRepository, ProductRepository, UserRepository};
    use cantina_core::users::{User, UserId, UserRole, UserStatus};

    use super::{InMemoryRepositories, seed_category, seed_product};

    #[tokio::test]
    async fn seeded_repositories_expose_demo_data() {
        let repos = InMemoryRepositories::with_seed_data()
            .await
            .expect("seed repositories");
        assert!(
            repos
                .products
                .insert(seed_product("product_x", "X", "X", 100, "category_x", true))
                .is_ok()
        );
        assert!(
            repos
                .categories
                .insert(seed_category("category_x", "X"))
                .is_ok()
        );
        assert!(
            repos
                .users
                .insert(User::new(
                    UserId::new("user_x"),
                    "X",
                    "x@example.com",
                    UserRole::Student,
                    UserStatus::Active,
                ))
                .is_ok()
        );
    }

    #[tokio::test]
    async fn seed_data_covers_available_and_unavailable_products() {
        let repos = InMemoryRepositories::with_seed_data()
            .await
            .expect("seed repositories");
        let (mut available, mut unavailable) = (0u32, 0u32);
        for product in repos.products.list_products().await.expect("list products") {
            if product.is_available() {
                available += 1;
            } else {
                unavailable += 1;
            }
        }
        assert!(available >= 3, "expected at least 3 available products");
        assert!(unavailable >= 1, "expected at least 1 unavailable product");
    }

    #[tokio::test]
    async fn seed_categories_cover_at_least_two_entries() {
        let repos = InMemoryRepositories::with_seed_data()
            .await
            .expect("seed repositories");
        let categories = repos
            .categories
            .list_categories()
            .await
            .expect("list categories");
        assert!(categories.len() >= 2);
    }

    #[tokio::test]
    async fn seed_exposes_demo_users_with_credentials() {
        let repos = InMemoryRepositories::with_seed_data()
            .await
            .expect("seed repositories");

        let ana = repos
            .users
            .find_user_by_email("ana@example.com")
            .await
            .expect("find user")
            .expect("ana must be seeded");
        assert_eq!(ana.name(), "Ana Souza");
        assert_eq!(ana.role(), UserRole::Student);
        assert!(ana.is_active());

        let inactive = repos
            .users
            .find_user_by_email("inactive@example.com")
            .await
            .expect("find user")
            .expect("inactive user must be seeded");
        assert!(!inactive.is_active());

        let found = repos
            .users
            .find_user_by_email("cantina@example.com")
            .await
            .expect("find user");
        assert!(found.is_some(), "canteen demo user must exist");
    }
}
