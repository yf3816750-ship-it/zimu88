// 迅雷字幕 (Xunlei) — 迅雷播放器的字幕库接口，按文件名/片名搜索，中文字幕较多，无需账号或密钥。
// 搜索词优先级：完整发布名(含番号) > 从文件名提取的编号 > 片名+年份 > 片名。
// 结果自带直链 (subtitle.v.geilijiasu.com)，resolve 直接返回，无需二次请求。
const api = 'https://api-shoulei-ssl.xunlei.com/oracle/subtitle';

// 常见中文语言标注 → BCP-47（映匣自身也会归一化简体/繁体，这里补齐其他）。
function language(list) {
    const text = String((list || [])[0] || '');
    if (/简体|简中|chs|sc\b/i.test(text)) return 'zh-Hans';
    if (/繁体|繁中|cht|big5/i.test(text)) return 'zh-Hant';
    if (/双语/.test(text)) return 'zh-Hans';
    const map = { '英语': 'en', '英文': 'en', '日语': 'ja', '日文': 'ja', '韩语': 'ko', '韩文': 'ko', '法语': 'fr', '德语': 'de', '俄语': 'ru', '西班牙语': 'es' };
    return map[text] || text;
}

function episodeOf(name) {
    const text = String(name || '');
    const match = text.match(/[Ss](\d{1,2})[ ._-]?[Ee][Pp]?(\d{1,4})/)
        || text.match(/(?:^|[^a-z0-9])[Ee][Pp]?(\d{1,4})(?:[^0-9]|$)/)
        || text.match(/第\s*(\d{1,4})\s*[集话話回]/);
    if (!match) return null;
    return match.length > 2 && match[2] ? { season: Number(match[1]), episode: Number(match[2]) } : { season: null, episode: Number(match[1]) };
}

// 文件名/标题里的编号（如 ABC-123、ABC123、FC2-PPV-1234567 这类番号，也兼容普通影片编号）。
function codeOf(text) {
    const t = String(text || '');
    const m = t.match(/\b(?:FC2[\s._-]*)?(?:PPV[\s._-]*)?[A-Z]{2,6}[\s._-]?\d{2,7}\b/i);
    return m ? m[0].replace(/[\s._]+/g, '-') : '';
}

// 去掉扩展名与常见站点前后缀，保留发布名主体。
function releaseName(fileName) {
    let t = String(fileName || '');
    t = t.replace(/\.(mkv|mp4|avi|ts|mov|wmv|rmvb|flv|m2ts|iso|webm)$/i, '');
    t = t.replace(/^\[[^\]]{1,30}\]\s*/, '');
    return t.trim();
}

function queries(hint) {
    const out = [];
    const push = q => { q = String(q || '').trim(); if (q.length >= 2 && !out.some(x => x.toLowerCase() === q.toLowerCase())) out.push(q); };
    const file = releaseName(hint.fileName);
    if (file) push(file);
    const code = codeOf(file) || codeOf(hint.title);
    if (code) push(code);
    const title = String(hint.title || '').trim();
    if (title) {
        if (hint.episode != null) {
            push(`${title} S${String(hint.season ?? 1).padStart(2, '0')}E${String(hint.episode).padStart(2, '0')}`);
        }
        push(hint.year ? `${title} ${hint.year}` : title);
        push(title);
    }
    return out.slice(0, 3); // 最多试 3 个词，控制在时限内
}

const subtitleSource = {
    manifest: {
        schema: 1, id: 'xunlei-zimu88', name: '迅雷字幕自建', version: '1', minimumHost: 1,
        domains: ['xunlei.com', 'geilijiasu.com', 'sandai.net'],
        languages: ['zh-Hans', 'zh-Hant', 'en'],
        credentials: [],
        homepage: 'https://www.xunlei.com',
    },

    async search(hint, context) {
        let data = [];
        for (const q of queries(hint)) {
            const response = await $http.get(api, { query: { name: q } });
            if (!response.ok) throw SubtitleError.from(response, 'Xunlei search');
            const answer = response.json();
            if (Number(answer.code) !== 0) throw new SubtitleError('failed', `Xunlei search failed (${answer.code})`);
            data = answer.data || [];
            if (data.length) break;
        }
        const seen = new Set();
        const out = [];
        for (const item of data) {
            const url = String(item.url || '');
            if (!url || seen.has(url)) continue;
            seen.add(url);
            const name = String(item.name || item.simple_name || '');
            const found = episodeOf(name);
            out.push({
                id: String(item.cid || item.gcid || url),
                title: name,
                language: language(item.languages),
                format: String(item.ext || '').toLowerCase() || undefined,
                season: found?.season ?? undefined,
                episode: found?.episode ?? undefined,
                url,
                token: JSON.stringify({ url, name, ext: item.ext }),
            });
            if (out.length >= 30) break;
        }
        return out;
    },

    async resolve(candidate, context) {
        const kept = candidate.token ? JSON.parse(candidate.token) : {};
        const url = candidate.url || kept.url;
        if (!url) throw new SubtitleError('downloadFailed', 'Xunlei gave no file address');
        return { url, name: kept.name || candidate.title, format: String(kept.ext || candidate.format || '').toLowerCase() || undefined };
    },
};