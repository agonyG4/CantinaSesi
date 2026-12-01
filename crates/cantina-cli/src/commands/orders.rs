//! Administrative order queue and status changes.

use std::fmt::Write;

use secrecy::{ExposeSecret, SecretString};

use crate::OrdersSub;
use crate::api::{ApiClient, CliError, OrderDto};
use crate::output::{OutputFormat, format_brl, render};

pub async fn run(
    api_url: &str,
    format: OutputFormat,
    token: &SecretString,
    command: OrdersSub,
) -> Result<(), CliError> {
    let client = ApiClient::new(api_url)?;
    let token = token.expose_secret();
    let (order, status) = match command {
        OrdersSub::List => {
            let queue = client.list_canteen_orders(token).await?;
            let output = render(
                &queue,
                || {
                    if queue.items.is_empty() {
                        return "Nenhum pedido ativo.".into();
                    }
                    queue
                        .items
                        .iter()
                        .map(order_summary)
                        .collect::<Vec<_>>()
                        .join("\n")
                },
                format,
            )?;
            println!("{output}");
            return Ok(());
        }
        OrdersSub::Show(order) => (order, None),
        OrdersSub::Confirm(order) => (order, Some("confirmed")),
        OrdersSub::Prepare(order) => (order, Some("preparing")),
        OrdersSub::Ready(order) => (order, Some("ready")),
        OrdersSub::Deliver(order) => (order, Some("delivered")),
        OrdersSub::Cancel(order) => (order, Some("cancelled")),
    };

    let order = match status {
        Some(status) => client.set_order_status(token, &order.id, status).await?,
        None => client.get_order(token, &order.id).await?,
    };
    let output = render(
        &order,
        || {
            let mut text = order_summary(&order);
            for item in &order.items {
                let _ = write!(
                    text,
                    "\n  {} × {} · {} cada",
                    item.quantity,
                    item.product_name,
                    format_brl(item.unit_price)
                );
            }
            text
        },
        format,
    )?;
    println!("{output}");
    Ok(())
}

fn order_summary(order: &OrderDto) -> String {
    format!(
        "{} · {} · {} · {} · retirada {}",
        order.id,
        order.status,
        order.student_name.as_deref().unwrap_or(&order.student_id),
        format_brl(order.total),
        order.pickup_code,
    )
}
