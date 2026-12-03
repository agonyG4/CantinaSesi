//! Code-only pickup for counter staff; order management for administrators.
//!
//! The counter lookup never returns a list of student orders.

use std::time::{Duration, UNIX_EPOCH};

use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, Query, State};
use axum::http::header;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use cantina_core::orders::{OrderId, OrderStatus};
use cantina_core::users::UserRole;

use super::auth::{AuthenticatedSession, RequestId, require_any_role};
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
    /// Target status: `delivered` or `cancelled`.
    pub status: String,
    /// Staff verified receipt of payment at delivery.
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
        (status = 403, description = "Only administrators may list orders", body = ErrorResponse),
    ),
)]
async fn list_orders(
    State(state): State<AppState>,
    RequestId(request_id): RequestId,
    AuthenticatedSession(context): AuthenticatedSession,
    Query(query): Query<OrderBoardQuery>,
) -> Result<Json<CanteenOrderListResponse>, ApiError> {
    require_any_role(&context.principal, &[UserRole::Admin])
        .map_err(|error| error.with_request_id(request_id.clone()))?;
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
        (status = 403, description = "Only administrators may change orders by ID", body = ErrorResponse),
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
    require_any_role(&context.principal, &[UserRole::Admin])
        .map_err(|error| error.with_request_id(request_id.clone()))?;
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

#[derive(Deserialize, ToSchema)]
pub(crate) struct PickupLookupRequest {
    code: String,
}

#[derive(Deserialize, ToSchema)]
pub(crate) struct PickupDeliveryRequest {
    code: String,
    #[serde(default)]
    payment_verified: bool,
}

#[derive(Deserialize, ToSchema)]
pub(crate) struct PickupNameSearchRequest {
    /// Full or partial name of the child.
    name: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct PickupSearchResponse {
    items: Vec<OrderResponse>,
}

#[utoipa::path(
    post, path = "/api/v1/canteen/pickup/lookup", tag = "canteen",
    security(("auth_bearer" = [])), request_body = PickupLookupRequest,
    responses(
        (status = 200, description = "Single ready order matching code", body = OrderResponse),
        (status = 403, description = "Staff only", body = ErrorResponse),
        (status = 404, description = "No eligible exact match", body = ErrorResponse),
        (status = 429, description = "Lookup rate limit", body = ErrorResponse),
    ),
)]
pub(crate) async fn pickup_lookup(
    State(state): State<AppState>,
    RequestId(request_id): RequestId,
    AuthenticatedSession(context): AuthenticatedSession,
    payload: Result<Json<PickupLookupRequest>, JsonRejection>,
) -> Result<Response, ApiError> {
    let Json(payload) = payload
        .map_err(|_| ApiError::invalid_request_body().with_request_id(request_id.clone()))?;
    let order = state
        .orders
        .lookup_pickup(&context.principal, &payload.code)
        .await
        .map_err(|error| ApiError::from(error).with_request_id(request_id))?;
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(OrderResponse::from(order)),
    )
        .into_response())
}

#[utoipa::path(
    post, path = "/api/v1/canteen/pickup/search", tag = "canteen",
    security(("auth_bearer" = [])), request_body = PickupNameSearchRequest,
    responses(
        (status = 200, description = "Ready child orders matching the name", body = PickupSearchResponse),
        (status = 403, description = "Staff only", body = ErrorResponse),
        (status = 429, description = "Lookup rate limit", body = ErrorResponse),
    ),
)]
pub(crate) async fn pickup_search(
    State(state): State<AppState>,
    RequestId(request_id): RequestId,
    AuthenticatedSession(context): AuthenticatedSession,
    payload: Result<Json<PickupNameSearchRequest>, JsonRejection>,
) -> Result<Response, ApiError> {
    let Json(payload) = payload
        .map_err(|_| ApiError::invalid_request_body().with_request_id(request_id.clone()))?;
    let orders = state
        .orders
        .search_child_pickup(&context.principal, &payload.name)
        .await
        .map_err(|error| ApiError::from(error).with_request_id(request_id))?;
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(PickupSearchResponse {
            items: orders.into_iter().map(OrderResponse::from).collect(),
        }),
    )
        .into_response())
}

#[utoipa::path(
    post, path = "/api/v1/canteen/pickup/deliver", tag = "canteen",
    security(("auth_bearer" = [])), request_body = PickupDeliveryRequest,
    responses(
        (status = 200, description = "Delivery recorded", body = OrderResponse),
        (status = 403, description = "Staff only", body = ErrorResponse),
        (status = 404, description = "No eligible exact match", body = ErrorResponse),
        (status = 409, description = "Payment receipt required", body = ErrorResponse),
        (status = 429, description = "Lookup rate limit", body = ErrorResponse),
    ),
)]
pub(crate) async fn pickup_deliver(
    State(state): State<AppState>,
    RequestId(request_id): RequestId,
    AuthenticatedSession(context): AuthenticatedSession,
    payload: Result<Json<PickupDeliveryRequest>, JsonRejection>,
) -> Result<Response, ApiError> {
    let Json(payload) = payload
        .map_err(|_| ApiError::invalid_request_body().with_request_id(request_id.clone()))?;
    let order = state
        .orders
        .deliver_pickup(&context.principal, &payload.code, payload.payment_verified)
        .await
        .map_err(|error| ApiError::from(error).with_request_id(request_id))?;
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(OrderResponse::from(order)),
    )
        .into_response())
}

/// Prepares the `/api/v1/canteen` router.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/pickup/lookup", post(pickup_lookup))
        .route("/pickup/search", post(pickup_search))
        .route("/pickup/deliver", post(pickup_deliver))
        .route("/orders", get(list_orders))
        .route("/orders/{id}/status", patch(update_status))
        .layer(axum::extract::DefaultBodyLimit::max(8 * 1024))
}
