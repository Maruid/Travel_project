// 아이콘 그리기. 그림은 icons.js (tools/montage-icons.cjs 가 만듦)
import { raw } from './dom.js';
import { ICONS } from './icons.js';

const SIZE = { 16: 'w-4 h-4', 20: 'w-5 h-5', 24: 'w-6 h-6' };   // 규칙 2장: 16 · 20 · 24

// DB · 코드에 남아 있는 Font Awesome 이름 → 우리 아이콘 (저장된 값은 바꾸지 않음)
export const FA_ALIAS = {
  'location-dot': 'location', 'map-location-dot': 'map', 'location-crosshairs': 'compass', crosshairs: 'compass',
  utensils: 'utensils', 'bowl-food': 'utensils', 'bowl-rice': 'utensils', burger: 'utensils', 'drumstick-bite': 'utensils', fish: 'utensils', 'pepper-hot': 'utensils', leaf: 'utensils',
  'mug-saucer': 'coffee', 'mug-hot': 'coffee', 'cake-candles': 'coffee', 'ice-cream': 'coffee',
  'beer-mug-empty': 'beer', 'wine-glass': 'beer',
  'train-subway': 'train', train: 'train', bus: 'bus', ship: 'ship', taxi: 'taxi',
  plane: 'plane', 'plane-departure': 'planeUp', 'plane-arrival': 'planeDown', 'plane-circle-check': 'plane',
  hotel: 'hotel', bed: 'bed', 'house-flag': 'flag', 'hot-tub-person': 'onsen', water: 'onsen',
  camera: 'camera', 'camera-retro': 'camera', 'bag-shopping': 'shoppingBag', store: 'building', suitcase: 'bag', 'suitcase-rolling': 'bag',
  tree: 'tree', landmark: 'landmark', 'masks-theater': 'ticket', ticket: 'ticket', gamepad: 'gamepad',
  'person-walking': 'walk', 'person-running': 'walk', 'person-walking-luggage': 'walk',
  sun: 'sun', moon: 'moon', 'cloud-sun': 'sun', lightbulb: 'bulb', 'note-sticky': 'doc', language: 'globe', wifi: 'globe',
  clock: 'clock', stopwatch: 'clock', phone: 'phone', star: 'star', tag: 'tag', 'cubes-stacked': 'list',
  'shield-halved': 'lock', 'credit-card': 'card', wallet: 'pouch', receipt: 'doc', 'yen-sign': 'pouch',
  'money-bill-wave': 'cash', 'piggy-bank': 'coins', 'right-left': 'swap', 'money-bill-transfer': 'cash', 'user-tag': 'person', 'triangle-exclamation': 'warn', 'circle-play': 'ticket',
  'flag-checkered': 'flag', 'calendar-day': 'calendar', 'calendar-days': 'calendar', 'list-check': 'todo',
  map: 'map', 'wand-magic-sparkles': 'wand', pen: 'edit', youtube: 'youtube', 'trash-can': 'trash', rotate: 'refresh', 'arrow-turn-down': 'turnR', xmark: 'close', user: 'person', 'eye-slash': 'eyeSlash', list: 'list',
};
export const faName = (fa) => FA_ALIAS[String(fa || '').replace(/^fa-/, '')] || 'location';

export function iconSvg(name, size = 20, cls = '') {
  const svg = ICONS[name] || ICONS.location;
  return svg.replace('<svg ', `<svg class="${SIZE[size] || SIZE[20]} flex-shrink-0 ${cls}" `);
}
export const ic = (name, size = 20, cls = '') => raw(iconSvg(name, size, cls));
export const faIc = (fa, size = 20, cls = '') => ic(faName(fa), size, cls);
