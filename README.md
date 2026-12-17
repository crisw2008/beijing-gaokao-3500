# 词轴 · 高考英语 / CET-4 / 日语 N5–N4

私人使用的纯文字背词网站：每日计划、间隔复习、错词本、学习统计、管理员查看，以及基于 GitHub 私有仓库的自动存档。

- 在线使用：<https://crisw2008.github.io/beijing-gaokao-3500/>
- 代码仓库：<https://github.com/crisw2008/beijing-gaokao-3500>
- 管理员私有存档：<https://github.com/crisw2008/beijing-gaokao-3500-save-admin>
- 学习者私有存档：<https://github.com/crisw2008/beijing-gaokao-3500-save-learner>

当前版本：v0.2.0。

管理员（哥哥）在首页选择自己的学习词库；学习者（弟弟）继续使用高考英语词库。当前可选的词库：

| 身份 | 词库 | 条数 |
| --- | --- | --- |
| 学习者 | 高考英语 | 4,206（3,761 单词 + 445 短语） |
| 管理员 | CET-4 英语 | 6,110（6,105 单词 + 5 短语） |
| 管理员 | 日语 N5–N4 | 1,303（全部为词条，可拼写） |

> 周测、自定义组卷、音频、额外加练等功能尚未加入。词库来源、许可与核对记录见 [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)。

## 已实现

- 每日按北京时间生成计划：到期复习 + 新词目标。当天的新词会先逐个整体预览一遍（预览不计入 FSRS/掌握度），全部看完后再开始检测，并按每组 5 个做组内巩固。
- FSRS-6 日级排程（`ts-fsrs`），每天每个有效轮次最多更新一次；先复习旧词，再学新词。
- 题型：英译中/日译中选择、中译英/中译日选择、主动回忆自评、独立拼写（日语界面为“书写”）；错题换题型重测；拼写题提供首字母/首字提示并记录是否使用。
- 掌握度 L0–L4：只在证据性作答上计算，最近一次 Again 会重置 L2 以上的累计信息；等级阈值可通过 `src/lib/constants.ts` 复核。
- 学习顺序：固定种子乱序，不是 A–Z；单词和短语混排。管理员日语词库按 N5→N4 分段，段内乱序。
- 词库：搜索、错词本、词条详情、历次作答时间线。词库详情与作答记录会区分英/日语题型名称。
- 统计：掌握度分布、最近 7 天学习、未来 7 天到期、首次客观正确率、独立拼写/书写正确率、FSRS 预计保留率（已标注为模型估计）。
- 管理员：查看学习者的当日记录、词条历史，并调整学习者计划设置。
- 管理员自己的学习词库可在 CET-4 英语与日语 N5–N4 之间切换；每个词库有**独立的计划、设置、进度、掌握度和存档**。切换不会删除另一词库的数据，也不会改动学习者存档。
- 存档：本地 IndexedDB 先写，再按设备追加式事件日志同步到 GitHub；跨设备连接同一存档仓库会拉取合并全部事件。网络失败时保留本地队列，联网后自动重试。
- PWA：可安装到主屏幕，支持离线打开已加载过的界面与词库；GitHub 同步仍需网络。
- 无音频、无连胜/积分/奖励、无公开注册入口。

## 首次连接

1. 分别确认两个私有存档仓库已创建（见上方链接）。不要把它们改成公开仓库。
2. 打开在线地址，选择身份：
   - **弟弟（学习者）**：令牌只需要访问 `beijing-gaokao-3500-save-learner`。
   - **哥哥（管理员）**：令牌需要同时访问两个存档仓库。
3. 在 GitHub 的 [Fine-grained personal access token 创建页](https://github.com/settings/personal-access-tokens/new) 生成令牌：
   - Repository access 选择 **Only select repositories**，勾选当前身份需要的仓库。
   - Repository permissions 中把 **Contents** 设为 **Read and write**。
   - Metadata 只读权限会自动附带。
4. 回到网站，填写 GitHub 用户名（默认 `crisw2008`）、仓库名（默认已填好）和令牌，点击「连接我的存档」。

管理员连接后，首页会出现「学习词库」切换条（CET-4 英语 / 日语 N5–N4），所选词库保存在本设备。学习者首页不显示切换条，只加载高考英语词库。

令牌只保存在当前浏览器，不写入代码仓库；换取设备时，用同一身份和同一个存档仓库重新连接即可恢复进度。网站首次连接会用未引用的 git blob 验证写入权限，不会改动分支内容。

## 本地运行

要求 Node.js 24+ 与 pnpm 11.28.5：

```bash
pnpm install
pnpm dev
```

构建与预览：

```bash
pnpm build
pnpm preview
```

类型检查与单元测试：

```bash
pnpm typecheck
pnpm test
```

当前 48 个单元测试覆盖：掌握度规则与 Again 重置、计划/队列/题型选择、拼写与自评判定、事件派生、GitHub 客户端与连接权限检查、三份词库的数据完整性与勘误、按词库隔离的 scope/writerId/日志前缀，以及管理员词库注册表。测试只覆盖本机逻辑，不依赖真实令牌。

线上版本由 `gh-pages` 分支提供静态构建产物，源码在 `main` 分支。当前发布所用的 GitHub 授权没有 `workflow` scope，无法推送 Actions 工作流，因此采用“本地构建 → 推送 `gh-pages` 分支 → Pages 从分支发布”的方式。以后如果补上带 `workflow` 权限的令牌，可以再启用自动部署。

## 存档模型

- 每条记录都是追加式 JSON 事件：`settings.updated`、`plan.generated`、`answer.recorded`（测试事件类型已经预留）。
- 学习者自己的事件路径保持 `logs/learner-<deviceId>/<YYYY-MM>.json`；管理员查看学习者存档时产生的设置事件仍写入学习者仓库，路径为 `logs/admin-<deviceId>/<YYYY-MM>.json`，与以前一致。
- 管理员自己的学习事件按词库带独立前缀：`logs/admin-cet4-<deviceId>/<YYYY-MM>.json`、`logs/admin-jlpt-n5n4-<deviceId>/<YYYY-MM>.json`。旧高考词库的 `logs/admin-<deviceId>/…` 存档保留在管理员仓库中，但新版不再读取，也不会删除。
- 管理员每个词库的本地 IndexedDB、会话缓存和 writerId 都与词库 id 绑定；某个词库只会拉取其前缀下的日志。管理者查看学习者存档仍使用原来的高考词库，不受管理员当前选择的学习词库影响。
- 只有「新词首次检测、计划内复习首次作答、加练新词」影响 FSRS；组内巩固、纠错重答、测试不会再次更新调度。
- 所有状态（计划进度、到期、等级、错词、统计）都由事件重新推导，不直接信任本地缓存。
- 换设备或清空浏览器后，连接同一个仓库即可从事件日志恢复。不同设备同时离线产生的极少数交叉事件，由每台设备独立的日志文件保存，联网后合并。
- 本方案是“源码公开 + 存档私有”的静态站，不提供服务器端账号/权限隔离。学习者的令牌只授予学习者仓库；管理员令牌可读取两个仓库。

## 词库与审核

数据来源、许可与勘误的详细记录见 [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)。

### 高考英语（学习者，未改动）

- 词表来自指定的 `高考英语词汇3500词精校版-顺序版.pdf`，共 96 页、4223 行原始表格数据。
- 整理结果：**4206 条**，其中 3761 个单词、445 个短语；这是原表实际内容，不是恰好 3500 条。
- 原 PDF 存在错拼、词头与释义错位、跨页合并行、部分音标错位；按 `ECDICT`（MIT）与 `Qwerty Learner GaoKao_3500` 交叉检查，并人工修正。可追溯字段保留在词库 JSON 中：`sourceSeq`、`sourceNo`、`note`、`forms`。
- 音标采用 Qwerty 英式音标优先、ECDICT 兜底的交叉清洗方式；Qwerty 原始数据也存在少量残缺，发现后人工覆盖。
- 这**不是**官方发布的北京高考词汇表；请以学校老师提供的范围为准。

### CET-4 英语（管理员）

- 词表来自《全国大学英语四、六级考试大纲（2016 年修订版）》CET-4 词表（[BlueBirdBack/cet-4-6](https://github.com/BlueBirdBack/cet-4-6) 提取，MIT），并用 [JavaProgrammerLB/cet-word-list](https://github.com/JavaProgrammerLB/cet-word-list) 交叉检查空格与变体。
- 整理结果：**6110 条**，其中 6105 个单词、5 个短语；包含大纲中的基础词与派生词。
- 释义优先沿用与高考词库重合的已审核词条；其余来自 [ECDICT](https://github.com/skywind3000/ECDICT)（MIT），缺来源或容易混淆的词条人工补正。
- 已拆分斜线变体、合并重复提取行，修正 `accordingto`/`babyboom`/`dependencedependable`/`fiarly`/`oughtto`/`owingto`/`reformationreformist` 等 OCR 问题，并清理了抽取期间出现的 `celcius`、`honourary`、`instalation` 等错拼。
- 保留 `March`/`march`、`May`/`may` 为独立词条；小写 `china` 保留“瓷器”义项，不混入大写 `China` 的“中国”义项。
- 管理员旧高考词库不会作为 CET-4 的一部分出现；但 CET-4 大纲自身包含的基础词可能与高考词汇重合。

### 日语 N5–N4（管理员）

- 分级与词条入口使用 [OpenJLPT](https://github.com/evanclan/openjlpt)（CC BY-SA 4.0；N5/N4 分级采用其 Waller 近似列表，并非 JLPT 官方发布）。
- 中文释义、词性、读音和标准词形使用 [firavoyage/_anki-jlpt-decks](https://github.com/firavoyage/_anki-jlpt-decks) 的 NEW-JLPT 词库（CC BY-NC 4.0），并结合 [Japanese-Chinese-thesaurus](https://github.com/lxl66566/Japanese-Chinese-thesaurus)（Unlicense）与 JMdict（CC BY-SA 4.0）核对。
- 整理结果：**1303 条**；N5 673 条、N4 629 条、合并项 1 条。所有动词使用辞书形；全部词条可拼写。
- 修正了 `せっけん`（肥皂）和 `しかる`→`叱る`（批评）两处同音误配，以及 `ください`、`どうも`、`ノート`、`プール`、`つまらない` 等词性/义项问题；同字异读词（`開く`、`空く`）保留读音区分，`明日` 合并。
- 学习顺序按 N5→N4 分段，段内固定乱序。

## 当前限制

- 尚无周测/指定测试、自定义题库、额外加练批次、导入自定义词库、管理员词库的自定义子集。
- 没有服务器端防作弊或测试互斥；测试/计划写入受令牌范围控制，但不依赖后端鉴权。这是已确认的取舍。
- 管理员与学习者两台设备各自保持一个连接；同一浏览器换角色需在「我的」里断开后重新连接。
- 管理员选择的学习词库只在本设备保存；不同设备的当前选择各自独立，但同一存档仓库中的词库日志会合并。
- 管理员首次加载时会请求三份词库（高考英语用于查看学习者，CET-4/日语用于自己的学习）；学习者的页面只请求高考英语。
- 管理员的存档同步需要联网；应用没有实时推送。
- 已有本地 Vitest 单元测试（48 项，全部通过）；尚未接入 GitHub Actions 自动测试/自动部署，当前发布通过手动构建并更新 `gh-pages` 分支完成。
- 日语 N5/N4 分级是近似列表，不是官方考试范围；CET-4 词库包含基础词和派生词，条目数多于“新词”数量。

## 开发

- 技术栈：React 19 + TypeScript 5.9 + Vite 8，`ts-fsrs`、`idb`，纯 CSS。
- 事件、计划、队列与题目逻辑在 `src/lib/`；页面在 `src/pages/`；共享组件在 `src/ui/`。词库注册表与数据加载在 `src/lib/banks.ts`、`src/lib/data.ts`。
- 设计约束：纯文字、无音频、无游戏化；移动端优先；克制动效。
- 数据文件：`public/data/words.json`（高考英语）、`public/data/cet4.json`、`public/data/jlpt-n5n4.json`。新增/调整词库时需同步更新 `src/lib/banks.ts`、`public/sw.js` 的缓存版本与 `tests/banks.test.ts`。
