# 照片笔记库格式

**版本: 2.1**

这是一份自包含的照片笔记库格式说明。照片和视频本身不必保存在这个目录中；
目录保存每个媒体文件的身份、人工分组关系，以及围绕它们写下的文字。所有权威
记录都是 UTF-8 纯文本，可以脱离 Noter 软件阅读。

版本 2.1 明确 UTC 创建时间规则，同时保留不带偏移量的 `taken_at_local` 来表达
未知时区的拍摄墙上时间。bindings 与 exports 只作为未来格式说明，不代表相关
功能已经实现。

---

## 一、MVP 目录

```text
SCHEMA.md          当前库采用的格式说明
notes/             笔记正文，每个 Markdown 文件一条笔记
media/             媒体身份记录，每个 YAML 文件一个资产
stacks/            人工媒体分组，每个 YAML 文件一个分组
albums/            有序相册，每个 YAML 文件一个相册
collisions.csv     媒体编号前缀碰撞记录，通常只有表头
```

这些文件是长期保存的数据。媒体原文件可以位于任意只读来源中，不属于本格式。
哈希计算缓存和“来源路径到媒体编号”的索引位于库外的 `/cache`，不是权威资料；
删除缓存后应能从媒体字节和本库记录重建。

第一次执行非 dry-run 扫描时，如果库根目录没有 `SCHEMA.md`，扫描器写入它。
dry-run 不写任何文件。扫描器绝不覆盖已有的 `SCHEMA.md`；格式升级必须显式进行。

---

## 二、通用约定

- 编码是 UTF-8，无 BOM。
- 换行是 LF（`\n`）。
- 文件名等于记录的 `id`，扩展名除外。
- YAML 字段未注明必需时均可省略；省略和空值不是同一件事。
- Noter 生成的时刻一律是 RFC 3339 UTC，并显式写 `+00:00`，例如
  `2026-07-31T08:15:00+00:00`。
- `taken_at_local` 是上一条规则唯一的例外。它不是绝对时刻，故意不带时差，
  格式为 `YYYY-MM-DDTHH:mm:ss`，并应当作为 YAML 字符串书写。
- 数组顺序在本格式中有意义时会明确说明。

`taken_at_local: "2024-05-01T14:23:11"` 只表示相机表盘显示的墙上时间，
不能当作 UTC，也不能擅自追加 `+00:00`。这项例外消除了旧说明中“所有时间都带
时差”与该字段定义之间的矛盾。

---

## 三、编号

| 前缀 | 对象 | 示例 |
|---|---|---|
| `m_` | 媒体 | `m_1a2b3c4d5e6f7890` |
| `n_` | 笔记 | `n_260731_k3f9xm` |
| `s_` | stack | `s_260731_m2p1qr` |
| `a_` | album | `a_260731_x7bqzn` |
| `e_` | 一条笔记内的 entry | `e_001` |

### 媒体编号

媒体编号为：

```text
m_ + 文件字节 SHA-1 的前 16 位小写十六进制字符
```

完整 40 位 SHA-1 写在媒体记录的 `sha1` 中。编号长度固定。如果两个不同的完整
SHA-1 得到相同的 16 位前缀，后发现的文件不获得该编号，而是写入
`collisions.csv` 等待人工处理。已有媒体编号永不因此改名。

SHA-1 在这里承担稳定身份与历史可重建性，不代表现代密码学安全保证。实现可以
在库外 `/cache` 保存 SHA-1、SHA-256 和文件观察信息以避免重复计算，但缓存不是
身份真相。

### 笔记、stack 与 album 编号

```text
前缀 + YYMMDD + _ + 六个随机字符
```

日期是对象创建时刻的 **UTC 日期**，不是运行扫描器的机器本地日期。这是版本
2.1 相对历史本地日期规则的明确变更。随机字符集为：

```text
0123456789abcdefghjkmnpqrstvwxyz
```

其中不含 `i`、`l`、`o`、`u`，以降低手抄混淆。

### Entry 编号

Entry 编号只在所属笔记内部有效，不是全库 ID。每条笔记都可以有自己的
`e_001`。在同一笔记内从 `e_001` 开始按一递增，不得重复或倒退。

---

## 四、笔记

笔记位于 `notes/<note-id>.md`。文件是 Markdown，开头是 YAML front matter：

```markdown
---
id: n_260731_k3f9xm
title: 京都的雨
created_at: 2026-07-31T08:15:00+00:00
subject: stack:s_260731_m2p1qr
tags:
  - 旅行
---

<!-- entry e_001 2026-07-31T08:15:00+00:00 -->

拍的时候只觉得雨大，后来才发现屋檐的水线正好落在石灯笼上。

![m_1a2b3c4d5e6f7890]({{URL_PREFIX}}/media/m_1a2b3c4d5e6f7890)
```

Front matter 字段：

| 字段 | 必需 | 含义 |
|---|---|---|
| `id` | 是 | 笔记 ID，必须与文件名一致 |
| `title` | 否 | 标题 |
| `created_at` | 是 | UTC 创建时刻，显式 `+00:00` |
| `subject` | 否 | 一个内部引用 |
| `tags` | 否 | 字符串列表 |

正文由 entry 标记分层追加：

```text
<!-- entry e_001 2026-07-31T08:15:00+00:00 -->
```

每个标记包含本笔记内的 entry ID 和写下该段文字的 UTC 时刻。Entry 是作者有意
保留的时间层次，不等同于版本控制历史。同一笔记中 entry ID 递增，时间戳不得
向过去倒退。

### 内部引用

```markdown
[文字](note:n_260731_k3f9xm)
[文字](stack:s_260731_m2p1qr)
[文字](album:a_260731_x7bqzn)
[文字](media:m_1a2b3c4d5e6f7890)
```

`subject` 使用相同的 `type:id` 形式。

### 媒体显示 URL

```markdown
![m_1a2b3c4d5e6f7890]({{URL_PREFIX}}/media/m_1a2b3c4d5e6f7890)
```

本库记录的媒体服务前缀是 `{{URL_PREFIX}}`。它在首次安装本说明时由配置写入，
之后作为明确常量保留。方括号内的媒体 ID 是权威身份；URL 只是可替换的显示
位置。即使 URL 失效，引用仍可机械恢复。

---

## 五、媒体身份记录

媒体记录按 ID 前两位散列字符分目录。例如：

```text
media/1a/m_1a2b3c4d5e6f7890.yaml
```

完整示例：

```yaml
id: m_1a2b3c4d5e6f7890
kind: image
sha1: 1a2b3c4d5e6f7890abcdef1234567890abcdef12
sha256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
byte_size: 4823910
mime: image/x-fuji-raf
original_filename: DSCF1234.RAF
taken_at: 2024-05-01T05:23:11+00:00
width: 6240
height: 4160
camera:
  make: FUJIFILM
  model: X-T5
gps:
  lat: 35.0116
  lon: 135.7681
phash: "f0e1d2c3b4a59687"
siblings:
  - m_9c4e1f70a2b8c3d5
source: local_scan
first_seen_at: 2026-07-31T08:30:00+00:00
```

仅知道相机墙上时间时，使用下面的字段代替 `taken_at`：

```yaml
taken_at_local: "2024-05-01T14:23:11"
```

字段定义：

| 字段 | 含义 |
|---|---|
| `id` | 媒体 ID |
| `kind` | `image`、`video` 或 `motion_photo` |
| `sha1` | 文件字节的完整 40 位 SHA-1 |
| `sha256` | 文件字节的 64 位 SHA-256 |
| `byte_size` | 文件字节数 |
| `mime` | MIME 类型 |
| `original_filename` | 来源文件的原始文件名，不是持久路径 |
| `taken_at` | 已知真实偏移量的拍摄时刻，保留该偏移量 |
| `taken_at_local` | 时区未知的墙上时间，不带时差 |
| `width` / `height` | 像素尺寸 |
| `camera` | 厂牌与型号 |
| `gps` | WGS84 十进制度纬度、经度 |
| `phash` | 可选感知哈希，不承担媒体身份 |
| `siblings` | 同次拍摄机械产生的其他媒体 ID |
| `source` | 建立记录的方法；MVP 值为 `local_scan` |
| `first_seen_at` | 记录首次建立的 UTC 时刻 |

ExifTool 不存在、失败、超时或只返回部分结果时，只要文件可读且哈希成功，仍写入
可由文件本身安全确定的 `id`、`kind`、两种哈希、字节数、MIME、原文件名、来源和
首次发现时间；不得猜造拍摄时间或尺寸。诊断属于扫描报告，不作为虚假元数据写入。
文件读取或哈希失败时不建立媒体记录。

`taken_at` 与 `taken_at_local` 互斥：

- 能确定来源时区时，按文件中记录的真实偏移量写 `taken_at`，不改成猜测的时区。
- 只能确定相机墙上时间时，写不带时差的 `taken_at_local`。
- 两者都不能确定时，两者都省略。文件修改时间不得冒充拍摄时间。

无法建立拍摄日期的扫描结果归入明确的 `unknown` 日期组；这只是扫描展示分组，
不会向媒体 YAML 写入一个虚构日期。

### Siblings

`siblings` 表示一次快门机械产生的不同文件，例如 RAW 与 JPEG。每个文件有自己的
媒体 ID。它不同于人工建立的 stack；不得根据视觉相似性自动把媒体写成 sibling。

### 动态照片

单文件内嵌视频：

```yaml
kind: motion_photo
motion:
  container: embedded
  video_offset: 3812914
  video_length: 1204832
  key_frame_ms: 1500
```

`video_offset` 和 `video_length` 是原文件中的字节范围。二者必须为非负整数且范围
不能超过 `byte_size`。

静态图和视频为两个文件时，静态图记录可以写：

```yaml
kind: motion_photo
motion:
  container: paired
  video_media: m_9c4e1f70a2b8c3d5
  content_identifier: "A1B2C3D4-5E6F"
  key_frame_ms: 1500
```

视频记录可以写：

```yaml
kind: video
motion:
  container: paired
  still_media: m_1a2b3c4d5e6f7890
  content_identifier: "A1B2C3D4-5E6F"
```

视频还可以有 `duration_ms`、`codec` 和 `fps`。

---

## 六、扫描与不变性

扫描开始时先读取 `media/` 下已有 YAML。有效记录是已有身份的权威来源：

- 已有 ID 和完整哈希匹配时复用记录。
- 内容与含义未改变时，记录必须保持字节不变；不得只为字段排序、格式化、刷新
  观察时间或更换序列化器而重写。
- 不静默修复、替换或改写无效记录；扫描报告错误，等待人工处理。
- Noter 对来源媒体只读，不移动、不删除、不改写来源文件。

不同来源路径具有完全相同的文件字节时，它们共享一个媒体 ID 和一个 YAML 记录。
来源选择采用 stable-first：缓存来源索引中已有的关联优先；没有已有关系时，按
规范化路径确定性排序后的第一项优先。其他路径是同内容别名，不得取代稳定的第一
来源。

来源索引与哈希缓存放在库外 `/cache`。来源索引用于快速定位字节和跳过明确未变
的文件，但不能覆盖内容哈希或已有 YAML 所证明的身份。缓存丢失不损害库。

---

## 七、Stacks 与 Albums

### Stack

```yaml
id: s_260731_m2p1qr
title: 石灯笼三连拍
created_at: 2026-07-31T08:30:00+00:00
cover: m_1a2b3c4d5e6f7890
members:
  - m_1a2b3c4d5e6f7890
  - m_3f8e2c91d0a4b6e8
```

`members` 必须包含至少两个**不同的**媒体 ID，顺序有意义，不得重复。`title` 可
省略。`cover` 必须存在且是 `members` 中的一项。`created_at` 是 UTC。

### Album

```yaml
id: a_260731_x7bqzn
title: 2024 京都
description: |
  春天那次，五天。
created_at: 2026-07-31T08:40:00+00:00
members:
  - type: media
    id: m_1a2b3c4d5e6f7890
  - type: stack
    id: s_260731_m2p1qr
```

Album 成员有序，只能是 media 或 stack。Album 不得包含另一个 album。`title` 和
`description` 可省略，`created_at` 是 UTC。

---

## 八、碰撞记录

`collisions.csv` 使用 UTF-8、LF 和固定表头：

```csv
media_id,sha1_existing,sha1_incoming,incoming_path,detected_at
```

它只记录 16 位媒体 ID 前缀相同但完整 SHA-1 不同的情况。`detected_at` 是 UTC
`+00:00`。碰撞候选不会自动取得更长 ID，也不会导致已有 ID 改名。

---

## 九、未来格式：Bindings（非 MVP）

Bindings 用于把媒体 ID 对应到外部系统的标识。**版本 2.1 仅保留这一未来扩展点；
MVP 不创建、读取、同步或依赖 `bindings/`，也不承诺任何外部服务集成。**

未来若启用，建议使用按 provider 命名的 CSV，并至少包含：

```csv
media_id,provider,external_id,last_seen_at
```

Binding 是可重建的翻译表，不是媒体身份来源。正文和其他权威记录不得依赖无法从
媒体 ID 推导的外部标识。

---

## 十、未来格式：Exports（非 MVP）

Exports 是便于迁移或离线阅读的派生快照。**版本 2.1 不规定 MVP 必须生成
`exports/`，也不声称存在导出命令、缩略图、动态照片提取或清单实现。**

未来格式若实现，应满足：

- 快照是派生数据，不取代 `notes/`、`media/`、`stacks/`、`albums/`。
- 每个快照包含当时使用的 `SCHEMA.md`。
- 笔记中的 `{{URL_PREFIX}}` 可改写为快照内相对路径。
- 文件清单使用 SHA-256，并明确覆盖范围与路径规范化规则。
- 删除整个 exports 区域不改变权威库的含义。

这些是未来 schema 约束，不是对现有程序行为的陈述。

---

## 十一、从零重建引用

拥有本目录和原媒体字节时，可以不依赖专用软件完成基本恢复：

1. 对文件字节计算 SHA-1。
2. 取前 16 位小写十六进制并加 `m_`，得到媒体 ID。
3. 在 `media/<前两位>/` 查找同名 YAML，核对完整 `sha1` 和 `byte_size`。
4. 在 `notes/`、`stacks/`、`albums/` 中搜索该媒体 ID。
5. 遇到 `{{URL_PREFIX}}` 时，用现有媒体服务前缀或离线相对路径替换它。

来源路径索引、Web 服务、数据库和外部账号都不是理解这些关系的必要条件。

---

## 十二、设计意图摘要

- 媒体 ID 从内容计算，使离线机器对相同字节得到相同身份。
- 文件名等于 ID，使普通目录列表本身就是可读索引。
- 完整 SHA-1 与字节数允许核验短 ID，SHA-256 提供额外完整性摘要。
- UTC `+00:00` 使生成结果不依赖主机时区；`taken_at_local` 明确保留未知时区，
  不把猜测伪装成事实。
- Entry 保留作者追加的时间层次，其 ID 只需在所属笔记内唯一。
- 缓存和未来导出均可重建；纯文本权威记录才是长期格式。
- 没有笔记的媒体是正常情况，不代表资料缺失。
