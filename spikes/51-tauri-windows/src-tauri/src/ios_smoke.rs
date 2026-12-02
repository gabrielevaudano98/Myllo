use tauri::{Manager, webview::PageLoadEvent};

#[tauri::command]
fn ios_smoke_result(
    app: tauri::AppHandle,
    phase: &str,
    passed: bool,
    detail: &str,
) -> Result<(), String> {
    if !matches!(phase, "create" | "resume") {
        return Err("Invalid iOS smoke phase".into());
    }

    let documents = app.path().document_dir().map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&documents).map_err(|error| error.to_string())?;
    let outcome = if passed { "PASS" } else { "FAIL" };
    let result = format!("MYLLO_IOS_SMOKE {phase} {outcome}: {detail}\n");
    let report = documents.join(format!("myllo-smoke-{phase}.log"));
    let temporary = report.with_extension("tmp");
    std::fs::write(&temporary, &result).map_err(|error| error.to_string())?;
    std::fs::rename(temporary, report).map_err(|error| error.to_string())
}

pub fn attach(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    let phase = match std::env::var("MYLLO_IOS_SMOKE").as_deref() {
        Ok("create") => "create",
        Ok("resume") => "resume",
        _ => return builder,
    };

    builder
        .invoke_handler(tauri::generate_handler![ios_smoke_result])
        .on_page_load(move |webview, payload| {
            let url = payload.url();
            if matches!(payload.event(), PageLoadEvent::Finished)
                && url.scheme() == "tauri"
                && url.host_str() == Some("localhost")
            {
                let script = include_str!("ios-smoke.js");
                if let Err(error) = webview.eval(format!("({script})('{phase}')")) {
                    eprintln!("MYLLO_IOS_SMOKE {phase} FAIL: {error}");
                }
            }
        })
}
