import assert from 'node:assert/strict';
import path from 'node:path';
import {home,parseJson,readJson,validate,stages,documentFor,markdown} from './model.mjs';
import {writeBook} from './excel.mjs';
import {compare,questions} from './policy.mjs';

export async function test(temp) {
  const data = readJson(path.join(home,'examples/demo-lookup.json'));
  assert.throws(()=>parseJson('{"name":"a","name":"b"}'),/重複/);
  validate(data);
  const first = structuredClone(data);
  for (const s of stages.slice(1)) {
    delete first[s];
    delete first.reviews[s];
  }
  validate(first);
  assert.deepEqual(compare(first,data,stages),stages.slice(1));
  for (const stage of stages) {
    assert.deepEqual(questions(home,stage).map(q=>q.id), data.reviews[stage].回答.map(a=>a.質問ID));
  }
  let negatives = 0;
  function reject(change,reason) {
    const copy = structuredClone(data);
    change(copy);
    assert.throws(()=>validate(copy),reason);
    negatives++;
  }
  reject(d=>d.confirmed=false,/true/);
  reject(d=>delete d.scope,/scope/);
  reject(d=>delete d.design,/design/);
  reject(d=>d.name=' ',/空白/);
  reject(d=>d.requirements.要件一覧[0].要求内容='要確認',/未確定/);
  reject(d=>d.requirements.要件一覧[0].要件ID='R02',/重複/);
  reject(d=>d['basic-design'].画面項目[0].項目ID=1,/文字列/);
  reject(d=>d.design.入力検証[0].項目ID='002',/基本設計/);
  reject(d=>d.design.入力検証[0].要件ID='R01',/要件ID不一致/);
  reject(d=>d.design.処理詳細.pop(),/未対応/);
  reject(d=>d.test.テストケース.pop(),/未対応/);
  reject(d=>d.test.テストケース[0].ケースID='T02',/重複/);
  reject(d=>d.test.テストケース[0].要件ID='R99',/不明/);
  reject(d=>d.test.残課題.push({ケースID:'T77',課題:'問題',対応方針:'修正'}),/不明/);
  reject(d=>d.design.入力検証[0].必須条件と検証規則='必須、半角数字5桁',/検証規則が不一致/);
  reject(d=>d['basic-design'].画面項目[0].入力条件='必須、半角数字5桁',/桁数不一致/);
  reject(d=>d.design.入力検証[0].型と桁数='String 5桁',/桁数不一致/);
  reject(d=>d.test.テストケース[1].期待結果と確認方法='正常に検索できる。',/期待結果が受入観点と不一致/);
  reject(d=>d.design.入力検証=[],/入力検証がありません/);
  reject(d=>d.requirements.決定履歴=[],/決定履歴/);
  reject(d=>d.requirements.決定履歴.pop(),/R02 決定履歴/);
  reject(d=>d.reviews.design.回答.pop(),/未回答 DQ05/);
  reject(d=>d.reviews.design.回答[0].状態='対象外',/DQ01 は必須/);
  reject(d=>d.reviews.design.回答[1].状態='対象外',/DQ02 関連データ/);
  reject(d=>d.reviews.design.回答[3].状態='対象外',/DQ04 関連データ/);
  reject(d=>d.reviews['basic-design'].回答[1].状態='対象外',/BQ02 関連データ/);
  reject(d=>d.reviews['basic-design'].回答[4].状態='対象外',/BQ05 関連データ/);
  reject(d=>d.reviews.test.承認根拠='承認待ち',/承認根拠/);
  reject(d=>d.reviews.requirements.回答[3].回答または対象外理由='なし',/対象外の理由/);
  reject(d=>d.reviews.test.回答.push(d.reviews.test.回答[0]),/質問ID重複/);
  reject(d=>delete d.reviews.design,/承認記録/);
  reject(d=>delete d.reviews.test.承認根拠,/承認根拠/);
  reject(d=>d.reviews.design.承認日='2026-02-30',/承認日/);
  reject(d=>d.design.処理詳細[0].権限と対象='全員',/再確認してください design, test/);
  reject(d=>d.test.テストケース[0].操作手順='番号を変更する。',/再確認してください test/);
  reject(d=>d.reviews.requirements.照合値='記録前',/照合値/);
  reject(d=>d.design.受入観点.push({...d.design.受入観点[1],ケース:'桁超過'}),/テストケースがありません/);
  const next = structuredClone(data);
  next.test.テストケース[0].操作手順='検索欄に001を入力して検索する。';
  const record = () => {
    next.reviews.test.照合値 = validate(next,{recording:true}).test;
    validate(next);
  };
  record();
  assert.throws(()=>compare(data,next,stages),/新版/);
  next.history.push({版:'1.1',変更日:'2026-01-16',変更内容:'操作を明記'});
  Object.assign(next.reviews.test,{版:'1.1',承認日:'2026-01-16',承認根拠:'試験用の変更承認'});
  record();
  assert.deepEqual(compare(data,next,stages),['test']);
  assert.deepEqual(documentFor('design',data),documentFor('design',next));
  assert.throws(()=>compare(data,first,stages),/削除/);
  console.log('JSON validation passed',negatives,'negative cases, review and change checks');
  for (const s of stages) {
    const doc = documentFor(s,data);
    const shuffled = structuredClone(data);
    for (const rows of Object.values(shuffled[s])) {
      for (const [i,row] of rows.entries()) rows[i]=Object.fromEntries(Object.entries(row).reverse());
    }
    const repeat = documentFor(s,shuffled);
    validate(shuffled);
    assert.equal(markdown(doc),markdown(repeat));
    const one = await writeBook(s,doc,path.join(temp,s+'-1.xlsx'),false,path.join(temp,'sample',s));
    const two = await writeBook(s,repeat,path.join(temp,s+'-2.xlsx'),false);
    assert.deepEqual(one,two);
    console.log(s,one.length,'sheets OK');
  }
}
