/* ============================================================
   LongwayMarkdown 的 GFM 扩展（lib/js/render/markdown/md_GFM.js）
   —— 把 GitHub Flavored Markdown 的特性从本体里拆出来：
      ① 表格（对齐、单元格内 | 转义、反引号内的 | 不切分）
      ② 删除线（~~文字~~ / ~文字~）
      ③ 任务列表（- [ ] / - [x]）
      ④ 裸链接自动识别（http(s)://、www.、user@example.com）
      ⑤ tagfilter（GFM 的原始 HTML 危险标签转义）
   加载时自动注册到 window.LongwayMarkdown（Node 下用 use() 手动挂）。
   ============================================================ */
(function (global, factory) {
    var ext = factory(global);
    if (typeof module === 'object' && module && module.exports) module.exports = ext;
    if (global && global.LongwayMarkdown && typeof global.LongwayMarkdown.use === 'function') {
        global.LongwayMarkdown.use(ext);
    }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (global) {
    'use strict';

    var VERSION = '1.0.0';

    function api() {
        return (global && global.LongwayMarkdown) || null;
    }
    function escapeHtml(s) {
        var md = api();
        if (md && typeof md.escapeHtml === 'function') return md.escapeHtml(s);
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }
    function isBlank(line) {
        return /^[ \t]*$/.test(String(line == null ? '' : line));
    }
    function isSpaceChar(ch) {
        return !ch || ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
    }
    function isBoundary(ch) {
        if (!ch) return true;
        if (isSpaceChar(ch)) return true;
        if (/[!-\/:-@\[-`{-~]/.test(ch)) return true;
        return /[\u2000-\u206f\u2e00-\u2e7f\u3000-\u303f\uff00-\uffef]/.test(ch);
    }
    // 行内渲染复用本体（单元格 / 删除线内部）
    function inlineOptions(ctx) {
        return {
            folder: ctx.folder,
            html: ctx.html,
            sanitize: ctx.sanitize,
            resolveUrl: ctx.resolveUrl,
            highlightLib: ctx.highlight
        };
    }
    function renderInline(text, ctx) {
        var md = api();
        if (md && typeof md.renderInline === 'function') return md.renderInline(text, inlineOptions(ctx));
        return escapeHtml(text);
    }

    /* ---------------------------- 表格 ---------------------------- */

    // 按"反引号之外、且未被 \ 转义"的 | 切分单元格
    function splitTableRow(line) {
        var s = String(line == null ? '' : line).trim();
        var cells = [], buf = '', inCode = false;
        for (var k = 0; k < s.length; k++) {
            var ch = s.charAt(k);
            if (ch === '\\' && s.charAt(k + 1) === '|') { buf += '|'; k++; continue; }
            if (ch === '`') { inCode = !inCode; buf += ch; continue; }
            if (ch === '|' && !inCode) { cells.push(buf); buf = ''; continue; }
            buf += ch;
        }
        cells.push(buf);
        if (cells.length && cells[0].trim() === '') cells.shift();
        if (cells.length && cells[cells.length - 1].trim() === '') cells.pop();
        return cells;
    }
    // 分隔行：|---|:---:|---:|；单元格只允许 空格 / - / :
    function isDelimiterRow(line) {
        var t = String(line == null ? '' : line).trim();
        if (t === '' || t.indexOf('|') === -1) return false;
        if (!/^[\s|:-]+$/.test(t)) return false;
        var cells = splitTableRow(t);
        if (!cells.length) return false;
        for (var i = 0; i < cells.length; i++) {
            if (!/^:?-+:?$/.test(cells[i].trim())) return false;
        }
        return true;
    }
    function parseAligns(delimiterLine) {
        return splitTableRow(delimiterLine).map(function (c) {
            var v = c.trim();
            var left = v.charAt(0) === ':';
            var right = v.charAt(v.length - 1) === ':';
            if (left && right) return 'center';
            if (right) return 'right';
            if (left) return 'left';
            return '';
        });
    }
    function renderTable(b, ctx) {
        var cols = b.header.length;
        function cell(text, tag, idx) {
            var align = b.aligns[idx] || '';
            var style = align ? ' style="text-align:' + align + '"' : '';
            var raw = String(text == null ? '' : text).trim();
            return '<' + tag + style + '>' + renderInline(raw, ctx) + '</' + tag + '>';
        }
        var out = '<div class="md-table-wrap"><table><thead><tr>';
        for (var c = 0; c < cols; c++) out += cell(b.header[c], 'th', c);
        out += '</tr></thead>';
        if (b.rows.length) {
            out += '<tbody>';
            for (var r = 0; r < b.rows.length; r++) {
                out += '<tr>';
                for (var c2 = 0; c2 < cols; c2++) out += cell(b.rows[r][c2], 'td', c2);
                out += '</tr>';
            }
            out += '</tbody>';
        }
        out += '</table></div>';
        return out;
    }

    /* ---------------------------- 行内 ---------------------------- */

    // 删除线：~~x~~ / ~x~；内容不能以空白开头或结尾，且不能为空
    function scanStrike(src, i) {
        var run = 1;
        while (src.charAt(i + run) === '~') run++;
        if (run > 2) return null;
        var j = i + run;
        while (j < src.length) {
            var ch = src.charAt(j);
            if (ch === '\\') { j += 2; continue; }
            if (ch === '`') {
                // 代码 span 整体跳过，里面的 ~ 不算
                var r = 1;
                while (src.charAt(j + r) === '`') r++;
                var k = j + r, found = -1;
                while (k < src.length) {
                    if (src.charAt(k) === '`') {
                        var rr = 1;
                        while (src.charAt(k + rr) === '`') rr++;
                        if (rr === r) { found = k; break; }
                        k += rr;
                    } else {
                        k++;
                    }
                }
                j = found >= 0 ? found + r : j + r;
                continue;
            }
            if (ch === '~') {
                var cr = 1;
                while (src.charAt(j + cr) === '~') cr++;
                if (cr === run) {
                    var inner = src.slice(i + run, j);
                    if (!inner.trim()) return null;
                    if (isSpaceChar(inner.charAt(0)) || isSpaceChar(inner.charAt(inner.length - 1))) return null;
                    return { node: { t: 'gfm_del', v: inner }, next: j + cr };
                }
                j += cr;
                continue;
            }
            j++;
        }
        return null;
    }

    // 只吃 ASCII 可打印字符与路径符号；遇到空白、CJK 标点/汉字、全角符号就停，
    // 避免把「https://example.com/a。和后面的中文」整段吞进链接。
    var BARE_URL_RE = /^(?:https?:\/\/|www\.)[^\s<>"'`\u3000-\u303F\u4E00-\u9FFF\uFF00-\uFFEF]*/i;
    var EMAIL_RE = /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?)+/;

    // 去掉网址末尾的标点；括号不配对时也去掉
    function trimTrailingUrl(url) {
        var s = url;
        for (;;) {
            var last = s.charAt(s.length - 1);
            if (/[.,;:!?'"”’]/.test(last)) { s = s.slice(0, -1); continue; }
            if (last === ')') {
                var open = (s.match(/\(/g) || []).length;
                var close = (s.match(/\)/g) || []).length;
                if (close > open) { s = s.slice(0, -1); continue; }
            }
            if (last === ']') {
                var ob = (s.match(/\[/g) || []).length;
                var cb = (s.match(/\]/g) || []).length;
                if (cb > ob) { s = s.slice(0, -1); continue; }
            }
            break;
        }
        return s;
    }

    function scanBareLink(src, i, state) {
        var prev = i === 0 ? '\n' : src.charAt(i - 1);
        if (!isBoundary(prev)) return null;
        // 链接文字里不能再套链接
        if (state && state.brackets) {
            for (var b = 0; b < state.brackets.length; b++) {
                if (!state.brackets[b].image && state.brackets[b].active) return null;
            }
        }
        var ch = src.charAt(i);
        if (/^https?:\/\//i.test(src.slice(i))) {
            var m = BARE_URL_RE.exec(src.slice(i));
            if (!m) return null;
            var url = trimTrailingUrl(m[0]);
            if (!/^https?:\/\/[^\/\s]+/i.test(url)) return null;
            return { node: { t: 'link', href: url, title: '', children: [{ t: 'text', v: url }] }, next: i + url.length };
        }
        if (/^www\./i.test(src.slice(i))) {
            var mw = BARE_URL_RE.exec(src.slice(i));
            if (!mw) return null;
            var host = trimTrailingUrl(mw[0]);
            if (host.indexOf('.') < 0) return null;
            return { node: { t: 'link', href: 'http://' + host, title: '', children: [{ t: 'text', v: host }] }, next: i + host.length };
        }
        // 邮箱：只在疑似地址（前一个字符是边界、后面跟着域名）时识别
        if (/[A-Za-z0-9._%+\-]/.test(ch)) {
            var em = EMAIL_RE.exec(src.slice(i));
            if (em) {
                var addr = em[0];
                // 末尾的 . / - 不属于地址
                while (/[.\-]$/.test(addr)) addr = addr.slice(0, -1);
                if (addr.indexOf('@') > 0) {
                    return { node: { t: 'link', href: 'mailto:' + addr, title: '', children: [{ t: 'text', v: addr }] }, next: i + addr.length };
                }
            }
        }
        return null;
    }

    /* ----------------------- GFM tagfilter ----------------------- */

    var TAGFILTER_RE = /<(\/?)(title|textarea|style|xmp|iframe|noembed|noframes|script|plaintext)(?=[\s>\/])/gi;
    function tagfilter(html) {
        return String(html == null ? '' : html).replace(TAGFILTER_RE, '&lt;$1$2');
    }

    var ext = {
        id: 'gfm',
        version: VERSION,

        inline: function (src, i, ctx, apiRef, state) {
            var ch = src.charAt(i);
            if (ch === '~') return scanStrike(src, i);
            if (/[A-Za-z]/.test(ch)) return scanBareLink(src, i, state);
            return null;
        },

        block: function (lines, i, ctx) {
            var line = lines[i];
            if (line.indexOf('|') === -1) return null;
            if (i + 1 >= lines.length || !isDelimiterRow(lines[i + 1])) return null;
            var header = splitTableRow(line);
            var aligns = parseAligns(lines[i + 1]);
            // GFM：表头单元格数必须与分隔行一致，否则不算表格
            if (!header.length || header.length !== aligns.length) return null;
            var rows = [];
            var j = i + 2;
            var n = lines.length;
            while (j < n) {
                var rt = lines[j];
                if (isBlank(rt) || rt.indexOf('|') === -1) break;
                var ri = /^( {0,3})(`{3,}|~{3,})/.exec(rt);
                if (ri) break;
                if (/^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})[ \t]*$/.test(rt)) break;
                rows.push(splitTableRow(rt));
                j++;
            }
            return { node: { t: 'gfm_table', aligns: aligns, header: header, rows: rows }, next: j };
        },

        // 表格可以打断段落（本站的宽松扩展：表前不强制空行）
        interruptsParagraph: function (lines, i) {
            var line = lines[i];
            return line.indexOf('|') !== -1 && i + 1 < lines.length && isDelimiterRow(lines[i + 1]);
        },

        listItem: function (item) {
            var first = item.blocks && item.blocks[0];
            if (!first || first.t !== 'paragraph') return;
            var m = /^\[([ xX])\][ \t]+/.exec(first.raw);
            if (!m) return;
            item.task = m[1].toLowerCase() === 'x';
            item.attrs = ' class="md-task' + (item.task ? ' is-checked' : '') + '"';
            first.raw = first.raw.slice(m[0].length);
        },

        renderTask: function (item) {
            return '<input type="checkbox" disabled' + (item.task ? ' checked' : '') + '>';
        },

        render: function (node, ctx) {
            if (node.t === 'gfm_table') return renderTable(node, ctx);
            if (node.t === 'gfm_del') return '<del>' + renderInline(node.v, ctx) + '</del>';
            return null;
        },

        htmlFilter: function (html) {
            return tagfilter(html);
        }
    };

    return ext;
});
