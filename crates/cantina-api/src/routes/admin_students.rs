//! Administrator-only management of school enrollment data.

use axum::extract::rejection::JsonRejection;
use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use cantina_application::registration::{EnrollmentError, StudentEnrollment};
use cantina_core::users::UserId;

use super::auth::{AuthenticatedSession, RequestId};
use crate::error::{ApiError, ErrorResponse};
use crate::state::AppState;

#[derive(Serialize, ToSchema)]
pub(crate) struct EnrollmentRow {
    id: String,
    name: String,
    student_id: String,
    class_name: Option<String>,
    student_kind: String,
}

impl From<StudentEnrollment> for EnrollmentRow {
    fn from(item: StudentEnrollment) -> Self {
        Self {
            id: item.id.to_string(),
            name: item.name,
            student_id: item.student_id,
            class_name: item.class_name,
            student_kind: item.student_kind.as_str().to_owned(),
        }
    }
}

#[derive(Serialize, ToSchema)]
pub(crate) struct EnrollmentList {
    items: Vec<EnrollmentRow>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct EnrollmentUpdate {
    student_id: String,
    class_name: Option<String>,
}

fn error_response(error: EnrollmentError, request_id: Option<String>) -> ApiError {
    let (status, code, message) = match error {
        EnrollmentError::Forbidden => (
            StatusCode::FORBIDDEN,
            "FORBIDDEN",
            "Somente administradores podem gerenciar matrícula e turma.",
        ),
        EnrollmentError::Invalid => (
            StatusCode::UNPROCESSABLE_ENTITY,
            "INVALID_ENROLLMENT",
            "Revise a matrícula e a turma.",
        ),
        EnrollmentError::NotFound => (
            StatusCode::NOT_FOUND,
            "STUDENT_NOT_FOUND",
            "Aluno não encontrado.",
        ),
        EnrollmentError::Duplicate => (
            StatusCode::CONFLICT,
            "ENROLLMENT_EXISTS",
            "Esta matrícula já está em uso.",
        ),
        EnrollmentError::Storage(error) => {
            tracing::error!(%error, "enrollment storage failure");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                "INTERNAL_ERROR",
                "Não foi possível salvar ou consultar os dados escolares.",
            )
        }
    };
    ApiError::response_error(status, code, message).with_request_id(request_id)
}

#[utoipa::path(
    get, path = "/api/v1/admin/students", tag = "admin",
    security(("auth_bearer" = [])),
    responses(
        (status = 200, description = "Student enrollment data", body = EnrollmentList),
        (status = 401, description = "Authentication required", body = ErrorResponse),
        (status = 403, description = "Administrator required", body = ErrorResponse),
    ),
)]
pub(crate) async fn list(
    State(state): State<AppState>,
    RequestId(request_id): RequestId,
    AuthenticatedSession(context): AuthenticatedSession,
) -> Result<Response, ApiError> {
    let items = state
        .registration
        .list_enrollments(&context.principal)
        .await
        .map_err(|error| error_response(error, request_id))?;
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(EnrollmentList {
            items: items.into_iter().map(Into::into).collect(),
        }),
    )
        .into_response())
}

#[utoipa::path(
    patch, path = "/api/v1/admin/students/{id}", tag = "admin",
    security(("auth_bearer" = [])),
    params(("id" = String, Path, description = "Stable student account ID")),
    request_body = EnrollmentUpdate,
    responses(
        (status = 200, description = "Updated enrollment", body = EnrollmentRow),
        (status = 403, description = "Administrator required", body = ErrorResponse),
        (status = 404, description = "Unknown student", body = ErrorResponse),
        (status = 409, description = "Duplicate enrollment", body = ErrorResponse),
        (status = 422, description = "Invalid school details", body = ErrorResponse),
    ),
)]
pub(crate) async fn update(
    State(state): State<AppState>,
    RequestId(request_id): RequestId,
    AuthenticatedSession(context): AuthenticatedSession,
    Path(id): Path<String>,
    payload: Result<Json<EnrollmentUpdate>, JsonRejection>,
) -> Result<Response, ApiError> {
    let Json(payload) = payload
        .map_err(|_| ApiError::invalid_request_body().with_request_id(request_id.clone()))?;
    let item = state
        .registration
        .update_enrollment(
            &context.principal,
            &UserId::new(id),
            &payload.student_id,
            payload.class_name.as_deref(),
        )
        .await
        .map_err(|error| error_response(error, request_id))?;
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(EnrollmentRow::from(item)),
    )
        .into_response())
}

pub(crate) fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(list))
        .route("/{id}", patch(update))
        .layer(DefaultBodyLimit::max(4096))
}
