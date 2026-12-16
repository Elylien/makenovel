'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const systemDark = matchMedia('(prefers-color-scheme: dark)');
  const theme = value => {
    const name = ['light', 'dark'].includes(value) ? value : 'system';
    document.documentElement.dataset.theme = name;
    document.documentElement.classList.toggle('dark', name === 'dark' || (name === 'system' && systemDark.matches));
    if ($('theme')) $('theme').value = name;
  };
  theme(params.get('theme'));
  window.addEventListener('makenovel:theme', event => theme(event.detail));
  systemDark.addEventListener('change', () => theme(document.documentElement.dataset.theme));

  const paths = {
    back: 'M15 5l-7 7 7 7', forward: 'M9 5l7 7-7 7', menu: 'M4 6h16M4 12h16M4 18h16',
    search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2.2 5.3L21 21',
    theme: 'M12 4V2m0 20v-2M4 12H2m20 0h-2M6 6 4.7 4.7m14.6 14.6L18 18M6 18l-1.3 1.3M19.3 4.7 18 6M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z',
    close: 'M6 6l12 12M6 18 18 6', check: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6',
    home: 'M3 11 12 3l9 8M5 10v10h5v-6h4v6h5V10',
    book: 'M12 6q-5-3-10-1v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14M17 4v7l-2-1-2 1',
    pen: 'M4 20l1-5L17 3q1-1 2 0l2 2q1 1 0 2L9 19ZM14 6l4 4M5 15l4 4m4 1h8',
    box: 'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M8 4l9 5v4',
    play: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM10 8l6 4-6 4Z',
    lifebuoy: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0Zm-5.5 0a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM5.3 5.3 9 9m6 6 3.7 3.7m0-13.4L15 9m-6 6-3.7 3.7',
    arrow: 'M4 12h16m-6-6 6 6-6 6', copy: 'M9 8h11v13H9ZM5 16H4V3h10v1',
    list: 'M4 6h.5M9 6h11M4 12h.5M9 12h11M4 18h.5M9 18h11',
    keyboard: 'M2 5h20v14H2ZM6 9h.1m4 0h.1m4 0h.1m4 0h.1M6 12h.1m4 0h.1m4 0h.1m4 0h.1M8 15h8',
  };

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', paths[name]);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'icon');
    svg.append(path);
    return svg;
  }

  function el(tag, cls, ...children) {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    element.append(...children);
    return element;
  }

  function link(id, cls, ...children) {
    const result = el('a', cls, ...children);
    result.href = '#' + id;
    result.dataset.topic = id;
    return result;
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (typeof createHandbook !== 'function' || typeof resolveTopic !== 'function') return;
    const book = createHandbook(params.get('host'));
    const studio = book.host === 'studio';
    const player = book.host === 'player';
    const title = studio ? '帮助中心' : '玩家手册';
    const lookup = id => resolveTopic(book, id);
    const directory = $('directory');
    const main = $('reading');
    const input = $('query');
    const narrow = matchMedia('(max-width: 850px)');
    let statusTimer;
    let search;
    let current;
    let furthest = 0;
    let composing = false;
    let sectionObserver;

    function announce(message) {
      $('status').textContent = message;
      clearTimeout(statusTimer);
      statusTimer = setTimeout(() => { $('status').textContent = ''; }, 3600);
    }

    function disableSearch() {
      search = undefined;
      input.disabled = true;
      input.value = '';
      $('clear').hidden = true;
      input.placeholder = '搜索暂不可用，请浏览目录';
      input.closest('.find').classList.add('unavailable');
    }
    try { search = buildHandbookSearch(book); } catch { disableSearch(); }

    theme(document.documentElement.dataset.theme);
    $('theme').addEventListener('change', event => theme(event.target.value));
    document.querySelectorAll('[data-icon]').forEach(item => item.append(icon(item.dataset.icon)));
    $('product').textContent = book.label;
    document.querySelector('.brand strong').textContent = title;
    $('version').textContent = 'v' + book.version;

    const toc = $('chapters');
    toc.append(link('home', 'home-link', icon('home'), '手册首页'));
    for (const group of book.groups) {
      const section = el('details', 'chapter', el('summary', '', icon(group.icon), group.title));
      section.open = true;
      for (const id of group.ids) section.append(link(id, 'toc-link', lookup(id).title));
      toc.append(section);
    }

    function setDrawer(open) {
      open = open && narrow.matches;
      directory.hidden = narrow.matches && !open;
      $('menu').setAttribute('aria-expanded', String(open));
      $('scrim').hidden = !open;
      document.querySelector('.bar').inert = open;
      main.inert = open;
      if (open) $('dismiss').focus();
    }
    function closeDrawer() {
      setDrawer(false);
      $('menu').focus();
    }
    $('menu').onclick = () => setDrawer(true);
    $('dismiss').onclick = $('scrim').onclick = closeDrawer;
    narrow.addEventListener('change', () => setDrawer(false));
    setDrawer(false);

    function topicLinks(ids) {
      const list = el('div', 'topic-links');
      for (const id of ids) {
        const item = lookup(id);
        list.append(link(id, 'topic-link', el('span', '', item.title), icon('forward')));
      }
      return list;
    }

    function home(notice) {
      const hero = el('section', 'hero',
        el('small', 'scope', book.label + ' · ' + title),
        el('h1', '', studio ? 'Studio 使用手册' : player ? 'Player 使用手册' : '游戏帮助'),
        link('getting-started', 'start', studio ? '新手教程' : '首次使用', icon('arrow')),
      );
      const cards = el('div', 'tasks');
      for (const group of book.groups) {
        cards.append(link(group.ids[0], 'task',
          el('span', 'task-icon', icon(group.icon)), el('span', '', el('strong', '', group.title), el('small', '', group.hint))));
      }
      const common = studio ? ['writing', 'preview', 'delivery', 'recovery', 'ai', 'saves']
        : [player ? 'shelf' : 'standalone', 'saves', 'exit-save', 'ai'];
      const panel = el('div', 'home');
      if (notice || !search) panel.append(el('p', 'notice', notice || '搜索暂不可用。打开目录或选择下面的任务继续阅读。'));
      panel.append(hero, cards,
        el('div', 'section-title', el('h2', '', '常用主题'), link('shortcuts', 'plain', icon('keyboard'), '快捷键')),
        topicLinks(common),
        el('div', 'local-note', link('version', '', '版本说明')));
      return panel;
    }

    async function copySteps(item, list) {
      const text = [book.label + ' ' + book.version, item.title, item.entry, ...item.steps.map(([label, detail], i) =>
        (i + 1) + '. ' + label + '\n' + detail)].join('\n\n');
      try {
        await navigator.clipboard.writeText(text);
        announce('操作步骤已复制');
      } catch {
        if (!list.isConnected) return;
        // Sandboxed windows may refuse the asynchronous clipboard permission.
        // Try the user-initiated selection copy before asking for Ctrl+C.
        const previous = document.activeElement;
        const helper = el('textarea', 'clipboard');
        helper.readOnly = true;
        helper.value = text;
        document.body.append(helper);
        helper.select();
        let copied;
        try { copied = document.execCommand('copy'); } catch { copied = false; }
        helper.remove();
        previous.focus({ preventScroll: true });
        if (copied) { announce('操作步骤已复制'); return; }
        const selection = window.getSelection();
        selection.selectAllChildren(list);
        announce('已选中操作步骤，请按 Ctrl+C 复制');
      }
    }

    function article(item) {
      const content = el('article', 'article');
      const outline = el('nav', 'outline', el('h2', '', '本页内容'));
      outline.setAttribute('aria-label', '本页内容');
      const select = el('select', 'jump');
      select.setAttribute('aria-label', '跳到本页小节');
      select.append(new Option('跳到小节', ''));
      select.onchange = () => {
        if (select.value) visit({ id: item.id, section: select.value });
        select.value = '';
      };
      const copy = el('button', 'plain copy', icon('copy'), '复制步骤');
      copy.type = 'button';
      const crumbs = el('div', 'crumbs', link('home', '', '手册首页'), icon('forward'), item.group);
      content.append(el('div', 'topline', crumbs, select), el('small', 'scope', book.label + ' · ' + title), el('h1', '', item.title),
        el('p', 'summary', item.summary), el('div', 'entry', icon(item.icon), el('span', '', item.entry)));
      if (item.diagram) {
        const diagram = el('ol', 'diagram');
        diagram.setAttribute('aria-label', '操作流程');
        item.diagram.forEach((label, i) => {
          const step = el('li', '', label);
          if (i > 0) step.prepend(icon('arrow'));
          diagram.append(step);
        });
        content.append(diagram);
      }
      function section(id, heading, body, control) {
        const name = el('h2', '', heading);
        name.id = id;
        name.tabIndex = -1;
        const row = el('div', 'section-title', name);
        if (control) row.append(control);
        content.append(el('section', '', row, body));
        const jump = link(item.id, '', heading);
        jump.href += '/' + id;
        jump.dataset.section = id;
        outline.append(jump);
        select.append(new Option(heading, id));
      }
      if (item.keys) {
        const table = el('dl', 'keys');
        for (const [key, description] of item.keys) {
          const keys = el('dt');
          key.split(' / ').forEach((value, i) => {
            if (i) keys.append(' 或 ');
            keys.append(el('kbd', '', value));
          });
          table.append(el('div', '', keys, el('dd', '', description)));
        }
        section('keys', '默认按键', table);
      }
      const steps = el('ol', 'steps');
      item.steps.forEach(([name, detail]) => steps.append(el('li', '', el('strong', '', name), el('p', '', detail))));
      copy.onclick = () => copySteps(item, steps);
      section('steps', '操作步骤', steps, copy);
      item.sections.forEach(([label, detail], i) => section('note-' + i, label, el('p', '', detail)));
      section('related', '相关帮助', topicLinks(item.related));
      return el('div', 'page', content, outline);
    }

    function results(value) {
      if (!search) return home();
      const list = el('div', 'results');
      try {
        const items = search(value);
        const matches = el('p', 'matches', book.label + '  ·  v' + book.version + '  ·  ' + items.length + ' 个相关主题');
        matches.setAttribute('role', 'status');
        list.append(el('h1', '', '搜索结果'), matches);
        if (!items.length) {
          list.append(el('h2', '', '没有找到匹配的主题'), el('p', '', '试试更短的词、菜单名称或快捷键。也可以从这些主题开始。'),
            topicLinks([studio ? 'delivery' : 'getting-started', 'saves', 'shortcuts', 'troubleshooting']), link('home', 'plain', '返回手册首页'));
        }
        function marked(line) {
          const [before, hit, after] = searchExcerpt(line, value);
          return el('span', '', before, hit ? el('mark', '', hit) : '', after);
        }
        for (const { topic, snippet } of items) {
          const result = link(topic.id, 'result', el('small', '', topic.group),
            el('strong', '', marked(topic.title)), el('p', '', marked(snippet)));
          if (![topic.title, snippet].some(line => searchExcerpt(line, value)[1])) {
            result.append(el('span', 'alias', '相关词　', el('mark', '', value)));
          }
          list.append(result);
        }
        return list;
      } catch {
        disableSearch();
        return home();
      }
    }

    function render(state, editing = false) {
      sectionObserver?.disconnect();
      const item = lookup(state.id);
      const query = search && state.query || '';
      current = { ...state, id: item?.id || 'home', query };
      if (!editing) input.value = query;
      $('clear').hidden = !query;
      $('back').disabled = state.depth < 1;
      $('forward').disabled = state.depth >= furthest;
      toc.querySelector('[aria-current]')?.removeAttribute('aria-current');
      if (!query) {
        const selected = toc.querySelector('[data-topic="' + current.id + '"]');
        selected.setAttribute('aria-current', 'page');
        const group = selected.closest('details');
        if (group) group.open = true;
        selected.scrollIntoView({ block: 'nearest' });
      }
      document.title = (query ? '搜索' : item?.title || title) + ' · ' + book.label;
      const notice = state.id !== 'home' && !item ? '当前版本没有这篇说明。请从目录选择适合当前程序的主题。' : '';
      main.replaceChildren(query ? results(query) : item ? article(item) : home(notice));
      const section = [...main.querySelectorAll('h2[id]')].find(node => node.id === state.section);
      if (!editing) $('status').textContent = '';
      if (!editing) (section || main).focus({ preventScroll: true });
      if (state.scroll != null) main.scrollTop = state.scroll;
      else if (section) section.scrollIntoView({ block: 'start' });
      else main.scrollTop = 0;
      if (item && !query) {
        const outline = main.querySelector('.outline');
        const sections = main.querySelectorAll('section');
        sectionObserver = new IntersectionObserver(entries => {
          const visible = entries.find(entry => entry.isIntersecting);
          if (!visible || !outline.isConnected) return;
          outline.querySelector('[aria-current]')?.removeAttribute('aria-current');
          const id = visible.target.querySelector('h2').id;
          outline.querySelector('[data-section="' + id + '"]').setAttribute('aria-current', 'location');
        }, { root: main, rootMargin: '-4% 0px -62% 0px' });
        sections.forEach(node => sectionObserver.observe(node));
      }
    }

    // file: keeps its original query. The hash stores safe topic IDs only.
    // Search phrases live in this window's history, never in the URL or local storage.
    function visit(next, editing = false) {
      setDrawer(false);
      const replace = editing && current.query;
      const state = { ...next, depth: current.depth + (replace ? 0 : 1) };
      const hash = state.query ? 'search' : (lookup(state.id)?.id || 'home') + (state.section ? '/' + state.section : '');
      if (!replace) history.replaceState({ ...current, scroll: main.scrollTop }, '');
      history[replace ? 'replaceState' : 'pushState'](state, '', '#' + hash);
      furthest = state.depth;
      render(state, editing);
    }

    function clearSearch() {
      if (current.query && current.depth) history.back();
      else input.value = '';
    }
    function updateSearch() {
      if (composing) return;
      const query = input.value.trim();
      if (query === current.query) return;
      if (query) visit({ id: 'home', query }, true);
      else clearSearch();
    }
    $('back').onclick = () => history.back();
    $('forward').onclick = () => history.forward();
    $('clear').onclick = clearSearch;
    document.querySelector('.skip').onclick = event => {
      event.preventDefault();
      setDrawer(false);
      main.focus();
    };
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; updateSearch(); });
    input.addEventListener('input', updateSearch);
    document.addEventListener('click', event => {
      const anchor = event.target.closest('a[data-topic]');
      if (!anchor) return;
      event.preventDefault();
      visit({ id: anchor.dataset.topic, section: anchor.dataset.section });
    });
    document.addEventListener('keydown', event => {
      if (event.isComposing || composing || event.keyCode === 229) return;
      const key = event.key;
      if (key === 'Escape') {
        if (!$('scrim').hidden) closeDrawer();
        else if (current.query) clearSearch();
        else if (event.target === input) main.focus();
        else return;
      } else if ((event.ctrlKey && ['k', 'f'].includes(key.toLowerCase())) ||
          (key === '/' && event.target !== input && event.target.tagName !== 'SELECT')) {
        setDrawer(false);
        if (search) { input.focus(); input.select(); }
        else announce('搜索暂不可用，请使用目录。');
      } else if (event.altKey && ['ArrowLeft', 'ArrowRight'].includes(key)) {
        $(key === 'ArrowLeft' ? 'back' : 'forward').click();
      } else if (key === 'Enter' && event.target === input) {
        main.querySelector('.result')?.click();
      } else return;
      event.preventDefault();
    });

    window.addEventListener('makenovel:topic', event => {
      if (typeof event.detail === 'string' && (current.query || event.detail !== current.id)) visit({ id: event.detail });
    });
    window.addEventListener('popstate', event => {
      setDrawer(false);
      if (event.state) render(event.state);
    });
    history.scrollRestoration = 'manual';
    const [id, section] = location.hash.slice(1).split('/');
    const first = { id: id || params.get('topic') || 'home', section, depth: 0 };
    history.replaceState(first, '');
    render(first);
  });
})();
