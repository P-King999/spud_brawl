# 对局日志

这里是开发期的真实试玩反馈，跟着代码一起进仓库，方便大家看到"这个游戏是怎么被调出来的"。

## 文件说明

| 文件 | 内容 |
| --- | --- |
| `feedback.jsonl` | **当前活跃**的日志，你在本地玩会自动往这里追加 |
| `round1-archive.jsonl` | 第 1 轮试玩（v0.2~v0.4） |
| `round2-archive.jsonl` | 第 2 轮试玩（v0.5） |
| `round3-pre.jsonl` | 第 3 轮试玩（v0.6~v0.7） |
| `round4-tests.jsonl` | 开发自检跑出来的数据 |

## 每行长什么样

```json
{"ts":"2026-11-30T08:22:14.710Z","runId":1,"stage":1,"wave":1,"build":"v0.7",
 "type":"wave-review","charLevel":1,"kills":17,"escaped":3,"dmgTaken":24,"hpPct":91,
 "weapons":2,"slots":3,"rating":4,"tags":["很爽"],"text":"这波怪有点多","lastWave":false,
 "syn":["blade"],"weaponLv":"knife2,pistol1","comboBest":31}
```

`type` 有这些：`run-start` / `level-start` / `enemy-intro` / `buy` / `buy-undo` /
`upgrade-pick` / `weapon-merge` / `wave-review` / `death` / `death-review` /
`level-clear` / `run-win` / `special-wave`。

## 你怎么贡献日志

**方式 A（最简单）**：游戏里按 `Esc` 暂停 → **导出反馈** → 得到一个
`spud-feedback-*.jsonl` → 发给作者。

**方式 B（本地跑服务端）**：
```powershell
node server.js
# 打开 http://127.0.0.1:7788/ 玩，日志会实时写进 logs/feedback.jsonl
```

**方式 C（提 PR）**：把 `logs/feedback.jsonl` 覆盖进去，提个 PR 说清楚你玩了什么。

## 这些数据用来干什么

- 看**每波评分曲线**判断难度是不是爬得太快
- 看 `kills` 和 `escaped` 判断怪是不是"打不完只能躲"
- 看 `weaponLv` / `syn` 判断 build 走得顺不顺
- 看 `death` 的 `killer` 判断哪个怪最容易杀人
