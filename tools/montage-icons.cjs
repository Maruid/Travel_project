// Montage 아이콘(@montage-ui/icon, MIT) → src/lib/icons.js
// 사용: npm pack @montage-ui/icon@4.4.0 → tar xzf → node tools/montage-icons.cjs <package 폴더>
// 쓰는 아이콘만 NAMES 에 적는다 (규칙 7장). Montage 에 없는 것은 CUSTOM 에 직접 그린다 (규칙 8장 여행 항목의 목록)
const fs = require("fs");
const path = require("path");
const Module = require("module");

const NAMES = {
  // 우리 이름: Montage 이름
  chevL: "chevron-left", chevR: "chevron-right", chevD: "chevron-down", chevU: "chevron-up", arrowR: "arrow-right", arrowU: "arrow-up",
  arrowD: "arrow-down", turnR: "arrow-turn-down-right", close: "close", check: "check", plus: "plus", search: "search",
  edit: "pencil", trash: "trash", location: "location", pin: "pin", compass: "compass", calendar: "calendar",
  clock: "clock", bulb: "bulb", wand: "magic-wand", todo: "square-check", square: "square", setting: "setting",
  pouch: "pouch", camera: "camera", image: "image", lock: "lock", globe: "globe", moon: "moon",
  sun: "sun", coffee: "coffee", bag: "business-bag", ticket: "ticket", info: "circle-info", alert: "circle-exclamation",
  circleCheck: "circle-check", warn: "triangle-exclamation", doc: "document", download: "download", refresh: "refresh", history: "history",
  person: "person", list: "list", tag: "tag", building: "company", flag: "flag", star: "star",
  copy: "copy", link: "link",
  filter: "filter", heart: "heart", heartFill: "heart-fill", starFill: "star-fill", phone: "phone",
  more: "more-horizontal", book: "book", ext: "external-link", full: "full", google: "logo-google-color",
  youtube: "logo-youtube", eyeSlash: "eye-slash", handle: "handle", bold: "bold", swap: "change", circlePlus: "circle-plus", coins: "coins", heading: "text-format", listOrdered: "list-ordered",
};

// Montage 에 없는 여행 아이콘: 24×24, 선 1.8, 둥근 끝 (Montage 모양에 맞춰 직접 그림)
const line = (d) => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const p = (...ds) => line(ds.map((d) => `<path d="${d}"/>`).join(""));
const PLANE = "M12 3c.9 0 1.5 1 1.5 2.2V9l7 4.2v2l-7-2.2v4.2l2.2 1.6V20L12 19l-3.700 1v-1.2l2.200-1.600V13l-7 2.200v-2L10.500 9V5.200C10.500 4 11.100 3 12 3Z";
const CUSTOM = {
  plane: p(PLANE),
  planeUp: line(`<path d="M3 20h18"/><path d="m4 11.500 2-.8 2.500 2 4-1.500-5-5 2.200-.8 7 3 2.800-1c1.200-.4 2.300 0 2.600.8.300.9-.4 1.800-1.600 2.200L8.500 14.800 6 14.500Z"/>`),
  planeDown: line(`<path d="M3 20h18"/><path d="m5 5 2 .7 1.500 3 4 1.400-.5-7 2.200.8 3.500 6.600 2.700 1c1.200.4 1.800 1.400 1.500 2.200-.3.900-1.400 1.100-2.600.7L6.500 10.200 5 8Z"/>`),
  train: line(`<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M12 3v8M8.500 14h.01M15.500 14h.01M8 17l-2 4M16 17l2 4"/>`),
  bus: line(`<rect x="4" y="4" width="16" height="13" rx="2.500"/><path d="M4 11h16M8 14h.01M16 14h.01M7 17v2.500M17 17v2.500"/>`),
  ship: p("M3 18c1.500 0 1.500 1.500 3 1.500S7.500 18 9 18s1.500 1.500 3 1.500S13.500 18 15 18s1.500 1.500 3 1.500S19.500 18 21 18", "M5 15.500 3.500 11 12 8.500 20.500 11 19 15.500", "M7 10V6h10v4M12 3v3"),
  taxi: line(`<path d="M5 17v2.500M19 17v2.500M9 5V3h6v2M3.500 17h17v-5l-2.200-5.500a2 2 0 0 0-1.800-1.300h-9a2 2 0 0 0-1.800 1.300L3.500 12ZM3.500 12h17M7 14.500h.01M17 14.500h.01"/>`),
  hotel: p("M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M2.500 21h19", "M8 7h.01M12 7h.01M8 11h.01M12 11h.01M8.500 21v-4h3v4"),
  bed: p("M3 6v13M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6", "M7 12.500a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600Z"),
  utensils: p("M6 3v6a2.500 2.500 0 0 0 5 0V3M8.500 3v18", "M18 21V3c-2.500 1.500-3.500 4-3.500 8v3H18"),
  beer: p("M6 8h9v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2ZM15 11h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2", "M6 8a2.500 2.500 0 0 1 1-4.800A3 3 0 0 1 12 3a2.800 2.800 0 0 1 3 5M9 12v5M12 12v5"),
  onsen: p("M8 12c-3 .8-5 2.200-5 4 0 2.500 4 4.500 9 4.500s9-2 9-4.500c0-1.800-2-3.200-5-4", "M8 3c2 2-2 4 0 6M12 3c2 2-2 4 0 6M16 3c2 2-2 4 0 6"),
  tree: p("M12 3 6.500 10H9l-4 6h14l-4-6h2.500ZM12 16v5"),
  landmark: p("M3 21h18M4 9l8-5.500L20 9ZM6 12v6M10 12v6M14 12v6M18 12v6"),
  walk: line(`<circle cx="13" cy="4.500" r="1.800"/><path d="m12.500 8.500-2 6.500 3 2.500 1 4M10.500 15 8 21M12.500 8.500 9 10.500V13M12.800 9.500l1.700 3 3 1"/>`),
  directions: p("M12 2.500 21.500 12 12 21.500 2.500 12Z", "M9 15v-2.500a1.500 1.500 0 0 1 1.500-1.500h4.500M13 9l2 2-2 2"),
  shoppingBag: p("M5 8h14l-1 13H6ZM9 10.500V7a3 3 0 0 1 6 0v3.500"),
  map: p("m3 6 6-2.500 6 2.500 6-2.500v14.500L15 20.500 9 18l-6 2.500ZM9 3.500V18M15 6v14.500"),
  route: line(`<circle cx="6" cy="18.500" r="2.500"/><circle cx="18" cy="5.500" r="2.500"/><path d="M8.500 18.500H16a3.500 3.500 0 0 0 0-7H8a3.500 3.500 0 0 1 0-7h7.500"/>`),
  gamepad: p("M7 7h10a5 5 0 0 1 5 5l-.3 4.500c-.2 2.700-3 3-4.700.5L15.500 15h-7L7 17c-1.700 2.500-4.500 2.200-4.700-.5L2 12a5 5 0 0 1 5-5Z", "M7.500 9.500v3M6 11h3M15.500 10h.01M17.500 12h.01"),
  card: line(`<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 14.500h3"/>`),
  cash: line(`<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.500"/><path d="M6.500 12h.01M17.500 12h.01"/>`),
  backspace: p("M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7Z", "m11.500 9.500 5 5M16.500 9.500l-5 5"),
  scissors: line(`<circle cx="6" cy="6.500" r="2.500"/><circle cx="6" cy="17.500" r="2.500"/><path d="M8 8l12 10M8 16 20 6"/>`),
  calculator: line(`<rect x="5" y="3" width="14" height="18" rx="2.500"/><path d="M8.500 7h7M8.500 11.500h.01M12 11.500h.01M15.500 11.500h.01M8.500 14.500h.01M12 14.500h.01M15.500 14.500v3M8.500 17.500h.01M12 17.500h.01"/>`),
};

const pkg = path.resolve(process.argv[2] || "package");
const license = (fs.readFileSync(path.join(pkg, "LICENSE.md"), "utf8").match(/Copyright[^\n]*/) || [""])[0].trim();

// react / engine 을 가짜로 바꿔 jsx 트리를 객체로 받음
const jsx = (type, props) => ({ type, props });
const fake = {
  react: { forwardRef: (fn) => fn },
  "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "frag" },
  "@montage-ui/engine": { Box: "box" },
};
const load = Module._load;
Module._load = function (req, ...rest) { return fake[req] || load.call(this, req, ...rest); };

const KEEP = new Set(["viewBox"]);
const attr = (k) => (KEEP.has(k) ? k : k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()));
function svg(node) {
  if (node == null || node === false) return "";
  if (Array.isArray(node)) return node.map(svg).join("");
  if (typeof node !== "object") return String(node);
  const { children, as, ref, width, height, ...props } = node.props || {};
  const tag = node.type === "box" ? as : node.type === "frag" ? null : node.type;
  if (!tag) return svg(children);
  const attrs = Object.entries(props).filter(([, v]) => v != null && typeof v !== "object")
    .map(([k, v]) => ` ${attr(k)}="${String(v).replace(/"/g, "&quot;")}"`).join("");
  return `<${tag}${attrs}>${svg(children)}</${tag}>`;
}

const out = {};
for (const [key, name] of Object.entries(NAMES)) {
  const file = path.join(pkg, "dist", `icon-${name}.js`);
  if (!fs.existsSync(file)) throw new Error(`아이콘 없음: ${name}`);
  const mod = require(file);
  const comp = Object.values(mod).find((v) => typeof v === "function");
  out[key] = svg(comp({}, null)).replace(/^<svg/, '<svg aria-hidden="true"').replace(/ xmlns="[^"]*"/, "");
}
Object.assign(out, CUSTOM);

const lines = Object.entries(out).map(([k, v]) => `  ${k}: '${v.replace(/'/g, "\\'")}',`).join("\n");
const header = `// 자동 생성: tools/montage-icons.cjs — 직접 고치지 않는다
// Montage icons (@montage-ui/icon 4.4.0) — ${license}, MIT License (icons.LICENSE.md)
// 직접 그린 것: ${Object.keys(CUSTOM).join(" ")}\n`;
fs.writeFileSync(path.resolve(__dirname, "../src/lib/icons.js"), `${header}export const ICONS = {\n${lines}\n};\n`);
console.log(`icons.js: ${Object.keys(out).length}개`);
