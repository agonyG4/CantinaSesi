//! Order use cases: `CreateOrder`, `GetOrder`, `ListStudentOrders`,
//! `ListCanteenOrders`, `ChangeOrderStatus`.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use tokio::sync::Mutex;

use cantina_core::auth::Principal;
use cantina_core::catalog::ProductId;
use cantina_core::orders::{Order, OrderId, OrderItem, OrderStatus, PaymentMethod, PickupCode};
use cantina_core::users::{StudentKind, UserId, UserRole, UserStatus};

use crate::auth::AuthorizationService;
use crate::error::ApplicationError;
use crate::ports::{
    Clock, IdGenerator, OrderRepository, PickupCodeGenerator, ProductRepository, UserRepository,
};
use crate::registration::StudentRegistrationRepository;

/// Input line of a [`CreateOrderCommand`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrderItemInput {
    pub product_id: ProductId,
    pub quantity: u32,
}

/// Command for the `CreateOrder` use case.
///
/// The student identity comes from the authenticated principal or verified guardian link.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreateOrderCommand {
    pub items: Vec<OrderItemInput>,
    pub payment_method: PaymentMethod,
}

/// Application representation of an [`OrderItem`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrderItemDto {
    pub product_id: ProductId,
    pub product_name: String,
    pub unit_price: u64,
    pub quantity: u32,
}

impl From<&OrderItem> for OrderItemDto {
    fn from(item: &OrderItem) -> Self {
        Self {
            product_id: item.product_id.clone(),
            product_name: item.product_name.clone(),
            unit_price: item.unit_price,
            quantity: item.quantity,
        }
    }
}

/// Application representation of an [`Order`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrderDto {
    pub id: OrderId,
    pub student_id: UserId,
    /// Display name of the student, when the caller may see it.
    pub student_name: Option<String>,
    pub status: OrderStatus,
    /// Total in minor units.
    pub total: u64,
    pub pickup_code: PickupCode,
    pub items: Vec<OrderItemDto>,
    pub payment_method: PaymentMethod,
    pub payment_verified: bool,
    pub created_at: SystemTime,
    pub closed_at: Option<SystemTime>,
}

impl From<&Order> for OrderDto {
    fn from(order: &Order) -> Self {
        Self {
            id: order.id().clone(),
            student_id: order.student_id().clone(),
            student_name: None,
            status: order.status(),
            total: order.total(),
            pickup_code: order.pickup_code().clone(),
            items: order.items().iter().map(OrderItemDto::from).collect(),
            payment_method: order.payment_method(),
            payment_verified: order.payment_verified(),
            created_at: order.created_at(),
            closed_at: order.closed_at(),
        }
    }
}

impl From<Order> for OrderDto {
    fn from(order: Order) -> Self {
        Self::from(&order)
    }
}

/// Folds a name for accent-insensitive, spacing-insensitive matching.
fn normalize_name(value: &str) -> String {
    value
        .chars()
        .flat_map(char::to_lowercase)
        .map(|ch| match ch {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            other => other,
        })
        .filter(|ch| ch.is_alphanumeric())
        .collect()
}

/// Coordinates order use cases.
pub struct OrderService {
    orders: Arc<dyn OrderRepository>,
    products: Arc<dyn ProductRepository>,
    users: Arc<dyn UserRepository>,
    ids: Arc<dyn IdGenerator>,
    pickup_codes: Arc<dyn PickupCodeGenerator>,
    clock: Arc<dyn Clock>,
    status_changes: Mutex<()>,
    pickup_attempts: Mutex<HashMap<UserId, (Instant, u8)>>,
    family_accounts: Option<Arc<dyn StudentRegistrationRepository>>,
}

impl OrderService {
    /// Creates the service with its repositories and generators.
    pub fn new(
        orders: Arc<dyn OrderRepository>,
        products: Arc<dyn ProductRepository>,
        users: Arc<dyn UserRepository>,
        ids: Arc<dyn IdGenerator>,
        pickup_codes: Arc<dyn PickupCodeGenerator>,
        clock: Arc<dyn Clock>,
    ) -> Self {
        Self {
            orders,
            products,
            users,
            ids,
            pickup_codes,
            clock,
            status_changes: Mutex::new(()),
            pickup_attempts: Mutex::default(),
            family_accounts: None,
        }
    }

    /// Enables guardian orders using the same confirmed account links as authentication.
    pub fn with_family_accounts(
        mut self,
        accounts: Arc<dyn StudentRegistrationRepository>,
    ) -> Self {
        self.family_accounts = Some(accounts);
        self
    }

    async fn order_student(&self, principal: &Principal) -> Result<UserId, ApplicationError> {
        match principal.role() {
            UserRole::Student | UserRole::Admin => Ok(principal.user_id().clone()),
            UserRole::Guardian => {
                let accounts = self
                    .family_accounts
                    .as_ref()
                    .ok_or(ApplicationError::Forbidden)?;
                let link = accounts
                    .linked_student(principal.user_id())
                    .await?
                    .ok_or(ApplicationError::Forbidden)?;
                let child = self
                    .users
                    .find_user_by_id(&link.user_id)
                    .await?
                    .filter(|user| {
                        user.role() == UserRole::Student && user.status() == UserStatus::Active
                    })
                    .ok_or(ApplicationError::Forbidden)?;
                Ok(child.id().clone())
            }
            _ => Err(ApplicationError::Forbidden),
        }
    }

    /// Adds the student display name to an order, when it can be resolved.
    ///
    /// Enrichment is best effort: a user lookup failure must not hide the
    /// order from the cafeteria staff.
    async fn with_student_name(&self, mut dto: OrderDto) -> OrderDto {
        if let Ok(Some(user)) = self.users.find_user_by_id(&dto.student_id).await {
            dto.student_name = Some(user.name().to_string());
        }
        dto
    }

    /// `CreateOrder` use case.
    ///
    /// A student, an administrator or a linked guardian may order. Validates
    /// the command, resolves products against the catalog and persists a new
    /// order ready for pickup.
    pub async fn create_order(
        &self,
        principal: &Principal,
        command: CreateOrderCommand,
    ) -> Result<OrderDto, ApplicationError> {
        let student_id = self.order_student(principal).await?;

        if command.items.is_empty() {
            return Err(ApplicationError::EmptyOrder);
        }

        let mut items = Vec::with_capacity(command.items.len());
        for item in command.items {
            if item.quantity == 0 {
                return Err(ApplicationError::InvalidQuantity);
            }
            let product = self
                .products
                .find_product_by_id(&item.product_id)
                .await?
                .filter(|product| product.is_available())
                .ok_or_else(|| ApplicationError::ProductUnavailable {
                    product_id: item.product_id.to_string(),
                })?;
            items.push(OrderItem::new(
                product.id().clone(),
                product.name().to_string(),
                product.price(),
                item.quantity,
            ));
        }

        let order = Order::new(
            self.ids.new_order_id(),
            student_id,
            items,
            self.pickup_codes.generate(),
            self.clock.now(),
        )?
        .with_payment_method(command.payment_method)
        .with_guardian(
            (principal.role() == UserRole::Guardian).then(|| principal.user_id().clone()),
        );
        self.orders.save_order(&order).await?;
        Ok(order.into())
    }

    /// Ranks available products by units sold in completed orders.
    pub async fn popular_products(&self) -> Result<Vec<ProductId>, ApplicationError> {
        let mut quantities = HashMap::<ProductId, u64>::new();
        for order in self.orders.list_delivered_orders().await? {
            for item in order.items() {
                *quantities.entry(item.product_id.clone()).or_default() += u64::from(item.quantity);
            }
        }

        let mut ranked: Vec<_> = self
            .products
            .list_products()
            .await?
            .into_iter()
            .filter(|product| product.is_available())
            .filter_map(|product| {
                let id = product.id();
                quantities.get(id).map(|quantity| (id.clone(), *quantity))
            })
            .collect();
        ranked.sort_unstable_by(|(left_id, left), (right_id, right)| {
            right
                .cmp(left)
                .then_with(|| left_id.as_str().cmp(right_id.as_str()))
        });
        Ok(ranked.into_iter().take(8).map(|(id, _)| id).collect())
    }

    /// `GetOrder` use case.
    ///
    /// Students may read their own orders. Canteen staff and admins may read
    /// any order. A student asking for someone else's order receives the same
    /// not-found error as an unknown id, so the route does not enumerate IDs.
    pub async fn get_order(
        &self,
        principal: &Principal,
        id: OrderId,
    ) -> Result<OrderDto, ApplicationError> {
        let order =
            self.orders
                .find_order_by_id(&id)
                .await?
                .ok_or_else(|| ApplicationError::NotFound {
                    resource: "order",
                    id: id.to_string(),
                })?;

        let is_owner =
            principal.role() == UserRole::Student && order.student_id() == principal.user_id();
        let is_guardian = principal.role() == UserRole::Guardian
            && order.guardian_id() == Some(principal.user_id())
            && self
                .order_student(principal)
                .await
                .is_ok_and(|id| &id == order.student_id());
        let is_admin = principal.role() == UserRole::Admin;
        if !is_owner && !is_admin && !is_guardian {
            return Err(ApplicationError::NotFound {
                resource: "order",
                id: id.to_string(),
            });
        }

        Ok(order.into())
    }

    /// `ListStudentOrders` use case.
    ///
    /// Students and administrators see their own orders; guardians only see
    /// orders they submitted.
    pub async fn list_student_orders(
        &self,
        principal: &Principal,
    ) -> Result<Vec<OrderDto>, ApplicationError> {
        let student_id = self.order_student(principal).await?;
        let mut orders = self.orders.list_orders_for_student(&student_id).await?;
        if principal.role() == UserRole::Guardian {
            orders.retain(|order| order.guardian_id() == Some(principal.user_id()));
        }
        // Newest first, so the student history always starts with the order
        // they are tracking. Ids break ties when the clock has no resolution.
        orders.sort_by(|left, right| {
            right
                .created_at()
                .cmp(&left.created_at())
                .then_with(|| left.id().as_str().cmp(right.id().as_str()))
        });
        Ok(orders.into_iter().map(Into::into).collect())
    }

    async fn authorize_pickup(&self, principal: &Principal) -> Result<(), ApplicationError> {
        AuthorizationService::require_any_role(principal, &[UserRole::Canteen, UserRole::Admin])?;
        let now = Instant::now();
        let mut attempts = self.pickup_attempts.lock().await;
        attempts.retain(|_, (start, _)| now.duration_since(*start) < Duration::from_secs(60));
        let (_, used) = attempts
            .entry(principal.user_id().clone())
            .or_insert((now, 0));
        if *used >= 48 {
            return Err(ApplicationError::PickupRateLimited);
        }
        *used += 1;
        Ok(())
    }

    async fn ready_order_for_code(&self, code: &str) -> Result<Order, ApplicationError> {
        if code.len() > 32 {
            return Err(ApplicationError::PickupNotFound);
        }
        let code: String = code
            .chars()
            .filter(|ch| !ch.is_ascii_whitespace())
            .collect();
        if !matches!(code.len(), 4 | 6) || !code.bytes().all(|ch| ch.is_ascii_alphanumeric()) {
            return Err(ApplicationError::PickupNotFound);
        }
        let mut matches = self
            .orders
            .list_active_canteen_orders()
            .await?
            .into_iter()
            .filter(|order| {
                order.status() == OrderStatus::Ready
                    && order.pickup_code().as_str().eq_ignore_ascii_case(&code)
            });
        let order = matches.next().ok_or(ApplicationError::PickupNotFound)?;
        if matches.next().is_some() {
            // Never return arbitrary private details when two codes collide.
            return Err(ApplicationError::PickupNotFound);
        }
        Ok(order)
    }

    pub async fn lookup_pickup(
        &self,
        principal: &Principal,
        code: &str,
    ) -> Result<OrderDto, ApplicationError> {
        self.authorize_pickup(principal).await?;
        let order = self.ready_order_for_code(code).await?;
        Ok(self.with_student_name(order.into()).await)
    }

    /// Finds ready orders for children whose name matches the given text.
    ///
    /// Young children often cannot present a pickup code, so counter staff can
    /// search by name. Only orders from accounts marked as children are
    /// returned, and the search never exposes closed orders.
    pub async fn search_child_pickup(
        &self,
        principal: &Principal,
        name: &str,
    ) -> Result<Vec<OrderDto>, ApplicationError> {
        self.authorize_pickup(principal).await?;
        let term = normalize_name(name);
        if term.chars().count() < 2 {
            return Ok(Vec::new());
        }
        let accounts = self
            .family_accounts
            .as_ref()
            .ok_or(ApplicationError::Forbidden)?;
        let mut matches = Vec::new();
        for order in self.orders.list_active_canteen_orders().await? {
            if order.status() != OrderStatus::Ready {
                continue;
            }
            let kind = accounts.student_kind(order.student_id()).await?;
            if kind != Some(StudentKind::Child) {
                continue;
            }
            let Some(student) = self.users.find_user_by_id(order.student_id()).await? else {
                continue;
            };
            if !normalize_name(student.name()).contains(&term) {
                continue;
            }
            matches.push((student.name().to_owned(), order));
        }
        matches.sort_by(|(left_name, left), (right_name, right)| {
            left_name
                .cmp(right_name)
                .then_with(|| left.created_at().cmp(&right.created_at()))
                .then_with(|| left.id().as_str().cmp(right.id().as_str()))
        });
        let mut items = Vec::with_capacity(matches.len().min(20));
        for (_, order) in matches.into_iter().take(20) {
            items.push(self.with_student_name(order.into()).await);
        }
        Ok(items)
    }

    pub async fn deliver_pickup(
        &self,
        principal: &Principal,
        code: &str,
        payment_verified: bool,
    ) -> Result<OrderDto, ApplicationError> {
        self.authorize_pickup(principal).await?;
        let guard = self.status_changes.lock().await;
        let mut order = self.ready_order_for_code(code).await?;
        if matches!(
            order.payment_method(),
            PaymentMethod::Pix | PaymentMethod::PixQr
        ) && !order.payment_verified()
            && !payment_verified
        {
            return Err(ApplicationError::PickupPaymentRequired);
        }
        order.change_status_at(OrderStatus::Delivered, self.clock.now())?;
        if payment_verified {
            order.verify_payment();
        }
        self.orders.save_order(&order).await?;
        drop(guard);
        Ok(self.with_student_name(order.into()).await)
    }

    /// `ListCanteenOrders` use case.
    pub async fn list_canteen_orders(
        &self,
        principal: &Principal,
    ) -> Result<Vec<OrderDto>, ApplicationError> {
        self.list_canteen_board(principal, None).await
    }

    /// Lists the active queue and, when requested, recent completed orders.
    pub async fn list_canteen_board(
        &self,
        principal: &Principal,
        closed_since: Option<SystemTime>,
    ) -> Result<Vec<OrderDto>, ApplicationError> {
        AuthorizationService::require_any_role(principal, &[UserRole::Canteen, UserRole::Admin])?;
        let mut orders = self.orders.list_active_canteen_orders().await?;
        // The board is a queue: the oldest order appears first.
        orders.sort_by(|left, right| {
            left.created_at()
                .cmp(&right.created_at())
                .then_with(|| left.id().as_str().cmp(right.id().as_str()))
        });
        if let Some(since) = closed_since {
            let mut closed = self.orders.list_closed_canteen_orders(since).await?;
            closed.sort_by(|left, right| {
                right
                    .closed_at()
                    .unwrap_or_else(|| right.created_at())
                    .cmp(&left.closed_at().unwrap_or_else(|| left.created_at()))
                    .then_with(|| left.id().as_str().cmp(right.id().as_str()))
            });
            orders.extend(closed);
        }
        let mut items = Vec::with_capacity(orders.len());
        for order in orders {
            items.push(self.with_student_name(order.into()).await);
        }
        Ok(items)
    }

    /// `ChangeOrderStatus` use case.
    ///
    /// Only canteen staff and admins may move an order along the state
    /// machine; the domain rejects illegal transitions.
    pub async fn change_status(
        &self,
        principal: &Principal,
        id: OrderId,
        target: OrderStatus,
    ) -> Result<OrderDto, ApplicationError> {
        self.change_status_with_payment(principal, id, target, false)
            .await
    }

    /// Advances the order and records staff verification in the same write.
    pub async fn change_status_with_payment(
        &self,
        principal: &Principal,
        id: OrderId,
        target: OrderStatus,
        payment_verified: bool,
    ) -> Result<OrderDto, ApplicationError> {
        AuthorizationService::require_any_role(principal, &[UserRole::Canteen, UserRole::Admin])?;
        let guard = self.status_changes.lock().await;
        let mut order =
            self.orders
                .find_order_by_id(&id)
                .await?
                .ok_or_else(|| ApplicationError::NotFound {
                    resource: "order",
                    id: id.to_string(),
                })?;
        order.change_status_at(target, self.clock.now())?;
        if payment_verified && target == OrderStatus::Delivered {
            order.verify_payment();
        }
        self.orders.save_order(&order).await?;
        drop(guard);
        Ok(self.with_student_name(order.into()).await)
    }
}
