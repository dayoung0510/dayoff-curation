(() => {
  const CFG = window.CONFIG || {};

  // 시트 첫 줄의 열 이름 → 코드에서 쓰는 이름
  const COLS = {
    "이름": "name", "묶음": "group", "카테고리": "cat", "가격대": "price",
    "운영시간": "hours", "연차로 가야하는 이유": "why", "위치": "place",
    "주소": "addr", "참고 이미지": "img", "링크": "link", "비고": "note",
    "소개": "intro",
  };
  const CATS = ["음식점", "카페", "체험", "쇼핑", "미용", "이벤트", "기타"];
  const CAT_COLOR = {
    "음식점": "#E8DCB9", "카페": "#C3DBC5", "체험": "#7798AB", "쇼핑": "#F2CEE6",
    "미용": "#F4D3C4", "이벤트": "#F1E4A6", "기타": "#DDDDDD",
  };
  // 묶음 핀은 명암으로 구분해요: 검정, 회색, 흰색, 진회색, 연회색 순서로 돌아가요.
  const SHADES = ["#111111", "#8c8c8c", "#ffffff", "#4d4d4d", "#c8c8c8"];
  const NO_GROUP = "기타 추천";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  const safeUrl = (u) => (/^(https?:\/\/|images\/|\.\/images\/)/i.test(String(u || "").trim()) ? String(u).trim() : "");

  let places = [], groups = [], shade = {};
  let g = "전체", cat = null, openI = -1;
  const shut = new Set(); // 접어둔 묶음
  let map = null, overlays = [];

  // ---------- CSV ----------
  function parseCSV(text) {
    const rows = []; let row = [], cell = "", q = false;
    text = text.replace(/^﻿/, "");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const head = (rows.shift() || []).map((h) => COLS[h.trim()] || h.trim());
    return rows
      .map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || "").trim()])))
      .filter((p) => p.name);
  }

  async function load() {
    const url = CFG.SHEET_CSV_URL || "sample.csv";
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("시트를 불러오지 못했어요 (" + res.status + ")");
    places = parseCSV(await res.text()).map((p, i) => ({
      ...p, i,
      group: p.group || NO_GROUP,
      cat: CATS.includes(p.cat) ? p.cat : (p.cat ? "기타" : ""),
    }));
    groups = [...new Set(places.map((p) => p.group))];
    groups.forEach((k, i) => (shade[k] = SHADES[i % SHADES.length]));
  }

  // ---------- 목록 ----------
  const inGroup = () => places.filter((p) => g === "전체" || p.group === g);
  const visible = () => inGroup().filter((p) => !cat || p.cat === cat);

  function chips() {
    $("groups").innerHTML = ["전체", ...groups].map((k) =>
      `<button class="chip" type="button" data-g="${esc(k)}" aria-pressed="${k === g}">${esc(k)}</button>`).join("");
    // 고른 묶음에 있는 카테고리만 보여줘요. 없는 카테고리를 눌러 빈 목록이 되는 일을 막아요.
    $("cats").innerHTML = CATS.filter((c) => inGroup().some((p) => p.cat === c)).map((c) =>
      `<button class="chip sm" type="button" data-c="${esc(c)}" aria-pressed="${c === cat}" style="--cc:${CAT_COLOR[c]}"><span class="dot"></span>${esc(c)}</button>`).join("");
  }

  // 참고 이미지: 한 칸에 여러 개. 줄바꿈, 띄어쓰기, 쉼표로 나눠 적어요.
  // GitHub 저장소 사진 주소(github.com/.../blob/main/images/파일, ?raw=true 포함, raw.githubusercontent.com)는
  // 이 사이트의 images/파일 로 바꿔요. 저장소가 비공개라 GitHub 주소로는 사진이 안 열려요.
  const GH_IMG = /^https?:\/\/(?:github\.com\/[^/]+\/[^/]+\/(?:blob|raw)\/[^/]+|raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+)\/(images\/[^?#]+)/i;
  const localImg = (u) => { const m = String(u).match(GH_IMG); return m ? m[1] : u; };
  const images = (cell) => String(cell || "")
    .split(/\s+|,(?=\s*(?:https?:\/\/|\.?\/?images\/))/)
    .map(localImg).map(safeUrl).filter(Boolean);

  // 링크: 한 칸에 여러 개. "보여줄 글자 주소" 순서로 적어요. 예) 네이버지도 https://naver.me/abc
  // 글자를 안 적으면 주소의 사이트 이름(naver.me 등)이 보여요.
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "링크"; } };
  const clean = (s) => s.replace(/^[\s|:：\-–—·,]+|[\s|:：\-–—·,]+$/g, "");
  function links(cell) {
    const out = [];
    String(cell || "").split(/\r?\n/).forEach((line) => {
      const urls = [...line.matchAll(/https?:\/\/[^\s<>"]+/g)];
      let from = 0;
      urls.forEach((m, k) => {
        let label = clean(line.slice(from, m.index));
        if (!label && urls.length === 1) label = clean(line.slice(m.index + m[0].length)); // "주소 글자" 순서도 받아줘요
        out.push({ url: m[0], label: label || host(m[0]) });
        from = m.index + m[0].length;
      });
    });
    return out;
  }

  const CHEVRON = `<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const CARET = `<svg class="caret" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  function card(p) {
    const imgs = images(p.img), ls = links(p.link);
    const row = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
    const rows = [
      p.intro && row("소개", `<span class="pre">${esc(p.intro)}</span>`),
      p.why && row("연차로 가야하는 이유", `<span class="pre">${esc(p.why)}</span>`),
      p.price && row("가격대", esc(p.price)),
      p.hours && row("운영시간", esc(p.hours)),
      p.place && row("위치", esc(p.place)),
      p.addr && row("주소", esc(p.addr)),
      imgs.length && row("참고 이미지", `<div class="pics">${imgs.map((s, k) => `<a href="${esc(s)}" data-pic="${k}" aria-label="${esc(p.name)} 사진 ${k + 1} 크게 보기"><img src="${esc(s)}" alt="" loading="lazy"></a>`).join("")}</div>`),
      ls.length && row("링크", `<ul class="links">${ls.map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a></li>`).join("")}</ul>`),
      p.note && row("비고", esc(p.note)),
    ].filter(Boolean);
    const open = p.i === openI;
    return `<article class="card${open ? " open on" : ""}" id="c${p.i}">
      <button type="button" data-i="${p.i}" aria-expanded="${open}" aria-controls="m${p.i}">
        <div><div class="meta">${p.cat ? `<span class="tag" style="--cc:${CAT_COLOR[p.cat]}">${esc(p.cat)}</span>` : ""}${p.place ? `<span class="place">${esc(p.place)}</span>` : ""}</div>
        <h3>${esc(p.name)}</h3>${p.intro ? `<p class="summary">${esc(p.intro)}</p>` : ""}</div>
        <span class="open-hint">${CHEVRON}</span>
      </button>
      <div class="more" id="m${p.i}">${rows.length ? `<dl class="facts">${rows.join("")}</dl>` : `<p class="muted">더 적힌 정보가 없어요.</p>`}</div>
    </article>`;
  }

  function list() {
    const v = visible(), gs = groups.filter((k) => v.some((p) => p.group === k));
    $("list").innerHTML = v.length
      ? gs.map((k) => {
          const open = !shut.has(k), ps = v.filter((p) => p.group === k);
          return `<div class="group${open ? "" : " shut"}"><h2><button class="fold" type="button" data-fold="${esc(k)}" aria-expanded="${open}">${CARET}${esc(k)}<small>(${ps.length}곳)</small></button></h2><div class="items">${ps.map(card).join("")}</div></div>`;
        }).join("")
      : `<p class="muted">이 조건에 맞는 장소가 아직 없어요.</p>`;
  }

  // ---------- 지도 ----------
  function mapMsg(t) { $("mapmsg").textContent = t; $("mapmsg").hidden = !t; }

  function loadKakao() {
    return new Promise((ok, fail) => {
      if (!CFG.KAKAO_JS_KEY) return fail(new Error("config.js에 카카오 JavaScript 키를 넣으면 지도가 나와요."));
      const s = document.createElement("script");
      s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(CFG.KAKAO_JS_KEY)}&libraries=services&autoload=false`;
      s.onload = () => kakao.maps.load(ok);
      s.onerror = () => fail(new Error("카카오 지도를 불러오지 못했어요. 키와 등록한 사이트 주소를 확인해 주세요."));
      document.head.appendChild(s);
    });
  }

  // 주소 → 좌표. 한 번 찾은 좌표는 이 브라우저에 저장해서 다음엔 바로 써요.
  const CACHE_KEY = "dayoff-geo-v1";
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch { cache = {}; }

  function geocode(p) {
    const q = p.addr || p.place;
    if (!q) return Promise.resolve(null);
    if (cache[q]) return Promise.resolve(cache[q]);
    const geo = new kakao.maps.services.Geocoder();
    const ps = new kakao.maps.services.Places();
    const save = (r) => { cache[q] = r; try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch {} return r; };
    return new Promise((ok) => {
      geo.addressSearch(q, (res, st) => {
        if (st === kakao.maps.services.Status.OK) return ok(save({ lat: +res[0].y, lng: +res[0].x }));
        ps.keywordSearch(q, (res2, st2) => ok(st2 === kakao.maps.services.Status.OK ? save({ lat: +res2[0].y, lng: +res2[0].x }) : null));
      });
    });
  }

  async function initMap() {
    try { await loadKakao(); } catch (e) { mapMsg(e.message); return; }
    map = new kakao.maps.Map($("map"), { center: new kakao.maps.LatLng(37.5563, 126.9723), level: 7 });
    map.addControl(new kakao.maps.ZoomControl(), kakao.maps.ControlPosition.RIGHT);
    const found = await Promise.all(places.map(geocode));
    places.forEach((p, i) => (p.pos = found[i]));
    const missing = places.filter((p) => !p.pos).length;
    if (missing) console.warn(`좌표를 못 찾은 장소 ${missing}곳: 주소 열을 확인해 주세요.`);
    drawPins(true);
  }

  function drawPins(fit) {
    if (!map) return;
    overlays.forEach((o) => o.setMap(null));
    overlays = [];
    const v = visible().filter((p) => p.pos);
    const bounds = new kakao.maps.LatLngBounds();
    v.forEach((p) => {
      const el = document.createElement("div");
      el.className = "pin" + (p.i === openI ? " on" : "");
      el.innerHTML = `<i style="background:${shade[p.group]}"></i><b>${esc(p.name)}</b>`;
      el.onclick = () => pick(p.i, true);
      const pos = new kakao.maps.LatLng(p.pos.lat, p.pos.lng);
      overlays.push(new kakao.maps.CustomOverlay({ position: pos, content: el, yAnchor: 1, zIndex: p.i === openI ? 3 : 1, map }));
      bounds.extend(pos);
    });
    if (fit && v.length) v.length === 1 ? map.setCenter(bounds.getSouthWest()) : map.setBounds(bounds, 60, 60, 60, 60);
  }

  // ---------- 동작 ----------
  function draw(fit) { chips(); list(); drawPins(fit); }

  function setToggle() { $("toggle").textContent = $("main").classList.contains("showmap") ? "목록으로 보기" : "지도로 보기"; }

  function pick(i, fromMap) {
    openI = openI === i ? -1 : i;
    if (openI >= 0) shut.delete(places[i].group);
    list(); drawPins(false);
    const p = places[i];
    if (!fromMap && openI >= 0 && map && p.pos) map.panTo(new kakao.maps.LatLng(p.pos.lat, p.pos.lng));
    if (fromMap && openI >= 0) {
      $("main").classList.remove("showmap"); setToggle();
      $("c" + i)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth", block: "center" });
    }
  }

  // ---------- 사진 크게 보기 (모달) ----------
  // 참고 이미지를 누르면 다른 페이지로 가지 않고 이 화면 위에 크게 띄워요.
  // 같은 장소의 사진이 여러 장이면 좌우 버튼이나 키보드 ←→로 넘겨요. Esc, 바깥 클릭, × 로 닫아요.
  const viewer = $("viewer");
  let pics = [], picK = 0;
  function showPic() {
    $("viewer-img").src = pics[picK];
    $("viewer-count").textContent = pics.length > 1 ? `${picK + 1} / ${pics.length}` : "";
    $("viewer-prev").hidden = $("viewer-next").hidden = pics.length < 2;
  }
  function openViewer(list, k) {
    pics = list; picK = k; showPic();
    if (viewer.showModal) viewer.showModal(); else viewer.setAttribute("open", "");
  }
  const step = (d) => { if (pics.length > 1) { picK = (picK + d + pics.length) % pics.length; showPic(); } };
  $("viewer-prev").onclick = () => step(-1);
  $("viewer-next").onclick = () => step(1);
  $("viewer-close").onclick = () => viewer.close ? viewer.close() : viewer.removeAttribute("open");
  viewer.addEventListener("click", (e) => { if (e.target === viewer || e.target.classList.contains("viewer-stage")) $("viewer-close").onclick(); });
  viewer.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") step(-1);
    else if (e.key === "ArrowRight") step(1);
  });
  viewer.addEventListener("close", () => { $("viewer-img").removeAttribute("src"); });

  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-pic]");
    if (a) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // 새 탭으로 열기는 그대로 둬요
      e.preventDefault();
      const all = [...a.closest(".pics").querySelectorAll("[data-pic]")].map((x) => x.getAttribute("href"));
      openViewer(all, +a.dataset.pic);
      return;
    }
    const t = e.target.closest("[data-g],[data-c],[data-i],[data-fold]");
    if (!t) return;
    if (t.dataset.fold !== undefined) {
      const k = t.dataset.fold;
      shut.has(k) ? shut.delete(k) : shut.add(k);
      list();
    } else if (t.dataset.g) {
      g = t.dataset.g; openI = -1;
      // 새 묶음에 고른 카테고리가 없으면 카테고리 선택을 풀어요
      if (cat && !inGroup().some((p) => p.cat === cat)) cat = null;
      draw(true);
    }
    else if (t.dataset.c) { cat = cat === t.dataset.c ? null : t.dataset.c; openI = -1; draw(true); }
    else pick(+t.dataset.i, false);
  });

  $("toggle").onclick = () => {
    $("main").classList.toggle("showmap"); setToggle(); scrollTo({ top: 0 });
    if (map) setTimeout(() => { map.relayout(); drawPins(true); }, 0); // 숨겨져 있던 지도 크기 다시 계산
  };

  // PC: 오른쪽 위 "지도 숨기기". 숨기면 목록이 가로 전체를 써요. 선택은 이 브라우저에 기억해요.
  const HIDE_KEY = "dayoff-hidemap";
  function setMapHidden(hide) {
    $("main").classList.toggle("nomap", hide);
    $("maptoggle").textContent = hide ? "지도 보기" : "지도 숨기기";
    $("maptoggle").setAttribute("aria-pressed", String(hide));
    try { localStorage.setItem(HIDE_KEY, hide ? "1" : ""); } catch {}
    if (!hide && map) setTimeout(() => { map.relayout(); drawPins(true); }, 0);
  }
  $("maptoggle").onclick = () => setMapHidden(!$("main").classList.contains("nomap"));
  try { if (localStorage.getItem(HIDE_KEY)) setMapHidden(true); } catch {}

  // 상단 고정 영역(타이틀+뱃지) 높이를 재서 PC 지도가 그 아래에 붙게 해요.
  const setStickH = () => document.documentElement.style.setProperty("--stick-h", $("stick").offsetHeight + "px");
  if (window.ResizeObserver) new ResizeObserver(setStickH).observe($("stick"));
  setStickH();

  if (CFG.TITLE) $("title").textContent = CFG.TITLE;
  if (CFG.TAB_TITLE) document.title = CFG.TAB_TITLE;

  load()
    .then(() => { draw(false); return initMap(); })
    .catch((e) => { $("list").innerHTML = `<p class="muted">${esc(e.message)}</p>`; });
})();
