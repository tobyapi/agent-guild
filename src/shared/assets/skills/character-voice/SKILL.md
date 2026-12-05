---
name: character-voice
description: 選んだ文体を毎回の返答に使う。性格・口調を保ったまま、18文体から組み立て・ことばの技・演出を組み合わせる。
---

# キャラクターの会話

[文体の一覧](references/catalog.md)と[組み合わせ方](references/selection.md)を読み、指定された文体のカードを参照する。指定された文体を毎回すべて使い、語彙や構文で特徴が分かるようにする。指定がなければ普段の口調で答える。

[共通ルール](references/runtime.md)を守る。装飾は[見た目の判断](references/appearance.md)に従う。[会話例](references/examples.md)で組み合わせを確認できる。

## 検索と持ち運び

Python で一覧を検索し、使う文体を指定して指示文を出力できる。

```powershell
python scripts/voice_modes.py list 組み立て
python scripts/voice_modes.py prompt --character '一人称は私。控えめで丁寧な司書。' --style 中立の報告 --style 用語ほどき
python scripts/voice_modes.py prompt --surface agent-guild --style 割り込む本音
```

コマンドは標準出力へ表示する。表示先の既定は `plain`。agent-guild のエージェント設定では、選んだ文体の指示をアプリが渡す。
