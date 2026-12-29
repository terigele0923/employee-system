---
name: employee-mvc
description: EmployeeSystem の Thymeleaf 画面、入力検証、Spring MVC の画面遷移を追加・修正するときに使う。
---

# 画面とフォーム

1. 対象 URL から Controller のメソッド、返却ビュー、src/main/resources/templates の HTML を対応付ける。社員登録なら EmployeeController と employee-new.html を参照する。
2. 入力項目を変える場合は Request のプロパティ、th:object、th:field、エラー表示を揃える。入力値はサーバーでも検証し、@Valid を使う場合は対象引数の直後に BindingResult を置く。
3. 入力エラー時は入力値を保持して同じ画面に戻す。GET で渡す選択肢、ログインユーザー、親レコードなどを再設定する。社員スキル編集では skillOptions と employeeSkillId の欠落に注意する。
4. 更新成功後は遷移先と再読み込み時の二重登録を確認する。共通ヘッダーは fragments/header.html、独自スタイルは static/css/app.css を確認する。
5. 正常送信と入力エラー後の再送信を試す。権限に関わる変更では、対象外ユーザーが URL を直接指定した場合も確認する。
