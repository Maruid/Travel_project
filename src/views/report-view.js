// =====================================================================
// 여행 결산 화면 (보고서 모양). 내용은 lib/report-model.js — 결산 이미지와 같음
//  테마(lib/report-theme.js)는 이미지와 같음. 큰 지출은 눌러서 고침 (data-action="st-expense")
// =====================================================================
import { html } from '../lib/dom.js';
import { color } from '../lib/safe.js';
import { MAX_COLUMNS } from '../lib/report-model.js';

const catVar = (c) => `var(--color-report-cat-${c.catKey})`;
const R = 56;
const LEN = 2 * Math.PI * R;

function donut(m) {
  let off = 0;
  const arcs = m.cats.map((c) => {
    const len = LEN * c.ratio;
    const dash = Math.max(0.6, len - (m.cats.length > 1 ? Math.min(1.2, len / 3) : 0));
    const at = off; off += len;
    return html`<circle cx="70" cy="70" r="${R}" fill="none" stroke-width="22" style="stroke:${catVar(c)}" stroke-dasharray="${dash.toFixed(2)} ${LEN.toFixed(2)}" stroke-dashoffset="${(-at).toFixed(2)}" transform="rotate(-90 70 70)"></circle>`;
  });
  return html`<div class="flex flex-wrap items-center justify-center gap-3">
    <svg width="128" height="128" viewBox="0 0 140 140" role="img" aria-label="항목별 비율" class="flex-shrink-0">
      <circle cx="70" cy="70" r="${R}" fill="none" stroke-width="22" class="stroke-report-track"></circle>${arcs}
      <text x="70" y="62" text-anchor="middle" font-size="10" class="fill-report-sub">가장 큰 항목</text>
      <text x="70" y="80" text-anchor="middle" font-size="${m.topCat.percent.length + m.topCat.name.length > 7 ? 13 : 15}" font-weight="900" class="fill-report-ink">${m.topCat.name} ${m.topCat.percent}</text></svg>
    <ul class="flex-1 min-w-40 space-y-1.5">${m.cats.map((c) => html`<li class="flex items-center gap-1.5 text-label2">
      <span class="w-2.5 h-2.5 rounded-4 flex-shrink-0" style="background:${catVar(c)}"></span>
      <b class="w-7 flex-shrink-0">${c.key}</b><span class="flex-1 text-right text-report-sub whitespace-nowrap">${c.amount}</span>
      <b class="w-12 flex-shrink-0 text-right">${c.percent}</b></li>`)}</ul></div>`;
}

function dayChart(m) {
  const bar = (d) => (d.peak ? 'bg-report-accent' : d.ratio > 0 ? 'bg-report-accent-soft' : 'bg-report-line');
  if (m.days.length > MAX_COLUMNS) {
    return html`<ul class="space-y-1.5">${m.days.map((d) => html`<li class="flex items-center gap-2 text-label2">
      <span class="w-14 flex-shrink-0 text-report-sub">${d.label}</span>
      <span class="flex-1 h-2 rounded-full bg-report-track overflow-hidden"><span class="block h-full rounded-full ${bar(d)}" style="width:${(d.ratio * 100).toFixed(1)}%"></span></span>
      <b class="w-16 flex-shrink-0 text-right">${d.value}</b></li>`)}</ul>`;
  }
  return html`<div class="flex items-end justify-center gap-2">${m.days.map((d) => html`<div class="flex-1 min-w-0 max-w-24 flex flex-col items-center gap-1">
    <b class="text-caption1 whitespace-nowrap">${d.value}</b>
    <div class="w-full ${d.ratio > 0 ? 'rounded-t-4' : ''} ${bar(d)}" style="height:${d.ratio > 0 ? Math.max(6, Math.round(d.ratio * 90)) : 2}px"></div>
    <span class="text-caption1 text-report-sub whitespace-nowrap">${d.label}</span></div>`)}</div>`;
}

const people = (m) => html`<div class="space-y-1.5">
  <div class="flex flex-wrap justify-between gap-x-3 gap-y-1 text-label2">${m.people.map((p) => html`<span class="flex items-center gap-1 whitespace-nowrap">
    <span class="w-2 h-2 rounded-full" style="background:${color(p.color, 'var(--color-member-fallback)')}"></span><b>${p.name}</b> ${p.value}</span>`)}</div>
  <div class="flex h-3.5 rounded-full overflow-hidden bg-report-track">${m.people.map((p) => html`<span class="h-full border-r-2 border-report-paper last:border-r-0" style="width:${(p.ratio * 100).toFixed(1)}%;background:${color(p.color, 'var(--color-member-fallback)')}"></span>`)}</div>
  <p class="text-caption1 text-report-sub">${m.split}</p></div>`;

const topRows = (m) => html`<div class="!mt-0">${m.top.map((e, i) => html`<button data-action="st-expense" data-id="${e.id}" class="w-full min-h-11 flex items-center gap-2 py-2 border-b border-report-line text-left text-label2">
  <b class="w-4 flex-shrink-0 text-report-accent">${i + 1}</b><b class="flex-1 min-w-0 truncate">${e.name}</b>
  <span class="flex-shrink-0 text-caption1 text-report-sub">${e.note}</span><b class="min-w-20 flex-shrink-0 text-right whitespace-nowrap">${e.amount}</b></button>`)}</div>`;

const BODY = { cats: donut, days: (m) => html`${dayChart(m)}${m.callout ? html`<p class="text-label2 bg-report-tint rounded-8 px-3 py-2 mt-2.5">${m.callout.day}에 현지 지출의 <b>${m.callout.percent}</b>를 썼어요.</p>` : ''}`, people, top: topRows };

export const reportPaperHtml = (m, theme) => {
  const flat = theme !== 'paper';
  return html`<article data-report="${theme}" class="rounded-16 overflow-hidden bg-report-paper text-report-ink ${flat ? 'border border-report-line' : ''}">
  ${flat ? html`<header class="px-4 pt-4">
    <h2 class="text-title3 font-bold break-words">${m.header.title}</h2>
    <p class="text-label2 text-report-sub mt-0.5">${m.header.sub.join(' · ')}</p></header>`
  : html`<header class="bg-report-ink text-report-on-ink px-4 pt-4 pb-3.5">
    <p class="text-caption1 tracking-widest text-report-on-ink-kicker">${m.header.kicker}</p>
    <h2 class="text-title3 font-bold mt-1 break-words">${m.header.title}</h2>
    <p class="text-label2 text-report-on-ink-sub mt-0.5">${m.header.sub.join(' · ')}</p></header>`}
  <div class="px-4 py-4 space-y-4">
    <div><p class="text-label2 text-report-sub">${m.hero.label}</p>
      <p class="text-title2 font-bold break-words">${m.hero.value}</p>
      <p class="text-caption1 text-report-sub">${m.hero.note}</p></div>
    <div class="grid grid-cols-3 gap-1.5 ${flat ? 'border-t border-report-line' : ''}">${m.kpis.map((k) => html`<div class="min-w-0 py-2 ${flat ? '' : 'border border-report-line rounded-8 px-1.5'}">
      <p class="text-caption1 text-report-sub">${k.label}</p><p class="text-label1 font-bold">${k.value}</p>
      <p class="text-caption1 text-report-sub">${k.sub}</p></div>`)}</div>
    ${m.sections.map((s) => html`<section class="space-y-2.5 ${flat ? 'border-t border-report-line pt-3' : ''}">
      ${flat ? html`<h3 class="text-body2 font-bold">${s.title}</h3>`
      : html`<h3 class="flex items-baseline gap-2 pb-1 border-b-2 border-report-ink"><span class="text-label2 font-bold text-report-accent">${s.no}</span><span class="text-label1 font-bold">${s.title}</span></h3>`}
      ${BODY[s.id](m)}</section>`)}
  </div></article>`;
};
