import { i18n } from '@molbench/i18n';
import { marked } from 'marked';
import index from '../../../../docs/USER_GUIDE.md?raw';
import './guide.css';

const sources = import.meta.glob<string>('../../../../docs/guide/*.md', { eager: true, query: '?raw', import: 'default' });
const params = new URLSearchParams(location.search);
const language = params.get('lang') === 'en' ? 'en' : 'zh';
const t = i18n.getFixedT(language, 'ui');
const url = (id: string) => `?lang=${language}&chapter=${id}`;

function quickReference() {
  const lines = [`# ${t('documentationQuick.title')}`];
  for (const task of ['files', 'share', 'navigate', 'annotations', 'find', 'help']) {
    lines.push(`## ${t(`documentationQuick.${task}Title`)}`, t(`documentationQuick.${task}`));
    if (task === 'files') lines.push(t('documentationQuick.recovery'));
    if (task === 'share') lines.push(t('documentationQuick.location'), t('documentationQuick.referenceFolders'));
  }
  return lines.join('\n\n');
}

// On a search landing, give the native fragment to the matching text instead
// of the heading. The same URL without the hit parameter still names the section.
function markHit(heading: Element, block: Element, start: number, length: number) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  // Collect slices before changing the tree. Keep links and formatting intact.
  const slices: Range[] = [];
  let end = start + length;
  for (let node = walker.nextNode(); node && end > 0; node = walker.nextNode()) {
    const size = node.textContent?.length ?? 0;
    if (start < size && size) {
      const range = new Range();
      range.setStart(node, Math.max(start, 0));
      range.setEnd(node, Math.min(end, size));
      slices.push(range);
    }
    start -= size;
    end -= size;
  }
  for (const range of slices) {
    const mark = document.createElement('mark');
    if (heading.id) {
      mark.id = heading.id;
      mark.tabIndex = -1;
      heading.removeAttribute('id');
    }
    range.surroundContents(mark);
  }
}

function chapter(id: string, markdown: string, lang: string) {
  const article = document.createElement('article');
  article.lang = lang;
  article.innerHTML = marked.parse(markdown.split('<!-- repository-links -->', 1)[0], { async: false });
  for (const link of article.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href') ?? '';
    const target = href.match(/^([\w-]+)\.md(#.*)?$/);
    if (target) link.setAttribute('href', url(target[1]) + (target[2] ?? ''));
    else if (!/^(https?:|mailto:|#)/i.test(href)) link.replaceWith(...link.childNodes);
  }
  const sections = Array.from(article.querySelectorAll('h1,h2,h3'), heading => {
    const label = heading.textContent;
    heading.setAttribute('tabindex', '-1');
    heading.id = label.toLowerCase().replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '').replace(/ /g, '-');
    const fragment = `#${heading.id}`;
    const hit = id === params.get('chapter') && location.hash === encodeURI(fragment) ? params.get('hit') : null;
    let text = '';
    for (let node = heading.nextElementSibling; node && !node.matches('h1,h2,h3'); node = node.nextElementSibling) {
      const block = node.textContent;
      text += ' ' + block;
      if (hit && heading.id) {
        const start = block.toLowerCase().indexOf(hit);
        if (start >= 0) markHit(heading, node, start, hit.length);
      }
    }
    return { heading, label, href: url(id) + fragment, fragment, text: text.trim().replace(/\s+/g, ' ') };
  });
  return { id, article, title: sections[0].label, sections };
}

// The repository index owns chapter order. Public exports ship only the standalone English template.
const chapters: ReturnType<typeof chapter>[] = [];
for (const match of index.matchAll(/^## \[.+?\]\(guide\/([\w-]+)\.md\)$/gm)) {
  const id = match[1];
  chapters.push(chapter(id, sources[`../../../../docs/guide/${id}.md`], 'zh'));
}
const detailed = chapters.length > 0;
const overview = language === 'en' ? 'overview.en' : 'overview';
chapters.unshift(chapter('overview', detailed ? sources[`../../../../docs/guide/${overview}.md`] : index, detailed ? language : 'en'));
if (language === 'en') chapters.splice(1, 0, chapter('quick', quickReference(), 'en'));
const current = chapters.find(item => item.id === params.get('chapter')) ?? chapters[0];
document.documentElement.lang = language;

function element<K extends keyof HTMLElementTagNameMap>(tag: K) {
  const node = document.querySelector(tag);
  if (!node) throw new Error(`Missing guide element: ${tag}`);
  return node;
}
const title = element('strong');
title.textContent = `MolBench ${t('documentation')}`;
// A copied chapter URL or a new tab must never send the reader off the guide.
const { navigation } = window;
const previous = navigation?.currentEntry && navigation.entries()[navigation.currentEntry.index - 1];
const source = previous?.url && new URL(previous.url);
const back = document.createElement('button');
if (previous && source && source.origin === location.origin && source.pathname === location.pathname
    && source.searchParams.get('q')?.trim()) {
  back.textContent = t('guideBackToResults');
  back.onclick = () => navigation.traverseTo(previous.key);
  title.after(back);
}
const nav = element('nav');
nav.setAttribute('aria-label', t('documentationContents'));
function link(parent: Element, href: string, label: string) {
  const a = parent.appendChild(document.createElement('a'));
  a.href = href;
  a.textContent = label;
  return a;
}
const entries: HTMLAnchorElement[] = [];
for (const item of chapters) {
  if (language === 'en' && item === chapters[2]) {
    nav.appendChild(document.createElement('strong')).textContent = t('documentationQuick.reference');
  }
  const entry = link(nav, url(item.id), item.title);
  entry.lang = item.article.lang;
  if (item === current) {
    entry.className = 'chapter';
    entries.push(entry);
    for (const section of item.sections.slice(1)) {
      const sub = link(nav, section.href, section.label);
      sub.lang = item.article.lang;
      sub.className = 'sub';
      entries.push(sub);
    }
  }
}
const main = element('main');
main.append(current.article);
const results = element('section');
const search = element('input');
search.placeholder = t('guideSearch');
search.setAttribute('aria-label', search.placeholder);
// Prefer a visible fragment: the last sections often cannot scroll to the top.
const header = element('header');
function followReading() {
  if (current.article.hidden) return;
  const top = header.getBoundingClientRect().bottom;
  const target = current.article.querySelector(':target')?.getBoundingClientRect();
  const index = target && target.bottom > top && target.top < innerHeight
    ? current.sections.findIndex(section => encodeURI(section.fragment) === location.hash)
    : current.sections.findLastIndex(section => section.heading.getBoundingClientRect().top <= top + 32);
  const rowEntry = entries[Math.max(index, 0)];
  const active = rowEntry.offsetHeight ? rowEntry : entries[0];
  if (active.hasAttribute('aria-current')) return;
  nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
  active.setAttribute('aria-current', active === entries[0] ? 'page' : 'location');
  const bounds = nav.getBoundingClientRect();
  const row = active.getBoundingClientRect();
  if (row.top < bounds.top || row.bottom > bounds.bottom) {
    nav.scrollTop += row.top - bounds.top - bounds.height / 2;
  }
}
window.addEventListener('scroll', followReading);
window.addEventListener('hashchange', followReading);
window.addEventListener('resize', followReading);
window.addEventListener('pageshow', followReading);

function highlight(node: Element, terms: string[]) {
  const text = node.textContent;
  const lower = text.toLowerCase();
  node.replaceChildren();
  let start = 0;
  for (let i = 0; i < text.length;) {
    const term = terms.find(word => lower.startsWith(word, i));
    if (!term) {
      i++;
      continue;
    }
    node.append(text.slice(start, i));
    node.appendChild(document.createElement('mark')).textContent = text.slice(i, i + term.length);
    i += term.length;
    start = i;
  }
  node.append(text.slice(start));
}

function showMatches() {
  const query = search.value.trim().toLowerCase();
  back.hidden = !!query;
  title.hidden = back.isConnected && !back.hidden;
  results.replaceChildren();
  results.hidden = !query;
  current.article.hidden = !!query;
  if (!query) {
    document.title = `${current.title} · MolBench`;
    main.before(nav);
    followReading();
    return;
  }
  // Tab through matches before the chapter index, without intercepting Tab.
  main.after(nav);
  nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
  const terms = query.split(/\s+/);
  const summary = results.appendChild(document.createElement('h1'));
  let count = 0;
  for (const item of chapters) {
    for (const { label, href, fragment, text } of item.sections) {
      const content = `${label} ${text}`.toLowerCase();
      if (!terms.every(term => content.includes(term))) continue;
      count++;
      const term = terms.find(word => text.toLowerCase().includes(word));
      const target = term ? `${url(item.id)}&hit=${encodeURIComponent(term)}${fragment}` : href;
      const result = link(results, target, label === item.title ? label : `${item.title} › ${label}`);
      result.lang = item.article.lang;
      highlight(result, terms);
      result.onclick = () => history.replaceState({ ...history.state, result: result.href }, '');
      const start = Math.max(0, text.toLowerCase().indexOf(term ?? '') - 30);
      if (text) {
        const snippet = result.appendChild(document.createElement('small'));
        const end = start + Math.max(100, (term?.length ?? 0) + 30);
        snippet.textContent = (start ? '…' : '') + text.slice(start, end) + (text.length > end ? '…' : '');
        highlight(snippet, terms);
      }
    }
  }
  summary.textContent = count ? t('guideResults', { count }) : t('guideEmpty');
  document.title = `${summary.textContent} · MolBench`;
}
search.value = params.get('q') ?? '';
window.addEventListener('pageshow', () => {
  const href = history.state?.result;
  if (href) {
    const result = Array.from(results.querySelectorAll('a')).find(link => link.href === href);
    result?.focus({ preventScroll: true });
  }
});
search.onkeydown = event => {
  if (event.key === 'Enter' && !event.isComposing) results.querySelector('a')?.focus();
};
showMatches();
search.oninput = () => {
  const next = new URL(location.href);
  next.hash = '';
  for (const mark of current.article.querySelectorAll('mark')) mark.replaceWith(...mark.childNodes);
  for (const { heading, fragment } of current.sections) {
    if (!heading.id) heading.id = fragment.slice(1);
  }
  next.searchParams.delete('hit');
  if (search.value) next.searchParams.set('q', search.value);
  else next.searchParams.delete('q');
  const readingY = results.hidden ? window.scrollY : history.state?.readingY ?? 0;
  history.replaceState(search.value.trim() ? { readingY } : null, '', next);
  showMatches();
  window.scrollTo(0, results.hidden ? readingY : 0);
};
