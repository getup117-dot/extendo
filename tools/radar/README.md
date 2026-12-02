# Beybe Radar（/radar/）

- 公開ファイル：`public/radar/`（入口 index.html、ビルド不要）
- 接続設定：`public/radar/config.js`（previewOnly / supabaseUrl / supabasePublicKey）
- DB設定：`schema.sql` を Supabase の SQL Editor で実行（通報・管理者・招待制向けの追加分を含む）
- GPT（Codex）からの引き継ぎ文書：`README_GPT引き継ぎ.md`
- `work/` はGPT版の自動テスト。元の配置（beyspot/ が隣にある構成）を前提にしているため、実行するときはその形に置き直す

決めたこと（2026-11-19）
- 公開先はエクステン堂の /radar/、招待制（Supabase Auth で新規登録を停止し、招待メールで追加）
- 位置共有はGPT版のまま（共有中はGPSで自動更新、最大6時間、概略約500m／詳細）
- 3人から通報で自動非表示。管理者は profiles.is_admin = true
- 旧「ベイ出没マップ」（/bey/）はRadarの本番接続後に置きかえ
- （同日変更）招待制はやめて全員公開に。ログインはニックネーム入力＋Supabaseの匿名ログイン（Allow anonymous sign-ins をON）。メールは予備（画面からは外した）。Xログインは見送り
- Supabase プロジェクト：beybe-radar（ref ulnuwlvayctgvifnacwt、Tokyo）。X の Callback URL は https://ulnuwlvayctgvifnacwt.supabase.co/auth/v1/callback

追加（2026-11-20）
- 出没エリア（期限なし・1人3か所・よくいる曜日時間帯つき・30日更新がないと薄く表示）、対戦記録（相手がOKで確定。未登録の相手はメモ）、名前の後ろの#4ケタ番号
- DB：`schema_areas_battles.sql` を SQL Editor で実行。未実行のあいだは、これらの機能だけ画面から隠れる（ほかは今まで通り動く）

追加（2026-12-02）
- たまり場：出没エリアが2人以上重なる場所（同じ店名、または150m以内）を1つの吹き出しピンにまとめる。アイコンは整列して重ね、6人まで表示、7人以上は5人＋「+N」。今週の予定（行くかも・出没予定）があればオレンジ、なければ出没エリアの紫。自分が常連なら紺のふちどり
- タップで常連・いまいる人・今週の予定・最近このへんに来た人（traces）を表示
- 「行くかも」（今日〜6日後の曜日ボタン）は `schema_spots.sql` の実行が必要。未実行のあいだはボタンが出ないだけ
