//! Tests for the order use cases, driven entirely through the repository
//! ports and in-memory adapters.

#![cfg(test)]

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime};

use cantina_core::auth::Principal;
use cantina_core::catalog::{CategoryId, Product, ProductId};
use cantina_core::orders::{OrderId, OrderStatus, PickupCode};
use cantina_core::users::{User, UserId, UserRole, UserStatus};

use crate::error::ApplicationError;
use crate::orders::{CreateOrderCommand, OrderItemInput, OrderService};
use crate::ports::{Clock, IdGenerator, PickupCodeGenerator};
use crate::test_support::{MemOrderRepository, MemProductRepository, MemUserRepository};

/// Deterministic id generator for tests.
struct FixedIdGenerator;

impl IdGenerator for FixedIdGenerator {
    fn new_user_id(&self) -> UserId {
        UserId::new("user_1")
    }

    fn new_product_id(&self) -> ProductId {
        ProductId::new("product_1")
    }

    fn new_category_id(&self) -> CategoryId {
        CategoryId::new("category_1")
    }

    fn new_order_id(&self) -> OrderId {
        OrderId::new("order_1")
    }
}

/// Deterministic pickup code generator for tests.
struct FixedPickupCodeGenerator;

impl PickupCodeGenerator for FixedPickupCodeGenerator {
    fn generate(&self) -> PickupCode {
        PickupCode::new("A7F2")
    }
}

/// Ids that grow with every call, so tests can observe creation order.
#[derive(Default)]
struct SteppingIdGenerator {
    sequence: AtomicU64,
}

impl IdGenerator for SteppingIdGenerator {
    fn new_user_id(&self) -> UserId {
        UserId::new("user_1")
    }

    fn new_product_id(&self) -> ProductId {
        ProductId::new("product_1")
    }

    fn new_category_id(&self) -> CategoryId {
        CategoryId::new("category_1")
    }

    fn new_order_id(&self) -> OrderId {
        let next = self.sequence.fetch_add(1, Ordering::Relaxed) + 1;
        OrderId::new(format!("order_{next}"))
    }
}

/// Clock that advances one second on every read.
#[derive(Default)]
struct SteppingClock {
    tick: AtomicU64,
}

impl Clock for SteppingClock {
    fn now(&self) -> SystemTime {
        SystemTime::UNIX_EPOCH + Duration::from_secs(self.tick.fetch_add(1, Ordering::Relaxed))
    }
}

/// Fixed clock for tests.
struct FixedClock;

impl Clock for FixedClock {
    fn now(&self) -> SystemTime {
        SystemTime::UNIX_EPOCH
    }
}

fn available_product() -> Product {
    Product::new(
        ProductId::new("product_1"),
        "Coxinha",
        "Fried chicken pastry",
        500,
        CategoryId::new("category_1"),
        true,
    )
    .expect("test product must be valid")
}

fn unavailable_product() -> Product {
    Product::new(
        ProductId::new("product_2"),
        "Brigadeiro",
        "Chocolate sweet",
        300,
        CategoryId::new("category_1"),
        false,
    )
    .expect("test product must be valid")
}

fn build_service(
    orders: Arc<MemOrderRepository>,
    products: Arc<MemProductRepository>,
) -> OrderService {
    OrderService::new(
        orders,
        products,
        Arc::new(MemUserRepository::new()),
        Arc::new(FixedIdGenerator),
        Arc::new(FixedPickupCodeGenerator),
        Arc::new(FixedClock),
    )
}

/// Service backed by an empty order repository and a catalog with one
/// available product. Returns the service plus the repos for inspection.
fn seeded_service() -> (
    OrderService,
    Arc<MemOrderRepository>,
    Arc<MemProductRepository>,
) {
    let products = Arc::new(MemProductRepository::new());
    let orders = Arc::new(MemOrderRepository::new());
    products.insert(available_product());
    let service = build_service(Arc::clone(&orders), Arc::clone(&products));
    (service, orders, products)
}

/// The student who places orders in these tests.
fn student_principal() -> Principal {
    Principal::new(UserId::new("student_1"), UserRole::Student)
}

/// A second student, used to prove orders are private.
fn other_student_principal() -> Principal {
    Principal::new(UserId::new("student_2"), UserRole::Student)
}

/// Cafeteria staff, used to drive the canteen board.
fn canteen_principal() -> Principal {
    Principal::new(UserId::new("staff_1"), UserRole::Canteen)
}

fn order_command(items: Vec<OrderItemInput>) -> CreateOrderCommand {
    CreateOrderCommand {
        items,
        payment_method: Default::default(),
    }
}

#[tokio::test]
async fn creates_an_order_through_the_repository_ports() {
    let (service, orders, _) = seeded_service();
    let dto = service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_1"),
                quantity: 2,
            }]),
        )
        .await
        .unwrap();

    assert_eq!(dto.id.as_str(), "order_1");
    assert_eq!(dto.status, OrderStatus::Ready);
    assert_eq!(dto.total, 1000);
    assert_eq!(dto.pickup_code.as_str(), "A7F2");
    assert_eq!(dto.items.len(), 1);

    let stored = orders
        .order(&OrderId::new("order_1"))
        .expect("order persisted");
    assert_eq!(stored.total(), 1000);
}

#[tokio::test]
async fn rejects_unavailable_products() {
    let products = Arc::new(MemProductRepository::new());
    let orders = Arc::new(MemOrderRepository::new());
    products.insert(unavailable_product());

    let service = build_service(Arc::clone(&orders), Arc::clone(&products));
    let err = service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_2"),
                quantity: 1,
            }]),
        )
        .await
        .unwrap_err();

    assert!(matches!(
        err,
        ApplicationError::ProductUnavailable { ref product_id } if product_id == "product_2"
    ));
}

#[tokio::test]
async fn rejects_unknown_products() {
    let products = Arc::new(MemProductRepository::new());
    let orders = Arc::new(MemOrderRepository::new());

    let service = build_service(Arc::clone(&orders), Arc::clone(&products));
    let err = service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("missing"),
                quantity: 1,
            }]),
        )
        .await
        .unwrap_err();

    assert!(matches!(err, ApplicationError::ProductUnavailable { .. }));
}

#[tokio::test]
async fn rejects_invalid_quantities() {
    let (service, _, _) = seeded_service();
    let err = service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_1"),
                quantity: 0,
            }]),
        )
        .await
        .unwrap_err();

    assert!(matches!(err, ApplicationError::InvalidQuantity));
}

#[tokio::test]
async fn rejects_empty_orders() {
    let products = Arc::new(MemProductRepository::new());
    let orders = Arc::new(MemOrderRepository::new());

    let service = build_service(Arc::clone(&orders), Arc::clone(&products));
    let err = service
        .create_order(&student_principal(), order_command(vec![]))
        .await
        .unwrap_err();
    assert!(matches!(err, ApplicationError::EmptyOrder));
}

#[tokio::test]
async fn changes_status_through_valid_transitions() {
    let (service, _, _) = seeded_service();
    service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_1"),
                quantity: 1,
            }]),
        )
        .await
        .unwrap();

    let dto = service
        .change_status(
            &canteen_principal(),
            OrderId::new("order_1"),
            OrderStatus::Delivered,
        )
        .await
        .unwrap();
    assert_eq!(dto.status, OrderStatus::Delivered);
}

#[tokio::test]
async fn rejects_invalid_transitions() {
    let (service, _, _) = seeded_service();
    service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_1"),
                quantity: 1,
            }]),
        )
        .await
        .unwrap();

    let err = service
        .change_status(
            &canteen_principal(),
            OrderId::new("order_1"),
            OrderStatus::Ready,
        )
        .await
        .unwrap_err();

    assert!(matches!(
        err,
        ApplicationError::InvalidStatusTransition {
            ref from,
            ref to
        } if from == "ready" && to == "ready"
    ));
}

#[tokio::test]
async fn get_order_returns_not_found_for_unknown_orders() {
    let products = Arc::new(MemProductRepository::new());
    let orders = Arc::new(MemOrderRepository::new());

    let service = build_service(Arc::clone(&orders), Arc::clone(&products));
    let err = service
        .get_order(&student_principal(), OrderId::new("order_missing"))
        .await
        .unwrap_err();

    assert!(matches!(
        err,
        ApplicationError::NotFound {
            resource: "order",
            ..
        }
    ));
}

#[tokio::test]
async fn lists_orders_for_a_student() {
    let (service, _, _) = seeded_service();
    service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_1"),
                quantity: 1,
            }]),
        )
        .await
        .unwrap();

    let list = service
        .list_student_orders(&student_principal())
        .await
        .unwrap();
    assert_eq!(list.len(), 1);

    let other = service
        .list_student_orders(&other_student_principal())
        .await
        .unwrap();
    assert!(other.is_empty());
}

#[tokio::test]
async fn lists_active_canteen_orders() {
    let (service, _, _) = seeded_service();
    service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_1"),
                quantity: 1,
            }]),
        )
        .await
        .unwrap();

    assert_eq!(
        service
            .list_canteen_orders(&canteen_principal())
            .await
            .unwrap()
            .len(),
        1
    );

    service
        .change_status(
            &canteen_principal(),
            OrderId::new("order_1"),
            OrderStatus::Cancelled,
        )
        .await
        .unwrap();

    assert!(
        service
            .list_canteen_orders(&canteen_principal())
            .await
            .unwrap()
            .is_empty()
    );
}

#[tokio::test]
async fn canteen_board_resolves_the_student_display_name() {
    let products = Arc::new(MemProductRepository::new());
    let orders = Arc::new(MemOrderRepository::new());
    let users = Arc::new(MemUserRepository::new());
    products.insert(available_product());
    users.insert(User::new(
        UserId::new("student_1"),
        "Ana Souza",
        "ana@example.com",
        UserRole::Student,
        UserStatus::Active,
    ));
    let service = OrderService::new(
        orders,
        products,
        users,
        Arc::new(FixedIdGenerator),
        Arc::new(FixedPickupCodeGenerator),
        Arc::new(FixedClock),
    );

    service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_1"),
                quantity: 1,
            }]),
        )
        .await
        .unwrap();

    let board = service
        .list_canteen_orders(&canteen_principal())
        .await
        .unwrap();
    assert_eq!(board.len(), 1);
    assert_eq!(board[0].student_name.as_deref(), Some("Ana Souza"));
}

#[tokio::test]
async fn canteen_board_survives_an_unknown_student() {
    let (service, _, _) = seeded_service();
    service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_1"),
                quantity: 1,
            }]),
        )
        .await
        .unwrap();

    let board = service
        .list_canteen_orders(&canteen_principal())
        .await
        .unwrap();
    assert_eq!(board.len(), 1);
    assert!(
        board[0].student_name.is_none(),
        "a missing user must not hide the order"
    );
}

#[tokio::test]
async fn only_students_may_create_orders() {
    let (service, orders, _) = seeded_service();

    let err = service
        .create_order(
            &canteen_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_1"),
                quantity: 1,
            }]),
        )
        .await
        .unwrap_err();

    assert!(matches!(err, ApplicationError::Forbidden));
    assert!(
        orders.order(&OrderId::new("order_1")).is_none(),
        "a forbidden request must not persist"
    );
}

#[tokio::test]
async fn students_cannot_read_someone_elses_order() {
    let (service, _, _) = seeded_service();
    service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_1"),
                quantity: 1,
            }]),
        )
        .await
        .unwrap();

    let err = service
        .get_order(&other_student_principal(), OrderId::new("order_1"))
        .await
        .unwrap_err();

    assert!(matches!(
        err,
        ApplicationError::NotFound {
            resource: "order",
            ..
        }
    ));
}

#[tokio::test]
async fn canteen_staff_can_read_only_by_exact_pickup_code() {
    let (service, _, _) = seeded_service();
    service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_1"),
                quantity: 1,
            }]),
        )
        .await
        .unwrap();

    assert!(matches!(
        service
            .get_order(&canteen_principal(), OrderId::new("order_1"))
            .await,
        Err(ApplicationError::NotFound { .. })
    ));
    let dto = service
        .lookup_pickup(&canteen_principal(), "a7f2")
        .await
        .unwrap();
    assert_eq!(dto.id.as_str(), "order_1");
}

#[tokio::test]
async fn only_canteen_staff_may_list_the_board_or_change_status() {
    let (service, _, _) = seeded_service();
    service
        .create_order(
            &student_principal(),
            order_command(vec![OrderItemInput {
                product_id: ProductId::new("product_1"),
                quantity: 1,
            }]),
        )
        .await
        .unwrap();

    let list_err = service
        .list_canteen_orders(&student_principal())
        .await
        .unwrap_err();
    assert!(matches!(list_err, ApplicationError::Forbidden));

    let status_err = service
        .change_status(
            &student_principal(),
            OrderId::new("order_1"),
            OrderStatus::Delivered,
        )
        .await
        .unwrap_err();
    assert!(matches!(status_err, ApplicationError::Forbidden));
}

#[tokio::test]
async fn student_history_is_newest_first_and_the_board_is_oldest_first() {
    let products = Arc::new(MemProductRepository::new());
    let orders = Arc::new(MemOrderRepository::new());
    products.insert(available_product());
    let service = OrderService::new(
        orders,
        products,
        Arc::new(MemUserRepository::new()),
        Arc::new(SteppingIdGenerator::default()),
        Arc::new(FixedPickupCodeGenerator),
        Arc::new(SteppingClock::default()),
    );

    for _ in 0..3 {
        service
            .create_order(
                &student_principal(),
                order_command(vec![OrderItemInput {
                    product_id: ProductId::new("product_1"),
                    quantity: 1,
                }]),
            )
            .await
            .unwrap();
    }

    let history: Vec<String> = service
        .list_student_orders(&student_principal())
        .await
        .unwrap()
        .into_iter()
        .map(|order| order.id.to_string())
        .collect();
    assert_eq!(history, ["order_3", "order_2", "order_1"]);

    let board: Vec<String> = service
        .list_canteen_orders(&canteen_principal())
        .await
        .unwrap()
        .into_iter()
        .map(|order| order.id.to_string())
        .collect();
    assert_eq!(board, ["order_1", "order_2", "order_3"]);
}
