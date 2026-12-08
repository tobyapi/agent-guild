use guild_domain::{
    ids::{AgentId, ChannelId},
    locale,
};
use std::ffi::{c_char, c_void, CStr, CString};
use tauri::{AppHandle, Listener, Manager, WebviewWindow};

use super::{transport, unavailable, CommandResult};
use crate::interface::state::AppState;

extern "C" {
    fn guild_panel_open(parent: *mut c_void, context: *mut c_void, scope: *const c_char, labels: *const c_char)
        -> bool;
    fn guild_panel_close(scope: *const c_char);
    fn guild_panel_recheck();
    fn guild_panel_deliver(id: u64, html: *const c_char, error: *const c_char);
}

#[derive(Clone)]
struct Owner {
    app: AppHandle,
    agent: AgentId,
    channel: ChannelId,
}
impl Owner {
    fn model(&self) -> Option<String> {
        self.app.try_state::<AppState>()?.services().ok()?.agents.private_search_model(&self.agent, &self.channel)
    }
}

// All native callbacks touching this box run on the AppKit main thread.
// Workers retain only Owner and a monotonically unique native request ID.
struct Context {
    owner: Owner,
    model: Option<String>,
    listener: tauri::EventId,
    cancel: Option<tokio::sync::oneshot::Sender<()>>,
}

pub(super) async fn panel(window: WebviewWindow, agent: AgentId, channel: ChannelId, open: bool) -> CommandResult<()> {
    let scope = CString::new(serde_json::json!([agent, channel]).to_string()).map_err(|_| unavailable())?;
    let handle = window.clone();
    let (tx, rx) = tokio::sync::oneshot::channel();
    window
        .run_on_main_thread(move || {
            let ok = if open {
                handle
                    .ns_window()
                    .is_ok_and(|parent| open_panel(parent, handle.app_handle().clone(), agent, channel, &scope))
            } else {
                unsafe { guild_panel_close(scope.as_ptr()) };
                true
            };
            let _ = tx.send(ok);
        })
        .map_err(|_| unavailable())?;
    if rx.await.unwrap_or(false) {
        Ok(())
    } else {
        Err(unavailable())
    }
}

fn open_panel(parent: *mut c_void, app: AppHandle, agent: AgentId, channel: ChannelId, scope: &CStr) -> bool {
    let owner = Owner { app: app.clone(), agent, channel };
    let model = owner.model();
    let callback_app = app.clone();
    let Some(runtime) = app.try_state::<super::PanelRuntime>() else { return false };
    let listener = app.listen(runtime.state_changed, move |_| {
        let _ = callback_app.run_on_main_thread(|| unsafe { guild_panel_recheck() });
    });
    let labels = match locale::current() {
        locale::Language::Ja => include_bytes!("labels-ja.json").as_slice(),
        locale::Language::En => include_bytes!("labels-en.json").as_slice(),
        locale::Language::ZhHans => include_bytes!("labels-zhHans.json").as_slice(),
        locale::Language::ZhHant => include_bytes!("labels-zhHant.json").as_slice(),
        locale::Language::Ko => include_bytes!("labels-ko.json").as_slice(),
    };
    let Ok(labels) = CString::new(labels) else {
        app.unlisten(listener);
        return false;
    };
    let ctx = Box::into_raw(Box::new(Context { owner, model, listener, cancel: None }));
    // The native side takes ownership even if a different sheet prevents opening.
    unsafe { guild_panel_open(parent, ctx.cast(), scope.as_ptr(), labels.as_ptr()) }
}

#[no_mangle]
unsafe extern "C" fn guild_search_allowed(context: *const Context) -> bool {
    let ctx = &*context;
    ctx.model.is_some() && ctx.owner.model() == ctx.model
}

#[no_mangle]
unsafe extern "C" fn guild_search_cancel(context: *mut Context) {
    if let Some(cancel) = (*context).cancel.take() {
        let _ = cancel.send(());
    }
}

#[no_mangle]
unsafe extern "C" fn guild_search_release(context: *mut Context) {
    guild_search_cancel(context);
    let ctx = Box::from_raw(context);
    ctx.owner.app.unlisten(ctx.listener);
}

#[no_mangle]
unsafe extern "C" fn guild_search_submit(context: *mut Context, id: u64, data: *const u8, len: usize) -> bool {
    if data.is_null() || len == 0 || len > 32768 || !guild_search_allowed(context) {
        return false;
    }
    let Ok(text) = std::str::from_utf8(std::slice::from_raw_parts(data, len)) else {
        return false;
    };
    if text.trim().is_empty() {
        return false;
    }
    guild_search_cancel(context);
    let ctx = &mut *context;
    let Some(model) = ctx.model.clone() else { return false };
    let question = text.to_owned();
    let owner = ctx.owner.clone();
    let Some(runtime) = ctx.owner.app.try_state::<super::PanelRuntime>() else { return false };
    let (cancel, cancelled) = tokio::sync::oneshot::channel();
    ctx.cancel = Some(cancel);
    runtime.spawner.spawn(Box::pin(async move {
        let response = if owner.model().as_ref() == Some(&model) {
            tokio::select! {
                biased;
                _ = cancelled => return,
                result = transport::search(&model, &question) => result,
            }
        } else {
            Err("denied")
        };
        let _ = owner.app.clone().run_on_main_thread(move || {
            let result = if owner.model().as_ref() == Some(&model) { response } else { Err("denied") };
            let (html, error) = match result {
                Ok(html) => (CString::new(html).ok(), c"invalid"),
                Err("key") => (None, c"key"),
                Err("auth") => (None, c"auth"),
                Err("quota") => (None, c"quota"),
                Err("network") => (None, c"network"),
                Err("denied") => (None, c"denied"),
                Err(_) => (None, c"invalid"),
            };
            unsafe { guild_panel_deliver(id, html.as_ref().map_or(std::ptr::null(), |s| s.as_ptr()), error.as_ptr()) };
        });
    }));
    true
}
