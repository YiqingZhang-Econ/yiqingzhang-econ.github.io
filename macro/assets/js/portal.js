"use strict";
(() => {
  const one = (s, root = document) => root.querySelector(s);
  const all = (s, root = document) => Array.from(root.querySelectorAll(s));
  const motion = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  const escHtml = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  one("#print")?.addEventListener("click", () => window.print());

  // Publication date filter
  const stages = all(".act");
  const switches = all("[data-act]");
  let focus = "all";
  const statusEl = one(".act-status");
  function stage(id) {
    focus = id;
    for (const b of switches) b.setAttribute("aria-pressed", String(b.dataset.act === id));
    for (const s of stages) s.hidden = id !== "all" && s.dataset.stage !== id;
    document.body.classList.toggle("single", id !== "all");
    document.body.classList.toggle("cutoff", id === "1" || id === "2");
    if (statusEl) {
      statusEl.textContent = id === "all" ? "全部日期 · 含后续数据复核" : "当前发布日 · " + one("#act" + id + " h2").textContent.split("　")[0];
    }
    window.dispatchEvent(new Event("scroll"));
  }
  for (const button of switches) {
    button.addEventListener("click", () => {
      stage(button.dataset.act);
      const hash = focus === "all" ? "" : "#act" + focus;
      if (location.protocol === "file:") location.replace(hash || "#");
      else history.replaceState(null, "", location.pathname + location.search + hash);
    });
  }
  if (stages.length) stage("all");

  // Print expansion
  const printDetails = all("#audit details, #defense details, .precision");
  let prior = null;
  addEventListener("beforeprint", () => {
    if (prior) return;
    prior = printDetails.map(d => d.open);
    for (const d of printDetails) d.open = true;
  });
  addEventListener("afterprint", () => {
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

  // Sticky TOC scroll-spy
  const toc = all("aside a");
  if (toc.length) {
    const targets = toc.map(a => document.getElementById(a.hash.slice(1)));
    let scheduled = false;
    const update = () => {
      scheduled = false;
      let i = targets.findLastIndex(t => t && t.getClientRects().length && t.getBoundingClientRect().top <= 110);
      if (i < 0) i = targets.findIndex(t => t && t.getClientRects().length);
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) {
        i = targets.findLastIndex(t => t && t.getClientRects().length);
      }
      toc.forEach((a, k) => a.classList.toggle("here", k === Math.max(0, i)));
    };
    addEventListener("scroll", () => {
      if (!scheduled) requestAnimationFrame(update);
      scheduled = true;
    }, { passive: true });
    addEventListener("load", update);
    update();
  }

  const form = one("#filters");
  const isDictionary = form?.classList.contains("dictionary");
  const fields = form?.elements;
  const portalData = window.PORTAL_DATA || {};
  const normalized = s => String(s || "").toLowerCase().replace(/\s+/g, "");
  const fieldVal = key => fields?.namedItem(key)?.value || "";

  // =========================================================================
  // Sharded + Paginated 3,460-Indicator Dictionary Controller (Zero Network Requests!)
  // =========================================================================
  if (isDictionary && Array.isArray(window.DICT_INDEX)) {
    const idxList = window.DICT_INDEX;
    const shards = window.DICT_SHARDS || {};
    const backlinks = portalData.backlinks || {};
    const listBox = one("#dict-list");
    const pagerBox = one("#dict-pager");
    const pinnedBox = one("#dict-pinned");
    const PAGE_SIZE = 50;
    let filtered = idxList;
    let curPage = 1;

    const getDetail = row => shards[row.p.slice(0, 2)]?.[row.id];

    function renderCardHtml(row, openNow = false) {
      const d = getDetail(row);
      if (!d) return "";
      const label = value => value.replace(/^([0-9]{2})_/, "$1 ");
      const meta = [label(d.primary_sector), label(d.sub_category), d.priority_tier === "核心主干" ? "核心指标" : "专题指标", d.tier_type].join(" · ");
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
        `<a href="./${cpage}#recipe-${escHtml(rid)}">${escHtml(rtitle)}</a>`
      ).join("　");
      return `<details class="card indicator${openNow ? " located" : ""}" id="${escHtml(d.id)}"${openNow ? " open" : ""}>
<summary><span><strong>${escHtml(d.canonical_name)}</strong><small>${escHtml(meta)}</small></span>
<span class="badge">${escHtml(d.coverage_badge_zh)}</span></summary>
<p><b>别名</b>　${escHtml(aliases)}　<b>关联板块</b>　${escHtml(rels)}</p>
<p><b>来源</b>　${escHtml(d.source_and_tier || "—")}</p>
<p><b>加工口径</b>　${escHtml(d.processing || "—")}</p>
${scopes}
<p class="guard">${pit}</p>${serHtml}
${blinks ? `<div class="backlinks"><b>相关图表方法</b>　${blinks}</div>` : ""}
</details>`;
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
      listBox.innerHTML = slice.map(r => renderCardHtml(r, false)).join("");
      one("#found").textContent = `显示 ${total.toLocaleString()} / ${idxList.length.toLocaleString()} 项（第 ${curPage} / ${totalPages} 页）`;
      one("#empty").hidden = total !== 0;
      one("#hint").textContent = "每页 50 项，展开指标可查阅统计口径、数据来源与相关图表。";
      if (totalPages <= 1) {
        pagerBox.innerHTML = "";
        return;
      }
      pagerBox.innerHTML =
        `<button type="button" data-pg="1"${curPage === 1 ? " disabled" : ""}>首页</button>` +
        `<button type="button" data-pg="${curPage - 1}"${curPage === 1 ? " disabled" : ""}>上一页</button>` +
        `<span>第 ${curPage} / ${totalPages} 页（共 ${total.toLocaleString()} 项）</span>` +
        `<button type="button" data-pg="${curPage + 1}"${curPage === totalPages ? " disabled" : ""}>下一页</button>` +
        `<button type="button" data-pg="${totalPages}"${curPage === totalPages ? " disabled" : ""}>末页</button>`;
    }

    function applyFilter() {
      const q = normalized(fieldVal("q"));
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
          if (cov === "verified") {
            if (!verifiedSet.has(row.st)) return false;
          } else if (row.st !== cov) {
            return false;
          }
        }
        return true;
      });
      renderPage(1);
    }

    function locateHash() {
      pinnedBox.hidden = true;
      pinnedBox.innerHTML = "";
      let id;
      try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
      if (!id) return;
      const idx = filtered.findIndex(r => r.id === id);
      if (idx >= 0) {
        renderPage(Math.floor(idx / PAGE_SIZE) + 1);
        const el = document.getElementById(id);
        if (el) {
          el.open = true;
          el.classList.add("located");
          requestAnimationFrame(() => el.scrollIntoView({ block: "start", behavior: motion }));
        }
        return;
      }
      // If filtered out, pin directly at top so deep link NEVER breaks!
      const globalRow = idxList.find(r => r.id === id);
      if (globalRow) {
        pinnedBox.innerHTML = '<div class="eyebrow" style="margin-bottom:8px">所选指标不在当前筛选范围内</div>' + renderCardHtml(globalRow, true);
        pinnedBox.hidden = false;
        requestAnimationFrame(() => pinnedBox.scrollIntoView({ block: "start", behavior: motion }));
      }
    }

    pagerBox.addEventListener("click", e => {
      const btn = e.target.closest("button[data-pg]");
      if (!btn || btn.disabled) return;
      renderPage(Number(btn.dataset.pg));
      listBox.scrollIntoView({ block: "start", behavior: motion });
    });

    const params = new URLSearchParams(location.search);
    if (params.get("scope") && !params.get("sector")) {
      fields.sector.value = params.get("scope") === "both" ? "" : params.get("scope");
    }
    if (params.get("sector")) fields.sector.value = params.get("sector");
    updateCategories();
    for (const [k, v] of params) {
      const ctrl = fields.namedItem(k);
      if (ctrl) ctrl.value = v;
    }
    form.addEventListener("submit", e => e.preventDefault());
    form.addEventListener("input", e => {
      pinnedBox.hidden = true;
      if (e.target.name === "sector") updateCategories();
      applyFilter();
    });
    form.addEventListener("reset", e => {
      e.preventDefault();
      for (const ctrl of all("input,select", form)) ctrl.value = "";
      pinnedBox.hidden = true;
      updateCategories();
      applyFilter();
    });
    applyFilter();
    addEventListener("hashchange", locateHash);
    if (location.hash) locateHash();
    return;
  }

  // =========================================================================
  // Sector Recipe Browser Controller
  // =========================================================================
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

  function locateLocal() {
    clearFocus();
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const target = id && document.getElementById(id);
    if (!target) return;
    if (stages.length) {
      const outer = target.closest(".act");
      if (outer && target === outer) stage(outer.dataset.stage);
      else if (outer?.hidden || target.closest("#defense,#notes")) stage("all");
      if (target.id === "defense") one("details", target).open = true;
      if (target.matches(".question")) {
        one("#defense details").open = true;
        target.open = true;
      }
    }
    if (target.hidden && form && target.matches(".recipe")) {
      form.reset();
      filterRecipes();
    }
    if (target.matches(".recipe,#audit")) {
      const details = target.matches("details") ? target : one("details", target);
      if (details) details.open = true;
      target.classList.add("located");
    }
    requestAnimationFrame(() => target.scrollIntoView({ block: "start", behavior: motion }));
  }

  if (form && one("#recipes")) {
    const code = one("#recipes").dataset.code;
    const cards = all(".recipe");
    const list = portalData["recipes_" + code] || [];
    recipeEntries = list.map((d, i) => ({ d, node: cards[i], hay: normalized(JSON.stringify(d) + " " + (cards[i]?.textContent || "")) }));
    form.addEventListener("submit", e => e.preventDefault());
    form.addEventListener("input", () => { clearFocus(); filterRecipes(); });
    form.addEventListener("reset", e => {
      e.preventDefault();
      for (const ctrl of all("input,select", form)) ctrl.value = "";
      clearFocus();
      for (const { node } of recipeEntries) {
        const details = one("details", node);
        if (details) details.open = false;
      }
      filterRecipes();
    });
    filterRecipes();
  }
  addEventListener("hashchange", locateLocal);
  if (stages.length) {
    for (const a of all("aside a")) {
      a.addEventListener("click", () => { if (a.hash === location.hash) locateLocal(); });
    }
  }
  if (location.hash) addEventListener("load", locateLocal);
})();
