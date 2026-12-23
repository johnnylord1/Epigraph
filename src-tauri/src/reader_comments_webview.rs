use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Rect};
use url::{Host, Url};

const LABEL_PREFIX: &str = "reader-comments-";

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
        let _ = (app, label, bounds, dark);
        Err("Embedded reader comments require WebView2".into())
    }
    #[cfg(windows)]
    {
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
        if let Some(previous) = app.get_webview(&label) {
            previous.close().map_err(|error| error.to_string())?;
        }
        let builder = WebviewBuilder::new(
            label,
            WebviewUrl::External(Url::parse("about:blank").unwrap()),
        )
        .incognito(true)
        .focused(false)
        .devtools(false)
        .initialization_script(include_str!("reader_comments_focus.js"))
        .on_navigation(|target| target.as_str() == "about:blank" || public_https(target))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, _| false);
        let webview = window
            .add_child(builder, bounds.position, bounds.size)
            .map_err(|error| error.to_string())?;
        let (ready, installed) = tokio::sync::oneshot::channel();
        if webview
            .with_webview(move |platform| {
                let result = configure_and_navigate(&platform, app, owner, session_id, &url, dark);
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

#[cfg(windows)]
fn configure_and_navigate(
    platform: &tauri::webview::PlatformWebview,
    app: AppHandle,
    owner: String,
    session_id: String,
    url: &Url,
    dark: Option<bool>,
) -> windows::core::Result<()> {
    use tauri::{Emitter, EventTarget};
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
    use windows::core::{Interface, HSTRING, PWSTR};
    use windows::Win32::Foundation::E_FAIL;

    let controller = platform.controller();
    let environment = platform.environment();
    let emit = move |state, host: Option<String>| {
        let _ = app.emit_to(
            EventTarget::webview(&owner),
            "reader-comments-state",
            CommentsEvent {
                session_id: session_id.clone(),
                state,
                host,
            },
        );
    };
    let mut token = 0;
    // WebView2 interfaces and callbacks below run on the webview thread.
    unsafe {
        controller.SetIsVisible(false)?;
        let core = controller.CoreWebView2()?;
        let profile = core.cast::<ICoreWebView2_13>()?.Profile()?;
        let mut private = windows::core::BOOL::default();
        profile.IsInPrivateModeEnabled(&mut private)?;
        if !private.as_bool() {
            return Err(windows::core::Error::from_hresult(E_FAIL));
        }
        // Sites that follow the system scheme match the reader's chrome instead of flashing a white page beside it.
        if let Some(dark) = dark {
            let _ = profile.SetPreferredColorScheme(if dark {
                COREWEBVIEW2_PREFERRED_COLOR_SCHEME_DARK
            } else {
                COREWEBVIEW2_PREFERRED_COLOR_SCHEME_LIGHT
            });
        }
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
                let host = Url::parse(&source)
                    .ok()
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
}
