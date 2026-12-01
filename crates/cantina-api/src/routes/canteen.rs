//! Canteen staff endpoints: the live order board.
//!
//! Students create orders through `/api/v1/orders`; the cafeteria staff lists
//! the active ones here and advances their status. The same HTTP contract is
//! used by the web UI, so the panel is not a special back door.

use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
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
}

/// `GET /api/v1/canteen/orders`
#[utoipa::path(
    get,
    path = "/api/v1/canteen/orders",
    security(("auth_bearer" = [])),
    responses(
        (status = 200, description = "Active orders for the cafeteria staff", body = CanteenOrderListResponse),
        (status = 401, description = "Authentication required or invalid token", body = ErrorResponse),
        (status = 403, description = "Only canteen staff and admins may list orders", body = ErrorResponse),
    ),
)]
async fn list_orders(
    State(state): State<AppState>,
    RequestId(request_id): RequestId,
    AuthenticatedSession(context): AuthenticatedSession,
) -> Result<Json<CanteenOrderListResponse>, ApiError> {
    let orders = state
        .orders
        .list_canteen_orders(&context.principal)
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
        .change_status(&context.principal, OrderId::new(id), target)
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
