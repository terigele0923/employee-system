import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

export function questions(home, stage) {
  const source = fs.readFileSync(path.join(home,'questions',stage+'.md'),'utf8');
  const rows = source.split(/\r?\n/).filter(line => /^[RBDT]Q/.test(line)).map(line => {
    const parts = /^([RBDT]Q\d\d) \[(必須|条件付き)\] (.+)$/.exec(line);
    check(parts,stage+' 質問票の形式不正 '+line);
    return {id:parts[1],type:parts[2],question:parts[3]};
  });
  check(rows.length && new Set(rows.map(q=>q.id)).size === rows.length,stage+' 質問票の空欄またはID重複');
  return rows;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
  return value;
}

export const same = (a,b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

// Bind each decision to its own revision and the preceding approved stages.
// This detects edits, not the identity or authority of the person approving them.
export function reviewDigests(data,stages,home,recording) {
  const result = {};
  const basic = data['basic-design'];
  const inScope = {
    BQ02: basic?.画面項目.length || basic?.画面遷移.length,
    BQ05: basic?.データ連携.length,
    DQ02: data.design?.入力検証.length,
    DQ04: data.design?.DBアクセス.length,
    TQ03: data.test?.実行記録.some(row => row.判定 !== '未実施'),
    TQ05: data.test?.実行記録.some(row => row.判定 !== '未実施')
  };
  let previous = null;
  let revision = -1;
  const changed = [];
  for (const stage of stages) {
    const review = data.reviews[stage];
    check(Boolean(review) === Boolean(data[stage]),stage+' 仕様と承認記録を対にしてください');
    if (!review) continue;
    const index = data.history.findIndex(row=>row.版 === review.版);
    check(index >= 0 && index >= revision,stage+' 版が変更履歴または工程順と一致しません');
    revision = index;
    const date = new Date(review.承認日);
    check(Number.isFinite(+date) && date.toISOString().slice(0,10) === review.承認日,
      stage+' 承認日は YYYY-MM-DD で指定してください');
    check(!/^(なし|不要|対象外|[-ー])$|未承認|承認待ち/.test(review.承認根拠),stage+' 承認根拠を確認してください');
    const answers = new Map(review.回答.map(a=>[a.質問ID,a]));
    check(answers.size === review.回答.length,stage+' 質問ID重複');
    const list = questions(home,stage);
    for (const {id,type} of list) {
      const answer = answers.get(id);
      check(answer,stage+' 未回答 '+id);
      check(type === '条件付き' || answer.状態 === '確定',id+' は必須です');
      check(!inScope[id] || answer.状態 === '確定',id+' 関連データがあるため対象外にできません');
      check(answer.状態 !== '対象外' || !/^(対象外|なし|不要|[-ー])$/.test(answer.回答または対象外理由),
        id+' 対象外の理由を記入してください');
      answers.delete(id);
    }
    check(!answers.size,stage+' 不明な質問ID '+[...answers.keys()].join(','));
    const {照合値, ...decision} = review;
    const {version,feature,name,purpose,scope} = data;
    const approved = {version,feature,name,purpose,scope,previous,stage,decision,
      history:data.history.slice(0,index+1),content:data[stage]};
    previous = createHash('sha256').update(JSON.stringify(canonical(approved))).digest('hex');
    result[stage] = previous;
    if (previous !== 照合値) changed.push(stage);
  }
  check(revision === data.history.length-1,'最新版に対応する承認記録がありません');
  check(recording || !changed.length,'照合値が一致しません。承認内容を再確認してください '+changed.join(', '));
  return result;
}

const label = (id,key) => JSON.stringify([id,key]);
const digits = value => [...value.normalize('NFKC').matchAll(/(\d+)\s*桁/g)].map(m=>m[1]);

export function validateLinks(data) {
  const requirements = data.requirements.要件一覧;
  const decided = new Set(data.requirements.決定履歴.map(row=>row.要件ID));
  for (const req of requirements)
    check(decided.has(req.要件ID),req.要件ID+' 決定履歴がありません');
  const basic = data['basic-design'];
  if (!basic) return;
  const details = new Map((data.design?.入力検証 ?? []).map(r=>[label(r.画面名,r.項目ID),r]));
  for (const req of requirements.filter(r=>r.分類 === '入力制約')) {
    const fields = basic.画面項目.filter(r=>r.要件ID === req.要件ID && r.入力条件 !== '表示専用');
    check(fields.length,req.要件ID+' 入力制約の対象項目がありません');
    const lengths = digits(req.要求内容);
    if (lengths.length === 1) {
      for (const field of fields)
        check(digits(field.入力条件).includes(lengths[0]),req.要件ID+' 要件と基本設計の桁数不一致');
    }
  }
  if (!data.design) return;
  for (const field of basic.画面項目) {
    const key = label(field.画面名,field.項目ID);
    const detail = details.get(key);
    if (field.入力条件 === '表示専用') {
      check(!detail,key+' 表示専用項目に入力検証があります');
      continue;
    }
    check(detail,key+' 入力検証がありません');
    check(field.入力条件 === detail.必須条件と検証規則,key+' 入力条件と検証規則が不一致です');
    const lengths = digits(field.入力条件);
    if (lengths.length === 1) {
      for (const text of [detail.型と桁数,detail.エラー表示])
        check(digits(text).every(n=>n === lengths[0]),key+' 詳細設計の桁数不一致');
    }
  }
  const expected = new Map();
  for (const row of data.design.受入観点) {
    const key = label(row.要件ID,row.ケース);
    check(!expected.has(key),key+' 受入観点が重複しています');
    expected.set(key,row.期待結果);
  }
  if (!data.test) return;
  const covered = new Set();
  for (const row of data.test.テストケース) {
    const key = label(row.要件ID,row.観点);
    check(expected.has(key),key+' 対応する受入観点がありません');
    const [result,...method] = row.期待結果と確認方法.split('\n確認方法：');
    check(result === expected.get(key) && method.length <= 1 && method.every(s=>s.trim()),
      key+' テスト期待結果が受入観点と不一致です');
    covered.add(key);
  }
  for (const key of expected.keys()) check(covered.has(key),key+' テストケースがありません');
}

export function compare(before, after, stages) {
  check(before.feature === after.feature,'異なる機能を比較できません');
  check(same(before.history, after.history.slice(0,before.history.length)),'既存の変更履歴を変更できません');
  const changes = [];
  for (const stage of stages) {
    if (!before[stage] && !after[stage]) continue;
    check(after[stage],stage+' 既存工程が削除されています');
    if (before.reviews[stage]?.照合値 === after.reviews[stage].照合値) continue;
    if (before[stage]) check(!before.history.some(h=>h.版 === after.reviews[stage].版),
      stage+' 変更時は新版と承認記録を追加してください');
    changes.push(stage);
  }
  return changes;
}
