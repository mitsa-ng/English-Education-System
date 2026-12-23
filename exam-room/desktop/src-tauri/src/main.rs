// 電腦教室考場桌面版：在背景開 Node 跑考場程式，視窗直接顯示老師頁面。
// shortcut: 沒有程式簽章，第一次打開會被系統擋，之後買憑證再加簽章
// Mac 只做 ad-hoc 簽章、關掉 hardened runtime：開著的話重簽過的 node 沒有 JIT 權限，一跑就當掉。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "macos")]
mod mac_confirm;

use rfd::{MessageButtons, MessageDialog, MessageDialogResult};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

const TITLE: &str = "電腦教室考場";

struct Server(Mutex<Option<CommandChild>>);
// 考場程式停掉的原因。不用系統對話框：程式剛啟動時跳的對話框會被系統自己關掉，老師什麼都看不到
struct Failure(Mutex<Option<String>>);

// loading.html 每隔一下來問有沒有出錯，有就把原因寫在視窗裡
#[tauri::command]
fn failure(state: tauri::State<Failure>) -> Option<String> {
    state.0.lock().unwrap().clone()
}

// 考場程式自己挑連接埠，開好後印出「…http://localhost:<port>/teacher」，從這行拿老師頁面網址。
// 老師頁面只准從本機、Host 是 localhost 打開，所以用它印的 localhost 網址。
fn teacher_url(line: &str) -> Option<&str> {
    let rest = &line[line.find("http://localhost:")?..];
    let end = rest.find("/teacher")?;
    let port = &rest["http://localhost:".len()..end];
    (!port.is_empty() && port.bytes().all(|b| b.is_ascii_digit())).then(|| &rest[..end + "/teacher".len()])
}

// 對話框掛在主視窗上。沒掛的話 Mac 會改用系統通知框，會自己消失
fn dialog(app: &AppHandle) -> MessageDialog {
    let d = MessageDialog::new().set_title(TITLE);
    match app.get_webview_window("main") {
        Some(w) => d.set_parent(&w),
        None => d,
    }
}

// 拿走 child 代表是我們自己要關，之後收到結束事件就不跳錯誤
fn stop_server(app: &AppHandle) -> bool {
    match app.state::<Server>().0.lock().unwrap().take() {
        Some(child) => {
            let _ = child.kill();
            true
        }
        None => false,
    }
}

// shortcut: Mac 按 Cmd+Q 會直接關、不先問（node 一樣會關，答卷已存好），要問得自己做選單
fn confirm_quit(app: &AppHandle) {
    let close = "關閉考場".to_string();
    let answer = dialog(app)
        .set_description("關閉考場會讓學生連不上，答卷已經存好。確定關閉？")
        .set_buttons(MessageButtons::OkCancelCustom(close.clone(), "取消".into()))
        .show();
    if answer == MessageDialogResult::Custom(close) {
        stop_server(app);
        app.exit(0);
    }
}

fn main() {
    tauri::Builder::default()
        // 第二次打開只把原本的視窗叫到前面，不再開第二個考場
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_shell::init())
        .manage(Server(Mutex::new(None)))
        .manage(Failure(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![failure])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.get_webview_window("main")
                .unwrap()
                .with_webview(|w| unsafe { mac_confirm::install(w.inner()) })?;

            let data_dir = app.path().document_dir()?.join("考場資料");
            std::fs::create_dir_all(&data_dir)?;
            let (mut events, child) = app
                .shell()
                .sidecar("node")?
                .args(["start.mjs"])
                .current_dir(app.path().resource_dir()?.join("server"))
                // 不設 PORT，讓考場程式從 8080 往後找空的連接埠；也不設 OPEN_BROWSER，頁面開在這個視窗裡
                .env("DATA_DIR", &data_dir)
                .spawn()?;
            *app.state::<Server>().0.lock().unwrap() = Some(child);

            let loading_url = app.get_webview_window("main").unwrap().url()?;
            let app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut ready = false;
                let mut stderr = String::new();
                while let Some(event) = events.recv().await {
                    match event {
                        CommandEvent::Stdout(line) if !ready => {
                            let line = String::from_utf8_lossy(&line);
                            if let (Some(url), Some(w)) = (teacher_url(&line), app.get_webview_window("main")) {
                                ready = true;
                                let _ = w.navigate(url.parse().unwrap());
                            }
                        }
                        CommandEvent::Stderr(line) => stderr.push_str(&String::from_utf8_lossy(&line)),
                        CommandEvent::Terminated(_) => {
                            if !stop_server(&app) {
                                return; // 是我們自己關的
                            }
                            let msg = if ready {
                                "考場程式意外停止了。再打開一次考場，會接著上次的考試。"
                            } else {
                                "考場沒辦法啟動。"
                            };
                            *app.state::<Failure>().0.lock().unwrap() = Some(format!("{msg}\n\n{}", stderr.trim()));
                            if let (true, Some(w)) = (ready, app.get_webview_window("main")) {
                                let _ = w.navigate(loading_url.clone());
                            }
                            return;
                        }
                        _ => {}
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                if app.state::<Server>().0.lock().unwrap().is_some() {
                    api.prevent_close();
                    confirm_quit(app);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("考場程式啟動失敗")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_server(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::teacher_url;

    #[test]
    fn finds_teacher_url() {
        let line = "考場已啟動。老師在這台電腦打開：http://localhost:8083/teacher";
        assert_eq!(teacher_url(line), Some("http://localhost:8083/teacher"));
        assert_eq!(teacher_url("學生打開：http://192.168.1.5:8083/"), None);
        assert_eq!(teacher_url("http://localhost:/teacher"), None);
        assert_eq!(teacher_url("http://localhost:80x/teacher"), None);
    }
}
