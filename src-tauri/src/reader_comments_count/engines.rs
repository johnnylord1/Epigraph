//! Comment systems many sites share, recognised on a chapter's own page.
//!
//! A site without its own adapter is asked once for the chapter's page, as opening it would. When that page
//! carries a comment system the app knows, the number is either printed on the page already or comes from the
//! system's own count endpoint, asked with the same chapter address and ids the page itself would send. A system
//! that does not say which kind of thread the page has stays unknown: the button then shows no number rather
//! than a wrong one.

use std::collections::HashSet;

use serde_json::Value;
use url::Url;

/// What a chapter's page says about its comments.
#[derive(Debug, PartialEq)]
pub(super) enum Engine {
    /// The page prints the number (wpDiscuz, WordPress, Fictioneer, Keyoapp's commenter).
    Shown { total: u32, more: bool },
    /// The comment system's endpoint has it; a body sends the request as a POST.
    Ask {
        address: Url,
        post: Option<Post>,
        answer: Answer,
    },
}

/// The body of a POST, sent the way the comment system's own page sends it.
#[derive(Debug, PartialEq)]
pub(super) enum Post {
    Json(String),
    Form(String),
}

/// Which comment system answers, so its reply is read the right way.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Answer {
    Disqus,
    Fictioneer,
    Remark42,
    MangaBox,
    GigaViewer,
    Iken,
    MangaKatana,
    /// zmio's thread for a page address; its reply names the thread whose comments are then counted.
    ZmioThread,
    Zmio,
}

/// The comment system on a chapter's page, when it is one the app can count. `page` is where the page was
/// finally served from. Systems that replace the theme's own comments are looked for before WordPress's.
pub(super) fn engine(page: &Url, html: &str) -> Option<Engine> {
    wpdiscuz(html)
        .or_else(|| fictioneer(page, html))
        // Iken's own settings name a Disqus forum the chapters may not use, so its API comes first.
        .or_else(|| iken(page, html))
        .or_else(|| disqus(page, html))
        .or_else(|| remark42(page, html))
        .or_else(|| gigaviewer(page, html))
        .or_else(|| mangabox(page, html))
        .or_else(|| zmio(page, html))
        .or_else(|| mangakatana(page, html))
        .or_else(|| commenter(html))
        .or_else(|| wordpress(html))
}

/// The next request when a reply only names the thread to count (zmio's).
pub(super) fn then(answer: Answer, body: &str) -> Option<(Url, Answer)> {
    if answer != Answer::ZmioThread {
        return None;
    }
    let reply: Value = serde_json::from_str(body).ok()?;
    if reply.get("success")?.as_bool() != Some(true) {
        return None;
    }
    let site = reply.pointer("/data/site_id")?.as_u64()?;
    let post = reply.pointer("/data/id")?.as_u64()?;
    let mut address = Url::parse("https://api.zmio.org/comment").ok()?;
    address
        .query_pairs_mut()
        .append_pair("site_id", &site.to_string())
        .append_pair("post_id", &post.to_string());
    Some((address, Answer::Zmio))
}

/// The count in a comment system's reply.
pub(super) fn read(answer: Answer, body: &str) -> Option<u32> {
    match answer {
        Answer::Disqus => {
            // count-data.js wraps JSON in a call: DISQUSWIDGETS.displayCount({...});
            let start = body.find("displayCount(")? + "displayCount(".len();
            let end = body.rfind(')')?;
            let reply: Value = serde_json::from_str(body.get(start..end)?).ok()?;
            // The page's identifier and its address may name the same thread twice; the larger one is it.
            let counts = reply.get("counts")?.as_array()?;
            let total = counts.iter().filter_map(|count| count.get("comments")?.as_u64()).max().unwrap_or(0);
            u32::try_from(total).ok()
        }
        Answer::Fictioneer => {
            let reply: Value = serde_json::from_str(body).ok()?;
            if reply.get("success")?.as_bool() != Some(true) {
                return None;
            }
            fictioneer_total(reply.pointer("/data/html")?.as_str()?)
        }
        Answer::Remark42 => count(serde_json::from_str::<Value>(body).ok()?.get(0)?.get("count")?),
        Answer::MangaBox => {
            let count = serde_json::from_str::<Value>(body).ok()?.get("comment_count")?.clone();
            // An empty chapter answers with words ("No comments") instead of a number.
            match &count {
                Value::String(text) => Some(number(text).unwrap_or(0)),
                other => self::count(other),
            }
        }
        Answer::GigaViewer => count(serde_json::from_str::<Value>(body).ok()?.get("count")?),
        Answer::Iken => {
            let reply: Value = serde_json::from_str(body).ok()?;
            count(reply.get("totalWithReplies").or_else(|| reply.get("total"))?)
        }
        Answer::MangaKatana => {
            // Replies are listed with the comments they answer; a deleted one keeps its place with another status.
            let reply: Value = serde_json::from_str(body).ok()?;
            match reply.get("comments")? {
                Value::Object(comments) => {
                    let shown = comments.values().filter(|comment| {
                        comment.get("status").is_none_or(|status| status.as_i64() == Some(1) || status.as_str() == Some("1"))
                    });
                    u32::try_from(shown.count()).ok()
                }
                // An empty chapter answers with a list.
                Value::Array(comments) if comments.is_empty() => Some(0),
                _ => None,
            }
        }
        // zmio has no thread to count until it is asked by its page address first.
        Answer::ZmioThread => None,
        Answer::Zmio => {
            let reply: Value = serde_json::from_str(body).ok()?;
            if reply.get("success")?.as_bool() != Some(true) {
                return (reply.get("message")?.as_str()? == "No comments found.").then_some(0);
            }
            // Each comment is listed with how many replies it has.
            let total: u64 = reply
                .get("data")?
                .as_array()?
                .iter()
                .map(|comment| 1 + comment.get("total_replies").and_then(Value::as_u64).unwrap_or(0))
                .sum();
            u32::try_from(total).ok()
        }
    }
}

fn count(value: &Value) -> Option<u32> {
    u32::try_from(value.as_u64()?).ok()
}

/// wpDiscuz prints the thread's size on its header.
fn wpdiscuz(html: &str) -> Option<Engine> {
    let header = after(html, "class=\"wpd-thread-info")?;
    let total = number(&assigned(head(header, 400), "data-comments-count")?)?;
    Some(Engine::Shown { total, more: false })
}

/// Fictioneer prints the count in its comments header, or loads the whole section through admin-ajax.
fn fictioneer(page: &Url, html: &str) -> Option<Engine> {
    let (index, _) = html.match_indices("class=\"fictioneer-comments").find(|(index, marker)| {
        matches!(html.as_bytes().get(index + marker.len()), Some(b' ' | b'"'))
    })?;
    let section = tag_around(html, index);
    if section.contains("data-ajax-comments") {
        let post = assigned(section, "data-post-id").filter(|id| digits(id))?;
        let mut address = page.join("/wp-admin/admin-ajax.php").ok()?;
        address
            .query_pairs_mut()
            .clear()
            .append_pair("action", "fictioneer_ajax_get_comment_section")
            .append_pair("post_id", &post)
            .append_pair("page", "1");
        return Some(Engine::Ask {
            address,
            post: None,
            answer: Answer::Fictioneer,
        });
    }
    Some(Engine::Shown {
        total: fictioneer_total(&html[index..])?,
        more: false,
    })
}

fn fictioneer_total(html: &str) -> Option<u32> {
    match after(html, "fictioneer-comments__total") {
        Some(total) => number(after(total, ">")?),
        // The header leaves the number out while a chapter has no comments.
        None => html.contains("fictioneer-comments__title").then_some(0),
    }
}

/// Disqus, embedded by its own snippet, by the WordPress plugin or by a Blogger theme's setting. A page that only
/// loads count.js shows numbers for other pages, not a thread of its own, so it does not count.
fn disqus(page: &Url, html: &str) -> Option<Engine> {
    let forum = embed_forum(html)
        .or_else(|| assigned(html, "disqusShortname").and_then(|name| forum(&name)))
        .or_else(|| {
            html.contains("disqus_thread")
                .then(|| assigned(html, "disqus_shortname").and_then(|name| forum(&name)))
                .flatten()
        })?;
    let usable = |value: &String| !value.is_empty() && value.len() <= 512 && !value.contains(['<', '>', '{', '}']);
    let mut identifiers: Vec<String> = ["disqusIdentifier", "this.page.identifier", "disqus_identifier"]
        .iter()
        .filter_map(|name| assigned(html, name))
        .filter(usable)
        .collect();
    let mut addresses: Vec<String> = ["disqusUrl", "this.page.url", "disqus_url"]
        .iter()
        .filter_map(|name| assigned(html, name))
        .chain(canonical(html))
        .chain([page.as_str().to_owned()])
        .filter(usable)
        .filter(|address| Url::parse(address).is_ok_and(|url| matches!(url.scheme(), "http" | "https")))
        .collect();
    distinct(&mut identifiers);
    distinct(&mut addresses);
    let mut address = Url::parse(&format!("https://{forum}.disqus.com/count-data.js")).ok()?;
    {
        let mut query = address.query_pairs_mut();
        for identifier in identifiers.iter().take(3) {
            query.append_pair("1", identifier);
        }
        for page in addresses.iter().take(4) {
            query.append_pair("2", page);
        }
    }
    Some(Engine::Ask {
        address,
        post: None,
        answer: Answer::Disqus,
    })
}

fn embed_forum(html: &str) -> Option<String> {
    html.match_indices(".disqus.com/embed.js").find_map(|(index, _)| {
        // Counted in bytes: the name is ASCII, the character before it may not be.
        let name = html.as_bytes()[..index]
            .iter()
            .rev()
            .take_while(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
            .count();
        forum(&html[index - name..index])
    })
}

fn forum(name: &str) -> Option<String> {
    let name = name.trim().to_ascii_lowercase();
    (!name.is_empty()
        && name.len() <= 64
        && name.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_'))
    .then_some(name)
}

/// Remark42 counts by page address, the page's own address unless its config names another.
fn remark42(page: &Url, html: &str) -> Option<Engine> {
    let config = after(html, "remark_config")?;
    let config = &config[..config.find('}')?];
    let host = Url::parse(&assigned(config, "host")?).ok().filter(|host| host.scheme() == "https")?;
    let site = assigned(config, "site_id").filter(|site| slug(site))?;
    let mut own = page.clone();
    own.set_query(None);
    own.set_fragment(None);
    let chapter = assigned(config, "url")
        .filter(|address| Url::parse(address).is_ok_and(|url| matches!(url.scheme(), "http" | "https")))
        .unwrap_or_else(|| own.to_string());
    let mut address = host.join("/api/v1/counts").ok()?;
    address.query_pairs_mut().clear().append_pair("site", &site);
    Some(Engine::Ask {
        address,
        post: Some(Post::Json(serde_json::to_string(&[chapter]).ok()?)),
        answer: Answer::Remark42,
    })
}

/// GigaViewer (Hatena's manga viewer) names its count endpoint on the episode page.
fn gigaviewer(page: &Url, html: &str) -> Option<Engine> {
    let address = Url::parse(&assigned(html, "data-series-comment-count-endpoint")?.replace("&amp;", "&")).ok()?;
    (address.host_str() == page.host_str()).then_some(Engine::Ask {
        address,
        post: None,
        answer: Answer::GigaViewer,
    })
}

/// Iken sites keep comments on their API host, by the chapter id the page's data carries.
fn iken(page: &Url, html: &str) -> Option<Engine> {
    let chapter = head(after(html, "chapterslug:\"")?, 240);
    let id = head(after(chapter, "chapter:$R[")?, 24);
    let id = after(id, "]={id:")?;
    let id: String = id.chars().take_while(char::is_ascii_digit).collect();
    if id.is_empty() || id.len() > 12 {
        return None;
    }
    let api = ["PUBLIC_API_URL", "NEXT_PUBLIC_API_URL"]
        .iter()
        .find_map(|name| assigned(html, name))
        .and_then(|address| Url::parse(&address).ok())
        .filter(|api| api.scheme() == "https" && same_site(page, api))?;
    let mut address = api.join("/api/comments/list").ok()?;
    address
        .query_pairs_mut()
        .clear()
        .append_pair("targetType", "CHAPTER")
        .append_pair("targetId", &id)
        .append_pair("sort", "top")
        .append_pair("pageSize", "1");
    Some(Engine::Ask {
        address,
        post: None,
        answer: Answer::Iken,
    })
}

/// MangaBox sites (Manganato's family) list a chapter's comments by the comic and chapter ids in the page script.
fn mangabox(page: &Url, html: &str) -> Option<Engine> {
    if !html.contains("id=\"comment-root\"") {
        return None;
    }
    let comic = assigned(html, "comic_id").filter(|id| digits(id))?;
    let chapter = assigned(html, "chapter_id").filter(|id| digits(id))?;
    let mut address = page.join("/api/comments/list").ok()?;
    address
        .query_pairs_mut()
        .clear()
        .append_pair("commentable_type", "chapters")
        .append_pair("commentable_id", &format!("comic_id-{comic}-chapter_id-{chapter}"))
        .append_pair("page", "1");
    Some(Engine::Ask {
        address,
        post: None,
        answer: Answer::MangaBox,
    })
}

/// zmio's widget (on Keyoapp sites) is an iframe named by the site and the chapter's path; its API first finds the
/// thread for that path, then lists the thread's comments.
fn zmio(page: &Url, html: &str) -> Option<Engine> {
    let start = html.find("https://zmio.org/post?")?;
    let embed = &html[start..];
    let embed = Url::parse(&embed[..embed.find(['"', '\'', '`', ' ', '<'])?].replace("&amp;", "&")).ok()?;
    let value = |name: &str| embed.query_pairs().find(|(key, _)| key == name).map(|(_, value)| value.into_owned());
    let site = value("host")?.to_ascii_lowercase();
    let path = value("path").filter(|path| path.starts_with('/') && path.len() <= 512)?;
    // The widget answers for whichever site it is named after, so only the page's own site is asked about.
    let own = page.host_str()?.strip_prefix("www.").unwrap_or(page.host_str()?);
    if site.strip_prefix("www.").unwrap_or(&site) != own {
        return None;
    }
    let mut address = Url::parse("https://api.zmio.org/post").ok()?;
    address.query_pairs_mut().append_pair("host", &site).append_pair("path", &path);
    Some(Engine::Ask {
        address,
        post: None,
        answer: Answer::ZmioThread,
    })
}

/// MangaKatana's own comments: its page posts the chapter's comment id back to the site for the list.
fn mangakatana(page: &Url, html: &str) -> Option<Engine> {
    if !html.contains("id=\"comment_list\"") {
        return None;
    }
    let id = assigned(html, "page_cm_id").filter(|id| slug(id))?;
    let home = assigned(html, "home_url")
        .and_then(|home| Url::parse(&home).ok())
        .filter(|home| home.scheme() == "https" && same_site(page, home))?;
    let form = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("comment_data", "")
        .append_pair("page_id", &id)
        .finish();
    Some(Engine::Ask {
        address: home,
        post: Some(Post::Form(form)),
        answer: Answer::MangaKatana,
    })
}

/// Keyoapp's commenter package prints "N Comments" over the thread it loads later.
fn commenter(html: &str) -> Option<Engine> {
    if !(html.contains("lakm") && html.contains("commenter")) {
        return None;
    }
    let section = head(after(html, "deferredComments(")?, 20_000);
    let heading = after(after(section, "<h2")?, ">")?;
    Some(Engine::Shown {
        total: number(heading)?,
        more: false,
    })
}

/// WordPress's own comments, under the theme's heading ("18 Comments", "18 Yorum"). A heading without a leading
/// number ("One thought on …") leaves the count to the listed comments.
fn wordpress(html: &str) -> Option<Engine> {
    let open = [
        "id=\"commentform\"",
        "id='commentform'",
        "class=\"comment-respond\"",
        "class=\"comment-list\"",
        "class=\"comments-title\"",
    ]
    .iter()
    .any(|marker| html.contains(marker));
    if !open {
        return None;
    }
    let heading = ["class=\"comments-title\"", "class='comments-title'"]
        .iter()
        .find_map(|marker| after(html, marker))
        .and_then(|heading| after(heading, ">"))
        .and_then(|heading| number(text_start(heading)));
    if let Some(total) = heading {
        return Some(Engine::Shown { total, more: false });
    }
    let listed: HashSet<&str> = html
        .match_indices("id=\"comment-")
        .filter_map(|(index, marker)| {
            let rest = &html[index + marker.len()..];
            let end = rest.find('"')?;
            (end <= 12 && digits(&rest[..end])).then(|| &rest[..end])
        })
        .collect();
    Some(Engine::Shown {
        total: u32::try_from(listed.len()).unwrap_or(u32::MAX),
        // Paged comments list only the first page.
        more: html.contains("/comment-page-"),
    })
}

fn canonical(html: &str) -> Option<String> {
    ["rel=\"canonical\"", "rel='canonical'"]
        .iter()
        .find_map(|marker| html.find(marker))
        .and_then(|index| assigned(tag_around(html, index), "href"))
}

/// The text after the first `marker`.
fn after<'a>(text: &'a str, marker: &str) -> Option<&'a str> {
    text.find(marker).map(|index| &text[index + marker.len()..])
}

/// At most `limit` bytes from the start of `text`, cut on a character boundary.
fn head(text: &str, limit: usize) -> &str {
    let mut end = limit.min(text.len());
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

/// The tag around a position, from its `<` to its `>`.
fn tag_around(html: &str, index: usize) -> &str {
    let start = html[..index].rfind('<').unwrap_or(0);
    let end = html[index..].find('>').map_or(html.len(), |end| index + end + 1);
    &html[start..end]
}

/// Skips leading space and tags, to the text a heading starts with.
fn text_start(mut text: &str) -> &str {
    for _ in 0..4 {
        text = text.trim_start();
        match text.strip_prefix('<').and_then(|rest| rest.find('>').map(|end| &rest[end + 1..])) {
            Some(rest) => text = rest,
            None => break,
        }
    }
    text.trim_start()
}

/// The value given to `name`, as `name = 'x'`, `name: "x"`, `"name":"x"` (JSON escapes undone) or `name = 12`.
/// Each place the name appears is tried in turn, so a bare declaration before the assignment is skipped.
fn assigned(text: &str, name: &str) -> Option<String> {
    text.match_indices(name).find_map(|(index, _)| {
        if text[..index].chars().next_back().is_some_and(|before| before.is_ascii_alphanumeric() || before == '_') {
            return None;
        }
        let rest = &text[index + name.len()..];
        let rest = rest.strip_prefix(['"', '\'']).unwrap_or(rest).trim_start();
        literal(rest.strip_prefix(['=', ':'])?.trim_start())
    })
}

fn literal(text: &str) -> Option<String> {
    let mut letters = text.chars();
    let quote = letters.next()?;
    if quote != '"' && quote != '\'' {
        let token: String = text
            .chars()
            .take_while(|letter| letter.is_ascii_alphanumeric() || matches!(letter, '_' | '-' | '.'))
            .collect();
        return (!token.is_empty()).then_some(token);
    }
    let mut value = String::new();
    while let Some(letter) = letters.next() {
        match letter {
            '\\' => match letters.next()? {
                'n' => value.push('\n'),
                't' => value.push('\t'),
                'u' => {
                    let code: String = letters.by_ref().take(4).collect();
                    value.push(char::from_u32(u32::from_str_radix(&code, 16).ok()?)?);
                }
                other => value.push(other),
            },
            '\n' => return None,
            letter if letter == quote => return Some(value),
            letter => value.push(letter),
        }
        if value.len() > 2048 {
            return None;
        }
    }
    None
}

/// The number a text starts with; "1,234" and "1.234" read as thousands.
fn number(text: &str) -> Option<u32> {
    let bytes = text.trim_start().as_bytes();
    let mut total: u64 = 0;
    let mut seen = false;
    let mut index = 0;
    while let Some(&byte) = bytes.get(index) {
        if byte.is_ascii_digit() {
            total = total * 10 + u64::from(byte - b'0');
            if total > u64::from(u32::MAX) {
                return None;
            }
            seen = true;
            index += 1;
        } else if seen
            && matches!(byte, b',' | b'.')
            && bytes.get(index + 1..index + 4).is_some_and(|group| group.iter().all(u8::is_ascii_digit))
            && !bytes.get(index + 4).is_some_and(u8::is_ascii_digit)
        {
            index += 1;
        } else {
            break;
        }
    }
    seen.then(|| u32::try_from(total).ok()).flatten()
}

fn digits(value: &str) -> bool {
    !value.is_empty() && value.len() <= 20 && value.bytes().all(|byte| byte.is_ascii_digit())
}

fn slug(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
}

/// The API host belongs to the page's site: the same host or one under it (api.example.com for example.com).
fn same_site(page: &Url, api: &Url) -> bool {
    let (Some(page), Some(api)) = (page.host_str(), api.host_str()) else {
        return false;
    };
    let page = page.strip_prefix("www.").unwrap_or(page);
    api == page || api.strip_suffix(page).is_some_and(|sub| sub.ends_with('.'))
}

fn distinct(values: &mut Vec<String>) {
    let mut seen = HashSet::new();
    values.retain(|value| seen.insert(value.clone()));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(address: &str) -> Url {
        Url::parse(address).unwrap()
    }

    fn ask(engine: Option<Engine>) -> (String, Option<Post>, Answer) {
        match engine {
            Some(Engine::Ask { address, post, answer }) => (address.to_string(), post, answer),
            other => panic!("expected a request, got {other:?}"),
        }
    }

    const CHAPTER: &str = "https://example.com/manga/series/chapter-1/";

    #[test]
    fn comments_engines_read_counts_printed_on_the_page() {
        let wpdiscuz = r#"<style>#wpdcom .wpd-thread-info{border-bottom:2px}</style>
            <div id="wpd-threads" class="wpd-thread-wrapper"><div class="wpd-thread-head">
            <div class="wpd-thread-info "
                 data-comments-count="13"><span class="wpdtc">13</span> Comments</div>"#;
        assert_eq!(engine(&page(CHAPTER), wpdiscuz), Some(Engine::Shown { total: 13, more: false }));

        let fictioneer = r#"<div id="comments" class="fictioneer-comments scroll-margin-top" data-post-id="4">
            <div class="fictioneer-comments__header"><h2 class="fictioneer-comments__title">
            <span class="fictioneer-comments__total">1.204</span> <span>Comentários</span></h2></div></div>"#;
        assert_eq!(engine(&page(CHAPTER), fictioneer), Some(Engine::Shown { total: 1204, more: false }));

        let commenter = r#"<script src="/vendor/lakm/commenter/build/app.js"></script>
            <div x-data="deferredComments(JSON.parse('{}'))"><div class="flex">
            <h2 class="text-base font-bold">4 Comments</h2></div></div>"#;
        assert_eq!(engine(&page(CHAPTER), commenter), Some(Engine::Shown { total: 4, more: false }));

        // Madara and other WordPress themes: the heading carries the total.
        let madara = "<div id=\"madara-comments\" class=\"comments-area\"><div id=\"respond\" class=\"comment-respond\">
            </div><h4 class=\"comments-title\">\n18 Yorum</h4><ol class=\"comment-list\" id=\"comments\">
            <li class=\"comment\" id=\"comment-1125\"></li></ol></div>";
        assert_eq!(engine(&page(CHAPTER), madara), Some(Engine::Shown { total: 18, more: false }));

        // A heading that starts with words leaves the count to the listed comments, never to the title's number.
        let worded = r#"<h2 class="comments-title">One thought on &ldquo;Chapter 11&rdquo;</h2><ol class="comment-list">
            <li id="comment-7" class="comment"><article id="div-comment-7"></article>
            <ol class="children"><li id="comment-9" class="comment"></li></ol></li></ol>"#;
        assert_eq!(engine(&page(CHAPTER), worded), Some(Engine::Shown { total: 2, more: false }));

        // An open comment form with nothing under it is a chapter with no comments yet.
        let empty = r#"<div id="respond" class="comment-respond"><form id="commentform">
            <input type='hidden' name='comment_post_ID' value='435' id='comment_post_ID' /></form></div>"#;
        assert_eq!(engine(&page(CHAPTER), empty), Some(Engine::Shown { total: 0, more: false }));

        let paged = r#"<ol class="comment-list"><li id="comment-3"></li></ol>
            <a href="https://example.com/chapter-1/comment-page-2/#comments">Older</a>"#;
        assert_eq!(engine(&page(CHAPTER), paged), Some(Engine::Shown { total: 1, more: true }));
    }

    #[test]
    fn comments_engines_ask_disqus_by_identifier_and_address() {
        // The WordPress plugin's embedVars.
        let plugin = r#"<link rel="canonical" href="https://ossantl.my.id/s/i-got-my-cheat-chapter-120/" />
            <script>var embedVars = {"disqusConfig":{"platform":"wordpress"},"disqusIdentifier":"14704 https:\/\/ossantl.my.id\/?p=14704","disqusShortname":"ossantl","disqusTitle":"Chapter 120","disqusUrl":"https:\/\/ossantl.my.id\/s\/i-got-my-cheat-chapter-120\/","postId":"14704"};</script>
            <div id="disqus_thread"></div>"#;
        let (address, post, answer) =
            ask(engine(&page("https://ossantl.my.id/s/i-got-my-cheat-chapter-120/?utm=x"), plugin));
        assert_eq!(answer, Answer::Disqus);
        assert_eq!(post, None);
        assert_eq!(
            address,
            "https://ossantl.disqus.com/count-data.js?1=14704+https%3A%2F%2Fossantl.my.id%2F%3Fp%3D14704\
             &2=https%3A%2F%2Fossantl.my.id%2Fs%2Fi-got-my-cheat-chapter-120%2F\
             &2=https%3A%2F%2Fossantl.my.id%2Fs%2Fi-got-my-cheat-chapter-120%2F%3Futm%3Dx"
        );

        // Disqus's own snippet, with a literal identifier.
        let snippet = r#"<div id="disqus_thread"></div><script>var disqus_config = function() {
                this.page.identifier =
                    '/series/c12183859d7/';
            };
            (function() { var d = document, s = d.createElement('script');
                s.src = 'https://kewnscans.disqus.com/embed.js'; })();</script>"#;
        let (address, _, _) = ask(engine(&page("https://kewnscans.org/chapter/c12183859d7/"), snippet));
        assert_eq!(
            address,
            "https://kewnscans.disqus.com/count-data.js?1=%2Fseries%2Fc12183859d7%2F&2=https%3A%2F%2Fkewnscans.org%2Fchapter%2Fc12183859d7%2F"
        );

        // A Blogger template leaves its placeholders unrendered; the page's address stands in for them.
        let blogger = r#"<link href='https://www.kazescans.com/2026/07/bolum.html' rel='canonical'/>
            <script>var disqus_config = function () { this.page.url = "<data:blog.url.canonical/>";
              this.page.identifier = "<data:post.id/>"; };
              s.src = '//kaze-scans.disqus.com/embed.js';</script>"#;
        let (address, _, _) = ask(engine(&page("https://www.kazescans.com/2026/07/bolum.html"), blogger));
        assert_eq!(
            address,
            "https://kaze-scans.disqus.com/count-data.js?2=https%3A%2F%2Fwww.kazescans.com%2F2026%2F07%2Fbolum.html"
        );

        // The character before the forum's name may take more than one byte.
        let quoted = "<div id=\"disqus_thread\"></div><p>”foo-1.disqus.com/embed.js”</p>";
        let (address, _, _) = ask(engine(&page(CHAPTER), quoted));
        assert!(address.starts_with("https://foo-1.disqus.com/count-data.js?2="), "{address}");

        // A theme setting (declared bare first) names the forum the theme embeds.
        let theme = "<script>let noThumbnail, disqusShortname, kofi;\n disqusShortname = 'pink-9';</script>";
        let (address, _, _) = ask(engine(&page("https://pink.blogspot.com/2026/12/chapter-11.html"), theme));
        assert!(address.starts_with("https://pink-9.disqus.com/count-data.js?2="), "{address}");

        // Only count.js: the page shows other pages' numbers, not a thread.
        let counts_only = r#"<script>var disqus_shortname = 'site';</script>
            <script id="dsq-count-scr" src="//site.disqus.com/count.js" async></script>"#;
        assert_eq!(engine(&page(CHAPTER), counts_only), None);

        let reply = "var DISQUSWIDGETS;\n\nif (typeof DISQUSWIDGETS != 'undefined') {\n    DISQUSWIDGETS.displayCount({\"text\":{\"and\":\"and\"},\"counts\":[{\"id\":\"\\/series\\/x\\/\",\"comments\":1},{\"id\":\"https:\\/\\/a.b\\/x\\/\",\"comments\":7}]});\n}";
        assert_eq!(read(Answer::Disqus, reply), Some(7));
        let unknown = "DISQUSWIDGETS.displayCount({\"text\":{},\"counts\":[]});";
        assert_eq!(read(Answer::Disqus, unknown), Some(0));
    }

    #[test]
    fn comments_engines_ask_each_system_endpoint() {
        let fictioneer = r#"<div id="comments" class="fictioneer-comments scroll-margin-top" data-post-id="471077"
            data-order="asc" data-ajax-comments><div class="comments-skeleton"><h2 class="fictioneer-comments__title">
            </h2></div></div>"#;
        assert_eq!(
            ask(engine(&page("https://illusia.com.br/story/x/capitulo-i/"), fictioneer)),
            (
                "https://illusia.com.br/wp-admin/admin-ajax.php?action=fictioneer_ajax_get_comment_section&post_id=471077&page=1".into(),
                None,
                Answer::Fictioneer
            )
        );
        let section = r#"{"success":true,"data":{"html":"<h2 class=\"fictioneer-comments__title\">\n<span class=\"fictioneer-comments__total\">21<\/span> <span>Comentários<\/span></h2>"}}"#;
        assert_eq!(read(Answer::Fictioneer, section), Some(21));
        assert_eq!(read(Answer::Fictioneer, r#"{"success":false,"data":{}}"#), None);

        let remark = r#"<script>var remark_config = {
                  host: "https://comment.mangahub.io",
                  site_id: "mangahub",
                  components: ["counter", "embed"],
                  no_footer: true
                };</script>"#;
        assert_eq!(
            ask(engine(&page("https://manganel.me/chapter/fei-ren-zai/chapter-666?page=2#c"), remark)),
            (
                "https://comment.mangahub.io/api/v1/counts?site=mangahub".into(),
                Some(Post::Json(r#"["https://manganel.me/chapter/fei-ren-zai/chapter-666"]"#.into())),
                Answer::Remark42
            )
        );
        assert_eq!(read(Answer::Remark42, r#"[{"url":"https://a.b/c","count":3,"count_left":0}]"#), Some(3));

        let giga = r#"<p>コメント(<span class="js-series-comment-count" data-series-comment-count-endpoint="https://comic-trail.com/api/viewer/comment/3270296674397792489/count">-</span>)</p>"#;
        assert_eq!(
            ask(engine(&page("https://comic-trail.com/episode/3270296674397798178"), giga)),
            (
                "https://comic-trail.com/api/viewer/comment/3270296674397792489/count".into(),
                None,
                Answer::GigaViewer
            )
        );
        // An endpoint on another site is not asked.
        assert_eq!(engine(&page("https://elsewhere.example/episode/1"), giga), None);
        assert_eq!(read(Answer::GigaViewer, r#"{"count":188}"#), Some(188));

        let iken = r#"<script>(()=>{const API="https://api.azorafly.com";const RUNTIME_ENV={"NEXT_PUBLIC_API_URL":"https://api.azorafly.com","PUBLIC_API_URL":"https://api.azorafly.com"}})()</script>
            <script>$R[54]={data:$R[55]={mangaslug:"my-fiance",chapterslug:"chapter-48",status:200,chapter:$R[56]={id:147683,slug:"chapter-48",number:48}}}</script>"#;
        assert_eq!(
            ask(engine(&page("https://azorafly.com/series/my-fiance/chapter-48"), iken)),
            (
                "https://api.azorafly.com/api/comments/list?targetType=CHAPTER&targetId=147683&sort=top&pageSize=1".into(),
                None,
                Answer::Iken
            )
        );
        // A Disqus forum in the site's settings does not take over its own comments.
        let both = iken.replace(r#""PUBLIC_API_URL""#, r#""enableDisqusComments":true,"disqusShortname":"nyxscans-1","PUBLIC_API_URL""#);
        assert_eq!(ask(engine(&page("https://azorafly.com/series/my-fiance/chapter-48"), &both)).2, Answer::Iken);
        // An API on an unrelated host is not asked.
        let elsewhere = iken.replace("api.azorafly.com", "api.example.net");
        assert_eq!(engine(&page("https://azorafly.com/series/my-fiance/chapter-48"), &elsewhere), None);
        assert_eq!(read(Answer::Iken, r#"{"page":1,"total":4,"totalWithReplies":9,"items":[]}"#), Some(9));
        assert_eq!(read(Answer::Iken, r#"{"page":1,"total":4,"items":[]}"#), Some(4));

        let mangabox = r#"<script>var comic_id = 102565;
            var chapter_id = 20;
            var comic_name = "Maid";</script><div id="comment-root" class="comment-box"></div>"#;
        assert_eq!(
            ask(engine(&page("https://www.mangabats.com/manga/maid/chapter-18"), mangabox)),
            (
                "https://www.mangabats.com/api/comments/list?commentable_type=chapters&commentable_id=comic_id-102565-chapter_id-20&page=1".into(),
                None,
                Answer::MangaBox
            )
        );
        assert_eq!(read(Answer::MangaBox, r#"{"comments":[],"comment_count":"No comments"}"#), Some(0));
        assert_eq!(read(Answer::MangaBox, r#"{"comments":[],"comment_count":"12 comments"}"#), Some(12));
        assert_eq!(read(Answer::MangaBox, r#"{"comments":[],"comment_count":5}"#), Some(5));
    }

    #[test]
    fn comments_engines_ask_mangakatana_and_zmio() {
        let katana = r#"<script>var home_url = 'https://mangakatana.com/';</script>
            <div id="hide_comments">Hide comments on chapters</div><script>var page_cm_id = "27880_c17";</script>
            <div id="comment_loading">Loading comments...</div><div id="comment"><div id="comment_count"></div>
            <div class="no_comments">No comments yet</div><ul id="comment_list"></ul></div>"#;
        assert_eq!(
            ask(engine(&page("https://mangakatana.com/manga/gloomy-neighbor.27880/c17"), katana)),
            (
                "https://mangakatana.com/".into(),
                Some(Post::Form("comment_data=&page_id=27880_c17".into())),
                Answer::MangaKatana
            )
        );
        // The comments are posted back to the page's own site only.
        let elsewhere = katana.replace("https://mangakatana.com/", "https://example.net/");
        assert_eq!(engine(&page("https://mangakatana.com/manga/gloomy-neighbor.27880/c17"), &elsewhere), None);
        let reply = r#"{"comments":{"1":{"msg":"a","parent":"","status":1},"2":{"msg":"b","parent":"1","status":1},
            "3":{"msg":"c","parent":"2"},"4":{"msg":"","parent":"","status":0}},"votes":[],"latest":[]}"#;
        assert_eq!(read(Answer::MangaKatana, reply), Some(3));
        assert_eq!(read(Answer::MangaKatana, r#"{"comments":[],"votes":[],"latest":[]}"#), Some(0));
        assert_eq!(read(Answer::MangaKatana, "<html>"), None);

        let keyoapp = r#"<div id="iframe-container"></div><script>
            const allowedOrigin = "https://zmio.org";
            const baseSrc =
                "https://zmio.org/post?color=03000a&host=writerscans.com&path=/series/643fa9566d7-65b0525de8f/";</script>"#;
        let chapter = page("https://writerscans.com/chapter/643fa9566d7-65b0525de8f/");
        assert_eq!(
            ask(engine(&chapter, keyoapp)),
            (
                "https://api.zmio.org/post?host=writerscans.com&path=%2Fseries%2F643fa9566d7-65b0525de8f%2F".into(),
                None,
                Answer::ZmioThread
            )
        );
        // A widget named after another site is not asked about.
        assert_eq!(engine(&chapter, &keyoapp.replace("host=writerscans.com", "host=example.net")), None);
        let thread = r#"{"success":true,"data":{"id":237938,"site_id":19,"path":"\/series\/x\/"},"from_cache":true}"#;
        let (address, answer) = then(Answer::ZmioThread, thread).unwrap();
        assert_eq!(address.as_str(), "https://api.zmio.org/comment?site_id=19&post_id=237938");
        assert_eq!(answer, Answer::Zmio);
        assert_eq!(then(Answer::ZmioThread, r#"{"success":false,"message":"Unable to process the post."}"#), None);
        assert_eq!(then(Answer::Disqus, thread), None);
        assert_eq!(read(Answer::ZmioThread, thread), None);
        let comments = r#"{"success":true,"data":[{"id":1,"parent_id":-1,"total_replies":2,"replies":[]},
            {"id":4,"parent_id":-1,"total_replies":0,"replies":[]}],"from_cache":false}"#;
        assert_eq!(read(Answer::Zmio, comments), Some(4));
        assert_eq!(read(Answer::Zmio, r#"{"success":false,"message":"No comments found.","from_cache":true}"#), Some(0));
        assert_eq!(read(Answer::Zmio, r#"{"success":false,"message":"Unable to process the post."}"#), None);
    }

    #[test]
    fn comments_engines_leave_pages_without_a_known_system() {
        for html in [
            "<html><body><img src=\"page-1.jpg\"></body></html>",
            r#"<div id="fb-root"></div><div class="fb-comments" data-href="https://example.com/x"></div>"#,
            r#"<script src="https://comments.app/js/widget.js?3" data-comments-app-website="x"></script>"#,
        ] {
            assert_eq!(engine(&page(CHAPTER), html), None, "{html}");
        }
    }

    #[test]
    fn comments_engines_read_values_and_numbers() {
        assert_eq!(assigned(r#"{"disqusUrl":"https:\/\/a.b\/c\/"}"#, "disqusUrl").as_deref(), Some("https://a.b/c/"));
        assert_eq!(assigned("var chapter_id = 20;", "chapter_id").as_deref(), Some("20"));
        assert_eq!(assigned(r#"{"NEXT_PUBLIC_API_URL":"x"}"#, "PUBLIC_API_URL"), None);
        assert_eq!(assigned("title: \"caf\\u00e9\"", "title").as_deref(), Some("café"));
        assert_eq!(number(" 18 Yorum"), Some(18));
        assert_eq!(number("1,234 comments"), Some(1234));
        assert_eq!(number("12.5"), Some(12));
        assert_eq!(number("Comments (3)"), None);
        assert_eq!(number("99999999999"), None);
        assert_eq!(head("ação", 2), "a");
        assert!(same_site(&page("https://www.nyxscans.com/x"), &page("https://api.nyxscans.com/")));
        assert!(!same_site(&page("https://nyxscans.com/x"), &page("https://evilnyxscans.com/")));
    }
}
