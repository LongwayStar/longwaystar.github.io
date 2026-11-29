/* ============================================================
   LongwayMarkdown 的 LaTeX 公式扩展（lib/js/render/markdown/md_math.js）
   —— 支持 $…$（行内）与 $$…$$（块级）两种写法。
   没有引入 KaTeX/MathJax 这类第三方库：静态站要保持零依赖、零构建，
   所以这里实现一个够用的 TeX 子集：
     上下标 ^ _、分组 {}、\frac \sqrt、\bar \vec \hat \tilde \overline \underline、
     \text \mathrm \mathbf \mathit、常用运算符与希腊字母、\quad 等间距、\\
   未识别的命令按原样输出文字（不会报错、不会吞内容）。
   公式 HTML 只由本文件生成（不含用户原文的标签），外层的清洗与
   链接解析仍由本体负责。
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

    function escapeHtml(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }

    /* ------------------------- 符号表 ------------------------- */

    var GREEK = {
        alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε',
        zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
        lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π', varpi: 'ϖ',
        rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ',
        phi: 'φ', varphi: 'ϕ', chi: 'χ', psi: 'ψ', omega: 'ω',
        Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
        Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω'
    };
    var SYMBOLS = {
        times: '×', cdot: '⋅', pm: '±', mp: '∓', div: '÷', ast: '∗', star: '⋆',
        le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈',
        sim: '∼', simeq: '≃', equiv: '≡', propto: '∝', ll: '≪', gg: '≫',
        in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃',
        supseteq: '⊇', cup: '∪', cap: '∩', setminus: '∖', emptyset: '∅',
        forall: '∀', exists: '∃', nexists: '∄', neg: '¬', lnot: '¬',
        land: '∧', wedge: '∧', lor: '∨', vee: '∨', oplus: '⊕', otimes: '⊗',
        odot: '⊙', circ: '∘', bullet: '•', perp: '⊥', parallel: '∥', angle: '∠',
        therefore: '∴', because: '∵', infty: '∞', partial: '∂', nabla: '∇',
        hbar: 'ℏ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ',
        sum: '∑', prod: '∏', int: '∫', oint: '∮', coprod: '∐', bigcup: '⋃', bigcap: '⋂',
        to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔',
        Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', mapsto: '↦',
        uparrow: '↑', downarrow: '↓', updownarrow: '↕',
        dots: '…', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',
        prime: '′', degree: '°', vert: '|', Vert: '‖', lvert: '|', rvert: '|',
        lVert: '‖', rVert: '‖', langle: '⟨', rangle: '⟩',
        sin: 'sin', cos: 'cos', tan: 'tan', cot: 'cot', sec: 'sec', csc: 'csc',
        arcsin: 'arcsin', arccos: 'arccos', arctan: 'arctan',
        sinh: 'sinh', cosh: 'cosh', tanh: 'tanh',
        log: 'log', ln: 'ln', lg: 'lg', exp: 'exp',
        lim: 'lim', limsup: 'lim sup', liminf: 'lim inf', max: 'max', min: 'min',
        sup: 'sup', inf: 'inf', det: 'det', dim: 'dim', ker: 'ker', deg: 'deg',
        gcd: 'gcd', Pr: 'Pr', mod: 'mod'
    };
    // 这些符号按"直立函数名"排版（不倾斜）
    var FUNC_NAMES = {
        sin: 1, cos: 1, tan: 1, cot: 1, sec: 1, csc: 1, arcsin: 1, arccos: 1,
        arctan: 1, sinh: 1, cosh: 1, tanh: 1, log: 1, ln: 1, lg: 1, exp: 1,
        lim: 1, limsup: 1, liminf: 1, max: 1, min: 1, sup: 1, inf: 1,
        det: 1, dim: 1, ker: 1, deg: 1, gcd: 1, Pr: 1, mod: 1
    };

    /* ------------------------- 词法分析 ------------------------- */

    function tokenize(tex) {
        var toks = [];
        var i = 0;
        var n = tex.length;
        while (i < n) {
            var ch = tex.charAt(i);
            if (ch === '\\') {
                if (i + 1 >= n) { toks.push({ t: 'ch', v: '\\' }); i++; continue; }
                var c = tex.charAt(i + 1);
                if (/[A-Za-z]/.test(c)) {
                    var j = i + 1;
                    while (j < n && /[A-Za-z]/.test(tex.charAt(j))) j++;
                    toks.push({ t: 'cmd', v: tex.slice(i + 1, j) });
                    i = j;
                    continue;
                }
                if (c === '\\') { toks.push({ t: 'break' }); i += 2; continue; }
                if (c === ' ' || c === ',' || c === ';' || c === ':' || c === '!') {
                    toks.push({ t: 'cmd', v: c });
                    i += 2;
                    continue;
                }
                // \{ \} \% \$ \& \# \_ 等：按字面符号输出
                toks.push({ t: 'sym', v: c });
                i += 2;
                continue;
            }
            if (ch === '{') { toks.push({ t: '{' }); i++; continue; }
            if (ch === '}') { toks.push({ t: '}' }); i++; continue; }
            if (ch === '^') { toks.push({ t: '^' }); i++; continue; }
            if (ch === '_') { toks.push({ t: '_' }); i++; continue; }
            if (/\s/.test(ch)) {
                while (i < n && /\s/.test(tex.charAt(i))) i++;
                toks.push({ t: 'sp' });
                continue;
            }
            toks.push({ t: 'ch', v: ch });
            i++;
        }
        return toks;
    }

    /* ------------------------- 语法 -> HTML ------------------------- */

    var OP_CHARS = '+-=<>/|';
    var OPEN_PAREN = '([{';
    var CLOSE_PAREN = ')]}';

    function texToHtml(tex) {
        var toks = tokenize(tex);
        var pos = 0;

        function renderChar(ch, textMode) {
            if (textMode) return escapeHtml(ch);
            if (/[A-Za-z]/.test(ch)) return '<span class="mm-var">' + escapeHtml(ch) + '</span>';
            if (/[0-9]/.test(ch)) return '<span class="mm-num">' + escapeHtml(ch) + '</span>';
            if (OP_CHARS.indexOf(ch) >= 0) return '<span class="mm-op">' + escapeHtml(ch) + '</span>';
            if (OPEN_PAREN.indexOf(ch) >= 0) return '<span class="mm-paren">' + escapeHtml(ch) + '</span>';
            if (CLOSE_PAREN.indexOf(ch) >= 0) return '<span class="mm-paren">' + escapeHtml(ch) + '</span>';
            if (ch === ',') return '<span class="mm-punct">,</span>';
            if (ch === '.') return '<span class="mm-punct">.</span>';
            return '<span class="mm-sym">' + escapeHtml(ch) + '</span>';
        }

        function parseSeq(stopAtBrace, textMode) {
            var out = '';
            while (pos < toks.length) {
                var tk = toks[pos];
                if (tk.t === '}') { pos++; if (stopAtBrace) break; continue; }
                if (tk.t === 'sp') { if (textMode) out += ' '; pos++; continue; }
                if (tk.t === '^' || tk.t === '_') {
                    pos++;
                    var script = parseArg(textMode);
                    out += tk.t === '^'
                        ? '<span class="mm-sup">' + script + '</span>'
                        : '<span class="mm-sub">' + script + '</span>';
                    continue;
                }
                if (tk.t === '{') { pos++; out += parseSeq(true, textMode); continue; }
                if (tk.t === 'cmd') { pos++; out += parseCmd(tk.v); continue; }
                if (tk.t === 'sym') { pos++; out += '<span class="mm-op">' + escapeHtml(tk.v) + '</span>'; continue; }
                if (tk.t === 'ch') { pos++; out += renderChar(tk.v, textMode); continue; }
                if (tk.t === 'break') { pos++; continue; }
                pos++;
            }
            return out;
        }

        function parseArg(textMode) {
            var tk = toks[pos];
            if (!tk) return '';
            if (tk.t === '{') { pos++; return parseSeq(true, textMode); }
            if (tk.t === 'cmd') { pos++; return parseCmd(tk.v); }
            if (tk.t === 'ch') { pos++; return renderChar(tk.v, textMode); }
            if (tk.t === 'sym') { pos++; return '<span class="mm-op">' + escapeHtml(tk.v) + '</span>'; }
            return '';
        }

        function parseCmd(name) {
            switch (name) {
                case 'frac': {
                    var a = parseArg(false);
                    var b = parseArg(false);
                    return '<span class="mm-frac"><span class="mm-frac-num">' + a +
                        '</span><span class="mm-frac-den">' + b + '</span></span>';
                }
                case 'sqrt': {
                    var r = parseArg(false);
                    return '<span class="mm-sqrt"><span class="mm-sqrt-sign">√</span>' +
                        '<span class="mm-sqrt-body">' + r + '</span></span>';
                }
                case 'text': case 'textrm': case 'mbox': {
                    var t = parseArg(true);
                    return '<span class="mm-text">' + t + '</span>';
                }
                case 'mathrm': return '<span class="mm-rm">' + parseArg(false) + '</span>';
                case 'mathbf': return '<span class="mm-bf">' + parseArg(false) + '</span>';
                case 'mathit': return '<span class="mm-it">' + parseArg(false) + '</span>';
                case 'bar': case 'overline': return '<span class="mm-bar">' + parseArg(false) + '</span>';
                case 'underline': return '<span class="mm-underline">' + parseArg(false) + '</span>';
                case 'vec': return '<span class="mm-vec">' + parseArg(false) + '</span>';
                case 'hat': return '<span class="mm-hat">' + parseArg(false) + '</span>';
                case 'tilde': return '<span class="mm-tilde">' + parseArg(false) + '</span>';
                case 'quad': return '<span class="mm-space-wide"></span>';
                case 'qquad': return '<span class="mm-space-wide mm-space-2x"></span>';
                case ',': case ';': case ':': case '!': case ' ': return '<span class="mm-space-thin"></span>';
                default:
                    break;
            }
            if (FUNC_NAMES[name]) return '<span class="mm-func">' + escapeHtml(SYMBOLS[name] || name) + '</span>';
            if (SYMBOLS[name]) {
                return '<span class="mm-sym">' + escapeHtml(SYMBOLS[name]) + '</span>';
            }
            if (GREEK[name]) return '<span class="mm-sym">' + escapeHtml(GREEK[name]) + '</span>';
            return '<span class="mm-cmd">' + escapeHtml('\\' + name) + '</span>';
        }

        return parseSeq(false, false);
    }

    /* ------------------------- 扫描 $…$ ------------------------- */

    function findClose(src, from, delim) {
        var i = from;
        var n = src.length;
        while (i < n) {
            var ch = src.charAt(i);
            if (ch === '\\') { i += 2; continue; }
            if (src.slice(i, i + delim.length) === delim) return i;
            i++;
        }
        return -1;
    }

    function scanMath(src, i) {
        if (src.charAt(i) !== '$') return null;

        // 块级公式：$$ … $$（可以跨行）
        if (src.charAt(i + 1) === '$') {
            var closeD = findClose(src, i + 2, '$$');
            if (closeD < 0) return null;
            var body = src.slice(i + 2, closeD);
            if (!body.trim()) return null;
            return { node: { t: 'math', tex: body, display: true }, next: closeD + 2 };
        }

        var prev = i === 0 ? '\n' : src.charAt(i - 1);
        // 前面紧挨字母/数字/下划线/美元符时不当公式（避免 a$b、$5 这类误判）
        if (/[A-Za-z0-9_$]/.test(prev)) return null;
        var next = src.charAt(i + 1);
        if (!next || /\s/.test(next) || next === '$') return null;

        var j = i + 1;
        var closeIdx = -1;
        while (j < src.length) {
            var ch = src.charAt(j);
            if (ch === '\\') { j += 2; continue; }
            if (ch === '\n') return null;   // 行内公式不跨行
            if (ch === '$') { closeIdx = j; break; }
            j++;
        }
        if (closeIdx < 0) return null;
        var content = src.slice(i + 1, closeIdx);
        if (!content.trim()) return null;
        // 内容结尾不能是空白（"$ x $" 这种留给正文）
        if (/\s$/.test(content)) return null;
        return { node: { t: 'math', tex: content, display: false }, next: closeIdx + 1 };
    }

    var ext = {
        id: 'math',
        version: VERSION,

        inline: function (src, i) {
            return scanMath(src, i);
        },

        render: function (node) {
            if (node.t !== 'math') return null;
            var html = texToHtml(String(node.tex || '').trim());
            if (node.display) {
                return '<span class="md-math md-math-display">' + html + '</span>';
            }
            return '<span class="md-math">' + html + '</span>';
        }
    };

    return ext;
});
