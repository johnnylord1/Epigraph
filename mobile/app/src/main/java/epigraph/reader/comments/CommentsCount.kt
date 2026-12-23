package epigraph.reader.comments

/** Reads only comment totals that the source page marks explicitly. */
internal object CommentsCount {

    /** A read-only expression that can be passed directly to `WebView.evaluateJavascript`. */
    val script: String =
        """
        (function () {
            var parseCount = function (value) {
                if (value == null) return null;
                var text = String(value).trim();
                if (!/^(?:[0-9]+|[0-9]{1,3}(?:[,\.\u00a0\u202f ][0-9]{3})+)$/.test(text)) return null;
                var count = Number(text.replace(/[,\.\u00a0\u202f ]/g, ''));
                return Number.isSafeInteger(count) && count >= 0 ? count : null;
            };

            var parseLabeledCount = function (value) {
                var text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
                var number = '((?:[0-9]{1,3}(?:[,\.\u00a0\u202f ][0-9]{3})+)|[0-9]+)';
                var direct = parseCount(text);
                if (direct !== null) return direct;
                var suffix = text.match(new RegExp('^' + number + '\\s*(?:comments?|replies?|댓글|コメント)?$', 'i'));
                if (suffix) return parseCount(suffix[1]);
                var prefix = text.match(new RegExp('^(?:comments?|replies?|댓글|コメント)\\s*[:：]?\\s*' + number + '$', 'i'));
                return prefix ? parseCount(prefix[1]) : null;
            };

            var parseMarkedElement = function (element) {
                var attributes = ['data-comment-count', 'data-comments-count', 'data-count', 'aria-label'];
                for (var i = 0; i < attributes.length; i++) {
                    var value = element.getAttribute(attributes[i]);
                    var count = parseCount(value);
                    if (count !== null) return count;
                    count = parseLabeledCount(value);
                    if (count !== null) return count;
                }
                return parseLabeledCount(element.textContent || '');
            };

            // MangaK marks its section with a Comments heading and puts the total in a span.
            var headings = document.querySelectorAll('.comments-section h3, .comment-list h3');
            for (var h = 0; h < headings.length; h++) {
                var heading = headings[h];
                var label = (heading.textContent || '').replace(/[0-9][0-9,.\u00a0\u202f ]*$/, '').trim();
                if (!/^comments?$/i.test(label)) continue;
                var counters = heading.querySelectorAll('span');
                for (var s = 0; s < counters.length; s++) {
                    var headingCount = parseCount(counters[s].textContent || '');
                    if (headingCount !== null) return headingCount;
                }
            }

            // WEBTOON uses these dedicated count nodes. Read them even if CSS hides or clips them.
            var webtoonCounters = document.querySelectorAll('._commentCount, #commentCount');
            for (var w = 0; w < webtoonCounters.length; w++) {
                var webtoonCount = parseMarkedElement(webtoonCounters[w]);
                if (webtoonCount !== null) return webtoonCount;
            }

            // Weeb's list contains only currently rendered comments. Its item count is not a total;
            // accept only an explicit total attribute if a page provides one.
            var weebLists = document.querySelectorAll('[id^="comment-list-"], [class*="comment-list-"]');
            var totalAttributes = ['data-total-count', 'data-comments-count', 'data-comment-count'];
            for (var l = 0; l < weebLists.length; l++) {
                for (var a = 0; a < totalAttributes.length; a++) {
                    var totalValue = weebLists[l].getAttribute(totalAttributes[a]);
                    var totalCount = parseCount(totalValue);
                    if (totalCount !== null) return totalCount;
                }
            }

            // Disqus exposes a dedicated count element; generic comment-list classes are excluded.
            var pluginCounters = document.querySelectorAll('#dsq-comments-count, .dsq-comment-count, .disqus-comment-count');
            for (var p = 0; p < pluginCounters.length; p++) {
                var pluginCount = parseMarkedElement(pluginCounters[p]);
                if (pluginCount !== null) return pluginCount;
            }

            return null;
        })()
        """.trimIndent()

    /**
     * Parses the JSON value returned by `evaluateJavascript`.
     * A number is a known total (including zero); null means the page did not prove a total.
     */
    fun parse(result: String?): Int? {
        var value = result?.trim() ?: return null
        if (value == "null" || value == "undefined") return null

        // evaluateJavascript JSON-serializes string results, while this script normally returns a number.
        if (value.length >= 2 && value.first() == '"' && value.last() == '"') {
            value = value.substring(1, value.length - 1)
        }

        if (!COUNT_PATTERN.matches(value)) return null
        return value.filter { it in '0'..'9' }.toIntOrNull()
    }

    private val COUNT_PATTERN = Regex("(?:[0-9]+|[0-9]{1,3}(?:[,\\.\\u00A0\\u202F ][0-9]{3})+)")
}
