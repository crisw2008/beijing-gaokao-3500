# 词库来源、核对记录与勘误

核对日期：2026-12-17（北京时间）。

本仓库包含三份词库数据：

| 身份 | 词库 | 文件 | 条数 |
| --- | --- | --- | --- |
| 学习者 | 高考英语 | `public/data/words.json` | 4,206（3,761 单词 + 445 短语） |
| 管理员 | CET-4 英语 | `public/data/cet4.json` | 6,110（6,105 单词 + 5 短语） |
| 管理员 | 日语 N5–N4 | `public/data/jlpt-n5n4.json` | 1,303（全部为词条，可拼写） |

学习者的高考词库内容未作改动。

## 管理员 CET-4 英语

### 来源

- 词表骨架：全国大学英语四、六级考试大纲（2016 年修订版）CET-4 词表，使用 [BlueBirdBack/cet-4-6](https://github.com/BlueBirdBack/cet-4-6)（MIT）的提取文件。
- 空格、斜线变体和词头交叉检查：[JavaProgrammerLB/cet-word-list](https://github.com/JavaProgrammerLB/cet-word-list)（MIT）。
- 中文释义和音标：[ECDICT](https://github.com/skywind3000/ECDICT)（MIT）。
- 与高考词库重合的 3,225 条词条，优先沿用本仓库已审核高考词库的释义、音标和大小写规则；其余 2,868 条使用 ECDICT，17 条按词典信息人工补录。
- 现有高考词库的历史来源（ECDICT、Qwerty Learner GaoKao_3500 等）沿用仓库原有说明；Qwerty Learner 仓库许可为 GPL-3.0。仅作个人学习用途。

### 核对与处理

- 原始 CET-4 提取行 6,190 行；按精确大小写词头合并重复行、拆分斜线变体，最终 6,110 条。保留 `March`/`march`、`May`/`may` 等大小写不同的独立词条。
- 斜线变体只保留真实的拼写/词形替代；`enquire`、`enquiry`、`gaol` 与对应变体合并，不再单列。`ensure`/`insure`、`petrol`/`gasoline`、`tire`/`tyre` 等独立词保留，不互相作为拼写替代。
- 修正 OCR/抽取造成的连写和错拼：
  - `accordingto` → `according to`；`oughtto` → `ought to`；`owingto` → `owing to`
  - `babyboom`/`babyboomer` → `baby boom`/`baby boomer`
  - `dependencedependable` → `dependence` + `dependable`
  - `reformationreformist` → `reformation` + `reformist`
  - `fiarly` → `fairly`
  - `Celsius/celcius` → `Celsius`（去掉拼错的 `celcius`，采用 `celsius` 作为小写拼写）
  - `honorary/honourary` → `honorary`（去掉 `honourary`）
  - `instalation/installation` → `installation`（去掉 `instalation`）
  - `summarize/summrise` → `summarize`（采用 `summarise`）
  - `cigaret/cigarette` → 主词 `cigarette`，保留 `cigaret` 变体
  - `microwavable` 保留，补充有效变体 `microwaveable`
- 清理 ECDICT 释义中的 DOS 命令说明和 `[计]`、`[医]`、`[经]` 等域标签；没有通用义项时才保留域内义项。
- 人工补录/订正了 17 条容易受源数据影响或缺少对应词条的词：
  `a`、`am`、`app`、`Bible`、`china`、`core`、`creator`、`Medicare`、`mister`、`Olympiad`、`Olympic`、`Olympics`、`gray`、`saint`、`Thanksgiving`、`baby boomer`、`résumé`。
- 特别保留小写 `china` 的“瓷器”义项，不把大写专名 `China` 的“中国”义项混入；`Olympic`/`Olympics`/`gray` 等易混淆释义已人工订正。
- 35 个专有名词/缩写按原文大小写区分；其余词条不区分大小写。释义字段中的换行、音标和别名样式与现有词库一致。

## 管理员日语 N5–N4

### 来源

- N5/N4 分级与词条入口：[OpenJLPT](https://github.com/evanclan/openjlpt)（CC BY-SA 4.0；其 NOTICE 列出 [Jonathan Waller's JLPT Resources](https://www.tanos.co.uk/jlpt/)、JMdict、KANJIDIC2、Tatoeba 等上游来源和许可）。
- 中文释义、词性、读音和标准词形：[firavoyage/_anki-jlpt-decks](https://github.com/firavoyage/_anki-jlpt-decks) 的 NEW-JLPT 词库（CC BY-NC 4.0，作者 egg rolls）。
- 备选/核对：[Japanese-Chinese-thesaurus](https://github.com/lxl66566/Japanese-Chinese-thesaurus)（Unlicense）、[JMdict](https://www.edrdg.org/jmdict/j_jmdict.html)（CC BY-SA 4.0）。
- 本词库供家庭个人非商业学习使用。若需再分发，请分别遵守上述上游许可，并保留本文件的署名与许可说明。

### 核对与处理

- OpenJLPT N5/N4 原始条目 1,304 条；合并同词同义的 `明日` 后为 1,303 条。最终分布：N5 673、N4 629、N5/N4 1 条（合并项）。
- 逐条匹配中文词库中的读音、词性、辞书形和中文释义，再以 JMdict 校验。最终无条目缺少 JMdict 对应；纯动词及带动词词性的条目在 JMdict 中均有动词义项。
- 所有标注为动词/サ变动词的条目使用辞书形，不出现 `ます`/`ました`/`ません` 等活用形；`する` 动词按标准 `する` 形呈现（复核时对 `する`/`と` 结尾的全形做了去后缀基础形匹配）。固定寒暄语和成句（如 `いただきます`）保留原形，但不作为动词词性条目。
- 修正了 OpenJLPT/中文词库中的同音误配：
  - `せっけん`：源数据误作「節倹（economy）」，按 N5 原意改为「肥皂」；词条显示为 `せっけん`，并列出 `石鹸`。
  - `しかる`：源数据误作「然る（a particular）」，按 N4 动词改为 `叱る`，释义为“批评，训斥”。
  - `どうも`：补充“谢谢”的感谢义项，并订正词性为 `感・副`。
  - `ください`：把不准确的补助动词标注改为固定表达 `成句`。
  - `ノート`、`プール`、`つまらない` 等词性按 N5 词义订正；`ごらんになる`、`役に立つ` 的词性按固定表达/动词形式订正。
- 没有合适来源的 33 条词由人工补录，另有 9 处词性/释义订正（`meta` 中共记 42 项人工修正）。修正的类型和重点条目记录在 `meta.audit.notes`；逐条词头、读音、词性、释义、`forms`、`note`、`sourceNo` 保存在词库 JSON 的 `words` 中。
- 同字异读词保留读音区分：`開く（あく）`、`開く（ひらく）`、`空く（あく）`、`空く（すく）`；同词同义的 `明日`（あした/あす）合并为一条。显示词带括号读音时，`answer` 仍保留基础写法。
- 排序为 N5 区段在前、N4 区段在后，区段内固定乱序；不使用五十音顺序。学习顺序写入每条的 `order`，决定计划与预览顺序；正式检测和组内巩固会在此基础上独立随机打乱。

### 许可见证

- OpenJLPT 数据集及代码：CC BY-SA 4.0。其 N5–N1 分级及英文释义引自 Jonathan Waller's JLPT Resources（CC BY）；本词库的中文释义源为 firavoyage NEW-JLPT（CC BY-NC 4.0）。本文件保留上游项目名称与链接。
- firavoyage NEW-JLPT：CC BY-NC 4.0，作者 egg rolls，非商业使用。
- Japanese-Chinese-thesaurus：Unlicense。
- JMdict：Electronic Dictionary Research and Development Group（EDRDG），CC BY-SA 4.0。

## 验证记录（本次发布）

- 数据测试：`tests/banks.test.ts` 校验三份词库的数量、字段、唯一 id、顺序、大小写规则、人工勘误和动词词形；`tests/profileStoreBanks.test.ts` 校验按词库隔离的 scope、writerId 和日志路径前缀。
- 类型检查：`tsc --noEmit` 通过。
- 单元测试：57 项全部通过。
- 浏览器验证（模拟 GitHub API，不触碰真实存档仓库）：
  - 管理员可在首页切换 CET-4 ↔ 日语 N5–N4；切换后计划、进度和设置分别加载，刷新后保持所选词库。
  - 管理员旧高考存档日志中的设置不会出现在 CET-4/日语 store；按词库设置的 writerId 写入各自日志。
  - 学习者的首页不显示词库选择器，只请求 `data/words.json`，不请求 CET-4/日语数据；旧版高考学习流程（预览 → 正式题）回归通过。
  - 日语假名题面：完成新词预览后的首道正式题显示假名读音（不显示汉字原词），并显示“只显示假名”的说明；单元测试覆盖假名题面、假名选项、同音词提示和回忆题使用提示后的自评降级。
  - 每日最低 15 个：低于 15 的设置会被钳制为 15；新生成的计划目标最低为 15（词库不足时取剩余全部）。
  - 继续学习：在完成 15 个新词的模拟存档中，首页显示“继续学习”并进入 5 个新词的加练预览；完成一组加练后，学习小结仍可继续下一组；加练词写入 `extra-new` 轮次且不改变原计划进度。
  - 新词顺序随机化：加练组 5 个新词的检测顺序与预览顺序不同（浏览器实测预览为 `card→Moslem→nearly→widespread→ambulance`，检测已重新排序）；单元测试验证计划分组的组序与组内词序均打乱、同一日期/计划可复现，组内巩固的 `roundId` 仍使用原始分组号。
  - 日语假名视觉：模拟浏览器中预览词卡的原词与假名读音计算样式一致（字号 64px、颜色 `rgb(35, 40, 37)`、字重 600、同一日文字体、同一行高）；预览、词卡和作答后词条回顾均使用该规则。
  - 切屏统计：模拟页面进入后台后追加 `focus.lost`、立即上传并计入管理员当日次数；首页离开学习界面后隐藏不会新增事件；真实数据核对显示当日首次客观正确率与“错词本”标签是两套口径。
  - 发布考试：管理员在浏览器中选择词条、题型和是否重考后发布；学习者在首页看到考试，分别验证了看词选义、看义选词、独立拼写三种题型，提交后成绩和逐题答案进入 `test.submitted`；管理员可查看多次提交的最近/最高成绩和每次逐题结果。手机宽度 390px 下无横向溢出。
  - 出题范围：用只读的真实学习记录模拟管理员，按日期 2026-12-17 取全部得到 34 个词，同日随机抽取 5 个为其中不重复子集；所有已学词为 45 个，随机抽 3 个；历史任意答错词池为 4 个（包括两个已经恢复、当前不在错词本的旧错词），随机抽 2 个；发布事件保存出题范围、词池数量与确定的选中词表。
  - 管理页折叠：模拟真实学习者日志时，“当日作答过的词”默认不渲染词条列表，按钮显示词数；点击后展开，再点击收起，手机宽度下无横向溢出。
  - 切屏和考试均不改变 FSRS、错词本、掌握度或每日学习统计；考试事件由独立的派生逻辑聚合。
- 没有使用真实 GitHub 存档仓库运行破坏性测试；真实仓库中已有的学习者/管理员旧日志保持原样。

## 已知限制

- CET-4 词库采用 2016 年官方大纲词表，包含基础词与派生词；因此许多词也与高考词库重合，但它是独立词库，不再读取管理员旧的高考存档。
- 日语 N5/N4 分级采用 OpenJLPT 的近似分级，不是 JLPT 官方逐次考试报名或出题范围。
- 部分 ECDICT 释义包含大量近义词或旧式义项；已清理明显的 DOS/域内说明，但未逐条改写为单一高频释义。
- 本次数据构建使用一次性脚本与以上测试验证，原始 PDF/CSV/词库文件未收入公开代码仓库；如需复现，可按本文件来源重新下载并对照 `meta` 与测试断言。
