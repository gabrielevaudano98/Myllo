use tauri::webview::PageLoadEvent;

#[tauri::command]
fn ios_smoke_result(phase: &str, passed: bool, detail: &str) {
    let outcome = if passed { "PASS" } else { "FAIL" };
    println!("MYLLO_IOS_SMOKE {phase} {outcome}: {detail}");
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
