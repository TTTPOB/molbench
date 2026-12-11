import { getLanguage, t } from '@molbench/i18n';
import { marked } from 'marked';
import markdown from '../../../../docs/USER_GUIDE.md?raw';

const styles = `
  :root {
    color-scheme: light dark;
    --line: light-dark(#cdd7e0, #455363);
    --panel: light-dark(#f2f6fa, #202a34);
    --link: light-dark(#15569a, #9bcbff);
    font: 1rem/1.65 system-ui, sans-serif;
  }
  body { max-width: 860px; margin: 2rem auto 4rem; padding: 0 1.25rem; overflow-wrap: anywhere; }
  h1, h2, h3 { line-height: 1.25; }
  h1 { margin: 0 0 1.25rem; }
  article h2 { margin-top: 2rem; padding-bottom: .35rem; border-bottom: 1px solid var(--line); }
  :target { scroll-margin-top: 1rem; }
  a { color: var(--link); text-underline-offset: .16em; }
  nav { padding: 1rem 1.25rem; border-inline-start: 3px solid var(--link); background: var(--panel); }
  nav h2 { margin: 0 0 .5rem; font-size: 1.125rem; }
  nav ul { padding: 0; margin: 0; list-style: none; columns: 2 19rem; }
  nav li { break-inside: avoid; padding-block: .15rem; }
  nav li.subsection { padding-inline-start: 1em; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid var(--line); padding: .4em .6em; text-align: start; }
  th, code, pre { background: var(--panel); }
  code, pre { font-family: ui-monospace, monospace; }
  pre { padding: .75rem; overflow: auto; }
`;

function renderGuide(language: string) {
  const page = document.implementation.createHTMLDocument();
  page.documentElement.lang = language;
  page.head.innerHTML = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">';
  page.head.appendChild(page.createElement('style')).textContent = styles;

  const article = page.createElement('article');
  article.lang = 'zh';
  article.innerHTML = marked.parse(markdown, { async: false });
  const [title] = article.querySelectorAll('h1');
  title.lang = 'zh';
  page.title = title.textContent;

  for (const link of article.querySelectorAll('a[href]')) {
    if (!link.matches('[href^="#"], [href^="https://" i], [href^="http://" i], [href^="mailto:" i]')) {
      link.replaceWith(...link.childNodes);
    }
  }

  const contents = page.createElement('nav');
  const label = page.createElement('h2');
  label.textContent = t('ui:documentationContents');
  label.id = 'contents';
  contents.setAttribute('aria-labelledby', label.id);
  const list = page.createElement('ul');
  list.lang = 'zh';
  for (const heading of article.querySelectorAll('h2, h3, h4, h5, h6')) {
    const text = heading.textContent;
    heading.id = text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '').replace(/ /g, '-');
    const item = page.createElement('li');
    if (heading.tagName !== 'H2') item.className = 'subsection';
    const link = page.createElement('a');
    link.href = '#' + heading.id;
    link.textContent = text;
    item.append(link);
    list.append(item);
  }
  contents.append(label, list);
  const main = page.createElement('main');
  main.append(title, contents, article);
  page.body.append(main);
  return new Blob(['<!doctype html>', page.documentElement.outerHTML], { type: 'text/html;charset=utf-8' });
}

// Reuse one URL per UI language; the browser releases them when the workbench unloads.
const guideUrls = new Map<string, string>();

export function openUserGuide() {
  const language = getLanguage() ?? 'zh';
  let url = guideUrls.get(language);
  if (!url) {
    url = URL.createObjectURL(renderGuide(language));
    guideUrls.set(language, url);
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
