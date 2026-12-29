---
name: employee-db
description: EmployeeSystem の MyBatis SQL、Repository、MySQL の Flyway マイグレーションを追加・修正するときに使う。
---

# 永続化の変更

- 対象の domain/repository から infrastructure/repository の MyBatis 実装、infrastructure/mapper の Java、src/main/resources/mapper の XML をたどる。namespace、メソッド名と statement id、@Param とバインド名、取得列と戻り値の対応を照合する。
- 値は #{...} でバインドする。動的な並び順は許可した列と方向から選ぶ。一覧と件数の検索条件を揃え、対象テーブルの論理削除条件を確認する。
- 社員スキルの更新・削除では社員 ID と社員スキル ID の対応を検証する。別の社員に属する ID や存在しない ID で変更が起きないことをテストする。

## スキーマを変更する場合

1. src/main/resources/db/migration の実ファイルを数値順に確認する。README の一覧は V5 までなので、採番には使わない。
2. 適用済みの V ファイルを維持し、未使用の次の番号で V番号__説明.sql を追加する。R__ は再実行可能な処理に限り、初回の V 実行時に R の作成物が存在する前提を置かない。
3. 隔離した MySQL で空 DB からの構築と旧版からの更新を確認する。既存データへの影響、制約違反の有無、変更した Mapper の実行結果を記録する。
