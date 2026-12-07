// =========================================
// HENenn 縁ログ  app.js
// 人（名刺）を記録 → 会社を gBizINFO から取り込んで Firebase に保存
//
//   0. 共通の小さな関数
//   A. データの保存（Firebase）
//   B. gBizINFO（GAS経由）
//   1〜8. 画面
// =========================================
import { firebaseConfig, DB_ROOT, DEFAULT_PROXY_URL } from "./config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getDatabase, ref as dbRef, onValue, push as dbPush, set as dbSet,
  update as dbUpdate, remove as dbRemove
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

// -----------------------------------------
// 0. 共通の小さな関数
// -----------------------------------------
const esc = (v) => $("<div>").text(v ?? "").html();
const isEmpty = (v) => v === null || v === undefined || v === "" || v === "Null";
const show = (v, unit = "") => (isEmpty(v) ? "—" : esc(v) + unit);
const yen = (v) => {
  if (isEmpty(v) || isNaN(Number(v))) return "—";
  const n = Number(v);
  if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, "") + "億円";
  if (n >= 10000) return Math.round(n / 10000).toLocaleString() + "万円";
  return n.toLocaleString() + "円";
};
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString("ja-JP") : "—");
const tagsOf = (s) => String(s || "").split(/[,、，]/).map((t) => t.trim()).filter(Boolean);

let toastTimer;
function toast(msg, isError = false) {
  $("#toast").text(msg).toggleClass("is-error", isError).addClass("is-show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").removeClass("is-show"), 3500);
}

// -----------------------------------------
// A. データの保存（Firebase Realtime Database）
//    データは DB_ROOT（EnLog）の下に入ります
// -----------------------------------------
const db = getDatabase(initializeApp(firebaseConfig));
const r = (path) => dbRef(db, `${DB_ROOT}/${path}`);
const clean = (v) => JSON.parse(JSON.stringify(v)); // Firebase は undefined を保存できないため

const store = {
  // path のデータが変わるたびに cb を呼ぶ
  watch: (path, cb) => onValue(r(path), (snap) => cb(snap.val())),
  push: (path, val) => {
    const newRef = dbPush(r(path));
    dbSet(newRef, clean(val));
    return newRef.key;
  },
  set: (path, val) => dbSet(r(path), clean(val)),
  update: (path, obj) => dbUpdate(r(path), clean(obj)),
  remove: (path) => dbRemove(r(path))
};

// -----------------------------------------
// B. gBizINFO（GASの中継サーバー経由）
// -----------------------------------------
function callGbiz(path) {
  if (!DEFAULT_PROXY_URL) return $.Deferred().reject({ status: -1 });
  return $.ajax({ url: DEFAULT_PROXY_URL, data: { path }, dataType: "json" }).then((res) => {
    // GAS はエラーでも200で返すので、_status を見てエラー扱いにする
    if (res && res._status >= 400) {
      console.error("[縁ログ] 中継サーバーのエラー", res);
      return $.Deferred().reject({ status: res._status, responseText: JSON.stringify(res) });
    }
    return res;
  });
}

function explainError(xhr = {}) {
  console.error("[縁ログ] APIエラー", {
    status: xhr.status,
    response: String(xhr.responseText || "").slice(0, 500)
  });
  if (xhr.status === -1) return "中継サーバーのURLが未設定です。js/config.js の DEFAULT_PROXY_URL にGASのURLを貼ってください。";
  if (xhr.status === 0) return "通信できませんでした。js/config.js のGASのURLが正しいか確認してください。";
  if (xhr.status === 401 || xhr.status === 403) return "APIトークンが正しくないようです。GASのスクリプトプロパティを確認してください。";
  if (xhr.status === 404) return "該当する法人が見つかりませんでした。";
  if (xhr.status === 200) return "APIの応答を読み取れませんでした。js/config.js のGASのURLを確認してください。（詳細はConsole）";
  return `エラーが発生しました（${xhr.status}）。時間をおいて再度お試しください。`;
}

// 会社名で検索 → [{corporate_number, name, location}]
async function searchCompanies(keyword, pref) {
  const params = new URLSearchParams({ name: keyword, limit: "20", page: "1" });
  if (pref) params.set("prefecture", pref);
  const res = await callGbiz("?" + params.toString());
  return res["hojin-infos"] || [];
}

// 法人番号で詳細を取得（基本・補助金・表彰・届出・職場をまとめる）
async function fetchDetail(num) {
  const paths = ["", "/subsidy", "/commendation", "/certification", "/workplace"];
  const results = await Promise.allSettled(paths.map((p) => Promise.resolve(callGbiz(`/${num}${p}`))));
  if (results[0].status === "rejected") throw results[0].reason;

  const merged = {};
  results.forEach((r) => {
    if (r.status === "fulfilled") Object.assign(merged, (r.value["hojin-infos"] || [])[0] || {});
  });
  return toSnapshot(merged);
}

// 保存用に必要な項目だけにまとめる（"Null" は空にする）
function toSnapshot(d) {
  const pick = (v) => (isEmpty(v) ? "" : v);
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    corporate_number: d.corporate_number,
    name: pick(d.name),
    kana: pick(d.kana),
    postal_code: pick(d.postal_code),
    location: pick(d.location),
    representative_name: pick(d.representative_name),
    representative_position: pick(d.representative_position),
    date_of_establishment: pick(d.date_of_establishment),
    capital_stock: pick(d.capital_stock),
    employee_number: pick(d.employee_number),
    business_summary: pick(d.business_summary),
    company_url: pick(d.company_url),
    update_date: pick(d.update_date),
    subsidy: list(d.subsidy),
    commendation: list(d.commendation),
    certification: list(d.certification),
    workplace_info: d.workplace_info && typeof d.workplace_info === "object" ? d.workplace_info : null,
    fetchedAt: Date.now()
  };
}

// -----------------------------------------
// 1. 状態
// -----------------------------------------
let contacts = {};      // { id: {name, company_name, corporate_number, ...} }
let companies = {};     // { 法人番号: {name, location, subsidy, ...} }
let currentContactId = null;
let currentCompanyNum = null;
let editingId = null;   // 編集中の名刺ID（新規は null）
let linked = null;      // フォームで紐づけた会社 {corporate_number, name, location}

const peopleOf = (num) =>
  Object.entries(contacts).filter(([, c]) => c.corporate_number === num);

// -----------------------------------------
// 2. 人：一覧
// -----------------------------------------
function renderPeopleList() {
  const q = $("#peopleSearch").val().trim().toLowerCase();
  const list = Object.entries(contacts)
    .filter(([, c]) => !q || [c.name, c.kana, c.company_name, c.tags, c.note, c.met_place]
      .join(" ").toLowerCase().includes(q))
    .sort((a, b) => String(b[1].met_date || "").localeCompare(String(a[1].met_date || "")) ||
      (b[1].createdAt || 0) - (a[1].createdAt || 0));

  $("#peopleCount").text(Object.keys(contacts).length);
  const $ul = $("#peopleList").empty();
  if (list.length === 0) {
    $ul.append(`<li class="empty">${q ? "該当する人がいません" : "「＋ 名刺を追加」から登録しましょう"}</li>`);
    return;
  }
  list.forEach(([id, c]) => {
    $ul.append(`
      <li data-id="${esc(id)}" class="${id === currentContactId ? "is-current" : ""}">
        <div class="c-name">${esc(c.name)}</div>
        <div class="c-sub">${esc(c.company_name || "")}${c.title ? "　" + esc(c.title) : ""}</div>
        <div class="c-meta">
          ${c.met_date ? `<span>📅 ${esc(c.met_date)}</span>` : ""}
          ${c.corporate_number ? '<span class="mini-badge">🏢 会社情報あり</span>' : ""}
          ${tagsOf(c.tags).slice(0, 3).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}
        </div>
      </li>`);
  });
}

// -----------------------------------------
// 3. 人：詳細
// -----------------------------------------
function renderPersonDetail() {
  const c = contacts[currentContactId];
  const $d = $("#personDetail");
  if (!c) {
    $d.html('<div class="placeholder"><p>👤</p><p>人を選ぶと、ここに詳細が表示されます</p></div>');
    return;
  }

  const row = (label, val) => (isEmpty(val) ? "" : `<tr><th>${label}</th><td>${val}</td></tr>`);
  const contactRows = [
    row("部署", esc(c.department)),
    row("メール", c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ""),
    row("電話", c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : ""),
    row("携帯", c.mobile ? `<a href="tel:${esc(c.mobile)}">${esc(c.mobile)}</a>` : ""),
    row("Web・SNS", c.url ? `<a href="${esc(/^https?:\/\//.test(c.url) ? c.url : "https://" + c.url)}" target="_blank" rel="noopener">${esc(c.url)}</a>` : ""),
    row("住所", esc(c.address)),
    row("出会った日", esc(c.met_date)),
    row("きっかけ", esc(c.met_place))
  ].join("");

  // 紐づいた会社
  const co = c.corporate_number ? companies[c.corporate_number] : null;
  let companyBox = "";
  if (co) {
    companyBox = `
      <div class="company-card">
        <div class="company-card__head">
          <div>
            <div class="company-card__name">🏢 ${esc(co.name)}</div>
            <div class="c-sub">${show(co.location)}</div>
          </div>
          <button class="btn btn--ghost js-open-company" data-num="${esc(c.corporate_number)}">会社情報を見る →</button>
        </div>
        <div class="badges">${badgesOf(co)}</div>
        ${co.business_summary ? `<p class="company-card__summary">${esc(co.business_summary)}</p>` : ""}
      </div>`;
  } else if (c.corporate_number) {
    companyBox = `<div class="company-card company-card--empty">会社情報がまだ取り込まれていません
      <button class="btn btn--ghost js-import" data-num="${esc(c.corporate_number)}">取り込む</button></div>`;
  } else {
    companyBox = `<div class="company-card company-card--empty">会社がgBizINFOと紐づいていません。「編集」から会社を探して紐づけられます。</div>`;
  }

  // やりとり記録
  const logs = Object.entries(c.logs || {}).sort((a, b) =>
    String(b[1].date).localeCompare(String(a[1].date)) || (b[1].createdAt || 0) - (a[1].createdAt || 0));

  $d.html(`
    <div class="detail__head">
      <div>
        <p class="detail__kana">${esc(c.kana || "")}</p>
        <h2 class="detail__name">${esc(c.name)}</h2>
        <p class="detail__sub">${esc(c.company_name || "")}${c.title ? "　" + esc(c.title) : ""}</p>
      </div>
      <div class="detail__tools">
        <button class="btn btn--ghost js-edit">✏ 編集</button>
        <button class="btn btn--ghost btn--danger js-delete">削除</button>
      </div>
    </div>

    ${tagsOf(c.tags).length ? `<div class="tags">${tagsOf(c.tags).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>` : ""}

    <table class="info-table">${contactRows || '<tr><td class="none">連絡先は未登録です</td></tr>'}</table>
    ${c.note ? `<div class="note">${esc(c.note)}</div>` : ""}

    <h3 class="section-title">会社</h3>
    ${companyBox}

    <h3 class="section-title">やりとり記録</h3>
    <form class="log-form">
      <div class="log-form__row">
        <input type="date" class="log-date" value="${today()}">
        <select class="log-type">
          <option>面談</option><option>電話</option><option>メール</option>
          <option>セミナー・交流会</option><option>紹介</option><option>その他</option>
        </select>
      </div>
      <textarea class="log-text" rows="2" placeholder="話した内容・次のアクションなど"></textarea>
      <button class="btn btn--primary">記録する</button>
    </form>
    <ul class="log-list">
      ${logs.length ? logs.map(([id, l]) => `
        <li>
          <div class="m-head"><span>${esc(l.date)}　<span class="tag">${esc(l.type)}</span></span>
            <button class="m-del" data-id="${esc(id)}">削除</button></div>
          <div class="m-text">${esc(l.text)}</div>
        </li>`).join("") : '<p class="none">まだ記録はありません</p>'}
    </ul>
    <p class="stamp">登録：${fmtDate(c.createdAt)}　更新：${fmtDate(c.updatedAt)}</p>
  `);
}

// -----------------------------------------
// 4. 会社：一覧と会社カルテ
// -----------------------------------------
function badgesOf(co) {
  const subsidy = co.subsidy || [];
  const total = subsidy.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const b = [];
  if (co.date_of_establishment) b.push(`<span class="badge">設立 ${new Date().getFullYear() - new Date(co.date_of_establishment).getFullYear()}年</span>`);
  if (!isEmpty(co.employee_number)) b.push(`<span class="badge">従業員 ${esc(co.employee_number)}名</span>`);
  if (!isEmpty(co.capital_stock)) b.push(`<span class="badge">資本金 ${yen(co.capital_stock)}</span>`);
  b.push(subsidy.length
    ? `<span class="badge badge--hot">補助金 ${subsidy.length}件・計${yen(total)}</span>`
    : '<span class="badge badge--muted">補助金の採択歴なし</span>');
  if ((co.certification || []).length) b.push(`<span class="badge">届出・認定 ${co.certification.length}件</span>`);
  if ((co.commendation || []).length) b.push(`<span class="badge">表彰 ${co.commendation.length}件</span>`);
  return b.join("");
}

function renderCompanyList() {
  const q = $("#companySearch").val().trim().toLowerCase();
  const list = Object.entries(companies)
    .filter(([, co]) => !q || [co.name, co.kana, co.location].join(" ").toLowerCase().includes(q))
    .sort((a, b) => String(a[1].kana || a[1].name).localeCompare(String(b[1].kana || b[1].name), "ja"));

  $("#companyCount").text(Object.keys(companies).length);
  const $ul = $("#companyList").empty();
  if (list.length === 0) {
    $ul.append(`<li class="empty">${q ? "該当する会社がありません" : "名刺に会社を紐づけると、ここに並びます"}</li>`);
    return;
  }
  list.forEach(([num, co]) => {
    const n = peopleOf(num).length;
    $ul.append(`
      <li data-num="${esc(num)}" class="${num === currentCompanyNum ? "is-current" : ""}">
        <div class="c-name">${esc(co.name)}</div>
        <div class="c-sub">${show(co.location)}</div>
        <div class="c-meta"><span class="mini-badge">👤 ${n}人</span></div>
      </li>`);
  });
}

function timeline(items, cfg) {
  if (!items || items.length === 0) return '<p class="none">登録されている情報はありません</p>';
  const sorted = [...items].sort((a, b) => String(b[cfg.date] || "").localeCompare(String(a[cfg.date] || "")));
  return `<ul class="timeline">${sorted.map((it) => `
    <li>
      <div class="t-date">${show(it[cfg.date])}　${show(it.government_departments)}</div>
      <div class="t-title">${show(it.title)}${cfg.amount && !isEmpty(it.amount) ? `<span class="t-amount">　${yen(it.amount)}</span>` : ""}</div>
      ${!isEmpty(it.target) ? `<div class="t-meta">対象：${esc(it.target)}</div>` : ""}
      ${!isEmpty(it.category) ? `<div class="t-meta">区分：${esc(it.category)}</div>` : ""}
      ${!isEmpty(it.expiration_date) ? `<div class="t-meta">有効期限：${esc(it.expiration_date)}</div>` : ""}
    </li>`).join("")}</ul>`;
}

const WORKPLACE_LABELS = {
  average_age: ["平均年齢", "歳"],
  average_continuous_service_years: ["平均勤続年数", "年"],
  month_average_predetermined_overtime_hours: ["月平均残業時間", "時間"],
  female_workers_proportion: ["女性労働者の割合", "%"],
  female_share_of_manager: ["女性管理職の割合", "%"],
  female_share_of_officers: ["女性役員の割合", "%"],
  number_of_paternity_leave: ["育休取得者数（男性）", "人"],
  number_of_maternity_leave: ["育休取得者数（女性）", "人"]
};
function renderWorkplace(wp) {
  if (!wp) return '<p class="none">登録されている情報はありません</p>';
  const stats = [];
  const walk = (obj) => Object.entries(obj).forEach(([k, v]) => {
    if (v && typeof v === "object" && !Array.isArray(v)) return walk(v);
    if (isEmpty(v) || Array.isArray(v)) return;
    const [label, unit] = WORKPLACE_LABELS[k] || [k, ""];
    stats.push(`<div class="stat"><div class="stat__label">${esc(label)}</div><div class="stat__value">${esc(v)}<small>${unit}</small></div></div>`);
  });
  walk(wp);
  return stats.length ? `<div class="stat-grid">${stats.join("")}</div>` : '<p class="none">登録されている情報はありません</p>';
}

function renderCompanyDetail() {
  const co = companies[currentCompanyNum];
  const $d = $("#companyDetail");
  if (!co) {
    $d.html('<div class="placeholder"><p>🏢</p><p>会社を選ぶと、ここに会社情報が表示されます</p></div>');
    return;
  }
  const num = currentCompanyNum;
  const people = peopleOf(num);
  const subsidy = co.subsidy || [];
  const total = subsidy.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const activeTab = $d.find(".tab.is-active").data("tab") || "people";

  const basicRows = [
    ["所在地", (co.postal_code ? "〒" + esc(co.postal_code) + " " : "") + show(co.location)],
    ["代表者", `${co.representative_position ? esc(co.representative_position) + "　" : ""}${show(co.representative_name)}`],
    ["設立日", show(co.date_of_establishment)],
    ["資本金", yen(co.capital_stock)],
    ["従業員数", show(co.employee_number, "名")],
    ["事業概要", show(co.business_summary)],
    ["Webサイト", co.company_url ? `<a href="${esc(co.company_url)}" target="_blank" rel="noopener">${esc(co.company_url)}</a>` : "—"],
    ["gBizINFO", `<a href="https://info.gbiz.go.jp/hojin/ichiran?hojinBangou=${esc(num)}" target="_blank" rel="noopener">公式ページで見る</a>`]
  ];

  const tabs = [
    ["people", "この会社の人", people.length],
    ["basic", "基本情報"],
    ["subsidy", "補助金", subsidy.length],
    ["commendation", "表彰", (co.commendation || []).length],
    ["certification", "届出・認定", (co.certification || []).length],
    ["workplace", "職場情報"]
  ];

  $d.html(`
    <div class="detail__head">
      <div>
        <p class="detail__kana">法人番号 ${esc(num)}</p>
        <h2 class="detail__name">${esc(co.name)}</h2>
        <p class="detail__sub">${esc(co.kana || "")}</p>
      </div>
      <div class="detail__tools">
        <button class="btn btn--ghost js-refresh">🔄 最新情報に更新</button>
      </div>
    </div>
    <div class="badges">${badgesOf(co)}</div>
    <nav class="tabs">${tabs.map(([k, label, n]) =>
      `<button class="tab ${k === activeTab ? "is-active" : ""}" data-tab="${k}">${label}${n ? `<span class="count">${n}</span>` : ""}</button>`).join("")}</nav>

    <div class="panel" data-panel="people" data-label="この会社の人">
      ${people.length ? `<ul class="card-list card-list--inline">${people.map(([id, c]) => `
        <li class="js-open-person" data-id="${esc(id)}">
          <div class="c-name">${esc(c.name)}</div>
          <div class="c-sub">${esc(c.department || "")} ${esc(c.title || "")}</div>
          <div class="c-meta">${c.met_date ? `📅 ${esc(c.met_date)}` : ""}</div>
        </li>`).join("")}</ul>` : '<p class="none">この会社に紐づいた人はいません</p>'}
    </div>
    <div class="panel" data-panel="basic">
      <table class="info-table">${basicRows.map(([th, td]) => `<tr><th>${th}</th><td>${td}</td></tr>`).join("")}</table>
    </div>
    <div class="panel" data-panel="subsidy" data-label="補助金">
      ${subsidy.length ? `<div class="summary">採択 <b>${subsidy.length}件</b>／合計 <b>${yen(total)}</b></div>` : ""}
      ${timeline(subsidy, { date: "date_of_approval", amount: true })}
    </div>
    <div class="panel" data-panel="commendation" data-label="表彰">${timeline(co.commendation, { date: "date_of_commendation" })}</div>
    <div class="panel" data-panel="certification" data-label="届出・認定">${timeline(co.certification, { date: "date_of_approval" })}</div>
    <div class="panel" data-panel="workplace" data-label="職場情報">${renderWorkplace(co.workplace_info)}</div>
    <p class="stamp">gBizINFOから取得：${co.fetchedAt ? new Date(co.fetchedAt).toLocaleString("ja-JP") : "—"}
      　<button class="link-btn js-delete-company">この会社のデータを削除</button></p>
  `);
  $d.find(`.panel[data-panel="${activeTab}"]`).addClass("is-active");
}

// 会社情報を gBizINFO から取り込んで保存
async function importCompany(num) {
  const co = await fetchDetail(num);
  store.set(`companies/${num}`, co);
  return co;
}

// -----------------------------------------
// 5. 名刺フォーム
// -----------------------------------------
function renderLinked() {
  $("#linkedCompany").html(linked ? `
    <span class="chip">🏢 ${esc(linked.name)}<small>${esc(linked.location || "")}</small>
      <button type="button" class="chip__x" id="unlinkCompany" title="紐づけを外す">×</button></span>` : "");
}

function openContactForm(id = null) {
  editingId = id;
  const c = id ? contacts[id] : {};
  const $f = $("#contactForm");
  $f[0].reset();
  $f.find("[name]").each(function () { $(this).val(c[this.name] || ""); });
  if (!id) $f.find("[name=met_date]").val(today());
  linked = c.corporate_number
    ? { corporate_number: c.corporate_number, name: companies[c.corporate_number]?.name || c.company_name, location: companies[c.corporate_number]?.location || "" }
    : null;
  renderLinked();
  $("#companyCandidates").empty();
  $("#formStatus").text("");
  $("#contactFormTitle").text(id ? "名刺を編集" : "名刺を追加");
  $("#contactModal").addClass("is-open");
  $f.find("[name=name]").trigger("focus");
}

async function saveContact(e) {
  e.preventDefault();
  const data = {};
  $("#contactForm").find("[name]").each(function () { data[this.name] = $(this).val().trim(); });
  if (!data.name) return;
  data.corporate_number = linked ? linked.corporate_number : "";
  data.updatedAt = Date.now();

  let id = editingId;
  if (id) store.update(`contacts/${id}`, data);
  else id = store.push("contacts", { ...data, createdAt: Date.now() });

  // 会社がまだ保存されていなければ、gBizINFOから取り込む
  if (data.corporate_number && !companies[data.corporate_number]) {
    $("#saveContact").prop("disabled", true);
    $("#formStatus").text("会社情報を取り込み中…");
    try {
      await importCompany(data.corporate_number);
      toast("名刺と会社情報を保存しました");
    } catch (xhr) {
      toast("名刺は保存しました。会社情報の取り込みに失敗：" + explainError(xhr), true);
    }
    $("#saveContact").prop("disabled", false);
  } else {
    toast("保存しました");
  }

  $("#contactModal").removeClass("is-open");
  currentContactId = id;
  renderPeopleList();
  renderPersonDetail();
}

// -----------------------------------------
// 6. CSV出力（Excelで開けるようにBOM付き）
// -----------------------------------------
function exportCsv() {
  const cols = [
    ["name", "氏名"], ["kana", "ふりがな"], ["company_name", "会社名"], ["corporate_number", "法人番号"],
    ["department", "部署"], ["title", "役職"], ["email", "メール"], ["phone", "電話"], ["mobile", "携帯"],
    ["url", "Web・SNS"], ["address", "住所"], ["met_date", "出会った日"], ["met_place", "きっかけ"],
    ["tags", "タグ"], ["note", "メモ"]
  ];
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [cols.map(([, h]) => q(h)).join(",")];
  Object.values(contacts).forEach((c) => rows.push(cols.map(([k]) => q(c[k])).join(",")));
  const blob = new Blob(["﻿" + rows.join("\r\n")], { type: "text/csv" });
  const a = $("<a>").attr({ href: URL.createObjectURL(blob), download: `縁ログ_${today()}.csv` })[0];
  a.click();
  URL.revokeObjectURL(a.href);
}

// -----------------------------------------
// 7. 画面切り替え
// -----------------------------------------
function showView(view) {
  $(".gnav__btn").removeClass("is-active").filter(`[data-view="${view}"]`).addClass("is-active");
  $(".view").removeClass("is-active");
  $(`#view-${view}`).addClass("is-active");
}

// -----------------------------------------
// 8. 起動とイベント
// -----------------------------------------
$(function () {
  // データの監視（変わるたびに画面を描き直す）
  store.watch("contacts", (val) => {
    contacts = val || {};
    renderPeopleList();
    renderPersonDetail();
    renderCompanyList();
    if (currentCompanyNum) renderCompanyDetail();
  });
  store.watch("companies", (val) => {
    companies = val || {};
    renderCompanyList();
    renderCompanyDetail();
    renderPersonDetail();
  });

  // ヘッダー
  $(".gnav__btn").on("click", function () { showView($(this).data("view")); });

  // 人
  $("#peopleSearch").on("input", renderPeopleList);
  $("#addContact").on("click", () => openContactForm());
  $("#exportCsv").on("click", exportCsv);
  $("#peopleList").on("click", "li[data-id]", function () {
    currentContactId = $(this).data("id");
    renderPeopleList();
    renderPersonDetail();
    if (window.innerWidth <= 800) $("#personDetail")[0].scrollIntoView({ behavior: "smooth" });
  });

  $("#personDetail")
    .on("click", ".js-edit", () => openContactForm(currentContactId))
    .on("click", ".js-delete", () => {
      const c = contacts[currentContactId];
      if (!confirm(`${c.name} さんの名刺とやりとり記録を削除しますか？`)) return;
      store.remove(`contacts/${currentContactId}`);
      currentContactId = null;
      toast("削除しました");
    })
    .on("click", ".js-open-company", function () {
      currentCompanyNum = String($(this).data("num"));
      showView("companies");
      renderCompanyList();
      renderCompanyDetail();
    })
    .on("click", ".js-import", async function () {
      try { await importCompany(String($(this).data("num"))); toast("会社情報を取り込みました"); }
      catch (xhr) { toast(explainError(xhr), true); }
    })
    .on("submit", ".log-form", function (e) {
      e.preventDefault();
      const text = $(this).find(".log-text").val().trim();
      if (!text) return;
      store.push(`contacts/${currentContactId}/logs`, {
        date: $(this).find(".log-date").val() || today(),
        type: $(this).find(".log-type").val(),
        text,
        createdAt: Date.now()
      });
    })
    .on("click", ".m-del", function () {
      if (confirm("この記録を削除しますか？")) store.remove(`contacts/${currentContactId}/logs/${$(this).data("id")}`);
    });

  // 名刺フォーム：会社を探す
  $("#findCompany").on("click", async function () {
    const keyword = $("#companyNameInput").val().trim();
    if (!keyword) return $("#formStatus").text("会社名を入力してから探してください。");
    $("#formStatus").text("検索中…");
    try {
      const list = await searchCompanies(keyword, $("#companyPref").val());
      $("#formStatus").text(list.length ? `${list.length}件見つかりました。該当する会社を選んでください。` : "見つかりませんでした。都道府県を「全国」にするか、社名を短くして試してください。");
      $("#companyCandidates").html(list.slice(0, 20).map((c) => `
        <li data-num="${esc(c.corporate_number)}" data-name="${esc(c.name)}" data-location="${esc(isEmpty(c.location) ? "" : c.location)}">
          <b>${esc(c.name)}</b><small>${show(c.location)}</small>
        </li>`).join(""));
    } catch (xhr) {
      $("#formStatus").text(explainError(xhr));
    }
  });
  $("#companyCandidates").on("click", "li", function () {
    linked = {
      corporate_number: String($(this).data("num")),
      name: $(this).data("name"),
      location: $(this).data("location")
    };
    if (!$("#companyNameInput").val().trim()) $("#companyNameInput").val(linked.name);
    $("#companyCandidates").empty();
    $("#formStatus").text("会社を紐づけました。保存すると会社情報も取り込みます。");
    renderLinked();
  });
  $("#linkedCompany").on("click", "#unlinkCompany", () => { linked = null; renderLinked(); });
  $("#contactForm").on("submit", saveContact);

  // 会社
  $("#companySearch").on("input", renderCompanyList);
  $("#companyList").on("click", "li[data-num]", function () {
    currentCompanyNum = String($(this).data("num"));
    renderCompanyList();
    renderCompanyDetail();
    if (window.innerWidth <= 800) $("#companyDetail")[0].scrollIntoView({ behavior: "smooth" });
  });
  $("#companyDetail")
    .on("click", ".tab", function () {
      $("#companyDetail .tab").removeClass("is-active");
      $(this).addClass("is-active");
      $("#companyDetail .panel").removeClass("is-active").filter(`[data-panel="${$(this).data("tab")}"]`).addClass("is-active");
    })
    .on("click", ".js-open-person", function () {
      currentContactId = $(this).data("id");
      showView("people");
      renderPeopleList();
      renderPersonDetail();
    })
    .on("click", ".js-refresh", async function () {
      $(this).prop("disabled", true).text("更新中…");
      try { await importCompany(currentCompanyNum); toast("最新の情報に更新しました"); }
      catch (xhr) { toast(explainError(xhr), true); renderCompanyDetail(); }
    })
    .on("click", ".js-delete-company", () => {
      const n = peopleOf(currentCompanyNum).length;
      if (!confirm(`この会社のデータを削除しますか？${n ? `\n（紐づいている${n}人の名刺は残ります）` : ""}`)) return;
      store.remove(`companies/${currentCompanyNum}`);
      currentCompanyNum = null;
    });

  // モーダル共通
  $(".modal").on("click", "[data-close]", function () { $(this).closest(".modal").removeClass("is-open"); });


});
