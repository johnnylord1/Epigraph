//! How many comments a chapter has, for the badge on the reader's Comments button.
//!
//! Only sources that publish the number get one: each adapter asks that source's own public API with the
//! chapter's own address, so nothing about the reader leaves the app beyond what opening the chapter's page
//! would send. Requests are pinned to public addresses and re-checked on every redirect.

use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};

use reqwest::{header::LOCATION, redirect, Client};
use serde::Serialize;
use serde_json::Value;
use url::Url;

use crate::reader_comments_webview::{public_addresses, public_https};

const USER_AGENT: &str = concat!("Epigraph/", env!("CARGO_PKG_VERSION"));
const BODY_LIMIT: usize = 2 * 1024 * 1024;

/// Every chapter shown asks once; turning back to it, or opening its comments, reuses the answer for a while.
type Cache = HashMap<String, (Instant, Option<CommentsCount>)>;
static CACHE: LazyLock<Mutex<Cache>> = LazyLock::new(Default::default);

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CommentsCount {
    total: u32,
    /// The source only listed its first page, so the total is a floor.
    more: bool,
    /// Where the discussion actually lives when it is not on the chapter's page (a forum thread).
    page: Option<String>,
}

#[derive(Debug, PartialEq)]
enum Source {
    MangaDex { chapter: String },
    Webtoon { page: String },
    Asura { series: String, chapter: String },
    WeebCentral { chapter: String },
}

fn source(url: &Url) -> Option<Source> {
    let host = url.host_str()?.trim_end_matches('.').to_ascii_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host);
    let segments: Vec<&str> = url.path_segments()?.filter(|part| !part.is_empty()).collect();
    match host {
        "mangadex.org" => match segments.as_slice() {
            ["chapter", id, ..] if uuid::Uuid::parse_str(id).is_ok() => Some(Source::MangaDex {
                chapter: id.to_ascii_lowercase(),
            }),
            _ => None,
        },
        "webtoons.com" | "m.webtoons.com" => {
            let number = |name: &str| {
                url.query_pairs()
                    .find(|(key, _)| key == name)
                    .map(|(_, value)| value.into_owned())
                    .filter(|value| !value.is_empty() && value.len() <= 12 && value.bytes().all(|byte| byte.is_ascii_digit()))
            };
            let kind = if segments.iter().any(|part| matches!(*part, "canvas" | "challenge")) { "c" } else { "w" };
            Some(Source::Webtoon {
                page: format!("{kind}_{}_{}", number("title_no")?, number("episode_no")?),
            })
        }
        "asurascans.com" | "asuracomic.net" => match segments.as_slice() {
            ["comics" | "series", series, "chapter", chapter, ..]
                if slug(series) && !chapter.is_empty() && chapter.len() <= 16
                    && chapter.bytes().all(|byte| byte.is_ascii_digit() || byte == b'.') =>
            {
                Some(Source::Asura {
                    series: (*series).to_owned(),
                    chapter: (*chapter).to_owned(),
                })
            }
            _ => None,
        },
        "weebcentral.com" => match segments.as_slice() {
            ["chapters", id] if id.len() == 26 && id.bytes().all(|byte| byte.is_ascii_alphanumeric()) => {
                Some(Source::WeebCentral {
                    chapter: id.to_ascii_uppercase(),
                })
            }
            _ => None,
        },
        _ => None,
    }
}

fn slug(value: &str) -> bool {
    !value.is_empty() && value.len() <= 160 && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
}

#[tauri::command]
pub(crate) async fn reader_comments_count(url: String) -> Result<Option<CommentsCount>, String> {
    let Some(url) = Url::parse(&url).ok().filter(public_https) else {
        return Ok(None);
    };
    Ok(lookup(&url).await)
}

/// A chapter whose discussion lives elsewhere (MangaDex keeps it in a forum thread) opens there instead.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) async fn discussion_page(url: &Url) -> Option<Url> {
    if !matches!(source(url)?, Source::MangaDex { .. }) {
        return None;
    }
    Url::parse(lookup(url).await?.page.as_deref()?)
        .ok()
        .filter(public_https)
}

fn fresh(entry: &(Instant, Option<CommentsCount>)) -> bool {
    // A miss may be a moment offline, so it is asked again sooner.
    entry.0.elapsed() < Duration::from_secs(if entry.1.is_some() { 300 } else { 60 })
}

async fn lookup(url: &Url) -> Option<CommentsCount> {
    let source = source(url)?;
    let key = url.as_str().to_owned();
    let cached = CACHE
        .lock()
        .ok()
        .and_then(|cache| cache.get(&key).filter(|entry| fresh(entry)).map(|entry| entry.1.clone()));
    if let Some(count) = cached {
        return count;
    }
    let count = tokio::time::timeout(Duration::from_secs(12), count(source))
        .await
        .ok()
        .flatten();
    if let Ok(mut cache) = CACHE.lock() {
        cache.retain(|_, entry| fresh(entry));
        if cache.len() < 512 {
            cache.insert(key, (Instant::now(), count.clone()));
        }
    }
    count
}

async fn count(source: Source) -> Option<CommentsCount> {
    match source {
        Source::MangaDex { chapter } => {
            let body = fetch(&format!("https://api.mangadex.org/statistics/chapter/{chapter}"), &[]).await?;
            mangadex_count(&serde_json::from_str(&body).ok()?, &chapter)
        }
        Source::Webtoon { page } => {
            let body = fetch(
                &format!(
                    "https://www.webtoons.com/p/api/community/v2/posts?pageId={page}&pinRepresentation=none&prevSize=0&nextSize=1"
                ),
                &[("service-ticket-id", "epicom")],
            )
            .await?;
            webtoon_count(&serde_json::from_str(&body).ok()?)
        }
        Source::Asura { series, chapter } => {
            let body = fetch(&format!("https://api.asurascans.com/api/series/{series}/chapters/{chapter}"), &[]).await?;
            let id = serde_json::from_str::<Value>(&body).ok()?.pointer("/data/chapter/id")?.as_u64()?;
            let body = fetch(&format!("https://api.asurascans.com/api/chapters/{id}/comments/count"), &[]).await?;
            let total = serde_json::from_str::<Value>(&body).ok()?.get("total")?.as_u64()?;
            Some(CommentsCount {
                total: u32::try_from(total).ok()?,
                more: false,
                page: None,
            })
        }
        Source::WeebCentral { chapter } => {
            let body = fetch(
                &format!("https://weebcentral.com/comments/contents/{chapter}?content_type=chapter"),
                &[],
            )
            .await?;
            Some(weebcentral_count(&body))
        }
    }
}

fn mangadex_count(body: &Value, chapter: &str) -> Option<CommentsCount> {
    let thread = body.pointer(&format!("/statistics/{chapter}/comments"))?;
    let id = thread.get("threadId")?.as_u64()?;
    Some(CommentsCount {
        total: u32::try_from(thread.get("repliesCount").and_then(Value::as_u64).unwrap_or(0)).ok()?,
        more: false,
        page: Some(format!("https://forums.mangadex.org/threads/{id}/")),
    })
}

fn webtoon_count(body: &Value) -> Option<CommentsCount> {
    let total = body.pointer("/result/activePostCount")?.as_u64()?;
    Some(CommentsCount {
        total: u32::try_from(total).ok()?,
        more: false,
        page: None,
    })
}

/// Weeb Central sends the first page of a chapter's comments as markup, with a link for the next page.
fn weebcentral_count(html: &str) -> CommentsCount {
    let total = html
        .match_indices("id=\"comment-")
        .filter(|(index, marker)| {
            let id = &html.as_bytes()[index + marker.len()..];
            id.len() > 26 && id[..26].iter().all(u8::is_ascii_alphanumeric) && id[26] == b'"'
        })
        .count();
    CommentsCount {
        total: u32::try_from(total).unwrap_or(u32::MAX),
        more: html.contains("?cursor="),
        page: None,
    }
}

async fn fetch(address: &str, headers: &[(&str, &str)]) -> Option<String> {
    let mut url = Url::parse(address).ok()?;
    for _ in 0..=3 {
        if !public_https(&url) {
            return None;
        }
        let host = url.host_str()?.to_owned();
        let addresses = public_addresses(&url).await?;
        let client = Client::builder()
            .user_agent(USER_AGENT)
            .no_proxy()
            .timeout(Duration::from_secs(8))
            .redirect(redirect::Policy::none())
            .resolve_to_addrs(&host, &addresses)
            .build()
            .ok()?;
        let mut request = client.get(url.clone());
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        let mut response = request.send().await.ok()?;
        if response.status().is_redirection() {
            let location = response.headers().get(LOCATION)?.to_str().ok()?;
            url = url.join(location).ok()?;
            continue;
        }
        if !response.status().is_success() {
            return None;
        }
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.ok()? {
            if body.len() + chunk.len() > BODY_LIMIT {
                return None;
            }
            body.extend_from_slice(&chunk);
        }
        return String::from_utf8(body).ok();
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(input: &str) -> Option<Source> {
        source(&Url::parse(input).unwrap())
    }

    #[test]
    fn comments_count_knows_each_source_by_its_chapter_address() {
        assert_eq!(
            parse("https://mangadex.org/chapter/0B1A89E0-cf37-4e93-ab15-3e92ba2f9ef0/3"),
            Some(Source::MangaDex {
                chapter: "0b1a89e0-cf37-4e93-ab15-3e92ba2f9ef0".into()
            })
        );
        assert_eq!(
            parse("https://www.webtoons.com/en/fantasy/tower-of-god/season-1-ep-0/viewer?title_no=95&episode_no=1"),
            Some(Source::Webtoon { page: "w_95_1".into() })
        );
        assert_eq!(
            parse("https://m.webtoons.com/en/canvas/some-story/episode-18/viewer?title_no=797609&episode_no=18"),
            Some(Source::Webtoon { page: "c_797609_18".into() })
        );
        assert_eq!(
            parse("https://asurascans.com/comics/my-avatars-path-to-greatness-c3ec229b/chapter/110"),
            Some(Source::Asura {
                series: "my-avatars-path-to-greatness-c3ec229b".into(),
                chapter: "110".into()
            })
        );
        assert_eq!(
            parse("https://weebcentral.com/chapters/01KTQQFD92S235Y7CXWVF17S7M"),
            Some(Source::WeebCentral {
                chapter: "01KTQQFD92S235Y7CXWVF17S7M".into()
            })
        );
    }

    #[test]
    fn comments_count_ignores_addresses_it_cannot_ask_about() {
        for input in [
            "https://mangadex.org/title/0b1a89e0-cf37-4e93-ab15-3e92ba2f9ef0",
            "https://mangadex.org/chapter/not-a-uuid",
            "https://www.webtoons.com/en/fantasy/tower-of-god/list?title_no=95",
            "https://www.webtoons.com/en/x/viewer?title_no=95&episode_no=1%26pageId%3Dx",
            "https://asurascans.com/comics/a%2F..%2Fb/chapter/1",
            "https://asurascans.com/comics/series/chapter/1-2",
            "https://weebcentral.com/chapters/short",
            "https://www.royalroad.com/fiction/1/x/chapter/2/y",
        ] {
            assert_eq!(parse(input), None, "{input}");
        }
    }

    #[test]
    fn comments_count_reads_each_answer() {
        let mangadex: Value = serde_json::from_str(
            r#"{"result":"ok","statistics":{"abc":{"comments":{"threadId":812345,"repliesCount":17}}}}"#,
        )
        .unwrap();
        assert_eq!(
            mangadex_count(&mangadex, "abc"),
            Some(CommentsCount {
                total: 17,
                more: false,
                page: Some("https://forums.mangadex.org/threads/812345/".into())
            })
        );
        let silent: Value =
            serde_json::from_str(r#"{"result":"ok","statistics":{"abc":{"comments":null}}}"#).unwrap();
        assert_eq!(mangadex_count(&silent, "abc"), None);

        let webtoon: Value =
            serde_json::from_str(r#"{"status":"success","result":{"postCount":8958,"activePostCount":8138}}"#).unwrap();
        assert_eq!(webtoon_count(&webtoon).map(|count| count.total), Some(8138));

        let page = r#"<div id="comment-01M95H5FJ83ANMZFPM752JXPHE"></div><div id="comment-01M64DY8ZGG6Q7Z0Z7RNGMQCDB">
            <div id="comment-form"></div><button hx-get="https://weebcentral.com/comments/contents/X?cursor=2026&amp;content_type=chapter">"#;
        assert_eq!(
            weebcentral_count(page),
            CommentsCount {
                total: 2,
                more: true,
                page: None
            }
        );
    }
}
