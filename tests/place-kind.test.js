// 구글 장소 분류 → 앱 카테고리 종류 (place-details Edge Function 의 kindOf)
//  함수는 파일 하나로 배포해서 따로 import 할 수 없어, 그 부분만 꺼내 타입을 지우고 실행
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../supabase/functions/place-details/index.ts', import.meta.url), 'utf8');
const block = src.slice(src.indexOf('const LODGING ='), src.indexOf('// periods → '))
  .replace('export function kindOf(primary?: string, types: string[] = []): string | null {', 'function kindOf(primary, types = []) {')
  .replace('(list: string[], rules: [RegExp, string][])', '(list, rules)')
  .replace(' as string[];', ';');
const kindOf = new Function(`${block}\nreturn kindOf;`)();
const BASE = ['point_of_interest', 'establishment'];

test('마트 · 편의점 · 백화점은 food · bakery 가 같이 붙어도 쇼핑', () => {
  assert.equal(kindOf('supermarket', ['supermarket', 'grocery_store', 'food_store', 'food', 'store', ...BASE]), 'shop');
  assert.equal(kindOf('grocery_store', ['grocery_store', 'bakery', 'food', 'store', ...BASE]), 'shop');
  assert.equal(kindOf('convenience_store', ['convenience_store', 'food', 'store', ...BASE]), 'shop');
  assert.equal(kindOf('department_store', ['department_store', 'restaurant', 'cafe', 'food', 'store']), 'shop');
  assert.equal(kindOf(undefined, ['food', 'store', 'bakery', 'supermarket']), 'shop');
  assert.equal(kindOf('food', ['food', 'grocery_store', 'store']), 'shop');
});

test('식당 · 카페 · 술집은 대표 분류대로', () => {
  assert.equal(kindOf('ramen_restaurant', ['ramen_restaurant', 'restaurant', 'food', ...BASE]), 'food');
  assert.equal(kindOf('bakery', ['bakery', 'food', 'store', ...BASE]), 'cafe');
  assert.equal(kindOf('cafe', ['cafe', 'restaurant', 'food']), 'cafe');
  assert.equal(kindOf('japanese_izakaya_restaurant', ['restaurant', 'food']), 'bar');
  assert.equal(kindOf(undefined, ['restaurant', 'food']), 'food');
});

test('그 밖: 숙소 · 역 · 가게 · 명소, 넓은 분류만 있을 때', () => {
  assert.equal(kindOf('hotel', ['hotel', 'lodging', 'restaurant', 'food']), 'lodging');
  assert.equal(kindOf('train_station', ['train_station', 'transit_station']), 'transit');
  assert.equal(kindOf('clothing_store', ['clothing_store', 'store']), 'shop');
  assert.equal(kindOf('market', ['market', 'tourist_attraction', 'food']), 'shop');
  assert.equal(kindOf('tourist_attraction', ['tourist_attraction', ...BASE]), 'spot');
  assert.equal(kindOf(undefined, ['food', ...BASE]), 'food');
  assert.equal(kindOf(undefined, ['store', ...BASE]), 'shop');
  assert.equal(kindOf(undefined, BASE), null);
});
