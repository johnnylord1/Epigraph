mod store;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, EventTarget, Manager, PhysicalPosition, PhysicalSize, Rect};
use url::{Host, Url};

const LABEL_PREFIX: &str = "reader-comments-";
/// A sign-in window a comments page opened is labelled `<page label>-signin-<n>`: like the page, it matches no
/// capability, so it can call no application command.
const SIGN_IN_INFIX: &str = "-signin-";
/// Sign-in windows one comments page may have open at once.
const SIGN_IN_WINDOWS: usize = 2;
/// Sites whose sign-in a comments page may open in a window: the comment services and the accounts they accept.
/// Anything else a page tries to open (ads, other sites) stays blocked.
const SIGN_IN_PROVIDERS: &[&str] = &[
    "disqus.com",
    "google.com",
    "facebook.com",
    "x.com",
    "twitter.com",
    "apple.com",
    "discord.com",
];

/// Opening and clearing never overlap, so a page never starts on a folder a clear is moving away.
static STORE_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Deserialize)]
pub(crate) struct CommentsBounds {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

impl CommentsBounds {
    fn clipped(self, client: PhysicalSize<u32>) -> Option<Rect> {
        let x = u32::try_from(self.x).ok()?;
        let y = u32::try_from(self.y).ok()?;
        let width = self.width.min(client.width.checked_sub(x)?);
        let height = self.height.min(client.height.checked_sub(y)?);
        (width > 0 && height > 0).then_some(Rect {
            position: PhysicalPosition::new(self.x, self.y).into(),
            size: PhysicalSize::new(width, height).into(),
        })
    }
}

fn comments_label(owner: Option<&str>, session_id: &str) -> Result<String, String> {
    let owner = owner.unwrap_or("main");
    let valid_owner = owner == "main"
        || owner
            .strip_prefix("detached-reader-")
            .is_some_and(|suffix| {
                !suffix.is_empty()
                    && suffix.len() <= 36
                    && suffix.bytes().all(|byte| byte.is_ascii_alphanumeric())
            });
    if !valid_owner || session_id.len() != 36 || uuid::Uuid::parse_str(session_id).is_err() {
        return Err("Invalid reader comments session".into());
    }
    Ok(format!("{LABEL_PREFIX}{owner}-{session_id}"))
}

fn host_within(host: &str, domain: &str) -> bool {
    host == domain
        || host
            .strip_suffix(domain)
            .is_some_and(|rest| rest.ends_with('.'))
}

/// The site a host belongs to, close enough for telling a page's own sign-in from somebody else's window:
/// the last two labels, or three under a country code with a short second level (`example.co.uk`, `site.com.br`).
fn site_of(host: &str) -> String {
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    let labels: Vec<&str> = host.split('.').collect();
    let count = labels.len();
    let keep = if count >= 3 && labels[count - 1].len() == 2 && labels[count - 2].len() <= 3 {
        3
    } else {
        2
    };
    labels[count.saturating_sub(keep)..].join(".")
}

/// A window a comments page may open: a public https page on the page's own site, or on a sign-in provider.
fn sign_in_window_allowed(target: &Url, page: Option<&Url>) -> bool {
    if !public_https(target) {
        return false;
    }
    let Some(host) = target.host_str() else {
        return false;
    };
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    SIGN_IN_PROVIDERS
        .iter()
        .any(|provider| host_within(&host, provider))
        || page
            .and_then(Url::host_str)
            .is_some_and(|page| site_of(page) == site_of(&host))
}

pub(crate) fn public_https(url: &Url) -> bool {
    let Some(Host::Domain(host)) = url.host() else {
        return false;
    };
    let host = host.trim_end_matches('.');
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && host.contains('.')
        && ![".localhost", ".local", ".internal", ".lan"]
            .iter()
            .any(|suffix| host.ends_with(suffix))
}

/// The addresses a public https URL resolves to, or nothing when any of them is private: the caller pins
/// its connection to these, so a second lookup cannot swap in a local address.
pub(crate) async fn public_addresses(url: &Url) -> Option<Vec<std::net::SocketAddr>> {
    use std::{net::IpAddr, time::Duration};

    fn public_ip(ip: IpAddr) -> bool {
        match ip {
            IpAddr::V4(ip) => {
                let [first, second, ..] = ip.octets();
                first != 0
                    && first < 224
                    && !(first == 100 && (64..128).contains(&second))
                    && !ip.is_private()
                    && !ip.is_loopback()
                    && !ip.is_link_local()
                    && !ip.is_documentation()
                    && !ip.is_broadcast()
            }
            IpAddr::V6(ip) => ip.to_ipv4_mapped().map_or_else(
                || ip.segments()[0] & 0xe000 == 0x2000,
                |v4| public_ip(v4.into()),
            ),
        }
    }

    let host = url.host_str()?;
    let port = url.port_or_known_default().unwrap_or(443);
    let Ok(Ok(addresses)) = tokio::time::timeout(
        Duration::from_secs(4),
        tokio::net::lookup_host((host, port)),
    )
    .await
    else {
        return None;
    };
    let addresses: Vec<_> = addresses.collect();
    (!addresses.is_empty() && addresses.iter().all(|address| public_ip(address.ip())))
        .then_some(addresses)
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CommentsEvent {
    session_id: String,
    state: &'static str,
    /// The site the page came from, so a detached reader (which never sees the URL) can name it too.
    host: Option<String>,
}

fn emit_state(app: &AppHandle, owner: &str, session_id: String, state: &'static str, host: Option<String>) {
    let _ = app.emit_to(
        EventTarget::webview(owner),
        "reader-comments-state",
        CommentsEvent {
            session_id,
            state,
            host,
        },
    );
}

/// The owner and session a comments page label names: `reader-comments-<owner>-<session uuid>`.
fn label_parts(label: &str) -> Option<(&str, &str)> {
    let rest = label.strip_prefix(LABEL_PREFIX)?;
    let split = rest.len().checked_sub(37).filter(|&split| rest.is_char_boundary(split))?;
    let (owner, session) = rest.split_at(split);
    let session = session.strip_prefix('-')?;
    comments_label(Some(owner), session)
        .is_ok_and(|expected| expected == label)
        .then_some((owner, session))
}

/// Closes the sign-in windows a comments page opened; their page is gone, so nothing would hear them finish.
fn close_sign_in_windows(app: &AppHandle, label: &str) {
    let prefix = format!("{label}{SIGN_IN_INFIX}");
    for (window_label, window) in app.webview_windows() {
        if window_label.starts_with(&prefix) {
            let _ = window.close();
        }
    }
}

#[tauri::command]
pub(crate) async fn reader_comments_open(
    app: AppHandle,
    owner: Option<String>,
    session_id: String,
    url: String,
    bounds: CommentsBounds,
    dark: Option<bool>,
) -> Result<bool, String> {
    let label = comments_label(owner.as_deref(), &session_id)?;
    let Ok(url) = Url::parse(&url) else {
        return Ok(false);
    };
    if !public_https(&url) {
        return Ok(false);
    }

    #[cfg(not(windows))]
    {
        // Only WebView2 can lay a site page over the reader here, so other systems open it in the browser, signed
        // in as the person already is there, and the panel closes again.
        use tauri_plugin_shell::ShellExt;

        let _ = (label, bounds, dark);
        let url = crate::reader_comments_count::discussion_page(&url)
            .await
            .unwrap_or(url);
        #[allow(deprecated)]
        app.shell()
            .open(url.as_str(), None)
            .map_err(|error| error.to_string())?;
        emit_state(
            &app,
            owner.as_deref().unwrap_or("main"),
            session_id,
            "close",
            None,
        );
        Ok(true)
    }
    #[cfg(windows)]
    {
        use std::sync::{Arc, Mutex};
        use tauri::webview::{NewWindowResponse, WebviewBuilder};
        use tauri::WebviewUrl;

        let url = crate::reader_comments_count::discussion_page(&url)
            .await
            .unwrap_or(url);
        if public_addresses(&url).await.is_none() {
            return Ok(false);
        }
        let owner = owner.unwrap_or_else(|| "main".into());
        let window = app.get_window(&owner).ok_or("Reader window closed")?;
        let client = window.inner_size().map_err(|error| error.to_string())?;
        let bounds = bounds
            .clipped(client)
            .ok_or("Invalid reader comments area")?;

        // Held until the page exists, so a clear cannot move the folder out from under it.
        let _store = STORE_LOCK.lock().await;
        // Sign-ins persist in a folder of their own; without one (debug builds, or a folder the app cannot use)
        // the page opens in a private session, as before.
        let root = if store::Store::usable_in_this_run() {
            store::Store::locate().and_then(|store| match store.prepare() {
                Ok(root) => root,
                Err(error) => {
                    eprintln!("[reader-comments] private session: {error}");
                    None
                }
            })
        } else {
            None
        };

        if let Some(previous) = app.get_webview(&label) {
            previous.close().map_err(|error| error.to_string())?;
        }
        close_sign_in_windows(&app, &label);

        let page = Arc::new(Mutex::new(url.clone()));
        let sign_in = SignIn {
            app: app.clone(),
            owner: owner.clone(),
            label: label.clone(),
            root: root.clone(),
        };
        let opener_page = page.clone();
        let mut builder = WebviewBuilder::new(
            label,
            WebviewUrl::External(Url::parse("about:blank").unwrap()),
        )
        .incognito(root.is_none())
        .focused(false)
        .devtools(false)
        .initialization_script(include_str!("reader_comments_focus.js"))
        .on_navigation(|target| target.as_str() == "about:blank" || public_https(target))
        .on_new_window(move |target, features| {
            let page = opener_page.lock().ok().map(|page| page.clone());
            if !sign_in_window_allowed(&target, page.as_ref()) {
                return NewWindowResponse::Deny;
            }
            match sign_in.open(features) {
                Some(window) => NewWindowResponse::Create { window },
                None => NewWindowResponse::Deny,
            }
        })
        .on_download(|_, _| false);
        if let Some(root) = &root {
            builder = builder.data_directory(root.clone());
        }
        let webview = window
            .add_child(builder, bounds.position, bounds.size)
            .map_err(|error| error.to_string())?;
        let (ready, installed) = tokio::sync::oneshot::channel();
        if webview
            .with_webview(move |platform| {
                let result = configure_and_navigate(
                    &platform, app, owner, session_id, &url, dark, root, page,
                );
                if let Err(error) = &result {
                    eprintln!("[reader-comments] could not configure the page: {error}");
                }
                let _ = ready.send(result.is_ok());
            })
            .is_err()
        {
            let _ = webview.close();
            return Err("Could not initialize reader comments".into());
        }
        if !matches!(
            tokio::time::timeout(std::time::Duration::from_secs(3), installed).await,
            Ok(Ok(true))
        ) {
            let _ = webview.close();
            return Err("Could not initialize reader comments".into());
        }
        Ok(true)
    }
}

#[tauri::command]
pub(crate) async fn reader_comments_resize(
    app: AppHandle,
    owner: Option<String>,
    session_id: String,
    bounds: CommentsBounds,
) -> Result<(), String> {
    let label = comments_label(owner.as_deref(), &session_id)?;
    let Some(webview) = app.get_webview(&label) else {
        return Ok(());
    };
    let client = webview
        .window()
        .inner_size()
        .map_err(|error| error.to_string())?;
    if let Some(bounds) = bounds.clipped(client) {
        webview
            .set_bounds(bounds)
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn reader_comments_focus(
    app: AppHandle,
    owner: Option<String>,
    session_id: String,
) -> Result<(), String> {
    let label = comments_label(owner.as_deref(), &session_id)?;
    if let Some(webview) = app.get_webview(&label) {
        webview.set_focus().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn reader_comments_close(
    app: AppHandle,
    owner: Option<String>,
    session_id: String,
    refocus: Option<bool>,
) -> Result<(), String> {
    let label = comments_label(owner.as_deref(), &session_id)?;
    close_sign_in_windows(&app, &label);
    if let Some(webview) = app.get_webview(&label) {
        webview.close().map_err(|error| error.to_string())?;
    }
    // Closing the page while it held the keyboard leaves it with the bare window; hand it back to the reader.
    if refocus == Some(true) {
        if let Some(reader) = app.get_webview(owner.as_deref().unwrap_or("main")) {
            let _ = reader.set_focus();
        }
    }
    Ok(())
}

/// Signs out of every site shown in reader comments: closes the open comment pages and their sign-in windows,
/// then removes the comments sign-in folder (cookies, site storage, Cloudflare clearance). Nothing else is
/// touched: the folder holds no library, download, backup or app data. Returns `"cleared"`, or `"scheduled"`
/// when the folder was still in use; comment pages then open in a private session until it is removed.
#[tauri::command]
pub(crate) async fn reader_comments_clear_sign_ins(app: AppHandle) -> Result<&'static str, String> {
    use std::time::{Duration, Instant};

    let _store = STORE_LOCK.lock().await;
    for (label, window) in app.webview_windows() {
        if label.starts_with(LABEL_PREFIX) {
            let _ = window.close();
        }
    }
    for (label, webview) in app.webviews() {
        let Some((owner, session)) = label_parts(&label) else {
            continue;
        };
        let _ = webview.close();
        // The panel that showed it closes too, instead of framing an empty space.
        emit_state(&app, owner, session.to_owned(), "close", None);
    }
    let Some(store) = store::Store::locate() else {
        return Ok(store::Cleared::Done.as_str());
    };
    // The browser behind the closed pages takes a moment to exit and let go of the folder.
    let deadline = Instant::now() + Duration::from_secs(6);
    loop {
        let attempt = store.clone();
        let cleared = tokio::task::spawn_blocking(move || attempt.clear())
            .await
            .map_err(|error| error.to_string())?
            .map_err(|error| error.to_string())?;
        if cleared == store::Cleared::Done || Instant::now() >= deadline {
            return Ok(cleared.as_str());
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

/// What a comments page needs to open a sign-in window of its own.
#[cfg(windows)]
struct SignIn {
    app: AppHandle,
    owner: String,
    label: String,
    root: Option<std::path::PathBuf>,
}

#[cfg(windows)]
impl SignIn {
    /// A small window owned by the reader, in the page's own browser profile (WebView2 hands a new window only
    /// to one that shares it), so `window.opener` keeps working and the sign-in lands where the page reads it.
    /// It follows the page's rules: public https only, no further windows, no downloads, no permissions.
    fn open(&self, features: tauri::webview::NewWindowFeatures) -> Option<tauri::WebviewWindow> {
        use std::sync::atomic::{AtomicU64, Ordering};
        use std::time::Duration;
        use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
        use tauri::WebviewUrl;

        static NEXT: AtomicU64 = AtomicU64::new(1);
        let prefix = format!("{}{SIGN_IN_INFIX}", self.label);
        let open = self
            .app
            .webview_windows()
            .keys()
            .filter(|label| label.starts_with(&prefix))
            .count();
        if open >= SIGN_IN_WINDOWS {
            return None;
        }
        let owner = self.app.get_window(&self.owner)?.hwnd().ok()?;
        let label = format!("{prefix}{}", NEXT.fetch_add(1, Ordering::Relaxed));
        let window = WebviewWindowBuilder::new(
            &self.app,
            &label,
            WebviewUrl::External(Url::parse("about:blank").unwrap()),
        )
        .title("Epigraph")
        .inner_size(500.0, 680.0)
        .min_inner_size(360.0, 420.0)
        .center()
        .parent_raw(owner)
        .incognito(self.root.is_none())
        .devtools(false)
        .window_features(features)
        .on_navigation(|target| target.as_str() == "about:blank" || public_https(target))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, _| false)
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(&title);
        })
        .build()
        .ok()?;
        // The rules must be in place before WebView2 sends the window to the site, so wait for them here (this
        // runs on a thread of its own, not the window's).
        let (ready, installed) = std::sync::mpsc::channel();
        let app = self.app.clone();
        let root = self.root.clone();
        let configured = window.with_webview(move |platform| {
            let result = configure_sign_in(&platform, app, label, root.as_deref());
            if let Err(error) = &result {
                eprintln!("[reader-comments] could not configure a sign-in window: {error}");
            }
            let _ = ready.send(result.is_ok());
        });
        if configured.is_err() || installed.recv_timeout(Duration::from_secs(3)) != Ok(true) {
            let _ = window.destroy();
            return None;
        }
        Some(window)
    }
}

/// The profile must be the one the page was meant to get: the comments folder, or a private session. Anything
/// else (a `WEBVIEW2_USER_DATA_FOLDER` the app did not expect) would put site sign-ins in the app's own data.
#[cfg(windows)]
unsafe fn verify_profile(
    core: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2,
    root: Option<&std::path::Path>,
) -> windows::core::Result<webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Profile> {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
    use windows::core::{Interface, PWSTR};
    use windows::Win32::Foundation::E_FAIL;

    let profile = core.cast::<ICoreWebView2_13>()?.Profile()?;
    let mut private = windows::core::BOOL::default();
    profile.IsInPrivateModeEnabled(&mut private)?;
    let expected = match root {
        None => private.as_bool(),
        Some(root) => {
            let mut path = PWSTR::null();
            profile.ProfilePath(&mut path)?;
            let path = std::path::PathBuf::from(take_pwstr(path));
            !private.as_bool()
                && match (std::fs::canonicalize(&path), std::fs::canonicalize(root)) {
                    (Ok(path), Ok(root)) => path.starts_with(root),
                    _ => false,
                }
        }
    };
    if expected {
        Ok(profile)
    } else {
        Err(windows::core::Error::from_hresult(E_FAIL))
    }
}

/// The rules every comments page and sign-in window shares: no host bridge, no context menu, every permission
/// denied, and only public https (plus inline data) on the network.
#[cfg(windows)]
unsafe fn harden(
    core: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2,
    environment: webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Environment,
) -> windows::core::Result<()> {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
    use windows::core::{Interface, HSTRING, PWSTR};

    let mut token = 0;
    let settings = core.Settings()?;
    settings.SetIsWebMessageEnabled(false)?;
    settings.SetAreHostObjectsAllowed(false)?;
    settings.SetAreDefaultContextMenusEnabled(false)?;
    core.add_PermissionRequested(
        &PermissionRequestedEventHandler::create(Box::new(|_, args| {
            if let Some(args) = args {
                args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
            }
            Ok(())
        })),
        &mut token,
    )?;

    let filter = HSTRING::from("*");
    if let Ok(core22) = core.cast::<ICoreWebView2_22>() {
        core22.AddWebResourceRequestedFilterWithRequestSourceKinds(
            &filter,
            COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
            COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
        )?;
    } else {
        core.AddWebResourceRequestedFilter(&filter, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?;
    }
    core.add_WebResourceRequested(
        &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut uri = PWSTR::null();
            args.Request()?.Uri(&mut uri)?;
            let uri = take_pwstr(uri);
            let allowed = Url::parse(&uri).is_ok_and(|url| {
                public_https(&url) || matches!(url.scheme(), "data" | "blob" | "about")
            });
            if !allowed {
                let response = environment.CreateWebResourceResponse(
                    None,
                    403,
                    &HSTRING::from("Forbidden"),
                    &HSTRING::new(),
                )?;
                args.SetResponse(&response)?;
            }
            Ok(())
        })),
        &mut token,
    )?;
    Ok(())
}

#[cfg(windows)]
fn configure_sign_in(
    platform: &tauri::webview::PlatformWebview,
    app: AppHandle,
    label: String,
    root: Option<&std::path::Path>,
) -> windows::core::Result<()> {
    use webview2_com::*;

    let controller = platform.controller();
    unsafe {
        let core = controller.CoreWebView2()?;
        verify_profile(&core, root)?;
        harden(&core, platform.environment())?;
        // `window.close()` from the site (a finished sign-in) closes the whole window, not only its page.
        let mut token = 0;
        core.add_WindowCloseRequested(
            &WindowCloseRequestedEventHandler::create(Box::new(move |_, _| {
                let app = app.clone();
                let label = label.clone();
                // Not from inside WebView2's own callback: the close runs once it has returned.
                std::thread::spawn(move || {
                    if let Some(window) = app.get_webview_window(&label) {
                        let _ = window.close();
                    }
                });
                Ok(())
            })),
            &mut token,
        )?;
    }
    Ok(())
}

#[cfg(windows)]
#[allow(clippy::too_many_arguments)]
fn configure_and_navigate(
    platform: &tauri::webview::PlatformWebview,
    app: AppHandle,
    owner: String,
    session_id: String,
    url: &Url,
    dark: Option<bool>,
    root: Option<std::path::PathBuf>,
    page: std::sync::Arc<std::sync::Mutex<Url>>,
) -> windows::core::Result<()> {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
    use windows::core::{Interface, HSTRING, PWSTR};

    let controller = platform.controller();
    let emit = move |state, host: Option<String>| {
        emit_state(&app, &owner, session_id.clone(), state, host);
    };
    let mut token = 0;
    // WebView2 interfaces and callbacks below run on the webview thread.
    unsafe {
        controller.SetIsVisible(false)?;
        let core = controller.CoreWebView2()?;
        let profile = verify_profile(&core, root.as_deref())?;
        // Sites that follow the system scheme match the reader's chrome instead of flashing a white page beside it.
        if let Some(dark) = dark {
            let _ = profile.SetPreferredColorScheme(if dark {
                COREWEBVIEW2_PREFERRED_COLOR_SCHEME_DARK
            } else {
                COREWEBVIEW2_PREFERRED_COLOR_SCHEME_LIGHT
            });
        }
        // Balanced tracking prevention blocks the storage of comment services embedded in a site (Disqus is on
        // the tracker lists), which signs people out on every page. Only this profile is relaxed.
        if root.is_some() {
            if let Ok(profile) = profile.cast::<ICoreWebView2Profile3>() {
                let _ = profile.SetPreferredTrackingPreventionLevel(
                    COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_BASIC,
                );
            }
        }
        harden(&core, platform.environment())?;

        let notify_close = emit.clone();
        controller.add_AcceleratorKeyPressed(
            &AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut key = 0;
                let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
                args.VirtualKey(&mut key)?;
                args.KeyEventKind(&mut kind)?;
                if key == 27 && kind == COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN {
                    args.SetHandled(true)?;
                    notify_close("close", None);
                }
                Ok(())
            })),
            &mut token,
        )?;

        let mut shown = false;
        core.add_NavigationCompleted(
            &NavigationCompletedEventHandler::create(Box::new(move |sender, args| {
                let (Some(sender), Some(args)) = (sender, args) else {
                    return Ok(());
                };
                let mut source = PWSTR::null();
                sender.Source(&mut source)?;
                let source = take_pwstr(source);
                if source == "about:blank" {
                    return Ok(());
                }
                let source = Url::parse(&source).ok();
                // Sign-in windows are allowed for the site the page is on now, not the one it started on.
                if let (Some(source), Ok(mut page)) = (&source, page.lock()) {
                    *page = source.clone();
                }
                let host = source
                    .as_ref()
                    .and_then(|url| url.host_str().map(|host| host.trim_start_matches("www.").to_owned()));
                let mut success = windows::core::BOOL::default();
                args.IsSuccess(&mut success)?;
                // A page the site answered with an error status (Cloudflare's 403 "Just a moment...", a bot
                // check) is still the site's page and the person's to pass, so any answer counts.
                let mut status = 0;
                if let Ok(args) = args.cast::<ICoreWebView2NavigationCompletedEventArgs2>() {
                    let _ = args.HttpStatusCode(&mut status);
                }
                if success.as_bool() || status != 0 {
                    shown = true;
                    controller.SetIsVisible(true)?;
                    emit("ready", host);
                    return Ok(());
                }
                let mut error = COREWEBVIEW2_WEB_ERROR_STATUS::default();
                args.WebErrorStatus(&mut error)?;
                // A navigation the page replaced (a challenge reloading itself, a blocked link) is no failure,
                // and once the page is up, its own error page is better than closing the panel under the reader.
                if shown || error == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED {
                    return Ok(());
                }
                controller.SetIsVisible(false)?;
                emit("failed", host);
                Ok(())
            })),
            &mut token,
        )?;
        core.Navigate(&HSTRING::from(url.as_str()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comments_reject_private_and_local_urls() {
        for input in [
            "https://127.0.0.1/test",
            "https://[::1]/test",
            "https://router.local/test",
            "http://example.org/test",
            "https://user@example.org/test",
            "file:///test",
        ] {
            assert!(!public_https(&Url::parse(input).unwrap()), "{input}");
        }
        assert!(public_https(
            &Url::parse("https://www.webtoons.com/episode?episode_no=10").unwrap()
        ));
    }

    #[test]
    fn comments_bounds_keep_a_child_inside_its_reader() {
        let bounds = CommentsBounds {
            x: 750,
            y: 30,
            width: 400,
            height: 800,
        };
        let clipped = bounds.clipped(PhysicalSize::new(800, 600)).unwrap();
        assert!(
            matches!(clipped.size, tauri::Size::Physical(size) if size.width == 50 && size.height == 570)
        );
        assert!(CommentsBounds {
            x: -1,
            y: 0,
            width: 100,
            height: 100
        }
        .clipped(PhysicalSize::new(800, 600))
        .is_none());
    }

    #[test]
    fn sign_in_windows_open_only_for_the_page_site_or_a_provider() {
        let page = Url::parse("https://www.webtoons.com/en/episode?episode_no=10").unwrap();
        let allowed = |target: &str| sign_in_window_allowed(&Url::parse(target).unwrap(), Some(&page));
        assert!(allowed("https://disqus.com/next/login/"));
        assert!(allowed("https://accounts.google.com/o/oauth2/auth"));
        assert!(allowed("https://m.webtoons.com/member/login"));
        assert!(!allowed("https://ads.example-network.com/click"));
        assert!(!allowed("https://evildisqus.com/login"));
        assert!(!allowed("https://disqus.com.evil.net/login"));
        assert!(!allowed("http://disqus.com/next/login/"));
        assert!(!allowed("https://127.0.0.1/login"));
        assert!(!allowed("https://router.local/login"));
        assert!(!sign_in_window_allowed(
            &Url::parse("https://m.webtoons.com/member/login").unwrap(),
            None
        ));
    }

    #[test]
    fn site_of_keeps_short_country_second_levels() {
        assert_eq!(site_of("www.example.co.uk"), "example.co.uk");
        assert_eq!(site_of("m.site.com.br"), "site.com.br");
        assert_eq!(site_of("www.webtoons.com"), "webtoons.com");
        assert_eq!(site_of("example.com."), "example.com");
        assert_ne!(site_of("a.example.co.uk"), site_of("b.other.co.uk"));
    }

    #[test]
    fn sign_in_labels_lead_back_to_their_page() {
        let session = uuid::Uuid::new_v4().to_string();
        let label = comments_label(Some("detached-reader-abc123"), &session).unwrap();
        assert_eq!(label_parts(&label), Some(("detached-reader-abc123", session.as_str())));
        assert_eq!(label_parts("reader-comments-main-not-a-uuid"), None);
        assert_eq!(label_parts("main"), None);
    }
}
