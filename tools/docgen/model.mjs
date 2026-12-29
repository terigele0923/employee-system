import fs from 'node:fs';
import path from 'node:path';
import { validateLinks, reviewDigests } from './policy.mjs';

export const home = process.argv[2];
export function parseJson(source) {
  const data = JSON.parse(source);
  // JSON.parse accepts duplicate property names and silently keeps the last value.
  // Scan only tokens from a syntactically valid document, including escaped keys.
  const objects = [];
  for (const [token] of source.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token === '{') objects.push(new Set());
    else if (token === '}') objects.pop();
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0,-1));
      requireThat(!objects.at(-1).has(key), 'JSONの項目名が重複しています ' + key);
      objects.at(-1).add(key);
    }
  }
  return data;
}
export const readJson = file => parseJson(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const schema = readJson(path.join(home, 'feature.schema.json'));
export const stages = ['requirements', 'basic-design', 'design', 'test'];
export function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

// Only the vocabulary used by feature.schema.json is supported. Fail on new keywords.
function validateRule(rule, value, location) {
  for (const key of Object.keys(rule)) {
    requireThat(['$schema','$defs','title','$ref','type','const','required','additionalProperties',
      'properties','dependentRequired','items','minItems','pattern','maxLength','enum'].includes(key),
      '未対応のSchemaキーワード ' + key);
  }
  const check = (ok, msg) => requireThat(ok, location + ' ' + msg);
  if (rule.$ref) {
    const key = rule.$ref.split('/').at(-1);
    check(rule.$ref === '#/$defs/'+key && Object.hasOwn(schema.$defs,key), '未対応の参照');
    return validateRule(schema.$defs[key], value, location);
  }
  if ('const' in rule) check(value === rule.const, '必要な値 ' + rule.const);
  if (rule.enum) check(rule.enum.includes(value), '選択肢 ' + rule.enum.join('、'));
  if (rule.type === 'object') {
    check(value && typeof value === 'object' && !Array.isArray(value), 'オブジェクトが必要です');
    for (const key of rule.required) check(Object.hasOwn(value, key), key + ' が必要です');
    for (const [key, deps] of Object.entries(rule.dependentRequired ?? {}))
      if (Object.hasOwn(value, key)) for (const dep of deps) check(Object.hasOwn(value, dep), key + ' には ' + dep + ' が必要です');
    for (const [key, part] of Object.entries(value)) {
      check(Object.hasOwn(rule.properties, key), '不明な項目 ' + key);
      validateRule(rule.properties[key], part, location + '.' + key);
    }
  } else if (rule.type === 'array') {
    check(Array.isArray(value) && value.length >= rule.minItems, rule.minItems + '件以上の配列が必要です');
    value.forEach((row, i) => validateRule(rule.items, row, location + '[' + i + ']'));
  } else if (rule.type === 'string') {
    check(typeof value === 'string' && value === value.trim() && !/[\x00-\x09\x0b-\x1f]/.test(value), '文字列と前後の空白を確認してください');
    if (rule.maxLength) check([...value].length <= rule.maxLength, '文字数超過');
    if (rule.pattern) check(new RegExp(rule.pattern, 'u').test(value), '空欄または形式不正');
    check(!/未確定|要確認|未定|未決事項|仮置き|未確認|要検討|\b(TBD|TODO|FIXME)\b|\{\{.+?\}\}|^[?？…]+$/iu.test(value), '未確定の記載があります');
  }
}

function unique(rows, key, name) {
  const ids = new Set();
  for (const row of rows) {
    const id = key(row);
    requireThat(!ids.has(id), name + ' 重複 ' + id);
    ids.add(id);
  }
  return ids;
}

export function validate(data, {recording=false} = {}) {
  requireThat(data?.version === 2, '仕様JSONの第2版が必要です。移行手順は tools/docgen/README.md を参照してください');
  validateRule(schema, data, '$');
  requireThat(!/^(con|prn|aux|nul|com\d|lpt\d)$/.test(data.feature), '予約ファイル名です');
  unique(data.history, x => x.版, '版');
  let previousDate = '';
  for (const row of data.history) {
    const date = new Date(row.変更日);
    requireThat(Number.isFinite(+date) && date.toISOString().slice(0,10) === row.変更日, '変更日は YYYY-MM-DD で指定してください');
    requireThat(row.変更日 >= previousDate,'変更履歴が日付順ではありません');
    previousDate = row.変更日;
  }
  const req = unique(data.requirements.要件一覧, x => x.要件ID, '要件ID');
  const cases = unique(data.test?.テストケース ?? [], x => x.ケースID, 'ケースID');
  const itemKey = x => JSON.stringify([x.画面名,x.項目ID]);
  const fields = unique(data['basic-design']?.画面項目 ?? [], itemKey, '画面項目');
  const fieldOwners = new Map((data['basic-design']?.画面項目 ?? []).map(row => [itemKey(row),row.要件ID]));
  unique(data.design?.入力検証 ?? [], itemKey, '入力項目');
  for (const row of data.design?.入力検証 ?? []) {
    requireThat(fields.has(itemKey(row)), '基本設計にない画面項目 ' + itemKey(row));
    requireThat(fieldOwners.get(itemKey(row)) === row.要件ID, '画面項目の要件ID不一致 ' + itemKey(row));
  }
  for (const stage of stages.filter(s => data[s])) {
    for (const [tab, rows] of Object.entries(data[stage])) {
      for (const row of rows) {
        if (row.要件ID) requireThat(req.has(row.要件ID), tab + ' 不明な要件ID ' + row.要件ID);
        if (row.ケースID) requireThat(cases.has(row.ケースID), tab + ' 不明なケースID ' + row.ケースID);
      }
      if (['業務フロー','処理詳細','受入観点','テストケース'].includes(tab)) {
        const covered = new Set(rows.map(r => r.要件ID));
        for (const id of req) requireThat(covered.has(id), tab + ' 未対応の要件 ' + id);
      }
    }
  }
  validateLinks(data);
  return reviewDigests(data,stages,home,recording);
}

export function documentFor(stage, data) {
  const history = data && data.history.slice(0,1+data.history.findIndex(h=>h.版 === data.reviews[stage].版));
  const spec = schema.properties[stage];
  const overview = data ? [
    ['機能名', data.name], ['機能ID', data.feature], ['版', history.at(-1).版],
    ['目的', data.purpose], ['対象範囲', data.scope]
  ] : ['機能名','機能ID','版','目的','対象範囲'].map(k => [k,'']);
  const tabs = [{name:'概要', columns:['項目','内容'], rows:overview}];
  const sections = {...spec.properties, 変更履歴:schema.properties.history};
  for (const [name, rule] of Object.entries(sections)) {
    const columns = Object.keys(rule.items.properties);
    const records = data ? (name === '変更履歴' ? history : data[stage][name]) : [];
    tabs.push({name, columns, rows:records.map(row => columns.map(k => row[k]))});
  }
  return {title:spec.title, tabs};
}

function escapeCell(value) {
  return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('\\','&#92;').replaceAll('|','&#124;').replaceAll('\n','<br>')
    .replaceAll('*','&#42;').replaceAll('_','&#95;').replaceAll(String.fromCharCode(96),'&#96;');
}
export function markdown({title, tabs}) {
  const tableRow = row => '| ' + row.map(escapeCell).join(' | ') + ' |';
  const lines = ['# ' + escapeCell(tabs[0].rows[0][1]) + ' ' + title];
  for (const {name, columns, rows} of tabs) {
    lines.push('', '## ' + name, '', tableRow(columns), tableRow(columns.map(() => '---')), ...rows.map(tableRow));
  }
  return lines.join('\n') + '\n';
}
