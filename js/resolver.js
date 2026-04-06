// resolver.js — Fetches rich data about a topic from external sources.
//
// Each resolver returns a standard shape:
//   { title, extract, thumbnail, description, related[], url, source }
// Progressive: caller can display partial results as they arrive.

const WIKI_LANGS = { enwiki: "en", dewiki: "de", frwiki: "fr" };
const WIKI_LABELS = { en: "Wikipedia", de: "Wikipedia DE", fr: "Wikipédia FR" };

function _wikiApi(lang, title) {
  return `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
}
function _wikiRelated(lang, title) {
  return `https://${lang}.wikipedia.org/api/rest_v1/page/related/${encodeURIComponent(title)}`;
}

async function resolveWiki(topic, wikiId, onPartial) {
  const lang = WIKI_LANGS[wikiId] || "en";
  const label = WIKI_LABELS[lang] || "Wikipedia";
  const result = { title: topic, source: label, extract: null, thumbnail: null, description: null, related: [], url: null };

  // Phase 1: summary + thumbnail
  try {
    const res = await fetch(_wikiApi(lang, topic));
    if (res.ok) {
      const d = await res.json();
      result.title = d.title || topic;
      result.extract = d.extract || null;
      result.thumbnail = d.thumbnail?.source || null;
      result.description = d.description || null;
      result.url = d.content_urls?.desktop?.page || null;
    }
  } catch { /* network error */ }

  if (onPartial) onPartial(result);

  // Phase 2: related articles
  try {
    const res = await fetch(_wikiRelated(lang, topic));
    if (res.ok) {
      const d = await res.json();
      result.related = (d.pages || []).slice(0, 5).map(p => ({
        title: p.title,
        description: p.description || null,
        thumbnail: p.thumbnail?.source || null,
      }));
    }
  } catch { /* network error */ }

  return result;
}

export { resolveWiki };
