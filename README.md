# 点字編集ソフト（ver 1.0.0）

日本語の点字文書を作成・編集し、BSE 形式（`.bse`）で書き出すブラウザアプリです。
GitHub Pages でそのまま動きます（サーバー不要。データはブラウザ内に自動保存）。

- **アプリ**: https://drr-materials-dev.github.io/braille-editor-ja/
- **利用マニュアル**: https://drr-materials-dev.github.io/braille-editor-ja/manual.html

仕様は [仕様書.md](仕様書.md) を参照してください。
利用者向けのマニュアルは [manual.html](manual.html)（アプリの「マニュアル」ボタン / F1 で開く）です。テキスト点訳取込のサンプルは [public/samples/sample-kana.txt](public/samples/sample-kana.txt) にあります。

## 実装済み（仕様書の Phase 1〜3）

- 6ビットのマスのデータ構造、NABCC 変換表、`.bse` の読み込み・書き出し（ヘッダー有無を選択可）
- 6点同時押し入力（F D S J K L / Space）、かな入力（数符・外字符・大文字符・濁音符・拗音符・つなぎ符の自動挿入、句読点の後のマスあけ）
- 点字 / カタカナ / 2段併記 の表示切替（数符・外字符などの文脈を解釈して表示）
- 32マス×18行・22行・自由設定、ワードラップ、前置符の直後で切らない禁則、自動改ページ
- 挿入・上書き、改行、強制改ページ、元に戻す・やり直し、JSON 保存（仕様書 2.2 の形式）、テキストファイルの点訳取り込み

## 開発

```sh
npm install
npm run dev      # 開発サーバー
npm test         # 単体テスト（Vitest）
npm run build    # dist/ に出力
```

## GitHub Pages への公開

1. GitHub にリポジトリを作って `main` に push する
2. リポジトリの Settings → Pages → Source を「GitHub Actions」にする
3. `.github/workflows/deploy.yml` がテスト・ビルドして公開する

`vite.config.ts` は `base: './'` なので、リポジトリ名に関係なく動きます。
公開先は https://drr-materials-dev.github.io/braille-editor-ja/ です。

## 版の付け方

版は `package.json` の `version` だけで管理し、ビルド時にアプリの状態表示とマニュアルに埋め込みます。
上げるときは `npm version <版> --no-git-tag-version` で変え、コミット後に `v<版>` のタグを付けます。

## 内部のしくみ

文書は「マス（0〜63）・改行（-1）・改ページ（-2）」が一続きに並んだ列として持ち、
ページと行は表示や書き出しのたびに [src/core/layout.ts](src/core/layout.ts) で割り付けます。
こうすると、途中に挿入・削除しても自動で折り返し・改ページがやり直されます。

| ファイル | 内容 |
| --- | --- |
| `src/core/cell.ts` | マスの値、前置符の定義 |
| `src/core/nabcc.ts` | NABCC 変換表 |
| `src/core/bse.ts` | BSE 入出力 |
| `src/core/kana.ts` | かな・英数字 → 点字 |
| `src/core/reverse.ts` | 点字 → カタカナ（表示用） |
| `src/core/layout.ts` | 行・ページの割り付け、禁則 |
| `src/core/docjson.ts` | JSON 保存形式 |
| `src/main.ts` | 画面とキー操作 |

## 未対応・要確認

- **BSE のヘッダー**: 仕様書の `BSE01 32 18` が、T-Editor など既存ソフトで受け付けられるかは未確認です。実ファイルで確かめるまで、書き出し時にヘッダーを外せるようにしてあります。読み込みはヘッダーの有無どちらにも対応します。
- **特殊音**（ファ・ティ・ウィ など）は未対応です。かな入力では警告を出して飛ばします。6点入力で入れてください。
- かな入力は「書いたとおり」に点字にします。「う」を長音にする（がっこう → ガッコー）、助詞の「は」「へ」を「ワ」「エ」にする、といった点字の表記規則は、入力する人が守る必要があります（自動点訳は Phase 4）。
- BSE を読み込むと、すべての行末が強制改行になります（BSE には折り返し位置の情報がないため）。
- Phase 4（形態素解析による自動点訳）は未着手です。
