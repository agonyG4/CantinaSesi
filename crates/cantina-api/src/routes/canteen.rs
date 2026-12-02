//! Canteen staff endpoints: the live order board.
//!
//! Students create orders through `/api/v1/orders`; the cafeteria staff lists
//! the active ones here, reviews recent history and advances their status.

use std::time::{Duration, UNIX_EPOCH};

use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, Query, State};
use axum::routing::{get, patch};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use cantina_core::orders::{OrderId, OrderStatus};

use super::auth::{AuthenticatedSession, RequestId};
use super::orders::OrderResponse;
use crate::error::{ApiError, ErrorResponse};
use crate::state::AppState;

/// Envelope for the canteen order collection.
#[derive(Debug, Serialize, ToSchema)]
pub struct CanteenOrderListResponse {
    items: Vec<OrderResponse>,
}

/// Body for `PATCH /api/v1/canteen/orders/{id}/status`.
#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateOrderStatusRequest {
    /// Target status: `confirmed`, `preparing`, `ready`, `delivered` or `cancelled`.
    pub status: String,
    /// Staff verified receipt of payment before confirming or delivering.
    #[serde(default)]
    pub payment_verified: bool,
}

#[derive(Deserialize)]
struct OrderBoardQuery {
    closed_since_ms: Option<u64>,
}

/// `GET /api/v1/canteen/orders`
#[utoipa::path(
    get,
    path = "/api/v1/canteen/orders",
    security(("auth_bearer" = [])),
    params(("closed_since_ms" = Option<u64>, Query, description = "Also include orders closed on or after this Unix timestamp in milliseconds")),
    responses(
        (status = 200, description = "Active orders and optionally recent completed orders", body = CanteenOrderListResponse),
        (status = 401, description = "Authentication required or invalid token", body = ErrorResponse),
        (status = 403, description = "Only canteen staff and admins may list orders", body = ErrorResponse),
    ),
)]
async fn list_orders(
    State(state): State<AppState>,
    RequestId(request_id): RequestId,
    AuthenticatedSession(context): AuthenticatedSession,
    Query(query): Query<OrderBoardQuery>,
) -> Result<Json<CanteenOrderListResponse>, ApiError> {
    let since = query
        .closed_since_ms
        .and_then(|millis| UNIX_EPOCH.checked_add(Duration::from_millis(millis)));
    let orders = state
        .orders
        .list_canteen_board(&context.principal, since)
        .await
        .map_err(|err| ApiError::from(err).with_request_id(request_id))?;

    Ok(Json(CanteenOrderListResponse {
        items: orders.into_iter().map(OrderResponse::from).collect(),
    }))
}

/// `PATCH /api/v1/canteen/orders/{id}/status`
#[utoipa::path(
    patch,
    path = "/api/v1/canteen/orders/{id}/status",
    security(("auth_bearer" = [])),
    params(("id" = String, Path, description = "Order identifier")),
    request_body = UpdateOrderStatusRequest,
    responses(
        (status = 200, description = "Order with the updated status", body = OrderResponse),
        (status = 401, description = "Authentication required or invalid token", body = ErrorResponse),
        (status = 403, description = "Only canteen staff and admins may change orders", body = ErrorResponse),
        (status = 404, description = "Order not found", body = ErrorResponse),
        (status = 409, description = "The status transition is not allowed", body = ErrorResponse),
        (status = 422, description = "The status value is invalid", body = ErrorResponse),
    ),
)]
async fn update_status(
    State(state): State<AppState>,
    Path(id): Path<String>,
    RequestId(request_id): RequestId,
    AuthenticatedSession(context): AuthenticatedSession,
    payload: Result<Json<UpdateOrderStatusRequest>, JsonRejection>,
) -> Result<Json<OrderResponse>, ApiError> {
    let Json(payload) = payload
        .map_err(|_| ApiError::invalid_request_body())
        .map_err(|err| err.with_request_id(request_id.clone()))?;

    let target: OrderStatus = payload.status.parse().map_err(|_| {
        ApiError::invalid_status(&payload.status).with_request_id(request_id.clone())
    })?;

    let order = state
        .orders
        .change_status_with_payment(
            &context.principal,
            OrderId::new(id),
            target,
            payload.payment_verified,
        )
        .await
        .map_err(|err| ApiError::from(err).with_request_id(request_id))?;

    Ok(Json(order.into()))
}

/// Prepares the `/api/v1/canteen` router.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/orders", get(list_orders))
        .route("/orders/{id}/status", patch(update_status))
        .layer(axum::extract::DefaultBodyLimit::max(8 * 1024))
}
