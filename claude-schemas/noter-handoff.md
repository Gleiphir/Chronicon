# noter · 需求、决定与 MVP 交接文档

**版本**:2.0(取代此前的 1.0 规格文档)
**用途**:交给实现者(人或 agent)构建最小可用版本。
**阅读顺序**:第 1 章是需求与用户的思考(为什么),第 2–7 章是已敲定的契约(是什么),第 8 章是 MVP 范围(先做什么),第 9 章是未来议题(现在不要做)。

> **给实现 agent 的说明**
> 第 2 章的六条原则是全部设计的根,与它们冲突的实现方案一律错误,不要"为了方便"绕过。
> 第 8 章之外的功能**不要实现**,即使你觉得顺手。范围外的东西会引入未定的契约。
> 第 10 章列出了明确否决的设计,这些都是讨论中被否决过的,不要重新引入。
> 第 11 章是实现陷阱,踩了会很痛,建议先读。

---

## 1. 需求与用户的思考

### 1.1 核心动机

用户平时喜欢拍照,希望为照片写下一些东西作为笔记,因为这是宝贵的回忆。

**标注的单位不是"每一张照片"(用户后续澄清)。** 更常见的情况是:五张连拍的小狗照片配一条笔记,记下当时的心情。所以标注的对象是"我当时在看的那一组东西"——可能是一张照片、一个 stack、一个相册,也可能是一条不指向任何具体资产的独立笔记。

三条实现约束由此而来:

- `subject` MUST 支持指向 photo / stack / album 三种类型
- **stack 创建属于核心路径**,因为它是"那五张小狗照片"的自然归宿(见 §8.1)
- **未被任何笔记引用的资产是正常状态,不是缺陷。** UI MUST NOT 出现覆盖率、完成进度、"还有 N 张未标注"这类提示。一个催促用户写满的系统会让人为了消灭红点而写废话,那恰好摧毁了本项目的目的

### 1.2 用户明确提出的需求

**数据长存**
- 希望再过 50 年都能正常读取这些数据
- 因此要用高度通用的标准化格式存储
- 可以用数据库软件,但**不能完全依赖之**,必须允许导出为 CSV 一类的标准化格式

**笔记**
- 支持 Markdown,不需要非常 fancy 的语法
- 笔记能够单独存在并具有它们的 ID
- 笔记之间能互相引用,笔记中也能引用照片和 stack
- 笔记需要历史记录,不是只保存最新一份编辑:一年后看到笔记想记新感想时,可以追加新内容形成 Thread,**"就像在已经写好的文件上贴条那样"**

**照片身份**
- 必须考虑到 host 照片的图床工具可能更换。目前用 immich,但未必一直用
- **认为用 SHA-1 来代表图片的做法是没错的**
- 但每次用完整 SHA-1 作为 ID 太长,并不合适

**组织结构**
- 希望能手动把若干张照片构造为一个 stack,例如多张角度差不多、拍同一个东西的照片
- 希望能把一系列照片和 stack 构建为相册 album
- 现在用 immich 完成类似工作,但**希望存在标准化格式的备份,即使有一天失去 immich,也有足够多的信息来重建所有的 stack 和 album**

**离线工作法**
- 如果照片存在电脑上,希望能在**只读**这些照片的情况下计算 SHA-1,然后写笔记
- 等有了网络,软件联络图床来合并这些笔记

**性能**
- 之前的做法是用 Obsidian 内嵌 immich 链接,导致 Markdown 加载太多图片而卡死
- 希望能 lazy load,最不济也是使用缩略图

**部署**
- self-hosted,用 Docker 拉起,避免环境不一致
- 以一个 Docker compose 拉起,以 WebUI 形式完成(底层是容器内的 CLI 并无问题)

### 1.3 用户在讨论中提出的关键约束与判断

这些是讨论过程中浮现的,同等重要:

**关于易用性(这条改变了整个推进顺序)**
> "如果派生和应用层产生了太多摩擦,导致写笔记自身变成很麻烦的事情,那么真相源本身就会信息不足,一切都无意义。"

用户因此要求:先用现有工具填充真相层,再逐步 perform schema。**能用现成的就用现成的**——就像用 immich 当图床一样。

**关于访问性**
- immich 在**家里的服务器**上,在外面不好访问
- **不想再复制一份 immich**

**关于图片尺寸**
- 缩略图不够回想起当时的情况,但**大图就可以**
- 因此思路是:把原图文件夹(例如当月照片的备份)**只读**挂进 Docker compose,输出文件夹以 rw 挂进去,在输出文件夹自动生成所有映射表
- 回到家里,只要在 WebUI 里按一个键,就能和 immich 以及家里 self-host 的 git 对账

**关于本地服务能看到完整文件**
- 假设所有文本撰写目前都通过 noter 完成,noter 能看到本地完整文件
- 因此视频与 Live Photo 可以访问,即使它们无法生成缩略图

**关于 Obsidian(这条撤回了一个已做的决定)**
> "但是 obsidian 没了有点痛啊。"

用户的方案:照片放本机、原图可直接参考;拉起一个小服务提供**缩略图图床服务**;在 Obsidian 里用**本地 URL** embed 缩略图。这样一方面可以用 Obsidian 或任何第三方 Markdown 编辑器打开文件,另一方面因为"照片-缩略图-ID-本地 URL"是一一对应的映射,不破坏既有约定。

**这个判断是正确的,并且救回了一个重要的架构保障**(见 §2 P3 与 §9.1)。

**关于时间范围与 ID 分配**
- 拉取范围用**指定时间范围**,从持久化文件读取
- Obsidian 侧用 Templater 在文件头插入"日期 + 随机 6 位 ID"即可,noter 自己扫并建立索引;排序之类的可以之后做

---

## 2. 设计原则

冲突时靠前优先。**这六条是不可协商的。**

### P1. 纯文本 vault 是唯一真相源

vault 是 UTF-8 纯文本文件构成的目录,用 git 管版本。它必须在没有本系统任何软件的情况下仍然可读、可理解、可重建。

数据库、索引、缩略图、代理视频、图床绑定全部是**派生物**,可在任意时刻整体删除并重建。

### P2. 身份与地址分离

- **身份**:内容派生,离线可算,永不改变(`m_1a2b3c4d5e6f7890`、SHA-1)
- **地址**:依赖当前宿主,随时可能失效(immich UUID、文件路径)

**正文中 MUST NOT 出现无法从身份推导的地址。**

这条表述是精确化过的。判据不是"是不是 URL",而是**地址能否从身份推导**:

| 形式 | 判定 | 理由 |
|---|---|---|
| `http://noter.internal/media/m_1a2b3c4d5e6f7890` | ✅ 通过 | `URL = f(常量前缀, media_id)`,前缀死了一条 sed 全库可修 |
| `https://immich.home.lan/photos/8f3c9a10-…` | ❌ 不通过 | `UUID ≠ f(sha1)`,是 immich 私有分配的结果,immich 一死映射不可恢复 |

### P3. 捕获格式 = 存储格式

不存在"编辑器格式"与"schema 格式"之间的转换层。你在编辑器里写的文件**就是** vault 文件。任何需要双向转换的设计都是错的——转换会漂移,漂移会丢数据。

**推论(可测试)**:noter MUST NOT 向 vault 写入"人在纯文本编辑器里写不出来"的内容。任何字段,问一句"我能手打出来吗",答不上来就不该存在。

**这条原则的执行者是 Obsidian**。见 §9.1。

### P4. 运输靠 git,不靠网络接口

设备间、离线与在线间的数据传递一律通过 git。原子性、冲突检测、历史、重放由 git 承担。

**精确边界**:被禁止的是"**接收外部数据**并写入 vault 的 HTTP 端点"——那种端点是 git 的替代品,会绕开冲突检测与历史。本地 UI 上用户当场触发的写入不在此列。

| | 允许 | 禁止 |
|---|---|---|
| 数据来源 | 用户在本次会话中当场产生 | 从别的设备或系统运来 |
| 写入路径 | 经由 CLI 命令 | HTTP 层自己写文件 |
| 例子 | 创建 stack、触发 scan | 接收另一台 noter 推来的笔记 |

**工程约束**:凡写 vault 的操作 MUST 存在对应的 CLI 命令(如 `pn stack create`),WebUI 调用它。vault 写入路径全局只有一条,可在 shell 中独立测试,且 WebUI 不具备任何特权。subprocess 或同进程调用同一实现均可。

**修订**:数据子命令(`scan`/`check`/`sync`/`pull`)保持 git-free,以保证纯粹和可测试。git 操作集中在一个**编排层**,它只调用 CLI 和 git,自己不碰文件。

### P5. 单向对账:immich → vault

immich 是可替换的像素供应商。数据只从 immich 流入 vault,**vault 永不写回 immich**。冲突时 vault 获胜,并在报告中列出供人工处理。

代价是 immich 里的 caption 与 vault 正文有少量冗余。这个代价远小于维护双向同步。

### P6. 内容派生 ID 消除合并

photo id 由文件内容派生,不同设备离线状态下对同一张照片必然算出同一个 ID。因此系统中**不存在照片记录的合并逻辑,只存在匹配逻辑**。

**推论一**:任何引入照片 ID 分配协商的设计都是错的。
**推论二**:笔记/stack/album 的 ID 是随机分配、无需协商的,因此**谁生成都等价**——可以下放给 Obsidian 侧的模板。
**推论三**:先写笔记、后接入 immich 是安全的,绑定可以任意时刻回填。这是 §8 的 MVP 边界能成立的原因。

---

## 3. ID 规范

```
media_id := "m_" + lowercase_hex(sha1(file_bytes))[0:16]     → m_1a2b3c4d5e6f7890
note_id  := "n_" + YYMMDD + "_" + rand6                      → n_260729_k3f9xm
stack_id := "s_" + YYMMDD + "_" + rand6
album_id := "a_" + YYMMDD + "_" + rand6
entry_id := "e_" + 3位零填充序号                              → e_001
```

- SHA-1 对象是**原始文件的完整字节流**,不做预处理。十六进制小写,**固定取前 16 位,永不延长**。
- `rand6` 用 Crockford Base32 小写:`0123456789abcdefghjkmnpqrstvwxyz`(排除 i/l/o/u 以免抄错)。6 位 = 30 bit,单日新增 100 条碰撞概率约 5×10⁻⁶。
- `YYMMDD` 为创建当日**本地日期**。日期前缀让文件在任何文件浏览器中天然按时间排序,且人眼可读。
- entry 序号在笔记内单调递增,不复用。

**为什么是 16 位**:64 bit。十万资产碰撞概率约 2.7×10⁻¹⁰,百万资产约 2.7×10⁻⁸,实质上永不发生。12 位(48 bit)在百万级约为 1/550,对一个要活五十年的库不够安全,而代价只有四个字符。

**碰撞处理:MUST NOT 修改任何已有 ID。**

早期方案曾规定"碰撞时把两条记录延长",这是**错误的**:延长一个已写入的 ID 会波及全部正文引用,既违反 P2 的"身份永不改变",也违反"不改写正文"。该规则已废除。

正确做法是把碰撞降级为一个**报告出来的异常**,而非结构性变更:

1. `scan` 写入前检查:目标 media 文件已存在、但其 `sha1` 与当前文件不同 → 判定碰撞
2. 向 `vault/collisions.csv` 追加一行,报 error,**跳过该文件**(它不获得 ID)
3. 交由人工处理

```csv
media_id,sha1_existing,sha1_incoming,incoming_path,detected_at
```

即使真的发生,数据本身没有丢失:两个文件都还在,靠时间、文件名与 EXIF 足以分辨。

**前缀是刻意冗余的**:任何人在任何文本中 grep 到一个 ID,不查文档就知道它是什么。MUST NOT 去掉。

| 前缀 | 指代 |
|---|---|
| `m_` | media —— 一张照片、一段视频或一张动态照片 |
| `n_` | note |
| `s_` | stack |
| `a_` | album |
| `e_` | entry(笔记内部的段落) |

**命名统一为 media,不留别名。** 目录 `media/`、字段 `media_id`、前缀 `m_`、scheme `media:`、路由 `/media/` 全部对应同一个词。早期草案曾用 `photos/` + `p_` + `asset`,已废除——五十年后的读者不该需要知道 photo / asset / media 指的是同一种东西。`a_` 已被 album 占用,这也是 media 成为唯一自洽选择的原因。

**为什么用 SHA-1**:与 immich checksum 兼容便于对账。此处仅作内容标识符,不承担密码学职责。记录中同时存 SHA-256 作为未来迁移的备份指纹。

---

## 4. Vault 契约

```
vault/
  SCHEMA.md                      # 人类可读的格式说明
  notes/
    n_260729_k3f9xm.md
  media/
    1a/m_1a2b3c4d5e6f7890.yaml       # 按 sha1 前两位分片
  stacks/
    s_260729_m2p1qr.yaml
  albums/
    a_251203_x7bqzn.yaml
  bindings/
    immich.csv
  collisions.csv
  exports/
    2026-07-29/
```

**目录名是 `media/` 而不是 `photos/`**,因为它也装视频。

**全局格式规则(MUST)**
- UTF-8 无 BOM;LF 换行;文件末尾一个换行符
- 时间戳一律 ISO 8601 **带 UTC 偏移量**(`2026-07-29T09:00:00+09:00`)。MUST NOT 使用不带偏移量的本地时间
- YAML 用 block style,不用锚点/引用;键序固定,保证 git diff 稳定

### 4.1 `notes/{note_id}.md`

```markdown
---
id: n_260729_k3f9xm
title: 京都的雨
created_at: 2024-05-02T21:10:00+09:00
subject: media:m_1a2b3c4d5e6f7890
tags:
  - 旅行
---

<!-- entry e_001 2024-05-02T21:10:00+09:00 -->

拍的时候只觉得雨大,后来才发现屋檐的水线正好落在石灯笼上。

![m_1a2b3c4d5e6f7890](http://noter.internal/media/m_1a2b3c4d5e6f7890)

<!-- entry e_002 2026-07-29T09:00:00+09:00 -->

两年后重看,才想起那天其实是临时改的行程。参见 [那次旅行](note:n_250612_a4tzpw)。
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | MUST | 与文件名(去扩展名)一致 |
| `title` | MUST | 可为空串,键必须存在 |
| `created_at` | MUST | 等于 `e_001` 的时间戳 |
| `subject` | MAY | 该笔记的主对象,单个引用 |
| `tags` | MAY | 缺省视为空数组 |

MUST NOT 出现:immich UUID、修改时间(git 承担)、派生的引用列表。

**Entry 分隔符**:`^<!-- entry (e_\d{3}) (\S+) -->$`,独占一行,前后各一空行。用 HTML 注释形式——渲染结果中不可见、源码人眼可读、任何解析器易匹配。

- 第一个 entry 标记之前 MUST NOT 有正文(front matter 除外)
- 序号 MUST 单调递增,时间戳 MUST 单调不减
- entry 正文为标准 CommonMark

**语义**:entry 是**语义追加**("在写好的纸上贴条"),不是版本历史。版本历史由 git 承担。两者刻意分开。

### 4.2 `media/{shard}/{media_id}.yaml`

```yaml
id: m_1a2b3c4d5e6f7890
kind: image                      # image | video | motion_photo
sha1: 1a2b3c4d5e6f7890abcdef1234567890abcdef12
sha256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
byte_size: 4823910
mime: image/x-fuji-raf
original_filename: DSCF1234.RAF
taken_at: 2024-05-01T14:23:11+09:00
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
source: local_scan               # local_scan | immich
first_seen_at: 2026-07-29T10:00:00+09:00
```

视频额外字段:`duration_ms`、`codec`、`fps`。

**时区:MUST NOT 伪造偏移量。**

EXIF 的 `DateTimeOriginal` 通常不带时区,只有存在 `OffsetTimeOriginal` 时才知道真实偏移。因此用**两个不同的字段名**承载不同的可信度:

| 字段 | 何时写 | 形态 |
|---|---|---|
| `taken_at` | **仅当能确定真实 UTC 偏移量** | `2024-05-01T14:23:11+09:00` |
| `taken_at_local` | 偏移量未知时 | `"2024-05-01T14:23:11"`(无偏移量,加引号) |

- 两者 MUST NOT 同时出现
- MUST NOT 用配置的默认时区、系统时区或 UTC 去补一个偏移量
- 因此 `config.yaml` 中 **MUST NOT** 存在 `default_timezone` 之类的字段

**理由**:补上去的偏移量与真实的偏移量在文件里长得一模一样,五十年后无人能分辨哪些是真的、哪些是猜的。**伪造的数据比缺失的数据危险得多**,而这正是本项目要防的失败模式。字段名本身承载了可信度差异——读到 `taken_at_local` 就知道它不是一个绝对时刻,不需要查任何文档。

§4 那条"全部时间戳带偏移量"因此靠**省略**而非伪造来维持:`taken_at` 只要存在就必然可信。

排序上没有实质损失:个人相册绝大多数照片在一两个时区内拍摄,按墙上时间排序往往比按绝对时刻更符合直觉。

**MUST NOT** 包含 immich UUID、URL、笔记引用、"原图是否在本机"。最后一项是地址属性且每月都变,属于派生索引。

记录一经写入视为**不可变**。补全空字段是允许的例外,但 `id`/`sha1`/`byte_size` MUST NOT 变更。

**`siblings` 与 `stack` 的区别(重要)**

| | 性质 | 由谁建立 |
|---|---|---|
| `siblings` | **机械关系**:相机产生的 RAW+JPEG、HEIC+MOV、边车文件 | `scan` 自动检测 |
| `stack` | **编辑关系**:你选的,同一对象的多角度 | 用户手动 |

把机械关系塞进 stack 会污染精心策划的分组。二者 MUST 分离。

配对键:RAW+JPEG 用 `(目录 + 主文件名 + DateTimeOriginal + 机身)`。**MUST NOT 只靠文件名**——重命名一次就散了。检测不到就不配,留给人工。

动态照片的配对**不走 `siblings`**,见 §4.2.1。

### 4.2.1 动态照片(motion photo)

这是一大块,且有两种**结构完全不同**的形态。混为一谈会出错。

| | Apple Live Photo | Google / Samsung Motion Photo |
|---|---|---|
| 文件数 | **2**(HEIC/JPEG + MOV) | **1**(JPEG/HEIC 尾部追加 MP4) |
| SHA-1 | 两个 | **一个** |
| 本系统的 media 数 | **2**,静图为主 | **1** |
| 配对/定位方式 | EXIF `ContentIdentifier`(Apple 在两个文件里都写) | XMP `Container:Directory` 声明偏移与长度(旧版用 `GCamera:MicroVideoOffset`) |

**单文件形态 MUST 只产生一个 media。** 字节是一份,SHA-1 是一份,ID 就必须是一份——这是 P6 强制的,不是选择。把它拆成两个 media 是错误实现。

**配对形态产生两个 media,静图为 primary。** 笔记的 `subject` 指向静图。

不复用 `siblings` 的理由:动态照片的关系**有方向**(静图是主)且**携带额外数据**(关键帧时间点、字节偏移),而 `siblings` 是无方向的平等关系。

**单文件形态**:

```yaml
id: m_1a2b3c4d5e6f7890
kind: motion_photo
motion:
  container: embedded
  video_offset: 3812914          # MP4 在本文件中的字节偏移
  video_length: 1204832
  key_frame_ms: 1500             # 静图对应视频中的时间点,可缺省
```

**配对形态 · 静图那一半**:

```yaml
id: m_1a2b3c4d5e6f7890
kind: motion_photo
motion:
  container: paired
  video_media: m_9c4e1f70a2b8c3d5
  content_identifier: "A1B2C3D4-5E6F-..."
  key_frame_ms: 1500
```

**配对形态 · 视频那一半**:

```yaml
id: m_9c4e1f70a2b8c3d5
kind: video
motion:
  container: paired
  still_media: m_1a2b3c4d5e6f7890
  content_identifier: "A1B2C3D4-5E6F-..."
```

**缩略图**:动态照片是最容易的情况——静图本身就是缩略图,不需要抽帧。配对形态的 MOV 那一半,其派生图 SHOULD 直接复用静图的,而不是从视频抽帧。

**脆弱性(必须知道)**:单文件形态的运动部分极易丢失——任何重新保存(包括很多图片工具的"另存")都会丢掉尾部的 MP4,而 **SHA-1 随之改变,ID 也随之改变**。因此:

- `/originals` 的 `:ro` 挂载在这里是关键防线,不是形式
- MUST NOT 让本系统或任何工具改写这类文件
- **冷归档时 MUST 把内嵌视频抽出来单独存一份**(`exports/.../motion/m_x.mp4`),不能指望五十年后的人知道 XMP container 规范

好消息:即使运动部分丢失,静图部分在任何图片查看器里仍然正常打开——尾部的 MP4 会被忽略。**静图是无条件安全的,运动部分需要主动保护。**

**immich 侧的模型差异**:immich 通常把 Live Photo 表示为"一个 media + 一个 `livePhotoVideoId`",与本系统的两 media 模型不同。`sync` 必须显式做这个映射,不能假定一一对应。

### 4.3 `stacks/{id}.yaml` / `albums/{id}.yaml`

```yaml
id: s_260729_m2p1qr
title: 石灯笼 三连拍
created_at: 2026-07-29T10:00:00+09:00
cover: m_1a2b3c4d5e6f7890
members:
  - m_1a2b3c4d5e6f7890
  - m_3f8e2c91d0a4b6e8
```

```yaml
id: a_251203_x7bqzn
title: 2024 京都
description: |
  春天那次,五天。
created_at: 2025-12-03T20:00:00+09:00
members:
  - type: media
    id: m_1a2b3c4d5e6f7890
  - type: stack
    id: s_260729_m2p1qr
```

- `members` 有序,顺序有意义
- stack 的 `cover` MUST 在 `members` 中
- album **MUST NOT 嵌套 album**。组合层级只有两级,这是刻意的简化

### 4.4 `bindings/immich.csv`

```csv
media_id,immich_uuid,immich_server_id,last_seen_at
```

**特殊地位**:唯一一个"派生但必须长期保留"的文件。它是 UUID → media_id 的**翻译词典**。

它能从 immich 重建——**前提是 immich 还活着**。因此:MUST 进 git;MUST NOT 被任何清理逻辑删除;**计划离开 immich 前 MUST 确保它是最新的**。

### 4.5 派生 / 非派生一览

| 路径 | 性质 | 进 git | 可删除重建 |
|---|---|---|---|
| `notes/` `media/` `stacks/` `albums/` `collisions.csv` | 真相 | 是 | 否 |
| `bindings/immich.csv` | 派生,长期保留 | 是 | 仅当 immich 在线 |
| `exports/` | 派生 | 是 | 是 |
| `/cache` 全部内容 | 派生 | 否 | 是 |
| `/state` | 机器状态 | 否 | 是 |

### 4.6 `SCHEMA.md`(不要跳过)

vault 中 MUST 存在一份人类可读的格式说明,不引用任何外部文档。

**读者是五十年后的人,可能没有本系统的任何软件。** MUST 说明:每个目录放什么、每个字段什么意思、ID 怎么构成、entry 分隔符怎么解析、时间戳格式、编码约定、URL 前缀常量是什么。

一份没有 schema 说明的 CSV 与乱码无异。`check` MUST 在它缺失时报错。

---

## 5. 引用与嵌入契约

### 5.1 非嵌入引用:URI scheme

```markdown
[那次旅行](note:n_250612_a4tzpw)
[这组片子](stack:s_260729_m2p1qr)
[相册](album:a_251203_x7bqzn)
```

合法 scheme:`note:` `media:` `stack:` `album:`。选它而非 `[[wikilink]]`:合法 CommonMark,任何渲染器都能显示,类型显式,不依赖私有方言。

### 5.2 嵌入:本地图片服务 URL

```markdown
![m_1a2b3c4d5e6f7890](http://noter.internal/media/m_1a2b3c4d5e6f7890)
```

**alt 文本 MUST 恰好等于 media_id**,不含其它内容。看着冗余,但这是双保险:
- URL 前缀哪天全废了,一条正则扫 alt 就能恢复全部引用关系
- 服务没起来时,Obsidian 显示的坏图占位符上写着 media_id 而不是 `?`,降级得体面

**MUST NOT 在 alt 中写入类型、标题或任何描述性文字。** 类型由缩略图上的角标承载(§6.4),那是派生的、不会过期的;写进正文的类型信息一旦需要修正,就变成了被禁止的"改写正文"。

解析器 MUST 优先从 alt 提取 id,URL 仅作回退。二者不一致时 `check` MUST 报错。

**URL 前缀是记录在案的常量**,写进 SCHEMA.md,并提供 `pn rewrite-prefix --from --to --dry-run`。这让前缀从"隐藏依赖"变成"显式的、可机械改写的参数"——这正是它与 immich URL 的根本区别。

**MUST NOT 把端口写进正文。** `http://noter.internal/media/m_x` 里唯一的变量是主机名,而主机名在 DNS/hosts 层,改它不需要碰 vault 一个字节。一旦写进 `:8080`,端口就成了正文里的硬编码,哪天 8080 被占就要全库 sed。

### 5.3 引用关系是派生的

`check` 从正文提取全部引用生成 `exports/links.csv`。MUST NOT 手写进 front matter。

---

## 6. 部署契约

### 6.1 Docker Compose

```yaml
services:
  proxy:
    image: caddy:2-alpine
    restart: unless-stopped
    ports:
      - "127.0.0.1:80:80"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro

  noter:
    image: noter:latest
    restart: unless-stopped
    user: "${UID}:${GID}"
    volumes:
      - ${ORIGINALS_PATH}:/originals:ro
      - ${VAULT_PATH}:/vault
      - ${CACHE_PATH}:/cache
      - ${STATE_PATH}:/state
      - ./config.yaml:/config/config.yaml:ro
    environment:
      - IMMICH_BASE_URL=${IMMICH_BASE_URL}
      - IMMICH_API_KEY=${IMMICH_API_KEY}
```

Caddyfile:

```
http://noter.internal {
  reverse_proxy noter:8080
}
```

**一份 compose,两个 `.env`**(家里 / 外面),跑的是同一个镜像、同一套代码路径。immich 能不能连上是运行时条件,不是配置分支——这样不存在两套逻辑,只存在一个按钮能不能按。

### 6.2 各项决定的理由

**Caddy 而不是直接 publish 端口**:noter 本身不暴露端口;端口彻底从正文里消失;以后加认证/https/其它服务都在这一层;缓存头集中管理。

**`/originals` 挂父目录,不挂当月目录**:挂 `~/PhotoBackup` 而不是 `~/PhotoBackup/2026-07`,让 `scan` 递归。否则每个月都要改 compose,这种摩擦会让你哪个月就忘了。

**`:ro` 是内核强制的**:"MUST NOT 修改用户原始照片"这条从代码里的承诺变成了内核保证。这是这个方案很实在的附加价值。

**vault 与 cache 分开挂**:物理上可以是同一块盘的两个子目录,但分开之后,"`/vault` 要备份,`/cache` 随便删"是一句不需要思考的话。合成一个"输出目录"迟早会让你把几 GB 缓存一起备份走,更糟的是有一天犹豫"这个目录能不能删"。

**`restart: unless-stopped`**:Obsidian 里的图片渲染依赖这个服务常驻,它不能是一个需要手动启动的东西。

**`user: "${UID}:${GID}"`**:否则容器写出的 vault 文件属主是 root,你在宿主机上用 Obsidian 打开就踩权限。

### 6.3 主机名解析

`/etc/hosts` 只做**主机名 → IP**,语法里没有端口的位置——但 URL 可以带端口,hosts 也不限于 `127.0.0.1`。既然如此就干掉端口(见 §5.2)。

- 笔记本:`127.0.0.1 noter.internal`
- 家里那台:`192.168.1.10 noter.internal`
- 跨设备(手机上也要看图):Tailscale + MagicDNS,或 Tailscale Serve

**同一个 URL 在不同设备解析到不同地方。** 注意这在架构上的含义:**DNS 就是那个"身份 → 地址"的解析层**,由操作系统免费提供,不需要你实现。

`.internal` 是 ICANN 正式保留给私有网络的顶级域,不会哪天变成真域名。**别用 `.local`**——那是 mDNS 的地盘,在 macOS 上会有奇怪的解析行为。

### 6.4 图片服务契约

| 路由 | 返回 |
|---|---|
| `GET /media/{id}` | 默认尺寸(512px 长边) |
| `GET /media/{id}?size=preview` | 2048px |
| `GET /media/{id}?size=full` | 原图(仅当原图在 `/originals` 中可得) |

- **`Cache-Control: public, max-age=31536000, immutable`**。内容派生的 ID 永远指向同一份字节,所以这是无条件安全的。Obsidian 只请求一次,之后全走本地缓存——**这才是真正解决"加载太多图片卡死"的机制**,不是靠图小
- 默认给小尺寸,让最常见的情况保持最短
- 视频返回**海报帧**或 3–5 帧拼成的 contact strip,于是同一个语法在 Obsidian 里也渲染成图,视频不再不可见
- **类型角标 MUST 烧进返回的图像**:`video` 叠播放三角,`motion_photo` 叠 LIVE 圆环,`image` 不叠。适用于默认尺寸与 `preview`,**不适用于 `full`**(它返回原始文件)

**为什么角标是正确的载体**:用户在 Obsidian 里看到的是一排缩略图,分不清哪个是视频。而 `media:` scheme 只出现在**链接**里、不出现在 **embed** 里,所以把类型编进 scheme 解决不了这个问题。角标则:

- **是派生的,永不过期**。`kind` 的推断会随实现改进而变化(典型例子:内嵌 MP4 的 JPEG 起初被判为 `image`,XMP 解析改进后改判 `motion_photo`)。若 kind 写进正文,这次修正就成了"必须改写正文",而那是被明令禁止的。烧进缩略图只需清 cache
- **在任何渲染器里都有效**,包括冷归档里那份自包含的副本,包括五十年后。一个播放三角比 `video:` 这个词更不需要解释
- 只绑回环 / Tailscale,不暴露到公网

---

## 7. 组件与工作流

| 组件 | 需要网络 | 角色 |
|---|---|---|
| `pn scan` | 否 | **主路径**:扫 `/originals`,算哈希,建 media 记录,生成派生图 |
| `pn check` | 否 | 校验 + 修复 + 生成派生文件。可在任何地点跑 |
| `pn sync` | immich | 对账:回填 binding、导入 description 与结构 |
| `pn pull` | immich | **回填**:只用于本机没有原图的老照片 |
| WebUI | 否 | vault 的只读消费者 + 选片器 + CLI 编排层 |

四个子命令 MUST 在**同一代码库**,共享 ID 算法、配置解析、schema 定义。独立脚本必然漂移。

### 7.1 为什么 `scan` 是主路径而 `pull` 是回填

用户把原图只读挂进容器这个决定,改变了架构重心:

| | 原方案 | 现方案 |
|---|---|---|
| 主路径 | `pull`(从 immich 拉低清印样) | `scan`(从本地原图建档) |
| 预览来源 | immich 二次转码 | 本地原图,质量高一档 |
| SHA-1 | 解码 immich 的 base64 checksum | 直接从原始字节算 |
| checksum 编码理解错误的风险 | 需要专门设校验点防住 | **风险直接消失** |
| tier1/tier2 分档 | 必需(带宽体积受限) | 不再需要 |

**附带收益**:上个月的原图卸载后,生成的 2048px preview 留在 cache 里不删。于是 cache 自然积累成一份"从原图出发、全高清"的历史印样——比从 immich 拉的质量高一个档次。

### 7.2 "一个键"的序列

```
1. pn check                  ← 先确认本地干净,脏的话立刻停
2. git pull --rebase         ← 冲突即停,绝不自动解决
3. pn sync                   ← 联 immich
4. pn check --export
5. git add -A && git commit
6. git push
```

- 任一步失败即停,WebUI 显示停在哪一步、为什么、需要人做什么
- MUST 可以安全地重复按(每步幂等),MUST 有 dry-run 预览
- **绝不静默 merge**。git 存在的意义就是把冲突暴露给人,一个自动吞掉冲突的按钮会让 P4 白设计

### 7.3 Obsidian 侧的分工

Obsidian 是**日常写作路径**,不是应急路径。分工:

| 事 | 谁做 |
|---|---|
| 写正文、追加 entry | Obsidian(它比你能写的编辑器好) |
| 新建笔记 + 插 ID | Obsidian 的 Templater 模板(日期 + rand6) |
| 补全 front matter、按 ID 重命名文件 | `pn check --fix` |
| **浏览照片 → 点选 → 复制 embed 片段** | **noter WebUI(只有它能做)** |

**文件名 MUST 等于 ID。** Templater 建出来的文件叫什么都行,`check --fix` 负责改名(git 会识别为 rename,历史不断)。

理由不是整洁,是**你不在 noter 里的时候**:文件名叫 `京都的雨.md` 时,你没法从一条 `note:n_260729_k3f9xm` 引用反查到它,除非 grep 全库;文件名是 ID 时,`ls notes/n_260729*` 就找到了。**文件名是免费的索引,而且是唯一一个不依赖任何软件的索引。**

### 7.4 配置与状态分离

```
config.yaml    ← 人手写,机器只读。immich 地址、时间范围、扫描目录、尺寸档
state/         ← 机器写,人不读。哈希缓存、已拉取记录、last_sync_at
```

- 实现 MUST NOT 写入 `config.yaml`。否则你手写的注释和格式会被覆盖,git diff 会被机器噪音淹没
- 密钥 MUST NOT 出现在配置文件里,只走环境变量
- `state/` 整体可删除,删除后自动重建(代价是全量重扫),MUST NOT 需要人工干预
- `state/` MUST NOT 进 git(设备特定)

---

## 8. MVP 范围

### 8.1 做什么

**目标**:能用 Obsidian 为本机原图写笔记,图片正常显示,产物落在正确的 schema 里。

1. **Docker compose**:Caddy + noter 两个服务,按 §6.1
2. **`pn scan`**:递归扫 `/originals` → SHA-1/SHA-256 → 派生 media_id → 写 `media/*.yaml` → 生成 512px 与 2048px 派生图进 `/cache`
   - 只读打开源文件,不写不改不动 mtime
   - 哈希缓存(§11)
   - `siblings` 自动检测
3. **图片服务** `/media/{id}`:按 §6.4,含 immutable 缓存头、视频海报帧
4. **WebUI 最小四件**:
   - 按日期浏览已建档资产的网格(懒加载 + 虚拟滚动)
   - 多选 → **复制 embed 片段到剪贴板**
   - 多选 → **创建 stack**(选封面、排顺序、写标题)。骑在多选之上,几乎免费,而它是"那五张小狗照片"的自然归宿
   - 手动触发"重新扫描"的按钮
5. **`pn check`**:实现 §8.3 的规则子集,`--fix` 支持补全 front matter 与按 ID 重命名
6. **Obsidian 侧**:一个 Templater 模板(front matter + `e_001` 标记),外加一个追加 entry 的快捷键
7. **`vault/SCHEMA.md`** 初稿

### 8.2 不做什么(重要)

以下**全部推迟**,不要顺手实现:

- `pn sync` 与任何 immich 调用
- `pn pull`
- git 编排与"一个键"
- `exports/` 冷归档
- WebUI 内的笔记编辑器(Obsidian 已经够好)
- 全文搜索、反向链接、SQLite 索引
- album 的创建界面(stack 在范围内,album 不在)
- 视频转码代理
- 认证

**为什么这个边界是安全的**:因为 media_id 由 SHA-1 派生(P6 推论三),**先写几个月笔记、之后再接入 immich 完全无损**——`sync` 届时按 SHA-1 自动认领,补上 UUID,不产生重复记录,没有任何合并动作。这是整套设计最大的一次回报。

### 8.3 MVP 阶段的 `check` 规则

| 码 | 规则 |
|---|---|
| E001 | front matter 的 `id` 与文件名一致(`--fix` 可重命名) |
| E002 | media 的 `id` 与文件名一致且位于正确分片目录 |
| E004 | 全局 ID 唯一 |
| E005 | ID 符合 §3 的格式与前缀 |
| E006 | `SCHEMA.md` 存在且非空 |
| E010 | front matter 含全部必填字段(`--fix` 可补) |
| E011 | 至少一个 entry 标记,且第一个标记前无正文(`--fix` 可补) |
| E012 | entry 序号严格单调递增 |
| E013 | entry 时间戳单调不减 |
| E014 | `created_at` == `e_001` 的时间戳 |
| E015 | 全部 `taken_at` / `created_at` / entry 时间戳带 UTC 偏移量;`taken_at_local` 则必须**不带** |
| E020 | `note:`/`stack:`/`album:` 引用的目标存在 |
| E021 | `media:` 引用与 embed 的 alt 指向的 media 存在 |
| E022 | embed 的 alt 恰好等于一个合法 media_id |
| E023 | embed 的 alt 与 URL 中的 id 一致 |
| E025 | `subject` 指向的对象存在(可为 photo / stack / album) |
| E030 | stack 的 `cover` 在 `members` 中 |
| E031 | stack 成员全部存在 |
| E040 | `sha1` 为 40 位小写 hex |
| E041 | `media_id` 与 `sha1` 前 16 位一致 |
| E042 | `taken_at` 与 `taken_at_local` 未同时出现 |
| E060 | 全部文件 UTF-8 无 BOM |
| E061 | 换行为 LF |
| W024 | embed 的派生图文件不存在(尚未 scan 或 cache 被清空,不阻塞) |
| W062 | YAML 键序不符合规范顺序 |

**关于 E003**:stack 的 `id` 与文件名一致。

> **修订记录**:本表在 stack 创建尚未进入 MVP 范围时写就,曾遗漏 E003 / E014 / E025 / E030 / E031 / E061 / W024 / W062。stack 创建提进 MVP(§8.1)后已补齐。**本表是 check 规则的唯一权威**,实现任务书与之一致。

**`--fix` 白名单**(MUST NOT 超出):补齐 entry 序号与时间戳、规范化 front matter 键序与时间戳格式、补插 `e_001` 标记、按 ID 重命名笔记与 stack 文件、修正 media 分片位置、CRLF 转 LF、重排 YAML 键序。

MUST NOT 删除内容、MUST NOT 改写正文、MUST NOT 猜测缺失的 ID。

### 8.4 MVP 验收

1. **Round-trip 无损**:读入整个 vault 再原样写回,`git diff` 为空。这是后续一切的前提
2. **幂等**:`scan` 跑两次,第二次零写入且显著更快
3. **只读保证**:`scan` 前后 `/originals` 的 mtime 与内容不变
4. **Obsidian 可用**:在 Obsidian 里打开笔记,图片正常显示;停掉 noter 后,正文仍能正常阅读和编辑(只是图变占位符)
5. **纯文本可读**:关掉 noter,只用 `less` 和 `grep`,能找到并读完一条笔记
6. **`check --fix` 无副作用**:对已合规的 vault 产生零 diff
7. **每条 check 规则**都有一个会触发它的最小样例和一个不触发的对照样例

第 4、5 条是在验证 P1 和 P3,不是可选项。

---

## 9. 已识别的风险与保障

### 9.1 Obsidian 是 P3 的执行者(最重要的一条)

格式的私有化是**渐进的、无声的**:今天加一个只有 noter 认识的字段,明天加一个二进制块,三年后你发现 vault 只是一堆伪装成 Markdown 的私有数据。

用户坚持保留 Obsidian 的决定,让这件事在**每天的使用中被自动检测**——如果 vault 在 Obsidian 里不能正常打开和编辑,你立刻就知道了。

**依赖纪律的保障会腐烂,由日常使用强制的保障不会。** 这是保留 Obsidian 最大的价值,超过便利性。

推论:如果哪天你发现只有自己的 WebUI 能读懂 vault,说明格式已经悄悄私有化了,而这正是整个设计要防的东西。

### 9.2 并发编辑(MVP 就要处理)

Obsidian 和 noter 会写同一个文件,家里和笔记本可能各跑一个 noter,浏览器可能开多个标签页。

**乐观并发控制是必需的,不是建议**:noter 打开笔记时记下 `mtime + content hash`,保存时先校验没变;变了就拒绝保存并展示差异,**MUST NOT 覆盖**。

### 9.3 移动端捕获缺口

"在电车上只有手机、突然想起点什么"是真实存在的捕获时刻,而且往往是最值得记的那种。MVP 不解决,但**显式接受为已知限制**而不是默默漏掉。

将来的解法很轻:一个 `inbox.md`,用任何方式同步进来,noter 启动时把里面的段落转成待归档的 entry。

### 9.4 离开 immich 前必须完成迁移

`bindings/immich.csv` 只能在 immich 在线时重建。**迁移必须发生在离开 immich 之前,不是之后。** 否则你会有一堆指向已死 UUID 的记录。

---

## 10. 明确否决的设计

以下在讨论中被逐一否决,MUST NOT 重新引入:

1. 数据库当真相源、文件当导出
2. 任何**接收外部数据**并写入 vault 的 HTTP 端点(本地 UI 经 CLI 触发的写入不在此列,见 P4)
3. "编辑器格式"与"schema 格式"之间的转换层
4. 双向同步(vault → immich 的任何写操作)
5. 正文中出现 immich UUID,或任何无法从身份推导的地址
6. 正文中出现端口号
7. 需要中心分配的 photo id
8. 修改用户原始照片文件的任何操作
9. 把机器状态写进 `config.yaml`
10. 数据子命令内部执行 git 操作
11. 自动解决 git 冲突的按钮
12. album 嵌套 album
13. 把 RAW+JPEG、Live Photo 这类机械关系塞进用户手建的 stack
14. 依赖 inotify 做文件变更检测
15. 在 vault 内放缩略图目录(Obsidian 会索引它,几万个图片文件又把你带回卡顿;而 `.` 开头的目录 Obsidian 完全忽略,不能用)

---

## 11. 实现陷阱

**哈希缓存是可用性前提,不是优化。** 每次启动重新哈希 30GB RAW 不可接受。`cache/hashes.db`,键为 `(path, size, mtime, inode)` → `sha1, sha256`。没有它,每次"重新扫描"都卡几分钟,用户就不会用它了。

**RAW 不要解码。** libvips 不认 RAF/CR3/ARW。正确做法是 `exiftool -b -PreviewImage` 把相机嵌进去的全尺寸 JPEG 抠出来,再用 vips 缩放。快几十倍,而且色彩就是机内 JPEG 的效果——对"回忆当时"这个用途反而更合适。RAF 里嵌的预览通常是全尺寸的。

**别依赖 inotify。** Docker 的 bind mount 在 macOS/Windows 上不传播文件系统事件,监听会**静默失效**。用定时轮询 + 显式的"重新扫描"按钮。

**macOS 上 bind mount I/O 很慢。** 第一次扫几十 GB 会明显慢于原生。确认 Docker Desktop 用 VirtioFS。有哈希缓存后是一次性成本,但要有心理准备。

**原子写。** 写临时文件 → fsync → rename。MUST NOT 就地截断写入。中断后重跑要能继续,不留半个文件。

**时区缺失是最常见的静默错误。** EXIF 的 `DateTimeOriginal` 通常不带时区。优先读 `OffsetTimeOriginal`;缺失时写 `taken_at_local` 而非 `taken_at`,**绝不补一个猜测的偏移量**。见 §4.2。

**exiftool 作为外部进程调用**,不要编译进去。格式覆盖面无可替代,但不该成为编译期依赖。

**视频缩略图别只抽第一帧。** 经常是黑的或没信息量。抽 3–5 帧拼 contact strip,这才是能让人回想起当时的东西。`ffprobe` 顺手给时长、码率、分辨率、编码。

**动态照片先判形态,再决定 ID 数量。** 单文件(Google/Samsung)= 一个 media;配对(Apple)= 两个 media。判错会导致 ID 数量错误,而 ID 一旦写进笔记正文就很难改。检测顺序:先查 XMP 有无 `Container:Directory` / `MicroVideoOffset`(单文件),再查 EXIF 有无 `ContentIdentifier`(配对)。详见 §4.2.1。

**动态照片的运动部分不要碰。** 单文件形态的尾部 MP4 在任何重新保存中都会丢失,SHA-1 随之改变。只读打开,永不改写。

---

## 12. 未来值得讨论的点

按建议的处理顺序:

### 12.1 短期(MVP 之后)

**`pn sync` 的 description 导入策略。** immich 的 description 字段进 media yaml 的只读镜像字段(`field`),还是作为一条标注来源的 entry(`entry`)?建议先用 `field` 跑三个月,若冗余令人困扰再改。

**immich API 参数名核对。** 时间范围过滤的确切参数需按目标版本的 OpenAPI spec 确认。immich 迭代快,该端点历史上变更过(旧的 `GET /api/media` 已废弃,现在用 `POST /api/search/metadata`)。

**immich 的 sidecar 写入。** immich 会把 description/rating/tags 写回照片旁的 `.xmp` 文件,这是极耐久的标准格式,值得开启。注意:如果挂载是只读的,immich 会**静默失败**;存量照片需要工具 backfill。

**stack / album 的创建界面。** immich 里已经有这些,首次可以由 `sync` 单向导入播种;之后 vault 是主,immich 侧变更不再自动覆盖。

**冷归档的自包含化。** 导出时把 URL 重写为相对路径并 materialize 缩略图,让 `exports/2026-07-29/` 双击就能看图、不需要任何服务。日常副本用 URL 图方便,归档副本用相对路径图永恒。

### 12.2 中期

**`m_` 前缀是否改名。** 现在它同时覆盖照片和视频。`m_`(media)更准确,而**现在是唯一免费的时刻**——它会出现在以后写的每一条笔记正文里,以后改的代价是全库重写。倾向保守就留 `m_`,但 SCHEMA.md 里必须写明它覆盖视频。

**视频代理转码。** HEVC/ProRes/10-bit 浏览器放不了,需要 H.264 代理。按需触发(点击才转,转完留 cache),不必预转全库。

**动态照片的播放。** 单文件形态需要按 `video_offset`/`video_length` 切出字节流再喂给播放器;配对形态直接放 MOV。MVP 阶段只显示静图即可,播放推迟。

**冷归档时抽出内嵌视频**(§4.2.1),让归档不依赖 XMP container 规范的知识。

**移动端捕获**(§9.3 的 inbox 方案)。

**全文搜索与反向链接。** SQLite + FTS5,建在 `/cache` 里,可整体删除重建。

**entry 的删除语义。** 当前格式未定义。建议保留标记、清空正文并加注,而非物理删除,但尚未写进不变量。

### 12.3 长期 / 待观察

**多设备常态化并发。** 若出现,可能需要把笔记拆成"一 entry 一文件"以降低冲突粒度。目前假设单人顺序使用,冲突由 git 暴露给人工。

**次级匹配的人工确认流程。** immich 重编码或剥离元数据会导致 SHA-1 变化。此时用 `(taken_at, camera, original_filename, phash)` 做候选匹配,但结果**只能进报告,不能自动写入**,需要一个人工确认的界面。

**照片本体的备份。** 本系统保护的是笔记与关系,不是像素。immich 不是备份。按 3-2-1 存一份原图,vault 里的 sha1 正好用来校验那份备份没有 bit rot。

**offline-kit 作为归档资产。** 若 immich 与原图存储同时损失,cache 里积累的派生图仍保留了"每张照片长什么样"的记录 + 完整笔记 + 完整结构关系。它体积小四个数量级却承载几乎全部语义,值得单独纳入备份策略。

**季度可读性演练。** 关掉 noter,只用 `less` 和 `grep` 读完一条两年前的笔记。有 Obsidian 在,这条的必要性下降,但作为一道额外的保险仍有价值。
