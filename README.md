# loilonote-web — ロイロノート・スクール Web版 操作スキル

Claude などの AI エージェントが、ブラウザ操作ツール（Claude in Chrome、Antigravity のブラウザ操作など）を使って、[ロイロノート・スクール](https://n.loilo.tv/) の Web版（https://loilonote.app/ ）を操作するための **スキル** です。

> 本リポジトリは有志による非公式のものです。株式会社LoiLo とは関係ありません。「ロイロノート」は同社の商標です。

![このスキルだけで組み立てた授業案プロット図の見本](docs/sample-plot.jpg)

上の図は、スキルに入っている補助スクリプトだけで組み立てた見本です（カード 54 枚、画像 4 枚、カードの中のカードは 4 階層）。内容は架空の授業案です。

## できること

- 授業・ノートを開く、ノートを作る
- カードを作る、文字を書く・書き換える、色や文字の大きさを整える
- カードの位置と大きさを数値で正確に揃える、揃っているかを点検する
- カードの中にカードを入れる（何階層でも）、画像（その場で描いた図解など）を入れる
- 授業案プロット図を一から組み立てる／既にあるテンプレートに書き込む
- 資料箱の閲覧・取り出し・保存、提出箱の確認、「送る」・タイムラインの確認

児童生徒に届く操作や取り消せない操作（提出、送る、回答の共有、削除など）は、利用者がはっきり頼んだときだけ行うよう、スキルの最初に安全ルールを定めています。

## しくみ

ロイロノートの Web版はカードを canvas に描きますが、キーボード操作・読み上げ用に「カードの一覧」をページの中に持っています。補助スクリプト `LN` はこれを読んで、カードの種類・文字・入れ子の関係・正確な位置を数値で取り出し、動かすときだけ画面へ操作を送ります。そのため、スクリーンショットを見て座標を測る方法より速く、ずれません。ページ内で JavaScript を実行できないエージェント向けに、キーボードとマウスだけで行う手順も載せています。

## ファイル構成

```
loilonote-web/
  SKILL.md                       … スキル本体（手順）
  scripts/loilo-helpers.js       … 補助スクリプト LN（説明つきの元ファイル）
  scripts/loilo-helpers.min.js   … その短縮版（tools/build.mjs が作る）
tools/build.mjs                  … 短縮版を作り、SKILL.md の「入れ方」の欄を更新する
docs/sample-plot.jpg             … 見本の画像
```

`SKILL.md` だけを入れた場合、補助スクリプトは初回にこのリポジトリから取り込みます（2 回目からはブラウザに残したものを使います）。

## インストール

### Claude（claude.ai / デスクトップアプリ）

1. このリポジトリの `loilonote-web` フォルダを ZIP にまとめます（ZIP の中に `loilonote-web/SKILL.md` が入る形）。
   ```sh
   git clone https://github.com/aretarumakan/loilonote-web-tera.git
   cd loilonote-web-tera
   zip -r loilonote-web.zip loilonote-web
   ```
2. Claude の「設定」→「機能（Capabilities）」→「スキル」で ZIP をアップロードします。
   詳しくは公式ヘルプ「[Use skills in Claude](https://support.claude.com/en/articles/12512180-use-skills-in-claude)」を参照してください。

### Claude Code

```sh
git clone https://github.com/aretarumakan/loilonote-web-tera.git
mkdir -p ~/.claude/skills
cp -r loilonote-web-tera/loilonote-web ~/.claude/skills/
```

プロジェクト単位で使う場合は、`<プロジェクト>/.claude/skills/` にコピーします。

### そのほかのエージェント（Antigravity など）

`loilonote-web/SKILL.md` を、そのエージェントの指示書・ルール・スキルの置き場所に入れてください。ブラウザを操作でき、できればページ内で JavaScript を実行できることが条件です。

### 更新

リポジトリを `git pull` して、上と同じ手順で入れ直してください（claude.ai では古いスキルを削除してから再アップロード）。

## 使い方

ロイロノートの Web版にログインしたブラウザをエージェントが操作できる状態で、次のように頼みます。

- 「ロイロノートで○○の授業のノートを開いて」
- 「このノートに、5 年理科『もののとけ方』の授業案をプロット図で作って」
- 「このプロット図の展開 3 の説明を、図解入りで分かりやすくして」
- 「このノートのカードの位置と大きさを揃えて」

ログインはご自身で行ってください。スキルはパスワードを入力しません。

## ブラウザに残るもの

補助スクリプトは、次の 2 つをロイロノートのサイトの保存領域に置きます。どちらもブラウザの中だけにあり、外へは送りません。消したいときは、ブラウザの開発者ツールで削除してください。

- `localStorage` の `LN_SRC` … 補助スクリプトの本文（次回、入れ直さずに済ませるため）
- `sessionStorage` の `LN_CREATED` … 補助スクリプトで作ったカードの id の控え（自分で作ったカードだけを削除できるようにするため）

## 確認した環境

2026年12月、先生アカウント、Mac の Chrome、Claude in Chrome。Windows・Chromebook では、キーの割り当てが公式の説明どおり（Ctrl）なら動くはずですが、未確認です。画面は更新で変わることがあります。

## コントリビュート

手順の誤りや新しい操作の追加など、改善を歓迎します。詳しくは [CONTRIBUTING.md](CONTRIBUTING.md) を参照してください。

## ライセンス

[MIT License](LICENSE)
