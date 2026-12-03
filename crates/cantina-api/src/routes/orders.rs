//! Order endpoints.

use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use cantina_application::orders::{CreateOrderCommand, OrderItemInput};
use cantina_core::catalog::ProductId;
use cantina_core::orders::{OrderId, PaymentMethod};

use super::auth::{AuthenticatedSession, RequestId};
use crate::error::{ApiError, ErrorResponse};
use crate::state::AppState;

/// HTTP representation of an order line.
#[derive(Debug, Serialize, ToSchema)]
pub struct OrderItemResponse {
    product_id: String,
    product_name: String,
    unit_price: u64,
    quantity: u32,
}

impl From<cantina_application::orders::OrderItemDto> for OrderItemResponse {
    fn from(dto: cantina_application::orders::OrderItemDto) -> Self {
        Self {
            product_id: dto.product_id.to_string(),
            product_name: dto.product_name,
            unit_price: dto.unit_price,
            quantity: dto.quantity,
        }
    }
}

/// HTTP representation of an order.
#[derive(Debug, Serialize, ToSchema)]
pub struct OrderResponse {
    id: String,
    status: String,
    /// Total in minor units.
    total: u64,
    pickup_code: String,
    student_id: String,
    /// Display name of the student, resolved for the cafeteria staff.
    #[serde(skip_serializing_if = "Option::is_none")]
    student_name: Option<String>,
    items: Vec<OrderItemResponse>,
    #[schema(value_type = String, example = "canteen")]
    payment_method: PaymentMethod,
    /// Staff recorded receipt of the payment.
    payment_verified: bool,
    /// Creation time in milliseconds since the Unix epoch.
    created_at_ms: u64,
    /// Closing time in milliseconds since the Unix epoch, when available.
    #[serde(skip_serializing_if = "Option::is_none")]
    closed_at_ms: Option<u64>,
}

fn unix_millis(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|duration| duration.as_millis().try_into().ok())
        .unwrap_or_default()
}

impl From<cantina_application::orders::OrderDto> for OrderResponse {
    fn from(dto: cantina_application::orders::OrderDto) -> Self {
        Self {
            id: dto.id.to_string(),
            status: dto.status.to_string(),
            total: dto.total,
            pickup_code: dto.pickup_code.to_string(),
            student_id: dto.student_id.to_string(),
            student_name: dto.student_name,
            items: dto.items.into_iter().map(OrderItemResponse::from).collect(),
            payment_method: dto.payment_method,
            payment_verified: dto.payment_verified,
            created_at_ms: unix_millis(dto.created_at),
            closed_at_ms: dto.closed_at.map(unix_millis),
        }
    }
}

/// Envelope for the student order history.
#[derive(Debug, Serialize, ToSchema)]
pub struct OrderListResponse {
    items: Vec<OrderResponse>,
}

/// A product line submitted by a student at checkout.
#[derive(Debug, Deserialize, ToSchema)]
pub struct CreateOrderItemRequest {
    pub product_id: String,
    pub quantity: u32,
}

/// Body for `POST /api/v1/orders`.
#[derive(Debug, Deserialize, ToSchema)]
pub struct CreateOrderRequest {
    pub items: Vec<CreateOrderItemRequest>,
    /// One of canteen, pix (copy and paste), or pix_qr (scan).
    #[serde(default)]
    #[schema(value_type = String, example = "canteen")]
    pub payment_method: PaymentMethod,
}

/// Public catalog ranking, without student or order identifiers.
#[derive(Debug, Serialize, ToSchema)]
pub struct PopularProductsResponse {
    product_ids: Vec<String>,
}

#[utoipa::path(
    get,
    path = "/api/v1/orders/popular-products",
    responses(
        (status = 200, description = "Available products ranked by units sold", body = PopularProductsResponse),
    ),
)]
pub(super) async fn popular_products(
    State(state): State<AppState>,
    RequestId(request_id): RequestId,
) -> Result<Json<PopularProductsResponse>, ApiError> {
    let products = state
        .orders
        .popular_products()
        .await
        .map_err(|err| ApiError::from(err).with_request_id(request_id))?;
    Ok(Json(PopularProductsResponse {
        product_ids: products
            .into_iter()
            .map(|product| product.to_string())
            .collect(),
    }))
}

/// `GET /api/v1/orders`
///
/// Students and administrators list their own orders; guardians see only
/// orders they placed. Canteen staff use the canteen board instead.
#[utoipa::path(
    get,
    path = "/api/v1/orders",
    security(("auth_bearer" = [])),
    responses(
        (status = 200, description = "Orders visible to the authenticated customer", body = OrderListResponse),
        (status = 401, description = "Authentication required or invalid token", body = ErrorResponse),
        (status = 403, description = "Only student, administrator or linked guardian accounts have a customer order history", body = ErrorResponse),
    ),
)]
async fn list_orders(
    State(state): State<AppState>,
    RequestId(request_id): RequestId,
    AuthenticatedSession(context): AuthenticatedSession,
) -> Result<Json<OrderListResponse>, ApiError> {
    let orders = state
        .orders
        .list_student_orders(&context.principal)
        .await
        .map_err(|err| ApiError::from(err).with_request_id(request_id))?;

    Ok(Json(OrderListResponse {
        items: orders.into_iter().map(OrderResponse::from).collect(),
    }))
}

/// `POST /api/v1/orders`
#[utoipa::path(
    post,
    path = "/api/v1/orders",
    security(("auth_bearer" = [])),
    request_body = CreateOrderRequest,
    responses(
        (status = 201, description = "Order sent to the cafeteria", body = OrderResponse, headers(
            ("Location" = String, description = "Path of the created order"),
        )),
        (status = 400, description = "Invalid request body", body = ErrorResponse),
        (status = 401, description = "Authentication required or invalid token", body = ErrorResponse),
        (status = 403, description = "Only student, administrator or linked guardian accounts may create orders", body = ErrorResponse),
        (status = 409, description = "A product is unavailable", body = ErrorResponse),
        (status = 422, description = "The order or quantity is invalid", body = ErrorResponse),
    ),
)]
async fn create_order(
    State(state): State<AppState>,
    RequestId(request_id): RequestId,
    AuthenticatedSession(context): AuthenticatedSession,
    payload: Result<Json<CreateOrderRequest>, JsonRejection>,
) -> Result<Response, ApiError> {
    let Json(payload) = payload
        .map_err(|_| ApiError::invalid_request_body())
        .map_err(|err| err.with_request_id(request_id.clone()))?;

    let order = state
        .orders
        .create_order(
            &context.principal,
            CreateOrderCommand {
                items: payload
                    .items
                    .into_iter()
                    .map(|item| OrderItemInput {
                        product_id: ProductId::new(item.product_id),
                        quantity: item.quantity,
                    })
                    .collect(),
                payment_method: payload.payment_method,
            },
        )
        .await
        .map_err(|err| ApiError::from(err).with_request_id(request_id))?;

    let id = order.id.to_string();
    let location = format!("/api/v1/orders/{id}");
    Ok((
        StatusCode::CREATED,
        [(header::LOCATION, location)],
        Json(OrderResponse::from(order)),
    )
        .into_response())
}

/// `GET /api/v1/orders/{id}`
///
/// Students may read orders for them; guardians may read orders they placed.
/// Administrators may read any order; counter staff must use the pickup code.
#[utoipa::path(
    get,
    path = "/api/v1/orders/{id}",
    security(("auth_bearer" = [])),
    params(("id" = String, Path, description = "Order identifier")),
    responses(
        (status = 200, description = "Order details", body = OrderResponse),
        (status = 401, description = "Authentication required or invalid token", body = ErrorResponse),
        (status = 403, description = "The authenticated user may not read this order", body = ErrorResponse),
        (status = 404, description = "Order not found", body = ErrorResponse),
    ),
)]
async fn get_order(
    State(state): State<AppState>,
    Path(id): Path<String>,
    RequestId(request_id): RequestId,
    AuthenticatedSession(context): AuthenticatedSession,
) -> Result<Json<OrderResponse>, ApiError> {
    let order = state
        .orders
        .get_order(&context.principal, OrderId::new(id))
        .await
        .map_err(|err| ApiError::from(err).with_request_id(request_id))?;

    Ok(Json(order.into()))
}

/// Prepares the orders router.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(list_orders).post(create_order))
        .route("/popular-products", get(popular_products))
        .route("/{id}", get(get_order))
        .layer(axum::extract::DefaultBodyLimit::max(32 * 1024))
}
