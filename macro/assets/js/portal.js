"use strict";
(() => {
  const one = (s, root = document) => root.querySelector(s);
  const all = (s, root = document) => Array.from(root.querySelectorAll(s));
  const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  const escHtml = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Navigation is an enhancement of the independent HTML pages. All asset URLs
  // resolve against the original script, even after a history change or in /macro/.
  const root = new URL("../../", document.currentScript.src);
  const absolute = file => new URL(file, root).href;
  const channels = [["reports/2026-11-industrial-profits.html","sectors/01-production-profits.html"],["reports/2026-11-consumption.html","sectors/02-consumption.html"],["reports/2026-11-property-investment.html","sectors/03-property-investment.html"],["reports/2026-11-prices.html","sectors/04-prices.html"],["reports/2026-11-fiscal-debt.html","sectors/05-fiscal-debt.html"],["reports/2026-11-money-credit.html","sectors/06-money-credit.html"],["reports/2026-11-trade-fx.html","sectors/07-trade-fx.html"],["reports/2026-12-overseas-macro.html","sectors/08-overseas-macro.html"],["reports/2026-12-population-productivity.html","sectors/09-population-productivity.html"],["reports/2026-12-macro-asset-allocation.html","sectors/10-macro-asset-allocation.html"]];
  const home = "index.html", dictionary = "dictionary.html";
  const pages = new Set([home, dictionary, ...channels.flat()]);
  const route = url => {
    if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) return null;
    const name = url.pathname.slice(root.pathname.length) || home;
    return pages.has(name) ? name : null;
  };
  const sectorOf = path => {
    const i = channels.findIndex(pair => pair.includes(path));
    return i < 0 ? "" : String(i + 1).padStart(2,"0");
  };
  const shared = "assets/js/portal-data.js", index = "assets/js/dict-index.js";
  const shard = code => "assets/js/dict-sector-" + code + ".js";
  const required = page => page === dictionary ? [shared,index] :
    page.startsWith("sectors/") ? [shared] : [];
  const content = new Map(), loading = new Map(), images = new Set();
  const dataFiles = new Map([
    [shared, () => !!window.PORTAL_DATA],
    [index, () => Array.isArray(window.DICT_INDEX)]
  ]);
  for (const [, page] of channels) {
    const code = sectorOf(page);
    dataFiles.set(shard(code), () => !!window.DICT_SHARDS?.[code]);
  }
  const available = path => content.has(path) || images.has(path) || dataFiles.get(path)?.();
  const chartPath = url => url.href.startsWith(absolute("assets/figures/")) &&
    /\.(svg|png)$/i.test(url.pathname) ? url.pathname.slice(root.pathname.length) : "";

  // Shared navigation data never includes the on-demand history files.
  function scriptData(path, priority, job) {
    return new Promise((resolve, reject) => {
      if (!dataFiles.has(path)) return reject(new Error("Unknown data file"));
      const script = job.element = document.createElement("script");
      script.fetchPriority = priority;
      script.async = true;
      script.src = absolute(path);
      script.onload = () => { script.remove(); available(path) ? resolve() : reject(new Error(path)); };
      script.onerror = () => { script.remove(); reject(new Error(path)); };
      document.head.append(script);
    });
  }
  function warmImage(path, priority) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.fetchPriority = priority;
      img.decoding = "async";
      img.onload = () => { images.add(path); resolve(); };
      img.onerror = () => reject(new Error(path));
      img.src = absolute(path);
    });
  }
  function noteImage(img) {
    const path = chartPath(new URL(img.src));
    if (!path) return;
    queue.delete(path);
    const loaded = () => {
      images.add(path);
      img.classList.add("loaded");
    };
    if (img.complete && img.naturalWidth) loaded();
    else img.addEventListener("load", loaded, {once:true});
  }

  // Parse in an inert template. Only title text, navigation and main content
  // survive. Never adopt the fetched head, scripts or executable attributes.
  function unpack(raw, path) {
    const template = document.createElement("template");
    template.innerHTML = raw;
    const doc = template.content;
    const title = one("title",doc)?.textContent;
    const nav = one("nav.site-nav",doc), main = one("main",doc);
    if (!title || !nav || all("[data-nav]",nav).length !== 4 || !main) throw new Error("Unexpected page");
    for (const section of [nav, main]) {
      for (const node of all("script,style,link,base,meta,iframe,object,embed,template,svg,math",section)) node.remove();
      for (const node of [section, ...all("*",section)]) {
        for (const attr of Array.from(node.attributes)) {
          if (/^on/i.test(attr.name) || (["href","src","action","formaction"].includes(attr.name)
              && !/^(?:\.{1,2}\/|#)/.test(attr.value))) node.removeAttribute(attr.name);
        }
      }
    }
    const charts = all("img[src]",main).map(img => chartPath(new URL(img.getAttribute("src"), absolute(path)))).filter(Boolean);
    return {title, nav:nav.outerHTML, main:main.outerHTML, charts};
  }
  async function fetchPage(path, priority, signal) {
    if (!pages.has(path)) throw new Error("Unknown page");
    const resp = await fetch(absolute(path), {priority, mode:"same-origin", redirect:"error", signal});
    if (!resp.ok) throw new Error(String(resp.status));
    const raw = await resp.text();
    if (!signal.aborted) content.set(path,unpack(raw,path));
  }
  function obtain(path, priority = "high") {
    queue.delete(path);
    if (available(path)) return Promise.resolve();
    const prior = loading.get(path);
    if (prior) {
      if (priority === "low" || prior.priority === "high") return prior.promise;
      // A click takes over a speculative request immediately. Upgrade data
      // scripts in place so that a response can never execute twice.
      if (prior.element) {
        prior.element.fetchPriority = "high";
        return prior.promise;
      }
      if (!prior.controller) return prior.promise;
      prior.controller.abort();
    }
    const job = {priority};
    let task;
    if (pages.has(path)) {
      job.controller = new AbortController();
      task = fetchPage(path,priority,job.controller.signal);
    } else if (dataFiles.has(path)) task = scriptData(path,priority,job);
    else if (chartPath(new URL(absolute(path))) === path) task = warmImage(path,priority);
    else return Promise.reject(new Error("Unknown resource"));
    job.promise = task.finally(() => {
      if (loading.get(path) === job) loading.delete(path);
    });
    loading.set(path,job);
    return job.promise;
  }

  // Two low-priority transfers at most. Clicks bypass this queue. When interest
  // shifts, discard boosts for the previous destination, not its cached files.
  const queue = new Map();
  const connection = navigator.connection;
  const limited = () => connection?.saveData || /2g|3g/.test(connection?.effectiveType || "") ||
    (connection?.downlink > 0 && connection.downlink < 1);
  let active = 0, idle = false, ready = false, pending = false;
  let interest = "", preferredCode = "", preferredPath = "";
  const pageScore = path => {
    if (path === preferredPath) return 10;
    const code = sectorOf(path);
    if (code && code === preferredCode) return 8;
    if (code && (interest === "domestic" ? +code <= 6 : interest === "overseas" && +code > 6)) return 5;
    return 0;
  };
  function rank(path, owners) {
    let score = 0;
    for (const owner of owners) score = Math.max(score,pageScore(owner));
    if (pages.has(path)) return 30 + 10*score;
    if (path === shared || path === index) return 22 + 10*score;
    return 12 + 10*score;
  }
  function plan(path,owner) {
    if (available(path) || loading.has(path)) return;
    if (!queue.has(path)) queue.set(path,new Set());
    queue.get(path).add(owner);
  }
  function enqueueCharts(page) {
    for (const chart of content.get(page)?.charts || []) plan(chart,page);
  }
  function runIdle() {
    if (!ready || pending || idle || active >= 2 || !queue.size || document.hidden || limited()) return;
    idle = true;
    const pump = () => {
      idle = false;
      if (pending || document.hidden || limited()) return;
      while (queue.size && active < 2) {
        let best, highest = -1;
        for (const [path,owners] of queue) {
          const value = rank(path,owners);
          if (value > highest) { best = path; highest = value; }
        }
        active++;
        obtain(best,"low").then(() => {
          if (pages.has(best)) enqueueCharts(best);
        }).catch(() => {}).finally(() => { active--; runIdle(); });
      }
    };
    if ("requestIdleCallback" in window) requestIdleCallback(pump,{timeout:850});
    else setTimeout(pump,80);
  }
  function prefer(path, code = "", group = "") {
    preferredPath = path;
    preferredCode = code || sectorOf(path);
    interest = group;
    runIdle();
  }
  const groupFromHash = url => ["#overseas","#domestic"].includes(url.hash) ? url.hash.slice(1) : "";
  function prioritize(path, url) {
    const code = url.searchParams.get("sector")?.match(/^\d{2}/)?.[0];
    prefer(path,code,groupFromHash(url));
  }
  function startWarmup() {
    for (const path of pages) {
      plan(path,path);
      for (const dependency of required(path)) plan(dependency,path);
      enqueueCharts(path);
    }
    // Details are requested only by an open indicator, never by idle work.
    ready = true;
    runIdle();
  }

  // Keep a bounded record per history visit, even if several visits share a URL.
  let current = route(new URL(location.href));
  let lifetime, revision = 0, visit = 0, counter = 0, previousUrl = location.href;
  let dictionaryView;
  const views = new Map();
  const details = () => all("main details:not(.pop):not(.indicator)");
  const positions = () => all("main .scroll, main aside");
  function remember() {
    views.delete(visit);
    views.set(visit, {
      path:current, url:previousUrl, y:scrollY,
      open:details().map(d => d.open),
      dictionary:dictionaryView?.snapshot(),
      panels:all('main .drawers button[aria-expanded="true"]').map(b=>b.getAttribute("aria-controls")),
      offsets:positions().map(el=>[el.scrollLeft,el.scrollTop])
    });
    if (views.size>48) views.delete(views.keys().next().value);
  }
  function restore(view) {
    details().forEach((d,i)=>{ if (i < view.open.length) d.open = view.open[i]; });
    for (const b of all("main .drawers button")) {
      const id = b.getAttribute("aria-controls");
      if (view.panels.includes(id)) {
        b.setAttribute("aria-expanded","true");
        document.getElementById(id).hidden = false;
      }
    }
    positions().forEach((el,i) => {
      if (view.offsets[i]) [el.scrollLeft,el.scrollTop] = view.offsets[i];
    });
  }
  function watchPage(view) {
    lifetime = window.AbortController ? new AbortController() : {};
    dictionaryView = mount(lifetime.signal,view?.dictionary);
    for (const img of all("main img")) noteImage(img);
  }
  function display(path, url, returning) {
    const html = content.get(path);
    const template = document.createElement("template");
    template.innerHTML = html.nav + html.main;
    const next = template.content;
    const nextMain = one("main",next);
    if (!nextMain || !one("nav",next) || one("script",next)) throw new Error("Unexpected page structure");
    remember();
    if (!returning) {
      visit = ++counter;
      history.pushState({macroVisit:visit},"",url);
    } else visit = history.state?.macroVisit ?? ++counter;

    lifetime.abort();
    previousUrl = url.href;
    current = path;
    document.title = html.title;
    document.body.classList.toggle("home",path === home);
    one("header .brand").href = absolute(home);
    one(".site-nav").replaceChildren(...one("nav",next).childNodes);
    one("main").replaceWith(nextMain);
    const saved = returning && views.get(visit);
    const view = saved && saved.path === path && saved.url === url.href ? saved : null;
    watchPage(view);
    if (view) restore(view);
    prioritize(path,url);
    const target = fragment() || nextMain;
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex","-1");
    target.focus({preventScroll:true});
    if (view) {
      // Some browsers also apply scroll restoration after popstate returns.
      const signal = lifetime.signal;
      const position = () => {
        if (!signal.aborted && location.href === url.href) window.scrollTo({top:view.y,behavior:"instant"});
      };
      position();
      requestAnimationFrame(position);
    }
    else if (url.hash && target !== nextMain) target.scrollIntoView({block:"start",behavior:"instant"});
    else window.scrollTo({top:0,behavior:"instant"});
  }
  function cancelNavigation() {
    revision++;
    pending = false;
    document.body.removeAttribute("aria-busy");
    document.documentElement.classList.remove("changing");
    runIdle();
  }
  async function navigate(url,path) {
    const ticket = ++revision;
    const from = location.href;
    pending = true;
    prioritize(path,url);
    const delay = setTimeout(()=>{
      if (ticket !== revision) return;
      document.body.setAttribute("aria-busy","true");
      document.documentElement.classList.add("changing");
    },130);
    const timeout = setTimeout(()=>{
      if (ticket === revision) { cancelNavigation(); location.assign(url.href); }
    },12000);
    try {
      await Promise.all([path,...required(path)].map(file=>obtain(file)));
      if (ticket !== revision || location.href !== from) return;
      display(path,url,false);
    } catch {
      if (ticket === revision) {
        if (location.href === url.href) location.reload();
        else location.assign(url.href);
      }
    } finally {
      clearTimeout(delay);
      clearTimeout(timeout);
      if (ticket === revision) cancelNavigation();
    }
  }
  function start() {
    if (!current || !/^https?:$/.test(location.protocol) || !window.fetch || !window.AbortController) {
      watchPage();
      return;
    }
    try {
      history.replaceState({...history.state,macroVisit:visit},"");
    } catch {
      watchPage();
      return;
    }
    content.set(current,{
      title:document.title, nav:one(".site-nav").outerHTML, main:one("main").outerHTML,
      charts:all("main img").map(img=>chartPath(new URL(img.src))).filter(Boolean)
    });
    // Keep the favicon stable across directory changes.
    const icon = one('link[rel="icon"]');
    if (icon) icon.href = absolute("assets/favicon.svg");
    const hint = a => {
      if (!a || a.hasAttribute("download") || a.target || limited()) return;
      const url = new URL(a.href);
      const path = route(url);
      if (path && (path !== current || path === home)) prioritize(path,url);
    };
    let hoverTimer;
    document.addEventListener("pointerover", e=>{
      const a = e.target.closest("a[href]");
      clearTimeout(hoverTimer);
      if (a && e.pointerType === "mouse") hoverTimer = setTimeout(()=>{ if (a.matches(":hover")) hint(a); },95);
    },{passive:true});
    document.addEventListener("focusin", e=>hint(e.target.closest("a[href]")));
    document.addEventListener("pointerdown", e=>hint(e.target.closest("a[href]")),{passive:true});
    document.addEventListener("click", e=>{
      if (e.defaultPrevented || e.button || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return;
      const a = e.target.closest("a[href]");
      if (!a || a.target || a.hasAttribute("download") || a.relList.contains("external")) return;
      const url = new URL(a.href);
      const path = route(url);
      if (!path) return;
      clearTimeout(hoverTimer);
      if (pending) cancelNavigation();
      if (path === current) {
        // Native fragment traversal keeps its own scroll positions.
        if (!a.dataset.nav && !a.matches(".brand")) return;
        url.hash = url.hash || "#top";
        const same = new URL(location.href);
        same.hash = url.hash;
        e.preventDefault();
        if (same.href !== location.href) location.hash = same.hash;
        else fragment()?.scrollIntoView({behavior:motion,block:"start"});
        return;
      }
      e.preventDefault();
      navigate(url,path);
    });
    addEventListener("popstate", e=>{
      cancelNavigation();
      const url = new URL(location.href);
      const path = route(url);
      if (!path) return;
      if (path !== current || (e.state?.macroVisit != null && e.state.macroVisit !== visit)) {
        if (!content.has(path) || required(path).some(file=>!available(file))) return location.reload();
        try { display(path,url,true); } catch { location.reload(); }
      } else {
        if (e.state?.macroVisit == null) history.replaceState({...e.state,macroVisit:visit},"");
        previousUrl = url.href;
        prioritize(path,url);
      }
    });
    addEventListener("hashchange",()=>{
      previousUrl = location.href;
      if (history.state?.macroVisit == null) history.replaceState({...history.state,macroVisit:visit},"");
      prioritize(current,new URL(location.href));
    });
    document.addEventListener("visibilitychange",runIdle);
    connection?.addEventListener?.("change",runIdle);
    addEventListener("pagehide",cancelNavigation);
    addEventListener("pageshow",runIdle);
    watchPage();
    prioritize(current,new URL(location.href));
    if (document.readyState === "complete") startWarmup();
    else addEventListener("load",startWarmup,{once:true});
  }

  function fragment() {
    try { return document.getElementById(decodeURIComponent(location.hash.slice(1))); }
    catch { return null; }
  }

    let seriesPanelCount = 0;

  function renderSeries(box, item, copy, signal) {
    if (signal.aborted) return;
    const {pts, n:name, u:unit, f:freq, src} = item;
    const key = "series-" + (++seriesPanelCount);
    const [latest, value] = pts[pts.length - 1];
    const single = pts.length === 1;
    const frequency = ({D:"日度", W:"周度", M:"月度", Q:"季度", H:"半年度", A:"年度", "旬":"旬度"})[freq] || freq;
    const headline = new Intl.NumberFormat("zh-CN", {maximumFractionDigits:4});
    const precise = new Intl.NumberFormat("zh-CN", {maximumSignificantDigits:14});
    const shown = Math.abs(value) < .0001 ? precise.format(value) : headline.format(value);

    // Use period ends, including the last day of February, to get (t − years, t].
    function endDate(period, years = 0) {
      const [year, month, day] = period.split("-");
      const y = Number(year) - years;
      if (!month) return Date.UTC(y, 11, 31);
      if (/^[QS]/.test(month)) return Date.UTC(y, Number(month[1]) * (month[0] === "Q" ? 3 : 6), 0);
      const m = Number(month);
      if (!day || day === "T3") return Date.UTC(y, m, 0);
      const d = day[0] === "T" ? Number(day[1]) * 10 : Number(day);
      return Math.min(Date.UTC(y, m - 1, d), Date.UTC(y, m, 0));
    }
    const dates = pts.map(([period]) => endDate(period));
    const windows = new Map();
    for (const years of [3, 10]) {
      const cutoff = endDate(latest, years);
      const start = dates.findIndex(d => d > cutoff);
      if (start > 0 && start < pts.length - 1 && start !== windows.get("3")) windows.set(String(years), start);
    }
    windows.set("all", 0);
    const filters = windows.size < 2 ? "" :
      `<div class="series-windows" role="group" aria-label="观测窗口">${Array.from(windows.keys(), win =>
        `<button type="button" data-years="${win}" aria-pressed="${win === "all"}">${win === "all" ? "全部" : "近 " + win + " 年"}</button>`
      ).join("")}</div>`;
    box.innerHTML = `
      <div class="series-head${single ? " series-single" : ""}">
        <div class="series-titles">
          <h4>${escHtml(name)}</h4>
          <div class="series-meta"><span>${escHtml(frequency)}</span><span class="series-period"></span></div>
        </div>
        <div class="series-latest">
          <div>${single ? "单期实测" : "最新一期"}　${escHtml(latest)}</div>
          <div class="series-number"><strong class="series-value" title="${value}">${shown}</strong>
          <span>${escHtml(unit)}</span></div>
        </div>
      </div>
      <div class="series-tools">
        ${filters}
        <div class="series-actions">
          <button type="button" data-action="details" aria-expanded="false" aria-controls="${key}-details">数据明细</button>
          <button type="button" data-action="copy" title="复制当前区间，可粘贴至表格">复制 TSV</button>
          <button type="button" data-action="csv" title="下载当前区间">下载 CSV</button>
          <span role="status"></span>
        </div>
      </div>
      ${single ? "" : `
        <div class="series-axis-unit" hidden>单位　${escHtml(unit)}</div>
        <div class="series-plot">
          <svg class="series-chart" role="slider" tabindex="0" aria-valuemin="1"
               aria-label="${escHtml(name)}，左右键切换期次"></svg>
          <div class="series-tooltip" hidden aria-hidden="true"></div>
        </div>
        <div class="series-help">悬停、轻触或用左右键查看各期数值</div>`}
      <div class="series-details" id="${key}-details" hidden tabindex="0" role="region" aria-label="数据明细"></div>
      <div class="series-notes">
        <div><b>序列来源</b>${escHtml(src)}</div>
        ${item.scope ? `<div><b>口径</b>${escHtml(item.scope)}</div>` : ""}
        <div class="series-sample"></div>
      </div>`;
    const find = selector => one(selector, box);
    const svg = find(".series-chart"), tip = find(".series-tooltip");
    const details = find(".series-details"), status = find('[role="status"]');
    let start = 0, count = pts.length, selected = count - 1;
    let chartWidth, xs, ys;

    function showDetails() {
      if (details.hidden || details.firstChild) return;
      const rows = pts.slice(start).map(([date, v]) =>
        `<tr><td>${escHtml(date)}</td><td data-value="${v}">${precise.format(v)}</td></tr>`);
      details.innerHTML = `<table aria-label="${escHtml(name)}">
        <thead><tr><th scope="col">期次</th><th scope="col">数值${unit ? "（" + escHtml(unit) + "）" : ""}</th></tr></thead>
        <tbody>${rows.join("")}</tbody></table>`;
      details.scrollTop = 0;
    }

    // Preserve numeric precision. Treat all metadata as text in spreadsheets.
    function exportText(separator) {
      function cell(raw) {
        if (typeof raw === "number") return String(raw);
        const text = String(raw ?? "").replace(/[\t\r\n]/g, " ").replace(/^(?=\s*[=+@-])/, "'");
        return separator === "," && /[",]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
      }
      const row = values => values.map(cell).join(separator);
      return [row(["期次", "数值", "单位", "指标", "频率", "来源"]),
        ...pts.slice(start).map(([d, v]) => row([d, v, unit, name, freq, src]))].join("\r\n");
    }
    function download() {
      const file = new Blob(["\uFEFF", exportText(",")], {type:"text/csv;charset=utf-8"});
      const url = URL.createObjectURL(file), link = document.createElement("a");
      link.href = url;
      const base = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 72);
      link.download = base + "_" + (single ? "" : pts[start][0] + "_") + latest + ".csv";
      try { link.click(); }
      finally { setTimeout(() => URL.revokeObjectURL(url), 1500); }
    }
    box.addEventListener("click", async event => {
      const button = event.target.closest("button");
      if (!button) return;
      const {action, years} = button.dataset;
      if (years) {
        if (windows.get(years) === start) return;
        for (const b of all("[data-years]", box)) b.setAttribute("aria-pressed", String(b === button));
        start = windows.get(years);
        count = pts.length - start;
        selected = count - 1;
        status.textContent = "";
        find("textarea")?.remove();
        details.replaceChildren();
        refresh();
      } else if (action === "details") {
        details.hidden = !details.hidden;
        button.setAttribute("aria-expanded", String(!details.hidden));
        button.textContent = details.hidden ? "数据明细" : "收起明细";
        showDetails();
      } else if (action === "copy") {
        const from = start, text = exportText("\t");
        let copied = false;
        try { copied = await copy(text); } catch {}
        if (signal.aborted || start !== from) return;
        find("textarea")?.remove();
        status.textContent = copied ? `已复制 ${count} 期，可粘贴到 Excel` : "请全选下方文本复制";
        if (!copied) {
          const input = document.createElement("textarea");
          input.setAttribute("aria-label", "复制当前观测数据");
          input.value = text;
          input.readOnly = true;
          details.before(input);
          input.select();
        }
      } else if (action === "csv") {
        try { download(); status.textContent = `已生成 ${count} 期数据`; }
        catch { status.textContent = "当前环境无法下载，请使用复制 TSV"; }
      }
    }, {signal});

    function refresh() {
      find(".series-period").textContent = single ? "1 期" : `${pts[start][0]} 至 ${latest}　·　${count} 期`;
      const note = single ? "仅有 1 期观测，无法判断趋势。" :
        (count < 12 ? `当前仅 ${count} 期，短样本不足以判断长期趋势。` : "") +
        (count <= 8 ? "各柱按观测期次等距排列，缺期未补值。" : "按观测日期连线，缺期未补值。");
      find(".series-sample").textContent = note;
      showDetails();
      if (svg) draw();
    }

    // Find the closest observation in pixel space, including irregularly spaced dates.
    function nearest(x) {
      let lo = 0, hi = count - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (xs[mid] < x) lo = mid + 1;
        else hi = mid;
      }
      return lo && x - xs[lo - 1] < xs[lo] - x ? lo - 1 : lo;
    }

    function draw() {
      const w = chartWidth = Math.max(160, svg.parentElement.clientWidth || 760);
      const h = Math.round(Math.max(220, Math.min(328, w * .4)));
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      svg.setAttribute("aria-valuemax", count);
      const bars = count <= 8;
      const values = pts.slice(start).map(point => point[1]);
      let min = Math.min(...values), max = Math.max(...values);
      if (bars) { min = Math.min(0, min); max = Math.max(0, max); }
      if (min === max) {
        const pad = Math.abs(min) * .1 || 1;
        min -= pad; max += pad;
      }
      const rough = (max - min) / (w < 460 ? 4 : 5);
      const order = 10 ** Math.floor(Math.log10(rough));
      const step = order * [1, 2, 2.5, 5, 10].find(n => n * order >= rough);
      const first = Math.floor(min / step + 1e-9), last = Math.ceil(max / step - 1e-9);
      const ticks = Array.from({length:last - first + 1}, (_, i) => (first + i) * step);
      svg.innerHTML = "<text></text>";
      const probe = svg.firstChild;
      const measure = label => {
        probe.textContent = label;
        return Math.ceil(probe.getComputedTextLength?.() || label.length * 8);
      };
      let yLabels = ticks.map(v => precise.format(v));
      const axisWidth = () => Math.max(...yLabels.map(measure));
      if (axisWidth() > w * .38) {
        for (let digits = 1; digits <= 14; digits++) {
          const alt = ticks.map(v => v ? v.toExponential(digits) : "0");
          if (new Set(alt).size === ticks.length) {
            if (Math.max(...alt.map(measure)) < axisWidth()) yLabels = alt;
            break;
          }
        }
      }
      const withUnit = unit && axisWidth() + measure(" " + unit) < Math.min(w * .34, 140);
      if (withUnit) yLabels = yLabels.map(v => v + " " + unit);
      const longUnit = unit && measure(unit) > w;
      find(".series-axis-unit").hidden = !longUnit;
      const left = axisWidth() + 10, right = w - 8;
      const top = !withUnit && unit && !longUnit ? 36 : 13, bottom = h - 31;
      const y = v => bottom - (v / step - first) / (last - first) * (bottom - top);
      const slot = (right - left) / count;
      const duration = dates[pts.length - 1] - dates[start];
      xs = values.map((_, i) => bars ? left + (i + .5) * slot :
        left + (right - left) * (dates[start + i] - dates[start]) / duration);
      ys = values.map(y);
      const grid = ticks.map((tick, i) => {
        const axis = tick === 0 ? (min < 0 && max > 0 ? "series-zero" : "series-base") : "series-grid";
        return `<g transform="translate(0 ${y(tick)})"><path class="${axis}" d="M${left} 0H${right}"/>
          <text x="${left - 9}" y="4" text-anchor="end">${escHtml(yLabels[i])}</text></g>`;
      });
      if (!withUnit && unit && !longUnit) grid.push(`<text x="0" y="13">${escHtml(unit)}</text>`);

      // Reserve the latest date first. Measure real text before placing other ticks.
      const capacity = Math.min(count, 10, Math.max(2, Math.floor((right - left) / (measure(latest) + 26)) + 1));
      const labels = [];
      let limit = w;
      for (let k = capacity - 1; k >= 0; k--) {
        const i = nearest(xs[0] + (xs[count - 1] - xs[0]) * k / (capacity - 1));
        const date = pts[start + i][0], width = measure(date);
        const x = Math.max(0, Math.min(w - width, xs[i] - width / 2));
        if (x + width > limit) continue;
        labels.unshift(`<text class="series-date" x="${x}" y="${h - 8}">${escHtml(date)}</text>`);
        limit = x - 12;
      }
      grid.push(...labels);
      let marks;
      if (bars) {
        const width = Math.min(slot * .56, 70), base = y(0);
        marks = ys.map((py, i) => `<rect class="series-bar" x="${xs[i] - width / 2}" y="${Math.min(py, base)}"
          width="${width}" height="${Math.abs(py - base)}"/>`).join("");
        marks += ys.map((py, i) => py === base ?
          `<path class="series-bar-zero" d="M${xs[i] - width / 2} ${base}h${width}"/>` : "").join("");
      } else {
        const path = "M" + xs.map((px, i) => px.toFixed(2) + " " + ys[i].toFixed(2)).join("L");
        marks = `<defs><linearGradient id="${key}-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="var(--red)" stop-opacity=".19"/>
            <stop offset="1" stop-color="var(--red)" stop-opacity=".015"/>
          </linearGradient></defs>
          <path d="${path}V${bottom}H${left}Z" fill="url(#${key}-fill)"/>
          <path d="${path}" class="series-line"/>`;
      }
      svg.innerHTML = grid.join("") + marks + `
        <circle class="series-last" cx="${xs[count - 1]}" cy="${ys[count - 1]}" r="4.5"/>
        <g class="series-cursor" visibility="hidden">
          <path d="M0 ${top}V${bottom}"/><path d="M${left} 0H${right}"/><circle r="5"/>
        </g>`;
      select(selected, document.activeElement === svg);
    }

    function select(index, visible = true) {
      selected = Math.max(0, Math.min(count - 1, index));
      const [period, number] = pts[start + selected];
      const label = `${period}｜${precise.format(number)} ${unit || ""}`.trim();
      svg.setAttribute("aria-valuenow", selected + 1);
      svg.setAttribute("aria-valuetext", label);
      const cursor = find(".series-cursor");
      cursor.setAttribute("visibility", visible ? "visible" : "hidden");
      tip.hidden = !visible;
      if (!visible) return;
      const x = xs[selected], y = ys[selected];
      cursor.children[0].setAttribute("transform", `translate(${x} 0)`);
      cursor.children[1].setAttribute("transform", `translate(0 ${y})`);
      cursor.children[2].setAttribute("transform", `translate(${x} ${y})`);
      tip.textContent = label;
      const width = tip.offsetWidth, height = tip.offsetHeight;
      tip.style.left = Math.max(0, x + 12 + width <= chartWidth ? x + 12 : x - width - 12) + "px";
      tip.style.top = (y > height + 15 ? y - height - 13 : y + 13) + "px";
    }

    refresh();
    if (!svg) return;
    function inspect(event) {
      const rect = svg.getBoundingClientRect();
      const i = nearest((event.clientX - rect.left) * chartWidth / (rect.width || chartWidth));
      if (tip.hidden || i !== selected) select(i);
    }
    function hide() { select(selected, false); }
    svg.addEventListener("focus", () => select(selected), {signal});
    svg.addEventListener("blur", hide, {signal});
    svg.addEventListener("pointerdown", inspect, {signal});
    svg.addEventListener("pointermove", inspect, {signal});
    svg.addEventListener("pointercancel", hide, {signal});
    svg.addEventListener("pointerleave", e => { if (e.pointerType !== "touch") hide(); }, {signal});
    svg.addEventListener("keydown", e => {
      if (e.key === "Escape") return hide();
      const next = {ArrowLeft:selected - 1, ArrowRight:selected + 1, ArrowUp:selected + 1,
        ArrowDown:selected - 1, Home:0, End:count - 1}[e.key];
      if (next === undefined) return;
      e.preventDefault();
      select(next);
    }, {signal});
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(([entry]) => {
        if (!signal.aborted && entry.contentRect.width && svg.parentElement.clientWidth !== chartWidth) draw();
      });
      observer.observe(svg.parentElement);
      signal.addEventListener("abort", () => observer.disconnect(), {once:true});
    } else window.addEventListener("resize", draw, {signal});
  }


  // Keep history outside the idle queue. A callback must come from the exact
  // script we inserted, including when several buckets finish out of order.
  const received = new WeakMap(), seriesJobs = new Map();
  globalThis.__portalSeries = message => received.get(document.currentScript)?.(message);
  const rangeFile = /^r[0-9]{2,4}\.js$/;
  const bucketFile = /^(?:0[1-9]|10)\/b[0-9]{3,5}\.js$/;
  function seriesFile(name, signal) {
    signal?.throwIfAborted();
    if (typeof name !== "string" ||
        !(name === "series_manifest.js" || rangeFile.test(name) || bucketFile.test(name)))
      throw new Error("未知的时序文件");
    if (seriesJobs.has(name)) return seriesJobs.get(name);
    const job = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      let result;
      const finish = ok => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", fail);
        received.delete(script);
        script.onload = script.onerror = null;
        script.remove();
        if (ok && result) resolve(result);
        else reject(new Error("时序文件未能读取"));
      };
      const fail = () => finish(false);
      const timer = setTimeout(fail, 15000);
      signal?.addEventListener("abort", fail, {once:true});
      received.set(script, message => {
        if (Array.isArray(message) && message[0] === name) result = message[1];
      });
      script.async = true;
      script.src = absolute("assets/series/" + name);
      script.onload = () => finish(true);
      script.onerror = fail;
      document.head.append(script);
    });
    seriesJobs.set(name, job);
    job.catch(() => seriesJobs.delete(name));
    return job;
  }

  async function readSeries(row, pageSignal, signal) {
    const id = row.id, manifest = "series_manifest.js";
    const invalid = names => {
      for (const name of names) seriesJobs.delete(name);
      throw new Error("观测记录不完整");
    };
    const rootData = await seriesFile(manifest, pageSignal);
    signal.throwIfAborted();
    const range = Array.isArray(rootData.ranges) && rootData.ranges.find(r =>
      Array.isArray(r) && r[0] <= id && id <= r[1]);
    if (!range || typeof range[2] !== "string" || !rangeFile.test(range[2])) invalid([manifest]);
    const page = await seriesFile(range[2], pageSignal);
    signal.throwIfAborted();
    const names = Object.hasOwn(page, id) && page[id];
    const sector = row.p.slice(0, 2);
    if (!Array.isArray(names) || !names.length || new Set(names).size !== names.length ||
        !names.every(k => typeof k === "string" && bucketFile.test(k) && k.startsWith(sector + "/")))
      invalid([range[2]]);
    const buckets = await Promise.all(names.map(k => seriesFile(k, pageSignal)));
    signal.throwIfAborted();
    const items = buckets.map((bucket, i) => {
      const match = Array.isArray(bucket) && bucket.filter(r => r?.id === id && r.s === sector);
      if (match.length !== 1 || !Array.isArray(match[0].pts)) invalid([names[i]]);
      return match[0];
    });
    const pts = items.flatMap(part => part.pts);
    if (pts.length !== row.hs[0] || pts[0]?.[0] !== row.hs[1] || pts.at(-1)?.[0] !== row.hs[2] ||
        pts.some((p,i) => !Array.isArray(p) || typeof p[0] !== "string" || !Number.isFinite(p[1]) ||
          (i && pts[i-1][0] >= p[0]))) invalid(names);
    return {...items[0], pts};
  }

  function mount(signal, savedDictionary) {
    const on = (el,type,fn,opts={}) => el.addEventListener(type,fn,{...opts,signal});
    function observe(el, fn) {
      if (!window.ResizeObserver || !signal) return;
      const observer = new ResizeObserver(fn);
      observer.observe(el);
      signal.addEventListener("abort", () => observer.disconnect(), {once:true});
    }
    one("#print")?.addEventListener("click", () => window.print());

    // Use fragment links for reading and query parameters for explicit filters.
    const nav = one(".site-nav");
    const aside = one("aside");
    const toc = all('aside a:not(.toc-top)');
    const targets = toc.map(a => document.getElementById(a.hash.slice(1)));
    const homeSections = all(".home #domestic, .home #overseas");
    const primary = all("[data-nav]");
    const replaceUrl = (url, push = false) => {
      if (location.protocol === "file:" || url.href === location.href) return;
      if (push) {
        remember();
        visit = ++counter;
        history.pushState({macroVisit:visit}, "", url);
      } else history.replaceState(history.state, "", url);
      previousUrl = location.href;
      if (pending) cancelNavigation();
    };

    // On narrow screens, keep the same table of contents in a small disclosure.
    let compact, currentTitle;
    if (aside) {
      compact = document.createElement("details");
      compact.className = "compact-toc pop";
      compact.innerHTML = '<summary class="wrap">本页目录<span></span></summary><div class="toc-panel"></div>';
      currentTitle = one("summary span", compact);
      one(".toc-panel", compact).append(...all("a", aside).map(a => a.cloneNode(true)));
      nav.append(compact);
    }
    const miniLinks = all(".toc-panel a:not(.toc-top)");
    const menus = all(".pop");
    for (const menu of menus) {
      menu.addEventListener("focusout", e => {
        if (e.relatedTarget && !menu.contains(e.relatedTarget)) menu.open = false;
      });
    }
    on(document, "click", e => {
      for (const menu of menus) {
        if (!menu.contains(e.target) || e.target.closest("a")) menu.open = false;
      }
    });
    on(document, "keydown", e => {
      if (e.key !== "Escape") return;
      const open = menus.find(m => m.open);
      if (open) { open.open = false; one("summary", open).focus({preventScroll:true}); }
    });
    on(window, "pageshow", () => { for (const menu of menus) menu.open = false; });

    let navHeight = 0, scheduled = false;
    const mark = (a, on, current = "location") => {
      if (!a) return;
      if (on) a.setAttribute("aria-current", current);
      else a.removeAttribute("aria-current");
    };
    function updateReadingPosition() {
      scheduled = false;
      if (signal?.aborted) return;
      const line = navHeight + 38;
      const atEnd = scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
      if (homeSections.length) {
        // The last row can be too short to reach the sticky header.
        const section = atEnd ? homeSections.at(-1) :
          homeSections.findLast(el => el.getBoundingClientRect().top <= line);
        const key = section?.id || "home";
        for (const a of primary) mark(a, a.dataset.nav === key, key === "home" ? "page" : "location");
      }
      if (!toc.length) return;
      const visible = t => t && t.getClientRects().length;
      let i = targets.findLastIndex(t => visible(t) && t.getBoundingClientRect().top <= line);
      if (i < 0) i = targets.findIndex(visible);
      if (atEnd) i = targets.findLastIndex(visible);
      toc.forEach((a,k) => {
        if (a.classList.contains("here") === (k === i)) return;
        a.classList.toggle("here", k === i);
        mark(a, k === i);
        mark(miniLinks[k], k === i);
        if (k !== i) return;
        currentTitle.textContent = a.textContent.replace(/^\d{2}/, "");
        if (aside.clientHeight) {
          const offset = a.getBoundingClientRect().top - aside.getBoundingClientRect().top;
          if (offset < 0 || offset + a.offsetHeight > aside.clientHeight) aside.scrollTop += offset - 24;
        }
      });
    }
    function queueReadingUpdate() {
      if (!scheduled) requestAnimationFrame(updateReadingPosition);
      scheduled = true;
    }
    function measureNav() {
      navHeight = nav.offsetHeight;
      document.documentElement.style.setProperty("--nav-height", navHeight + "px");
      queueReadingUpdate();
    }
    measureNav();
    observe(nav,measureNav);
    if (!window.ResizeObserver) on(window,"resize",measureNav);
    if (toc.length || homeSections.length) {
      on(window, "scroll", queueReadingUpdate, {passive:true});
      on(window, "resize", queueReadingUpdate);
      on(window, "pageshow", queueReadingUpdate);
      observe(one("main"),queueReadingUpdate);
    }

    // Print expansion
    const printDetails = all(".precision");
    let prior = null;
    on(window, "beforeprint", () => {
      if (prior) return;
      prior = printDetails.map(d => d.open);
      for (const d of printDetails) d.open = true;
    });
    on(window, "afterprint", () => {
      if (prior) printDetails.forEach((d, i) => { d.open = prior[i]; });
      prior = null;
    });

    // Exhibit drawers
    for (const row of all(".drawers")) {
      row.addEventListener("click", e => {
        const pressed = e.target.closest("button");
        if (!pressed) return;
        const open = pressed.getAttribute("aria-expanded") === "false";
        for (const b of all("button", row)) {
          const active = open && b === pressed;
          b.setAttribute("aria-expanded", String(active));
          document.getElementById(b.getAttribute("aria-controls")).hidden = !active;
        }
      });
    }

    // TSV copy
    async function copy(text) {
      if (navigator.clipboard) {
        try { await navigator.clipboard.writeText(text); return true; } catch {}
      }
      const input = document.createElement("textarea");
      input.value = text;
      input.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      document.body.append(input);
      input.focus();
      input.select();
      input.setSelectionRange(0, text.length);
      try { return document.execCommand("copy"); } catch { return false; }
      finally { input.remove(); }
    }
    for (const b of all(".copy")) {
      b.addEventListener("click", async () => {
        const data = all("table", b.parentElement).map(t =>
          Array.from(t.rows, r => Array.from(r.cells, c =>
            c.dataset.value ?? c.textContent.trim().replace(/[\t\n]/g, " ")
          ).join("\t")).join("\r\n")
        ).join("\r\n\r\n");
        const ok = await copy(data);
        b.nextElementSibling.textContent = ok ? "已复制，可粘贴到 Excel" : "请长按或全选下方文本复制";
        one("textarea", b.parentElement)?.remove();
        if (!ok) {
          const box = document.createElement("textarea");
          box.value = data;
          box.readOnly = true;
          b.nextElementSibling.after(box);
          box.select();
        }
      });
    }

    const form = one("#filters");
    const isDictionary = form?.classList.contains("dictionary");
    const fields = form?.elements;
    const portalData = window.PORTAL_DATA || {};
    const normalized = s => String(s || "").toLowerCase().replace(/\s+/g, "");
    const fieldVal = key => fields?.namedItem(key)?.value || "";

    // Reveal a collapsed destination before the browser resolves a fragment.
    function reveal(target) {
      clearFocus();
      if (!target) return;
      if (target.hidden && form && target.matches(".recipe")) form.reset();
      for (let el = target; el; el = el.parentElement) {
        if (el.matches("details")) el.open = true;
      }
      if (target.matches(".recipe")) {
        const details = one("details", target);
        if (details) details.open = true;
        target.classList.add("located");
      }
    }

    const filterControls = form ? all("input[name],select[name]", form) : [];
    function readFilters(params) {
      for (const ctrl of filterControls) {
        const value = params.get(ctrl.name) || "";
        ctrl.value = value;
        if (ctrl.selectedIndex === -1) ctrl.value = "";
      }
    }
    function saveFilters(page = 1, push = false) {
      const url = new URL(location.href);
      url.hash = "";
      url.searchParams.delete("scope");
      for (const ctrl of filterControls) {
        if (ctrl.value) url.searchParams.set(ctrl.name, ctrl.value);
        else url.searchParams.delete(ctrl.name);
      }
      if (page > 1) url.searchParams.set("page", page);
      else url.searchParams.delete("page");
      replaceUrl(url, push);
    }

    if (isDictionary && Array.isArray(window.DICT_INDEX)) {
      const idxList = window.DICT_INDEX;
      const rows = new Map(idxList.map(row => [row.id,row]));
      // Keep legacy bookmarks for the repricing indicator working.
      const publicCode = id => id.replace(/^mortgage_batch(?=_interest_relief$)/, "mortgage_bulk");
      const backlinks = portalData.backlinks || {};
      const listBox = one("#dict-list");
      const pagerBox = one("#dict-pager");
      const pinnedBox = one("#dict-pinned");
      const PAGE_SIZE = 50;
      let filtered = idxList;
      let curPage = 1;

      const label = value => value.replace(/^([0-9]{2})_/, "$1 ");
      function renderCardHtml(row, openNow = false) {
        const meta = [label(row.p), label(row.c), row.pr === "核心主干" ? "核心指标" : "专题指标", row.t].join(" · ");
        const tag = row.hs ? '<span class="series-tag">' +
          (row.hs[0] === 1 ? "单期观测 · " : "可查走势 · 至 ") + escHtml(row.hs[2]) + '</span>' : "";
        return `<details class="card indicator${openNow ? " located" : ""}" id="${escHtml(row.id)}"${openNow ? " open" : ""}>
  <summary><span><strong>${escHtml(row.n)}${tag}</strong><small>${escHtml(meta)}</small></span>
  <span class="badge" title="关联图表的数据覆盖状态">${escHtml(row.bg)}</span></summary>
  <div class="indicator-data" aria-live="polite"></div></details>`;
      }

      function detailContent(d) {
        const aliases = (d.aliases || []).join("、") || "—";
        const rels = (d.related_sectors || []).map(label).join("、") || "—";
        const scopes = Object.entries(d.sectors || {}).map(([sec, info]) =>
          `<div class="scope"><b>${escHtml(label(sec))}</b> <span class="badge">${escHtml(info.coverage_badge_zh)}</span>` +
          `<p><b>使用方法</b>　${escHtml(info.usage || "—")}</p>` +
          `<p class="summary"><b>图表解读</b>　${escHtml(info.chart_summary || "—")}</p>` +
          `<small>关联序列　${escHtml((info.series_refs || []).join("、") || "无公开序列，详见数据说明")}</small></div>`
        ).join("");
        const pit = escHtml(d.pitfalls_clean || "—").replace(/【([^】]+)】/g, '<span class="tag" data-tag="$1">$1</span>');
        let serHtml = "";
        if (d.series && d.series.length) {
          const srows = d.series.map(s =>
            "<tr>" + ["series_id", "unit", "frequency", "start", "end", "periods"].map(k => `<td>${escHtml(s[k] ?? "—")}</td>`).join("") + "</tr>"
          ).join("");
          serHtml = `<div class="scroll" tabindex="0"><table class="binding"><caption>关联序列</caption><thead><tr><th>序列</th><th>单位</th><th>频率</th><th>起始</th><th>截至</th><th>期数</th></tr></thead><tbody>${srows}</tbody></table></div>`;
        }
        const blinks = (backlinks[d.id] || []).map(([rid, rtitle, cpage]) =>
          `<a href="./${escHtml(cpage)}#recipe-${escHtml(rid)}">${escHtml(rtitle)}</a>`
        ).join("　");
        return `<p><b>别名</b>　${escHtml(aliases)}　<b>关联板块</b>　${escHtml(rels)}</p>
  <p><b>${rows.get(d.id)?.hs ? "字典参考来源" : "来源"}</b>　${escHtml(d.source_and_tier || "—")}</p>
  <p><b>加工口径</b>　${escHtml(d.processing || "—")}</p>
  ${scopes}
  <p class="guard">${pit}</p>${serHtml}
  ${blinks ? `<div class="backlinks"><b>相关图表方法</b>　${blinks}</div>` : ""}
  `;
      }

      const panels = new Map();
      function disposePanels(parent) {
        for (const [panel, controller] of panels) {
          if (parent && !parent.contains(panel)) continue;
          controller.abort();
          panels.delete(panel);
        }
      }
      signal?.addEventListener("abort", () => disposePanels(), {once:true});

      function offerSeries(box, row) {
        const [count, first, last] = row.hs;
        const panel = document.createElement("div");
        panel.className = "series-panel";
        const preview = document.createElement("div");
        preview.className = "series-preview";
        preview.innerHTML = `<div><b>最新观测　${escHtml(last)}</b>
          <span>${count === 1 ? "仅 1 期观测" : escHtml(first) + " 至 " + escHtml(last) + "　·　" + count.toLocaleString() + " 期"}</span></div>
          <button type="button" class="series-open">${count === 1 ? "查看观测数值" : "查看历史走势"}</button>`;
        panel.append(preview);
        box.prepend(panel);
        const button = one("button", preview);
        button.onclick = async () => {
          if (button.disabled || !panel.isConnected) return;
          const controller = new AbortController();
          panels.set(panel, controller);
          button.disabled = true;
          button.textContent = "正在读取…";
          try {
            const item = await readSeries(row, signal, controller.signal);
            if (!panel.isConnected || controller.signal.aborted) return;
            renderSeries(panel, item, copy, controller.signal);
          } catch {
            if (controller.signal.aborted || !panel.isConnected) return;
            disposePanels(panel);
            panel.replaceChildren(preview);
            button.disabled = false;
            button.textContent = "读取失败，点击重试";
          }
        };
      }

      // The index contains every search field. Only an expanded entry needs
      // the full source notes, series, and links for its sector.
      async function expandIndicator(card) {
        if (!card.open || signal?.aborted) return;
        const box = one(".indicator-data",card);
        if (!box || box.dataset.status) return;
        const row = rows.get(card.id);
        const code = row.p.slice(0,2);
        box.dataset.status = "loading";
        try {
          if (!window.DICT_SHARDS?.[code]) {
            box.textContent = "正在读取指标详情…";
            await obtain(shard(code));
          }
          if (signal?.aborted || !card.isConnected) return;
          box.innerHTML = detailContent(window.DICT_SHARDS[code][card.id]);
          if (row.hs) offerSeries(box, row);
          box.dataset.status = "ready";
        } catch {
          if (signal?.aborted || !card.isConnected) return;
          delete box.dataset.status;
          box.innerHTML = '<p>暂时无法读取指标详情。 <button type="button">重试</button></p>';
          one("button",box).onclick = () => expandIndicator(card);
        }
      }
      for (const rootEl of [listBox,pinnedBox]) {
        rootEl.addEventListener("toggle", e => {
          if (e.target.matches("details.indicator")) expandIndicator(e.target);
        }, true);
      }

      function updateCategories() {
        const sec = fieldVal("sector");
        const names = new Set();
        for (const row of idxList) {
          if (!sec || row.p === sec) names.add(row.c);
        }
        const prev = fieldVal("category");
        fields.category.replaceChildren(new Option("全部分类", ""), ...Array.from(names).sort().map(s => new Option(s.replace(/^[0-9]{2}_/, ""), s)));
        if (prev && names.has(prev)) fields.category.value = prev;
      }

      function renderPage(pageNum) {
        const total = filtered.length;
        const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
        curPage = Math.min(Math.max(1, pageNum), totalPages);
        const start = (curPage - 1) * PAGE_SIZE;
        const slice = filtered.slice(start, start + PAGE_SIZE);
        disposePanels(listBox);
        listBox.innerHTML = slice.map(r => renderCardHtml(r, false)).join("");
        one("#found").textContent = `显示 ${total.toLocaleString()} / ${idxList.length.toLocaleString()} 项（第 ${curPage} / ${totalPages} 页）`;
        one("#empty").hidden = total !== 0;
        one("#hint").textContent = "每页 50 项，展开指标可查阅统计口径、数据来源与相关图表。";
        pageControls();
        if (ready && !limited() && slice.length) {
          const code = slice[0].p.slice(0,2);
          if (slice.every(row => row.p.startsWith(code))) prefer(dictionary,code);
        }
      }

      function applyFilter(page = 1) {
        const q = publicCode(normalized(fieldVal("q")));
        const sec = fieldVal("sector");
        const rel = fieldVal("related");
        const cat = fieldVal("category");
        const pri = fieldVal("priority");
        const tier = fieldVal("tier");
        const cov = fieldVal("coverage");
        const verifiedSet = new Set(["auto_fetched", "full_auto", "partial_public_window", "partial_auto", "public_proxy_independent", "proxy_only"]);

        filtered = idxList.filter(row => {
          if (q && !normalized(row.q).includes(q)) return false;
          if (sec && row.p !== sec) return false;
          if (rel && row.p !== rel && !(row.r || []).includes(rel)) return false;
          if (cat && row.c !== cat) return false;
          if (pri && row.pr !== pri) return false;
          if (tier && row.t !== tier) return false;
          if (cov) {
            if (cov === "history") {
              if (!row.hs) return false;
            } else if (cov === "verified") {
              if (!verifiedSet.has(row.st)) return false;
            } else if (row.st !== cov) {
              return false;
            }
          }
          return true;
        });
        renderPage(page);
      }

      // The two tabs share one search result tree and one history entry.
      const tabs = all(".dictionary-tabs [role=tab]");
      const coverageHash = () => /^#coverage(?:-|$)/.test(location.hash);
      let searchHash = savedDictionary?.searchHash || (coverageHash() ? "" : location.hash);
      function selectTab(tab) {
        for (const button of tabs) {
          const active = button === tab;
          button.tabIndex = active ? 0 : -1;
          button.setAttribute("aria-selected", String(active));
          document.getElementById(button.getAttribute("aria-controls")).hidden = !active;
        }
      }
      for (const [i, tab] of tabs.entries()) {
        tab.addEventListener("click", () => {
          if (tab.getAttribute("aria-selected") === "true") return;
          const showCoverage = tab.id === "coverage-tab";
          selectTab(tab);
          const hash = showCoverage ? "#coverage" : searchHash || "#search-tab";
          if (pending) cancelNavigation();
          try {
            history.replaceState(history.state, "", hash);
            previousUrl = location.href;
          } catch { location.replace(hash); }
        });
        tab.addEventListener("keydown", e => {
          let target;
          if (e.key === "Home") target = tabs[0];
          else if (e.key === "End") target = tabs.at(-1);
          else if (e.key === "ArrowRight") target = tabs[(i + 1) % tabs.length];
          else if (e.key === "ArrowLeft") target = tabs[(i + tabs.length - 1) % tabs.length];
          else return;
          e.preventDefault();
          target.focus();
          target.click();
        });
      }
      function locateHash(hash, scroll = true) {
        let id;
        try { id = publicCode(decodeURIComponent(hash.slice(1))); } catch { return; }
        const row = rows.get(id);
        if (!row) return;
        clearPin();
        searchHash = hash;
        one(".indicator.located")?.classList.remove("located");
        const idx = filtered.indexOf(row);
        if (idx < 0) {
          // A linked result outside the active filters is pinned separately.
          pinnedBox.innerHTML = '<div class="eyebrow">所选指标不在当前筛选范围内</div>' + renderCardHtml(row, true);
          pinnedBox.hidden = false;
        } else {
          const page = Math.floor(idx / PAGE_SIZE) + 1;
          if (page !== curPage) renderPage(page);
        }
        const card = document.getElementById(id);
        card.open = true;
        card.classList.add("located");
        expandIndicator(card);
        if (scroll) card.scrollIntoView({block:"start",behavior:"instant"});
      }
      function syncHash() {
        const coverage = coverageHash();
        selectTab(one(coverage ? "#coverage-tab" : "#search-tab"));
        if (coverage) fragment()?.scrollIntoView({block:"start",behavior:"instant"});
        else locateHash(location.hash);
      }

      // Keep pagination reachable without scrolling past 50 expanded entries.
      const pagerTop = one("#dict-pager-top");
      function pageControls() {
        const last = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
        const content = last <= 1 ? "" :
          '<button type="button" data-pg="1"' + (curPage===1 ? " disabled" : "") + '>首页</button>' +
          '<button type="button" data-pg="' + (curPage-1) + '"' + (curPage===1 ? " disabled" : "") + '>上一页</button>' +
          '<select aria-label="跳转到页码">' +
          Array.from({length:last}, (_,i) => '<option value="'+(i+1)+'"'+(i+1===curPage?' selected':'')+'>第 '+(i+1)+' / '+last+' 页</option>').join("") +
          '</select><button type="button" data-pg="' + (curPage+1) + '"' + (curPage===last ? " disabled" : "") + '>下一页</button>' +
          '<button type="button" data-pg="' + last + '"' + (curPage===last ? " disabled" : "") + '>末页</button>';
        pagerBox.innerHTML = content;
        pagerTop.innerHTML = content;
      }
      function turnPage(page) {
        saveFilters(page, true);
        searchHash = "";
        clearPin();
        renderPage(page);
        pagerTop.tabIndex = -1;
        pagerTop.focus({preventScroll:true});
        pagerTop.scrollIntoView({block:"start",behavior:"instant"});
      }
      for (const bar of [pagerTop,pagerBox]) {
        bar.addEventListener("click", e => {
          const btn = e.target.closest("button[data-pg]");
          if (btn && !btn.disabled) turnPage(Number(btn.dataset.pg));
        });
        bar.addEventListener("change", e => turnPage(Number(e.target.value)));
      }
      function clearPin() {
        disposePanels(pinnedBox);
        pinnedBox.hidden = true;
        pinnedBox.replaceChildren();
      }
      function restoreDictionary() {
        const params = new URLSearchParams(location.search);
        if (!params.has("sector") && params.has("scope") && params.get("scope") !== "both") params.set("sector", params.get("scope"));
        fields.sector.value = params.get("sector") || "";
        updateCategories();
        readFilters(params);
        clearPin();
        applyFilter(Number.parseInt(params.get("page"),10) || 1);
        if (!savedDictionary) return syncHash();
        selectTab(one(coverageHash() ? "#coverage-tab" : "#search-tab"));
        locateHash(searchHash,false);
        for (const card of all(".indicator")) {
          card.open = savedDictionary.open.includes(card.id);
          if (card.open) expandIndicator(card);
        }
      }
      function search() {
        searchHash = "";
        clearPin();
        applyFilter();
        saveFilters();
      }
      form.addEventListener("submit", e => {
        e.preventDefault();
        one(".counts").scrollIntoView({block:"start",behavior:motion});
      });
      form.addEventListener("input", e => {
        if (e.isComposing) return;
        if (e.target.name === "sector") updateCategories();
        search();
      });
      form.addEventListener("compositionend", search);
      form.addEventListener("reset", e => {
        e.preventDefault();
        readFilters(new URLSearchParams());
        updateCategories();
        search();
      });
      restoreDictionary();
      // A traversal between two cached documents can also emit hashchange
      // after popstate. The new mount has already restored that visit.
      on(window, "hashchange", event => {
        if (event.oldURL) {
          const old = new URL(event.oldURL);
          if (old.pathname !== location.pathname || old.search !== location.search) return;
        }
        syncHash();
      });
      return {
        snapshot: () => ({searchHash, open:all(".indicator[open]").map(card => card.id)})
      };
    }

    function clearFocus() {
      one(".located")?.classList.remove("located");
    }
    let recipeEntries = [];
    function filterRecipes() {
      const q = normalized(fieldVal("q"));
      let count = 0;
      for (const { d, node, hay } of recipeEntries) {
        const ok = hay.includes(q) &&
          (!fieldVal("type") || d.archetype.split(/[+/]/).includes(fieldVal("type"))) &&
          (!fieldVal("evidence") || d.evidence_tier === fieldVal("evidence"));
        node.hidden = !ok;
        if (ok) count++;
      }
      one("#found").textContent = "显示 " + count + " / " + recipeEntries.length;
      one("#empty").hidden = count !== 0;
      one("#hint").textContent = "组合图可按其中任一图形类型查找。";
    }

    if (form && one("#recipes")) {
      const code = one("#recipes").dataset.code;
      const cards = all(".recipe");
      const list = portalData["recipes_" + code] || [];
      recipeEntries = list.map((d, i) => ({ d, node: cards[i], hay: normalized(JSON.stringify(d) + " " + (cards[i]?.textContent || "")) }));
      function restoreRecipes() {
        readFilters(new URLSearchParams(location.search));
        filterRecipes();
      }
      form.addEventListener("submit", e => e.preventDefault());
      form.addEventListener("input", () => { clearFocus(); filterRecipes(); saveFilters(); });
      form.addEventListener("reset", e => {
        e.preventDefault();
        readFilters(new URLSearchParams());
        clearFocus();
        for (const { node } of recipeEntries) {
          const details = one("details", node);
          if (details) details.open = false;
        }
        filterRecipes();
        saveFilters();
      });
      restoreRecipes();
    }

    on(document, "click", e => {
      const a = e.target.closest('a[href^="#"]');
      if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const target = document.getElementById(a.hash.slice(1));
      reveal(target);
    });
    on(window, "hashchange", () => reveal(fragment()));
    if (location.hash) reveal(fragment());
  }

  start();
})();
