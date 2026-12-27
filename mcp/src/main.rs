use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{
    io::{self, BufRead, Write},
    time::Duration,
};
use xfpt01::{Event, Printer, Query};

fn tools(allow_print: bool) -> Value {
    let mut items = vec![
        json!({"name":"printer_status","description":"Query the nearby XFPT01 printer without printing.","inputSchema":{"type":"object","properties":{},"additionalProperties":false},"annotations":{"readOnlyHint":true}}),
    ];
    if allow_print {
        items.push(json!({"name":"print_bitmap","description":"Print one 384-dot-wide monochrome bitmap. Ask the user first. A partial job may print even on timeout; never retry automatically.","inputSchema":{"type":"object","properties":{"data":{"type":"string","description":"Base64 packed rows, 48 bytes/row, MSB left, black = 1. Up to 1600 rows.","maxLength":102400}},"required":["data"],"additionalProperties":false},"annotations":{"readOnlyHint":false,"destructiveHint":true,"idempotentHint":false}}));
    }
    json!({"tools":items})
}

fn pixels(data: &str) -> Result<Vec<u8>, &'static str> {
    if data.len() > 102400 {
        return Err("Bitmap too large");
    }
    let mut bytes = STANDARD.decode(data).map_err(|_| "Invalid base64")?;
    if !bytes.len().is_multiple_of(48) || !bytes.iter().any(|&byte| byte != 0) {
        return Err("Expected nonblank 384-dot rows");
    }
    bytes.resize(bytes.len() + 80 * 48, 0);
    Ok(bytes)
}

async fn status(printer: &mut Printer) -> Result<Value, xfpt01::Error> {
    let mut state = json!({});
    for query in [Query::Firmware, Query::Battery, Query::Paper, Query::Cover] {
        match printer.query(query).await? {
            Event::Firmware(version) => state["firmware"] = json!(version),
            Event::Battery(raw) => state["batteryRaw"] = json!(raw),
            Event::PaperPresent(present) => state["paperPresent"] = json!(present),
            Event::CoverOpen(open) => state["coverOpen"] = json!(open),
            _ => return Err(xfpt01::Error::InvalidReply(query)),
        }
    }
    Ok(state)
}

async fn call(params: &Value, allow_print: bool) -> Result<Value, String> {
    let job = match params["name"].as_str() {
        Some("printer_status") => None,
        Some("print_bitmap") if allow_print => Some(pixels(
            params["arguments"]["data"].as_str().ok_or("Missing data")?,
        )?),
        _ => return Err("Tool unavailable".into()),
    };
    let mut printer = Printer::connect(Duration::from_secs(25))
        .await
        .map_err(|error| error.to_string())?;
    let result = match job {
        Some(data) => printer.print(&data).await.map(|()| json!({"printed":true})),
        None => status(&mut printer).await,
    };
    let _ = printer.disconnect().await;
    result.map_err(|error| error.to_string())
}

async fn respond(request: Value, allow_print: bool) -> Option<Value> {
    let id = request.get("id")?;
    let result = match request["method"].as_str() {
        Some("initialize") => {
            json!({"protocolVersion":"2025-06-18","capabilities":{"tools":{}},"serverInfo":{"name":"xfpt01-mcp","version":env!("CARGO_PKG_VERSION")}})
        }
        Some("ping") => json!({}),
        Some("tools/list") => tools(allow_print),
        Some("tools/call") => {
            let answer = call(&request["params"], allow_print).await;
            let failed = answer.is_err();
            let text = answer
                .map(|value| value.to_string())
                .unwrap_or_else(|error| error);
            json!({"content":[{"type":"text","text":text}],"isError":failed})
        }
        _ => {
            return Some(
                json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Method not found"}}),
            );
        }
    };
    Some(json!({"jsonrpc":"2.0","id":id,"result":result}))
}

#[tokio::main]
async fn main() -> io::Result<()> {
    let allow_print = std::env::args().skip(1).any(|arg| arg == "--allow-print");
    for line in io::stdin().lock().lines() {
        let response = match serde_json::from_str(&line?) {
            Ok(request) => respond(request, allow_print).await,
            Err(_) => Some(
                json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}),
            ),
        };
        if let Some(value) = response {
            println!("{value}");
            io::stdout().flush()?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn disabled_tool_cannot_touch_radio() {
        assert_eq!(tools(false)["tools"].as_array().unwrap().len(), 1);
        assert_eq!(tools(true)["tools"].as_array().unwrap().len(), 2);
        assert!(call(&json!({"name":"print_bitmap"}), false).await.is_err());
    }
    #[test]
    fn validates_and_pads() {
        assert!(pixels("!").is_err());
        assert!(pixels(&STANDARD.encode([1; 47])).is_err());
        assert!(pixels(&STANDARD.encode([0; 48])).is_err());
        assert_eq!(pixels(&STANDARD.encode([1; 48])).unwrap().len(), 81 * 48);
    }
}
