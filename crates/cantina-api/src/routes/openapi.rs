//! OpenAPI description of the versioned API.
//!
//! Exposed as JSON at `GET /api/openapi.json`. No interactive UI is served;
//! the document is available for tooling and generated clients.

use axum::Json;
use utoipa::OpenApi;

use super::admin_students::{EnrollmentList, EnrollmentRow, EnrollmentUpdate};
use super::auth::{
    AuthenticationResponse, GuardianChildResponse, GuardianInviteResponse, LinkedGuardianResponse,
    LoginRequest, RegisterGuardianRequest, RegisterRequest, UserResponse,
};
use super::canteen::{
    CanteenOrderListResponse, PickupDeliveryRequest, PickupLookupRequest, PickupNameSearchRequest,
    PickupSearchResponse, UpdateOrderStatusRequest,
};
use super::categories::{
    CategoryListResponse, CategoryResponse, CreateCategoryRequest, UpdateCategoryRequest,
};
use super::health::HealthResponse;
use super::orders::{
    CreateOrderRequest, OrderItemResponse, OrderListResponse, OrderResponse,
    PopularProductsResponse,
};
use super::products::{
    CreateProductRequest, ListProductsParams, ProductListResponse, ProductResponse,
    SetProductAvailabilityRequest, UpdateProductRequest,
};
use crate::error::{ErrorBody, ErrorResponse};

/// Combined OpenAPI description for the versioned API.
#[derive(OpenApi)]
#[openapi(
    info(
        title = "CantinaSesi API",
        description = "HTTP API for the CantinaSesi school cafeteria backend.",
        version = "0.1.0"
    ),
    paths(
        super::health::health,
        super::health::versioned_health,
        super::auth::login,
        super::auth::register,
        super::admin_students::list,
        super::admin_students::update,
        super::auth::register_guardian,
        super::auth::guardian_invite,
        super::auth::guardian_child,
        super::auth::linked_guardian,
        super::auth::refresh,
        super::auth::logout,
        super::auth::me,
        super::products::list_products,
        super::products::get_product,
        super::products::create_product,
        super::products::update_product,
        super::products::set_product_availability,
        super::categories::list_categories,
        super::categories::get_category,
        super::categories::create_category,
        super::categories::update_category,
        super::orders::create_order,
        super::orders::list_orders,
        super::orders::get_order,
        super::orders::popular_products,
        super::canteen::list_orders,
        super::canteen::pickup_lookup,
        super::canteen::pickup_search,
        super::canteen::pickup_deliver,
        super::canteen::update_status,
    ),
    components(schemas(
        HealthResponse,
        LoginRequest,
        RegisterRequest,
        EnrollmentList,
        EnrollmentRow,
        EnrollmentUpdate,
        RegisterGuardianRequest,
        GuardianInviteResponse,
        GuardianChildResponse,
        LinkedGuardianResponse,
        AuthenticationResponse,
        UserResponse,
        ProductResponse,
        ProductListResponse,
        ListProductsParams,
        CreateProductRequest,
        UpdateProductRequest,
        SetProductAvailabilityRequest,
        CategoryResponse,
        CategoryListResponse,
        CreateCategoryRequest,
        UpdateCategoryRequest,
        CreateOrderRequest,
        OrderItemResponse,
        OrderResponse,
        OrderListResponse,
        PopularProductsResponse,
        CanteenOrderListResponse,
        PickupDeliveryRequest,
        PickupLookupRequest,
        PickupNameSearchRequest,
        PickupSearchResponse,
        UpdateOrderStatusRequest,
        ErrorResponse,
        ErrorBody,
    )),
    tags(
        (name = "auth", description = "Authentication and session management"),
        (name = "orders", description = "Student orders and checkout"),
        (name = "canteen", description = "Cafeteria staff order board")
    ),
    modifiers(&SecuritySchemeAddon)
)]
pub struct ApiDoc;

/// Addon injecting the bearer-token security scheme.
struct SecuritySchemeAddon;

impl utoipa::Modify for SecuritySchemeAddon {
    fn modify(&self, openapi: &mut utoipa::openapi::OpenApi) {
        let components = openapi.components.as_mut().expect("components exist");
        let scheme = utoipa::openapi::security::HttpBuilder::new()
            .scheme(utoipa::openapi::security::HttpAuthScheme::Bearer)
            .description(Some(
                "An opaque session access token issued by the login endpoint.",
            ))
            .build();
        components.add_security_scheme(
            "auth_bearer",
            utoipa::openapi::security::SecurityScheme::Http(scheme),
        );
    }
}

/// `GET /api/openapi.json`
pub async fn openapi_json() -> Json<utoipa::openapi::OpenApi> {
    Json(ApiDoc::openapi())
}
