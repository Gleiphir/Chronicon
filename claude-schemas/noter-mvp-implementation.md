# noter MVP · 实现任务书

**读者**:编码 agent。
**配套文档**:`noter-handoff.md`(设计依据与理由)、`SCHEMA.md`(要放进 vault 的说明文件)。
**验收方式**:本任务书完成后,会有另一个 agent 对照 `noter-handoff.md` review 代码是否符合设计意图。

> **这份文档给你"做什么",`noter-handoff.md` 给你"为什么"。**
> 遇到本文档没说清的细节,去 handoff 文档找;两者冲突时,**以 handoff 文档为准**并在报告中指出冲突。
> 遇到 handoff 文档也没覆盖的判断,**停下来提问,不要自行决定**。范围外的自主决定会引入未定契约,review 时会被打回。

---

## 0. 一句话目标

让用户能在 Obsidian 里为本机原图写笔记,图片在编辑器中正常显示,产出的文件落在既定 schema 里。

**不接 immich。不做 git 自动化。不做搜索。** 这三块推迟是有意的,理由见 §7。

---

## 1. 七条不可违反的约束

违反其中任何一条,实现即为错误,不论功能是否可用。

1. **`/originals` 只读。** 不写、不改、不移动、不重命名、不修改 mtime。compose 里挂 `:ro`,代码里也以只读模式打开。
2. **vault 只放纯文本。** UTF-8 无 BOM,LF 换行。不写二进制,不写任何"人在文本编辑器里打不出来"的内容。
3. **派生物只进 `/cache`。** 缩略图、哈希缓存、索引一律在 `/cache`,且必须能被 `rm -rf` 后自动重建。
4. **正文里不写地址,只写身份。** 唯一例外是缩略图 URL,且必须形如 `http://<前缀>/media/<media_id>`,前缀来自配置、不含端口。
5. **照片 ID 由内容派生,不分配。** 见 §3.1。不引入自增、UUID 或任何需要协商的 ID。
6. **原子写。** 临时文件 → fsync → rename。不就地截断。中断后重跑不留半个文件。
7. **不执行 git 命令。** MVP 里 noter 完全不碰 git。
8. **vault 写入只有一条路径。** 凡写 vault 的操作 MUST 存在对应 CLI 命令(创建 stack 即 `pn stack create`),HTTP 层调用它、自身不含写文件逻辑。这样写入路径可在 shell 中独立测试,且 WebUI 不具备任何特权。

---

## 2. 交付物

```
noter/
  docker-compose.yml
  Caddyfile
  .env.example
  config.example.yaml
  README.md                    # 起步步骤:填 .env、compose up、配 hosts、装 Templater 模板
  obsidian/
    templates/new-note.md      # Templater 模板
    templates/append-entry.md
  src/                         # CLI + WebUI 后端 + 前端
  tests/
  fixtures/                    # 测试用的样例照片与样例 vault
```

技术栈自选,但必须满足:CLI 可完全离线运行;不依赖数据库服务;`exiftool` 作为外部进程调用而非编译期依赖;缩略图生成用 libvips 系。

---

## 3. 核心算法

### 3.1 ID 派生

```
media_id = "m_" + hex_lower(sha1(完整文件字节))[0:16]
```

**长度固定 16 位,永不延长。** 延长一个已写入的 ID 会波及全部正文引用,违反"身份永不改变"与"不改写正文"。

碰撞处理(实践中几乎不会发生,64 bit):

1. 写入前检查:目标 media 文件已存在、且其 `sha1` 与当前文件不同 → 判定碰撞
2. 向 `vault/collisions.csv` 追加一行,报 error,**跳过该文件**(不获得 ID),继续处理其余文件
3. **MUST NOT 修改任何已有 ID**

```csv
media_id,sha1_existing,sha1_incoming,incoming_path,detected_at
```

笔记与 stack 的 ID(由 Obsidian 模板或 WebUI 生成):

```
"n_" | "s_"  +  YYMMDD(本地日期)  +  "_"  +  6 位随机
随机字符集:0123456789abcdefghjkmnpqrstvwxyz   (无 i l o u)
```

生成后必须检查同目录无同名文件,冲突则重新生成。

### 3.2 资产类型判定

**顺序很重要,判错会导致 ID 数量错误。**

```
1. 读 XMP。有 Container:Directory 含 MotionPhoto 项,或有 GCamera:MicroVideoOffset
   → kind = motion_photo, motion.container = embedded
   → 记录 video_offset / video_length
   → 这是【一个】media,绝不拆成两个

2. 读 EXIF。有 ContentIdentifier(Apple)
   → 静图侧:kind = motion_photo, motion.container = paired
   → 视频侧:kind = video,  motion.container = paired
   → 这是【两个】media,靠 content_identifier 互指

3. mime 是视频 → kind = video
4. 其余 → kind = image
```

### 3.3 siblings 配对(与动态照片无关)

用于 RAW+JPEG 这类相机产生的机械关系。键:`(所在目录, 主文件名, DateTimeOriginal, camera.make+model)` 全部相同才配对。

**不要只靠文件名。** 检测不到就不配,留空。

### 3.4 派生图生成

| kind | 做法 |
|---|---|
| RAW(RAF/CR3/ARW/DNG…) | `exiftool -b -PreviewImage` 抽出机内 JPEG,再用 vips 缩放。**不要解码 RAW** |
| 普通图片 | vips 直接缩放 |
| `motion_photo` | 用静图部分,**不抽帧** |
| 配对动态照片的视频侧 | 复用其 `still_media` 的派生图,不抽帧 |
| 纯视频 | ffmpeg 抽 3–5 帧横向拼成 contact strip。**不要只抽第一帧**,常常是黑的 |

两档尺寸:长边 512(默认)与 2048。存 `/cache/derived/{shard}/{id}-512.webp` 与 `-2048.jpg`。

**类型角标 MUST 烧进派生图**:

| kind | 角标 |
|---|---|
| `video` | 播放三角 |
| `motion_photo` | LIVE 圆环 |
| `image` | 无 |

用户在 Obsidian 里看到的是一排缩略图,没有角标就分不清哪个是视频。角标是**派生的**,因此 `kind` 判定改进后只需清 cache 重建,**不需要改写任何笔记正文**——把类型写进正文会让这种修正变成禁止的操作。角标不应用于 `?size=full`(它返回原始文件)。

### 3.5 哈希缓存(必需)

`/cache/hashes.db`(SQLite 或等价),键 `(path, size, mtime_ns, inode)` → `sha1, sha256`。

**这不是优化。** 没有它,每次重扫都要重新哈希几十 GB,用户就不会用这个按钮。

---

## 4. CLI:`pn scan`

```
pn scan [--config PATH] [--dry-run] [--json] [-v]
```

**行为**

1. 递归遍历 `scan.sources`(容器内即 `/originals`),按 `scan.extensions` 过滤。
2. 查哈希缓存;未命中则以只读方式读取全文并计算 sha1 + sha256,写回缓存。
3. 派生 `media_id`。若 `vault/media/` 已有该记录 → **跳过,这是常态不是错误**。
4. 用 exiftool 提取元数据,按 §3.2 判定 kind。
5. 写 `vault/media/{shard}/{media_id}.yaml`,`source: local_scan`。`{shard}` = media_id 去掉 `m_` 后的头两个字符。
6. 按 §3.3 回填 `siblings`(双向写入)。
7. 按 §3.4 生成派生图(缺失才生成)。

**YAML 字段与键序**(必须照此顺序写,保证 git diff 稳定):

```
id, kind, sha1, sha256, byte_size, mime, original_filename,
taken_at | taken_at_local,                         # 二选一,见下
width, height, camera{make,model}, gps{lat,lon}, phash,
duration_ms, codec, fps,                          # 仅视频
motion{...},                                       # 仅动态照片,见 handoff §4.2.1
siblings, source, first_seen_at
```

缺失的字段**整个键省略**,不要写 `null` 或空字符串。

**时区处理(重要)**

```
读到 OffsetTimeOriginal  →  写 taken_at: 2024-05-01T14:23:11+09:00
读不到                   →  写 taken_at_local: "2024-05-01T14:23:11"
```

- 二者 MUST NOT 同时出现
- **MUST NOT** 用系统时区、UTC 或任何配置项去补一个猜测的偏移量。补上去的偏移量与真实的在文件里长得一模一样,五十年后无人能分辨——伪造的数据比缺失的数据危险得多
- 因此配置中 **MUST NOT** 存在 `default_timezone` 之类的字段
- 排序时 `taken_at` 用绝对时刻,`taken_at_local` 按朴素字符串比较,混排时以朴素墙上时间为准

**必须满足**

- 幂等:第二次跑零写入且显著更快
- `--dry-run` 不产生任何写入
- 中断后重跑能继续,不留半个文件
- 单个文件失败(损坏、权限、exiftool 报错)记入报告并继续,**不中止整轮**

---

## 5. CLI:`pn check`

```
pn check [--config PATH] [--fix] [--dry-run] [--json]
```

### 5.1 校验规则(MVP 全集)

> handoff §8.3 早期版本曾遗漏其中数条(因为写就时 stack 创建尚未进入 MVP)。**该表已补齐,两份文档现已一致**,以 handoff §8.3 为权威。

| 码 | 规则 | `--fix` |
|---|---|---|
| E001 | 笔记 front matter 的 `id` 与文件名一致 | 按 `id` 重命名文件 |
| E002 | media 的 `id` 与文件名一致且在正确 shard 目录 | 移动到正确目录 |
| E003 | stack 的 `id` 与文件名一致 | 重命名 |
| E004 | 全局 ID 唯一 | — |
| E005 | 所有 ID 符合 §3.1 格式与前缀 | — |
| E006 | `vault/SCHEMA.md` 存在且非空 | — |
| E010 | 笔记 front matter 含 `id` `title` `created_at` | 补 `title: ""`、按 `e_001` 补 `created_at` |
| E011 | 至少一个 entry 标记,且第一个标记前无正文 | 补插 `e_001` 标记 |
| E012 | entry 序号严格单调递增、无重复 | 重排序号 |
| E013 | entry 时间戳单调不减 | — |
| E014 | `created_at` == `e_001` 的时间戳 | 对齐 |
| E015 | `taken_at`/`created_at`/entry 时间戳带 UTC 偏移量;`taken_at_local` 必须不带 | 规范化格式 |
| E042 | `taken_at` 与 `taken_at_local` 未同时出现 | — |
| E020 | `note:` `stack:` `album:` 引用的目标存在 | — |
| E021 | `media:` 引用与 embed 的 alt 指向的 media 存在 | — |
| E022 | embed 的 alt 恰好等于一个合法 media_id | — |
| E023 | embed 的 alt 与 URL 中的 id 一致 | — |
| E025 | `subject` 指向的对象存在(可为 photo/stack/album) | — |
| E030 | stack 的 `cover` 在 `members` 中 | — |
| E031 | stack 成员全部存在 | — |
| E040 | `sha1` 为 40 位小写 hex | — |
| E041 | `media_id` 与 `sha1` 前 16 位一致 | — |
| E060 | 所有文件 UTF-8 无 BOM | — |
| E061 | 换行为 LF | 转换 |
| W024 | embed 的派生图文件不存在(尚未 scan;离线属正常) | — |
| W062 | YAML 键序不符合 §4 的规范顺序 | 重排 |

### 5.2 `--fix` 白名单

**只允许上表中标注了动作的操作。** 明确禁止:删除任何内容、改写正文、猜测缺失的 ID、创建 media 记录。

对已合规的 vault,`--fix` 必须产生**零 diff**。

### 5.3 输出

- 结构化报告走 **stdout**,人类日志走 **stderr**。`pn check --json | jq` 必须永远可用。
- 报告结构:

```json
{
  "command": "check",
  "started_at": "...", "finished_at": "...",
  "dry_run": false,
  "summary": {"notes": 120, "media": 4300, "errors": 2, "warnings": 5, "fixed": 0},
  "issues": [{"level":"error","code":"E011","subject":"n_260729_k3f9xm","path":"notes/...","message":"..."}]
}
```

- 退出码:`0` 无问题 / `1` 内部错误 / `2` 配置或参数错误 / `3` 发现 error 级问题 / `4` 部分成功 / `5` 网络或认证失败(MVP 不会用到)

---

## 6. WebUI

后端只读 vault,唯一的写操作是**创建 stack**。

### 6.1 图片服务

| 路由 | 返回 |
|---|---|
| `GET /media/{id}` | 512px 派生图 |
| `GET /media/{id}?size=preview` | 2048px 派生图 |
| `GET /media/{id}?size=full` | 原图,仅当它此刻在 `/originals` 中可得;否则 404 |

- 响应头必须含 `Cache-Control: public, max-age=31536000, immutable`。内容派生的 ID 永远指向同一份字节,所以这是无条件安全的。**这才是解决"Obsidian 加载太多图片卡死"的真正机制**,不是靠图小。
- 派生图缺失时:若原图可得则即时生成并落盘;否则 404。
- `{id}` 必须校验格式,拒绝路径穿越。

### 6.2 界面(四件,不要多做)

**A. 按日期浏览网格**
- 按 `taken_at` 倒序分日分组
- 懒加载(IntersectionObserver)+ 虚拟滚动
- 占位阶段用 media 记录里的 `width`/`height` 生成正确宽高比的空盒,**消除 layout shift**
- 视频与动态照片要有可见的类型角标

**B. 多选 → 复制 embed 片段**

这是 MVP 最重要的功能。Obsidian 已经是比你能写的更好的编辑器,但**选片器只有 noter 能做**。

选中若干张,点按钮,剪贴板得到:

```markdown
![m_1a2b3c4d5e6f7890](http://noter.internal/media/m_1a2b3c4d5e6f7890)
![m_3f8e2c91d0a4b6e8](http://noter.internal/media/m_3f8e2c91d0a4b6e8)
```

alt 文本必须**恰好等于** media_id,不含其它内容(双保险:URL 全废时靠正则扫 alt 恢复引用关系;服务未起时坏图占位符上显示的是 ID 而不是 `?`)。URL 前缀取自配置。

**MUST NOT 在 alt 中写入类型、标题或任何描述性文字。** 类型由缩略图角标承载(§3.4),它是派生的;写进正文的类型信息一旦需要修正,就变成了被禁止的"改写正文"。

**C. 多选 → 创建 stack**

标题、选封面、拖拽排序,写出 `vault/stacks/s_YYMMDD_xxxxxx.yaml`。创建后提供"复制 `stack:` 引用"按钮。

理由:用户的标注单位常常是"一组照片"而非单张(五张连拍的小狗配一条笔记),stack 是它的自然归宿。

**D. 重新扫描按钮**

触发 `pn scan`,显示进度与结果报告。

### 6.3 明确不要做

- 笔记编辑器、笔记列表、笔记预览
- 搜索、标签浏览、反向链接
- album 创建
- 视频播放(显示海报帧即可)
- 覆盖率 / 完成度 / "还有 N 张未标注" —— **这类提示是被明确禁止的**。用户从未打算给每张照片都写东西,催促会让人为了消灭红点而写废话
- 认证(只绑回环)

### 6.4 文件变更检测

**不要用 inotify。** Docker 的 bind mount 在 macOS/Windows 上不传播文件系统事件,监听会**静默失效**。用定时轮询(默认 60s)+ 6.2-D 的显式按钮。

### 6.5 并发保护

即使 MVP 不做编辑器,创建 stack 仍是写操作。写入前检查目标文件不存在;若存在则拒绝并重新生成 ID。

---

## 7. 明确不在范围内

| 不做 | 为什么现在不做 |
|---|---|
| `pn sync` / 任何 immich 调用 | media_id 由 SHA-1 派生,**先写几个月笔记再接入 immich 完全无损**——届时按 SHA-1 自动认领,补上 UUID,不产生重复记录,没有任何合并动作。这是整套设计最大的一次回报,也是这个边界能成立的唯一理由 |
| `pn pull` | 同上,且原图在本机时它没有用武之地 |
| git 编排、"一个键" | 需要先确认 `check` 的判定是可信的 |
| `exports/` 冷归档 | 格式还可能微调,现在做要返工 |
| 搜索 / 索引 / 反向链接 | 全部是派生的,任何时候都能补 |
| 视频转码代理 | 成本高,需求未验证 |
| 动态照片播放 | 静图已足够写笔记 |

**顺手实现范围外的功能会被 review 打回。** 如果你认为某项应该提前做,在报告里说明理由,不要直接做。

---

## 8. 配置

`config.yaml`(人手写,**程序只读,严禁写入**):

```yaml
version: 1

paths:
  vault: /vault
  cache: /cache
  state: /state

web:
  url_prefix: http://noter.internal      # 不含端口,进笔记正文
  listen: 0.0.0.0:8080                   # 容器内,由 Caddy 反代
  poll_interval_seconds: 60

scan:
  sources:
    - /originals
  extensions: [jpg, jpeg, heic, heif, png, raf, dng, cr3, arw, nef, mov, mp4]
  derived:
    small_max_edge: 512
    large_max_edge: 2048
    quality: 82
```

机器状态一律写 `/state`,**不得混入 `config.yaml`**——否则用户手写的注释和格式会被覆盖,git diff 会被机器噪音淹没。`/state` 必须可以整体删除后自动重建。

密钥只走环境变量,不进配置文件。

---

## 9. Docker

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
    build: .
    restart: unless-stopped
    user: "${UID}:${GID}"
    volumes:
      - ${ORIGINALS_PATH}:/originals:ro
      - ${VAULT_PATH}:/vault
      - ${CACHE_PATH}:/cache
      - ${STATE_PATH}:/state
      - ./config.yaml:/config/config.yaml:ro
```

```
# Caddyfile
http://noter.internal {
  reverse_proxy noter:8080
}
```

要点:

- `noter` 服务**不 publish 任何端口**,只走内部网络。这样正文里的 URL 不需要端口。
- `restart: unless-stopped` 是必需的——Obsidian 里的图片渲染依赖这个服务常驻。
- `user: "${UID}:${GID}"` 是必需的——否则容器写出的 vault 文件属主是 root,用户在宿主机上用 Obsidian 打开会踩权限。
- README 必须写明:用户需要在 `/etc/hosts` 加 `127.0.0.1 noter.internal`。

---

## 10. Obsidian 侧产物

**`templates/new-note.md`**(Templater):生成

```markdown
---
id: n_<YYMMDD>_<rand6>
title:
created_at: <ISO8601 带偏移量>
tags: []
---

<!-- entry e_001 <ISO8601 带偏移量> -->


```

文件名叫什么都行,`pn check --fix` 会按 `id` 重命名(git 会识别为 rename,历史不断)。

**`templates/append-entry.md`**:在文件末尾追加一个新的 entry 标记,序号 = 现有最大值 + 1,时间戳 = 当前时刻。

README 里说明装法。

---

## 11. 验收测试

全部必须通过,建议写成可重复运行的测试。

### 必过项

1. **Round-trip 无损** —— 读入整个 vault 再原样写回,`git diff` 为空。**这是后续一切的前提,先做这个。**
2. **`scan` 幂等** —— 连跑两次,第二次零写入且明显更快。
3. **只读保证** —— `scan` 前后 `/originals` 下所有文件的 mtime、size、sha1 全部不变。
4. **`check --fix` 无副作用** —— 对已合规的 vault 产生零 diff。
5. **每条 check 规则** —— 各有一个会触发它的最小样例 vault 与一个不触发的对照样例。
6. **Obsidian 可用** —— 在 Obsidian 里打开笔记,图片正常显示。
7. **停机后仍可读** —— 停掉 noter,Obsidian 里正文仍能正常阅读和编辑(图变占位符即可)。
8. **纯文本可读** —— 关掉 noter,只用 `less` 和 `grep`,能找到并读完一条笔记。
9. **缓存头** —— `curl -I` 确认 `/media/{id}` 返回 `immutable`。
10. **单文件动态照片** —— fixture 里放一张(JPEG 尾部含 MP4),确认只产生**一个** media,`motion.container: embedded`,offset/length 正确。
11. **配对动态照片** —— fixture 里放一对 HEIC+MOV,确认产生**两个** media 且靠 `content_identifier` 正确互指。
12. **RAW+JPEG** —— 确认产生两个 media 且 `siblings` 双向。
13. **崩溃安全** —— `scan` 中途 kill,重跑后 vault 中无半截文件。
14. **时区诚实** —— fixture 里放一张有 `OffsetTimeOriginal` 的和一张没有的,确认前者写 `taken_at`、后者写 `taken_at_local`,且**没有任何猜测的偏移量被写入**。
15. **写入路径唯一** —— 创建 stack 的操作可以完全通过 `pn stack create` 在 shell 中完成,产物与 WebUI 创建的一致。
16. **类型角标** —— 视频与动态照片的缩略图带角标,静图不带;`?size=full` 不带。把某条记录的 `kind` 手工改掉、清 cache 重建后,角标随之改变,而**笔记正文一个字节都没变**。

第 7、8 条不是形式主义:它们在直接验证"纯文本 vault 是唯一真相源"和"捕获格式 = 存储格式"这两条根本原则。**通不过说明格式已经开始私有化了**,而这是整个项目要防的核心风险。

### fixture 需要准备

至少各一个:普通 JPEG、RAW(带机内预览)、RAW+JPEG 对、单文件动态照片、Apple 配对动态照片、纯视频、损坏文件、无 EXIF 文件、含非 ASCII 文件名的文件、**有 `OffsetTimeOriginal` 的文件**、**无 `OffsetTimeOriginal` 的文件**。

---

## 12. 实现陷阱清单

- **macOS 的 bind mount I/O 很慢。** 首次扫几十 GB 会明显慢于原生。README 里提醒用户确认 Docker Desktop 使用 VirtioFS。有哈希缓存后是一次性成本。
- **libvips 不认 RAW。** 必须先用 exiftool 抽机内预览。别试图解码 RAW,慢且需要 demosaic,而且机内 JPEG 的色彩对"回忆当时"这个用途反而更合适。
- **单文件动态照片极脆弱。** 任何重新保存都会丢掉尾部 MP4 并改变 SHA-1。只读打开,永不改写。
- **`.internal` 不要换成 `.local`。** `.local` 是 mDNS 的地盘,在 macOS 上会有奇怪的解析行为。`.internal` 是正式保留给私有网络的。
- **不要在 vault 里放缩略图目录。** Obsidian 会索引它,几万个图片文件又会把用户带回最初的卡顿问题;而以 `.` 开头的目录 Obsidian 完全忽略,也不能用。派生图只进 `/cache`。
- **时间戳缺偏移量是最常见的静默错误。** EXIF 的 `DateTimeOriginal` 通常不带时区。优先读 `OffsetTimeOriginal`;缺失时写 `taken_at_local`,**绝不补一个猜测的偏移量**(见 §4)。不要引入 `default_timezone` 配置项——那是一个会诱惑人做错事的旋钮。
- **非 ASCII 与超长文件名。** 日文/中文文件名、emoji、超过 255 字节的路径都要能处理。
- **`e_001` 的时间戳与 `created_at` 必须一致**(E014),模板生成时容易只填一个。

---

## 13. 交付时请一并提交

1. 一份简短报告:实现了什么、跳过了什么、为什么跳过。
2. **偏离清单**:任何与本文档或 handoff 文档不一致的地方,连同理由。**这一项比代码更重要**——review agent 会重点看它。宁可写多也不要漏。
3. 未解决的问题与需要用户决定的事项。
4. 测试运行结果。
