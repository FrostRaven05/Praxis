//! Native-only credentials and TLS. No token is returned through Tauri commands/events.
use crate::{
    store::{
        entities::{Entity, Feed as EntityFeed},
        Store,
    },
    LocalDatabase,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{Emitter, Manager};
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Pairing {
    pub base_url: String,
    pub owner_id: String,
    pub device_id: String,
    pub token: String,
    pub ca_pem: String,
}
#[cfg(windows)]
pub(crate) fn encrypt(bytes: &[u8]) -> Result<Vec<u8>, String> {
    #[repr(C)] struct Blob { len: u32, data: *mut u8 }
    #[link(name = "crypt32")]
    extern "system" { fn CryptProtectData(input: *const Blob, description: *const u16, entropy: *const Blob, reserved: *mut std::ffi::c_void, prompt: *mut std::ffi::c_void, flags: u32, output: *mut Blob) -> i32; }
    #[link(name = "kernel32")]
    extern "system" { fn LocalFree(mem: *mut std::ffi::c_void) -> *mut std::ffi::c_void; }
    let input = Blob { len: bytes.len() as u32, data: bytes.as_ptr() as *mut u8 };
    let mut output = Blob { len: 0, data: std::ptr::null_mut() };
    unsafe {
        if CryptProtectData(&input, std::ptr::null(), std::ptr::null(), std::ptr::null_mut(), std::ptr::null_mut(), 1, &mut output) == 0 { return Err("无法安全保存账号凭据。".into()); }
        let result = std::slice::from_raw_parts(output.data, output.len as usize).to_vec();
        LocalFree(output.data.cast());
        Ok(result)
    }
}
#[cfg(not(windows))]
pub(crate) fn encrypt(_: &[u8]) -> Result<Vec<u8>, String> { Err("此账号凭据存储方式仅支持 Windows。".into()) }
#[cfg(windows)]
fn decrypt(bytes: &mut [u8]) -> Result<Vec<u8>, String> {
    #[repr(C)]
    struct Blob {
        len: u32,
        data: *mut u8,
    }
    #[link(name = "crypt32")]
    extern "system" {
        fn CryptUnprotectData(
            input: *const Blob,
            description: *mut *mut u16,
            entropy: *const Blob,
            reserved: *mut std::ffi::c_void,
            prompt: *mut std::ffi::c_void,
            flags: u32,
            output: *mut Blob,
        ) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(mem: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
    }
    let input = Blob {
        len: bytes.len() as u32,
        data: bytes.as_mut_ptr(),
    };
    let mut output = Blob {
        len: 0,
        data: std::ptr::null_mut(),
    };
    // DPAPI CurrentUser binding means another Windows identity cannot decrypt this pairing.
    unsafe {
        if CryptUnprotectData(
            &input,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            1,
            &mut output,
        ) == 0
        {
            return Err("无法解密配对，请使用当前 Windows 用户重新配对".into());
        }
        let result = std::slice::from_raw_parts(output.data, output.len as usize).to_vec();
        LocalFree(output.data.cast());
        Ok(result)
    }
}
#[cfg(not(windows))]
fn decrypt(_: &mut [u8]) -> Result<Vec<u8>, String> {
    Err("此配对方式仅支持 Windows".into())
}
pub(crate) fn pairing(path: &Path) -> Result<Pairing, String> {
    let mut encrypted = std::fs::read(path).map_err(|_| "尚未配置局域网同步")?;
    if encrypted.len() > 100000 {
        return Err("配对文件无效".into());
    }
    let mut plain = decrypt(&mut encrypted)?;
    let result: Result<Pairing, _> = serde_json::from_slice(&plain);
    plain.fill(0);
    let config = result.map_err(|_| "配对文件无效")?;
    let url = reqwest::Url::parse(&config.base_url).map_err(|_| "服务地址无效")?;
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
        || config.token.len() < 20
    {
        return Err("需使用可信 HTTPS 服务配对".into());
    }
    uuid::Uuid::parse_str(&config.device_id).map_err(|_| "设备标识无效")?;
    Ok(config)
}
#[derive(Deserialize)]
struct EntityReceipt {
    entities: Vec<Entity>,
    generation: String,
}
#[derive(Deserialize)]
struct GeneratedFeed {
    #[serde(flatten)]
    feed: EntityFeed,
    generation: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    entities: Vec<Entity>,
    cursor: i64,
    generation: String,
    has_more: bool,
    next_id: String,
}
async fn decode<T: serde::de::DeserializeOwned>(
    mut response: reqwest::Response,
) -> Result<T, String> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "无法完整读取响应")? {
        if body.len() + chunk.len() > 16 * 1024 * 1024 {
            return Err("同步响应过大".into());
        }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body).map_err(|_| "同步响应无效".into())
}
async fn cycle(db: &LocalDatabase, path: &Path) -> Result<Value, String> {
    let p = pairing(path)?;
    let store = db.get(None).await?;
    let base = p.base_url.trim_end_matches('/');
    store.lan_bind(base, &p.owner_id, &p.device_id).await?;
    let mut builder = reqwest::Client::builder();
    if !p.ca_pem.is_empty() {
        let cert = reqwest::Certificate::from_pem(p.ca_pem.as_bytes()).map_err(|_| "CA 证书无效")?;
        builder = builder.tls_built_in_root_certs(false).add_root_certificate(cert);
    }
    let client = builder
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| "无法初始化安全连接")?;
    pull_changes(&store, &client, &p, base).await?;
    let generation = store
        .entities_generation()
        .await?
        .ok_or("同步服务尚未完成恢复")?;
    for command in store.entities_prepare(&p.device_id).await? {
        let response = client
            .post(format!("{base}/v1/entities/commands"))
            .query(&[("generation", &generation)])
            .bearer_auth(&p.token)
            .json(&command)
            .send()
            .await
            .map_err(|_| "离线或证书验证失败；本机内容已保留")?;
        if response.status() == reqwest::StatusCode::UNAUTHORIZED {
            return Err("登录已过期，请重新登录。".into());
        }
        if response.status().as_u16() == 409 {
            let detail: Value = decode(response).await.unwrap_or(json!({}));
            if detail["error"] == "GENERATION_CHANGED" {
                recover_snapshot(&store, &client, &p, base).await?;
                return Err("服务已重启，已保留本机修改并恢复同步基线，稍后继续".into());
            }
            let remote = detail
                .get("entities")
                .or_else(|| detail.get("current"))
                .and_then(|v| serde_json::from_value(v.clone()).ok());
            store
                .entities_block(
                    &command,
                    remote,
                    &format!(
                        "服务拒绝这一批修改（{}），本机内容已保留",
                        detail["error"].as_str().unwrap_or("CONFLICT")
                    ),
                )
                .await?;
            continue;
        }
        if !response.status().is_success() {
            return Err("同步服务拒绝全域请求；本机内容已保留".into());
        }
        let receipt: EntityReceipt = decode(response).await?;
        if receipt.generation != generation {
            return Err("同步服务代次变化，上传结果将在恢复后核对".into());
        }
        store.entities_ack(&command, &receipt.entities).await?;
    }
    pull_changes(&store, &client, &p, base).await?;
    let mut state = store.entities_status().await?;
    state["state"] = json!("online");
    Ok(state)
}
async fn recover_snapshot(
    store: &Store,
    client: &reqwest::Client,
    p: &Pairing,
    base: &str,
) -> Result<(), String> {
    let mut entities = Vec::new();
    let mut after = String::new();
    let mut generation = String::new();
    let mut cursor = None;
    loop {
        let mut query = vec![("limit".to_string(), "1000".to_string())];
        if let Some(at) = cursor {
            query.push(("at".into(), format!("{at}")));
            query.push(("afterId".into(), after.clone()));
            query.push(("generation".into(), generation.clone()));
        }
        let response = client
            .get(format!("{base}/v1/entities/snapshot"))
            .query(&query)
            .bearer_auth(&p.token)
            .send()
            .await
            .map_err(|_| "无法读取恢复快照；本机内容已保留")?;
        if response.status() == reqwest::StatusCode::UNAUTHORIZED {
            return Err("登录已过期，请重新登录。".into());
        }
        if !response.status().is_success() {
            return Err("恢复快照已变化或无法读取；本机内容已保留，下轮重试".into());
        }
        let page: Snapshot = decode(response).await?;
        uuid::Uuid::parse_str(&page.generation).map_err(|_| "恢复快照代次无效")?;
        if page.cursor < 0
            || cursor.is_some_and(|at| at != page.cursor)
            || (!generation.is_empty() && generation != page.generation)
        {
            return Err("恢复快照不一致".into());
        }
        if page.has_more && (page.entities.is_empty() || page.next_id <= after) {
            return Err("恢复快照分页无效".into());
        }
        cursor = Some(page.cursor);
        generation = page.generation;
        after = page.next_id;
        entities.extend(page.entities);
        if !page.has_more {
            break;
        }
    }
    store
        .entities_rebase(&entities, cursor.unwrap_or(0), &generation, &p.device_id)
        .await
}
async fn pull_changes(
    store: &Store,
    client: &reqwest::Client,
    p: &Pairing,
    base: &str,
) -> Result<(), String> {
    if store.entities_generation().await?.is_none() {
        recover_snapshot(store, client, p, base).await?;
    }
    for _ in 0..50 {
        let cursor = store.entities_cursor().await?;
        let response = client
            .get(format!("{base}/v1/entities/changes"))
            .bearer_auth(&p.token)
            .query(&[("after", cursor), ("limit", 25)])
            .send()
            .await
            .map_err(|_| "离线或证书验证失败；本机内容已保留")?;
        if response.status() == reqwest::StatusCode::UNAUTHORIZED {
            return Err("登录已过期，请重新登录。".into());
        }
        if !response.status().is_success() {
            let detail: Value = decode(response).await.unwrap_or(json!({}));
            if detail["error"] == "INVALID_CURSOR" {
                recover_snapshot(store, client, p, base).await?;
                continue;
            }
            return Err("无法拉取全域变更；本机内容已保留".into());
        }
        let page: GeneratedFeed = decode(response).await?;
        if store.entities_generation().await?.as_deref() != Some(page.generation.as_str()) {
            recover_snapshot(store, client, p, base).await?;
            continue;
        }
        store.entities_pull(&page.feed, &p.device_id).await?;
        if !page.feed.has_more {
            return Ok(());
        }
    }
    Err("同步积压较多，本机内容已保留，稍后继续".into())
}
pub struct LanRuntime {
    pub workspace_read: tokio::sync::Notify,
    pub sync_trigger: tokio::sync::Notify,
    pub pairing_path: PathBuf,
    pub cycle_lock: tokio::sync::Mutex<()>,
    pub status: tokio::sync::RwLock<Value>,
}
#[tauri::command]
pub fn lan_sync_poke(runtime: tauri::State<'_, LanRuntime>) {
    runtime.sync_trigger.notify_one();
}
#[tauri::command]
pub async fn lan_sync_now(app: tauri::AppHandle) -> Value {
    let runtime = app.state::<LanRuntime>();
    // A click during a scheduled cycle gets a fresh pass after that cycle commits.
    let _guard = runtime.cycle_lock.lock().await;
    let db = app.state::<LocalDatabase>();
    let status = match cycle(&db, &runtime.pairing_path).await {
        Ok(s) => s,
        Err(message) => {
            let mut s = match db.get(None).await {
                Ok(store) => store.entities_status().await.unwrap_or(json!({})),
                Err(_) => json!({}),
            };
            s["state"] = json!(if runtime.pairing_path.exists() { "offline" } else { "unpaired" });
            s["message"] = json!(message);
            s
        }
    };
    *runtime.status.write().await = status.clone();
    let _ = app.emit("praxis-lan-sync", &status);
    status
}
async fn stream_changes(app: tauri::AppHandle) {
    let mut backoff = Duration::from_secs(2);
    loop {
        let runtime = app.state::<LanRuntime>();
        let Ok(p) = pairing(&runtime.pairing_path) else {
            tokio::time::sleep(Duration::from_secs(5)).await;
            continue;
        };
        let base = p.base_url.trim_end_matches('/');
        let mut builder = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10));
        if !p.ca_pem.is_empty() {
            if let Ok(cert) = reqwest::Certificate::from_pem(p.ca_pem.as_bytes()) {
                builder = builder
                    .tls_built_in_root_certs(false)
                    .add_root_certificate(cert);
            } else {
                tokio::time::sleep(Duration::from_secs(15)).await;
                continue;
            }
        }
        let Ok(client) = builder.build() else {
            tokio::time::sleep(Duration::from_secs(10)).await;
            continue;
        };
        let response = match client
            .get(format!("{base}/v1/entities/stream"))
            .bearer_auth(&p.token)
            .header("Accept", "text/event-stream")
            .send()
            .await
        {
            Ok(res) => res,
            Err(_) => {
                tokio::time::sleep(backoff).await;
                backoff = (backoff * 2).min(Duration::from_secs(15));
                continue;
            }
        };
        if response.status().as_u16() == 404 || response.status().as_u16() == 405 {
            // Older server without SSE stream; fall back quietly to scheduled polling.
            tokio::time::sleep(Duration::from_secs(60)).await;
            continue;
        }
        if !response.status().is_success() {
            tokio::time::sleep(backoff).await;
            backoff = (backoff * 2).min(Duration::from_secs(15));
            continue;
        }
        backoff = Duration::from_secs(2);
        let mut response = response;
        let mut buf = String::new();
        let mut current_event = String::new();
        loop {
            let next = tokio::time::timeout(Duration::from_secs(45), response.chunk()).await;
            let Ok(Ok(Some(chunk))) = next else {
                break;
            };
            if buf.len() + chunk.len() > 65536 {
                break;
            }
            buf.push_str(&String::from_utf8_lossy(&chunk));
            while let Some(pos) = buf.find('\n') {
                let line = buf[..pos].trim_end_matches('\r').to_string();
                buf.drain(..=pos);
                if line.is_empty() {
                    current_event.clear();
                } else if let Some(ev) = line.strip_prefix("event:") {
                    current_event = ev.trim().to_string();
                } else if let Some(data) = line.strip_prefix("data:") {
                    if current_event.is_empty() || current_event == "change" {
                        if let Ok(parsed) = serde_json::from_str::<Value>(data.trim()) {
                            let sender = parsed.get("deviceId").and_then(|v| v.as_str());
                            if sender != Some(p.device_id.as_str()) {
                                runtime.sync_trigger.notify_one();
                            }
                        }
                    }
                }
            }
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}
pub fn start(app: tauri::AppHandle) {
    let stream_app = app.clone();
    tauri::async_runtime::spawn(async move {
        let runtime = stream_app.state::<LanRuntime>();
        let _ = tokio::time::timeout(Duration::from_secs(5), runtime.workspace_read.notified()).await;
        stream_changes(stream_app).await;
    });
    tauri::async_runtime::spawn(async move {
        // Let the first workspace read use the single database connection before
        // a recovery snapshot takes it. Other startup views still sync on schedule.
        let runtime = app.state::<LanRuntime>();
        let _ = tokio::time::timeout(Duration::from_secs(5), runtime.workspace_read.notified()).await;
        loop {
            lan_sync_now(app.clone()).await;
            tokio::select! {
                _ = runtime.sync_trigger.notified() => {
                    tokio::time::sleep(Duration::from_millis(150)).await;
                }
                _ = tokio::time::sleep(Duration::from_secs(3)) => {}
            }
        }
    });
}
