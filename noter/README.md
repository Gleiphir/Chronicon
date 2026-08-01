# Noter

Noter 是一个以纯文本 vault 为长期记录、以原始照片和视频字节计算身份的个人照片笔记 MVP。它扫描一个或多个只读媒体目录，生成可审阅的 YAML 身份记录和预览缓存，并提供 CLI、WebUI 媒体选择器以及 Obsidian Templater 模板。

## 用途与非目标

适合：

- 为相同文件字节生成稳定的 `m_<SHA-1 前 16 位>` 媒体 ID。
- 把媒体身份、笔记、stack 和 album 关系保存为 UTF-8 纯文本。
- 按拍摄日期浏览媒体，复制 Markdown embed，人工创建有序 stack。
- 在不修改原件的前提下重新扫描，并删除、重建索引和预览缓存。

当前不是：

- 照片备份、同步、移动、删除或编辑工具。
- Obsidian 替代品；WebUI 不编辑笔记。
- Immich 客户端，也不实现外部 binding、导出快照、搜索、认证、覆盖率统计或 album 创建命令。
- 完整 DAM。自动人脸、地点、视觉相似度、感知哈希和人工元数据编辑均未实现。

## 架构与数据边界

```text
只读 originals
      |
      v
scan + ExifTool ----> vault（权威、持久、可人工阅读）
      |                 media/*.yaml, notes/*.md, stacks/*.yaml, albums/*.yaml
      v
cache（可删）          Web/CLI 只从 vault 读取身份和关系
hashes.db + derived/*
```

- **身份真相**：文件完整 SHA-1、vault 中已有的有效媒体 YAML，以及由其得到的固定媒体 ID。不同路径但字节相同的文件共用一个记录。
- **人工真相**：`notes/`、`stacks/`、`albums/` 及已有 `SCHEMA.md`。扫描不会为了格式化或普通元数据补全重写已有媒体记录；唯一例外是新确认的 `motion`/`siblings` 机械关系。
- **缓存**：`cache/hashes.db` 保存文件观察值、哈希和媒体 ID 到来源路径的索引；`cache/derived/` 保存 512 WebP 和 2048 JPEG 两档派生图。它们不是身份依据，可以重建。
- **配置**：只读 `config.yaml` 决定挂载内路径、Web 地址、扫描来源、扩展名和派生图参数。
- **state**：配置和 Compose 已保留 `/state`，当前源码尚未使用它。
- **服务**：Fastify 提供 WebUI、扫描/stack API 和媒体字节；Caddy 把 `http://noter.internal` 反向代理到服务的 `8080` 端口。

更完整的设计约束见 [docs/DECISIONS.md](docs/DECISIONS.md)，vault 格式见 [schema/SCHEMA-2.1.md](schema/SCHEMA-2.1.md)。

## 前置依赖

### Docker 运行

- Docker Desktop（Windows/macOS）或 Docker Engine，支持 Compose v2 的 `docker compose`。
- 四个专用宿主目录：原件、vault、cache、state。原件目录必须已经存在。
- Linux/macOS 上用于容器进程的 UID/GID。

### 原生开发

- Node.js 20 或更高版本（依赖要求；项目按 Node 22 类型定义开发）和 npm。
- `exiftool`，用于所有媒体的元数据提取及 RAW 内嵌预览读取。
- `ffmpeg`，用于视频联系表预览。
- npm 原生依赖若没有对应平台预编译包，还需要 Python 3、C/C++ 编译工具链和 SQLite 构建所需环境；通常 `sharp` 与 `better-sqlite3` 会下载预编译包。

确认工具可见：

```sh
node --version
npm --version
exiftool -ver
ffmpeg -version
```

## Docker Compose 设置

以下命令在 `noter` 目录执行。

1. 复制配置样例：

```sh
cp .env.example .env
cp config.example.yaml config.yaml
```

PowerShell 等价命令：

```powershell
Copy-Item .env.example .env
Copy-Item config.example.yaml config.yaml
```

2. 编辑 `.env`。Linux/macOS 可用 `id -u` 和 `id -g` 查询当前用户；把路径改成宿主机绝对路径：

```dotenv
UID=1000
GID=1000
ORIGINALS_PATH=/absolute/path/to/photo-backup
VAULT_PATH=/absolute/path/to/noter-vault
CACHE_PATH=/absolute/path/to/noter-cache
STATE_PATH=/absolute/path/to/noter-state
```

3. 创建可写目录并确保 UID/GID 对 vault、cache、state 有写权限。不要把 cache 或 state 指向包含其他数据的目录。

```sh
mkdir -p /absolute/path/to/noter-vault /absolute/path/to/noter-cache /absolute/path/to/noter-state
chown -R "$(id -u):$(id -g)" /absolute/path/to/noter-vault /absolute/path/to/noter-cache /absolute/path/to/noter-state
```

4. 默认 `config.yaml` 已匹配 Compose 的容器路径 `/vault`、`/cache`、`/state` 和 `/originals`。按需调整扩展名和派生图参数，不要把这些路径改成宿主机路径。

5. 在 hosts 文件加入：

```text
127.0.0.1 noter.internal
```

Linux/macOS 文件是 `/etc/hosts`；Windows 文件是 `C:\Windows\System32\drivers\etc\hosts`，需管理员权限编辑。

6. 构建并启动：

```sh
docker compose build
docker compose up -d
docker compose logs -f noter
```

然后访问 `http://noter.internal`。Caddy 仅绑定宿主机 `127.0.0.1:80`，不会直接暴露到局域网。

### Windows

- 使用 Docker Desktop 的 Linux containers；Compose 中的 `user: "${UID}:${GID}"` 是 Linux 容器 UID/GID，不是 Windows SID。
- Windows bind mount 不提供与原生 Linux 相同的 UID/GID 所有权语义。可先在 `.env` 使用 `UID=1000`、`GID=1000`，实际可写性由 Docker Desktop 文件共享和虚拟机挂载控制。
- 路径建议写成 `D:/Photos` 形式，并在 Docker Desktop 中允许共享相关磁盘/目录。
- `/originals:ro` 仍是关键保护边界；不要去掉 Compose 中的 `:ro`。

### macOS

在 Docker Desktop 的文件共享设置中启用 VirtioFS，并共享 originals、vault、cache、state 所在目录。VirtioFS 通常能显著改善大量文件扫描和 bind mount I/O；UID/GID 使用 `id -u`、`id -g` 的结果。

## 原生开发设置

```sh
npm ci
npm run build
npm link
```

复制配置后，把 `config.yaml` 中的 `/vault`、`/cache`、`/state`、`/originals` 改为本机绝对路径，再显式传入配置：

```sh
cp config.example.yaml config.yaml
pn scan --config ./config.yaml --dry-run
pn serve --config ./config.yaml
```

不想执行 `npm link` 时，可用：

```sh
node dist/cli.js scan --config ./config.yaml --dry-run
npx tsx src/cli.ts serve --config ./config.yaml
```

原生服务直接监听 `config.web.listen`；没有 Caddy 时可访问例如 `http://localhost:8080`。但 WebUI 复制的 embed 使用 `web.url_prefix`，应把该值设为读者实际可访问且**不带端口**的 URL；配置校验会拒绝含端口的 `url_prefix`。

## `pn` CLI

`--config <path>` 的默认值为 `/config/config.yaml`，并应写在具体子命令之后。

```text
pn --help
pn --version
pn scan [--config <path>] [--dry-run] [--json] [-v|--verbose]
pn check [--config <path>] [--fix] [--dry-run] [--json]
pn stack create --cover <media-id> [--title <title>] [--member <media-id...>] [--input <path|->] [--json] [--config <path>]
pn serve [--config <path>]
```

### 扫描

```sh
pn scan --config ./config.yaml --dry-run --json
pn scan --config ./config.yaml --verbose
```

- 递归查找配置扩展名，按规范化路径排序，计算 SHA-1/SHA-256，调用 ExifTool，写入新媒体 YAML，并尝试生成两档预览。
- `--dry-run` 不写 vault、cache、派生图或 `SCHEMA.md`，因此也不会利用现有哈希缓存。
- `--verbose` 把逐阶段进度写到 stderr。
- ExifTool 或派生图失败通常记录为报告中的 warning；只要文件读取和哈希成功，仍可建立最低限度媒体记录。文件读取、哈希或 ID 碰撞失败计入 `summary.failed`。
- 扫描不跟随符号链接，避免目录循环或越出已配置的只读来源；需要扫描的目录应直接列在 `scan.sources`。

### 校验与有限修复

```sh
pn check --config ./config.yaml
pn check --config ./config.yaml --fix --dry-run
pn check --config ./config.yaml --fix
```

校验 UTF-8/LF、文件位置与 ID、媒体哈希关系、时间字段、笔记 entry、内部引用、stack 成员及派生图存在性。`--fix` 仅执行白名单动作：CRLF 转 LF、安全重命名/移动、补 note 必填字段和 entry 标记、重排 entry 编号、对齐 `created_at`，以及规范化 YAML 键序；不会删除正文、猜测 ID、创建 media 或修补缺失引用。修复完成后会重新校验，退出状态按剩余问题决定。

### 创建 stack

成员顺序就是 stack 顺序，至少两个且不得重复，cover 必须属于成员，所有媒体记录必须存在。

```sh
pn stack create --config ./config.yaml \
  --cover m_1111111111111111 \
  --member m_1111111111111111 m_2222222222222222 \
  --title "连续镜头"
```

也可从文件或 stdin 读取 JSON；JSON 会完整覆盖命令行构造的 `title`、`cover`、`members`：

```json
{
  "title": "连续镜头",
  "cover": "m_1111111111111111",
  "members": ["m_1111111111111111", "m_2222222222222222"]
}
```

```sh
pn stack create --config ./config.yaml --cover m_1111111111111111 --input stack.json --json
pn stack create --config ./config.yaml --cover m_1111111111111111 --input - --json < stack.json
```

使用 `--input` 时可省略命令行的 `--cover` 和 `--member`；JSON 必须提供完整值。

### stdout、stderr、JSON 与退出码

- `scan` 和 `check` 成功执行后始终只向 stdout 写一个报告对象：`--json` 是单行紧凑 JSON；不带时是缩进 JSON，并不是自然语言摘要。
- `stack create --json` 成功时向 stdout 写单行 `{"stack": ...}`；不带时只写 `stack:<id>`。
- `--json` 只约束成功结果。配置、输入 JSON、校验或运行时异常仍是纯文本消息写 stderr，不是 JSON error envelope。
- `scan --verbose` 的进度写 stderr。扫描内的单文件问题和 warning 位于 stdout 报告的 `issues`，不会逐条写 stderr。
- `serve` 不输出结果 JSON；Fastify 日志由其 logger 输出，启动失败由顶层错误处理写 stderr。
- 退出码 `0`：操作完成，且 scan 无 failed/check 无 error。
- 退出码 `1`：内部或运行环境错误。
- 退出码 `2`：参数、配置、输入 JSON或 stack 校验错误。
- 退出码 `3`：`check` 完成但报告含至少一个 error；warning 不改变退出码。
- 退出码 `4`：`scan` 完成但 `summary.failed > 0`；warning 不改变退出码。

## WebUI

WebUI 当前实现四类用户功能：

1. 按 `taken_at_local` 或 `taken_at` 的日期倒序浏览缩略图，未知日期单独分组；列表会轮询更新，并使用懒加载和分组虚拟化。
2. 按点击顺序多选媒体，清空选择，并把所选项按顺序复制为使用 `web.url_prefix` 的 Markdown embeds。
3. 以拖放或上下按钮调整顺序、选择 cover、填写可选标题并创建 stack；成功后复制 `stack:<id>` 引用。
4. 从页面启动一次非 dry-run 扫描，轮询显示阶段、进度、最终报告或错误；服务同时只允许一个扫描任务。

WebUI 不提供笔记编辑、album 编辑、搜索或登录。`/media/:id` 默认返回 512 WebP，`?size=preview` 返回 2048 JPEG，`?size=full` 返回原始字节。

## Obsidian Templater

模板依赖社区插件 **Templater**，不是 Obsidian 内置 Templates 插件。

1. 用 Obsidian 打开 vault。
2. 在“设置 -> 社区插件”安装并启用 Templater。
3. 把 [obsidian/templates/new-note.md](obsidian/templates/new-note.md) 和 [obsidian/templates/append-entry.md](obsidian/templates/append-entry.md) 放到 vault 内的模板目录，例如 `templates/`。
4. 在 Templater 设置中把 Template folder location 设为该目录。
5. 可为两个模板分别配置 Templater hotkey。

新建笔记时，在 vault 的 `notes/` 下创建 Markdown 文件并执行 `new-note` 模板。模板生成 UTC note ID、`created_at` 和 `e_001`，但**不会自动重命名文件**；执行后把文件名改成 front matter 中的 `<id>.md`。编辑已有 Noter 笔记时执行 `append-entry`，它直接修改当前活动文件，在末尾追加下一个 `e_NNN` 和 UTC 时间；到 `e_999` 后拒绝继续。

模板不会替换 embed 的 URL，也不会自动写正文。可先从 WebUI 复制 embeds，再粘贴到当前 entry 下。完成后运行 `pn check`。

## 配置参考

```yaml
version: 1
paths:
  vault: /vault
  cache: /cache
  state: /state
web:
  url_prefix: http://noter.internal
  listen: 0.0.0.0:8080
  poll_interval_seconds: 60
scan:
  sources: [/originals]
  extensions: [jpg, jpeg, heic, heif, png, raf, dng, cr3, arw, nef, mov, mp4]
  derived:
    small_max_edge: 512
    large_max_edge: 2048
    quality: 82
```

| 字段 | 约束与作用 |
|---|---|
| `version` | 当前只能是整数 `1`。 |
| `paths.vault` | 权威纯文本库；scan、stack 和 `check --fix` 可写。 |
| `paths.cache` | SQLite 来源/哈希索引和派生图目录；可写、可删除。 |
| `paths.state` | 必填非空字符串，但当前未使用。 |
| `web.url_prefix` | 必须是合法且不含显式端口的绝对 URL；用于 WebUI 复制 embed，并在首次安装 schema 时替换模板 token。 |
| `web.listen` | `host:port` 字符串，默认 `0.0.0.0:8080`。实现按冒号拆分，不支持 IPv6 listen 表达式。 |
| `web.poll_interval_seconds` | 正整数，WebUI 媒体列表轮询间隔，默认 `60`。 |
| `scan.sources` | 至少一个非空目录路径；无法打开的来源记为单项 `FILE` 错误，其他来源继续，最终 scan 返回退出码 4。 |
| `scan.extensions` | 至少一个不带点的扩展名；匹配不区分大小写。 |
| `small_max_edge` | 正整数；写入文件名仍标记为 `-512.webp`。 |
| `large_max_edge` | 正整数；写入文件名仍标记为 `-2048.jpg`。 |
| `quality` | WebP/JPEG 质量，整数 `1..100`。 |

`listen`、轮询间隔和派生图三个字段在解析器中有默认值，但其父级对象仍需存在；直接从样例修改最稳妥。

vault、cache、state 必须彼此分离，也不能位于任何 `scan.sources` 内。配置加载会解析符号链接和已存在的最近祖先后再检查，防止原生运行时通过 symlink 绕过只读来源边界。

## Vault 布局与首次扫描

```text
vault/
  SCHEMA.md
  notes/n_YYMMDD_xxxxxx.md
  media/ab/m_abcdef0123456789.yaml
  stacks/s_YYMMDD_xxxxxx.yaml
  albums/a_YYMMDD_xxxxxx.yaml
  collisions.csv
```

- 第一次**非 dry-run** 扫描在 `vault/SCHEMA.md` 不存在时，从打包的 `schema/SCHEMA-2.1.md` 安装一份，并把其中的 `{{URL_PREFIX}}` 替换为当前配置值。
- dry-run 不安装 schema；后续扫描绝不覆盖已有 `SCHEMA.md`，schema 升级必须人工显式完成。
- 扫描按媒体 ID 的前两个十六进制字符分片创建 `media/` 子目录。`notes/`、`albums/` 不会由扫描预建；stack 命令在首次创建时建立 `stacks/`。
- `collisions.csv` 仅在发现短 ID 前缀碰撞时创建。
- 无可靠拍摄时区时写 `taken_at_local`；连墙上时间也没有时省略两者，WebUI 归入未知日期。文件 mtime 不会冒充拍摄时间。

## 原件与只读安全

- Compose 把 `${ORIGINALS_PATH}` 以 `/originals:ro` 挂载；扫描器只进行目录遍历、stat、读取和哈希，不含移动、删除或写原件代码。
- 原生运行无法由 Noter 强制只读挂载，建议使用只读文件系统权限或只读网络共享账号运行。
- 写入仅发生在 vault、cache，以及当前未使用但已挂载可写的 state 边界。媒体 YAML 和 stack 使用临时文件加原子替换/创建。
- 扫描先读已有媒体 YAML。已有有效 ID/完整 SHA-1 匹配时复用原记录，不重排键、不刷新 `first_seen_at`，保持文件字节不变。
- `check --fix` 会修改 vault 中白名单文件；使用前先运行 `--fix --dry-run` 并保留 vault 版本控制或备份。
- `?size=full` 只读取并传输原件，不修改原件，但会把原始媒体内容暴露给能访问服务的客户端；当前服务没有认证。

## 删除与重建缓存

cache 完全可删，但删除后来源路径索引也会消失：vault 和媒体列表仍在，WebUI 的图片及 `?size=full` 可能返回 404，直到完成一次非 dry-run 扫描。

1. 停止正在运行的扫描和服务。
2. 确认 `CACHE_PATH` 是 Noter 专用目录后，删除整个目录并以配置 UID/GID 重新创建。
3. 启动服务并执行一次非 dry-run scan。扫描会重算哈希、重建 `hashes.db` 和缺失派生图。

Docker 目标流程：

```sh
docker compose down
rm -rf /absolute/path/to/noter-cache
mkdir -p /absolute/path/to/noter-cache
chown "$(id -u):$(id -g)" /absolute/path/to/noter-cache
docker compose up -d
```

原生流程可在重建目录后运行：

```sh
pn scan --config ./config.yaml
```

不要用 `--dry-run` 重建缓存；它明确不打开或写入 cache。

## 测试与构建

```sh
npm ci
npm run typecheck
npm test
npm run test:watch
npm run build:server
npm run build:web
npm run build
```

`npm run build` 依次生成 `dist/` 和 `dist-web/`。Vitest 测试覆盖 ID/UTC、原子写、stack 等核心契约；媒体验收语料的现状见 `fixtures/README.md`。

## 故障排查

### `spawn exiftool ENOENT`

`exiftool` 不在运行进程的 `PATH`。原生环境安装 ExifTool 并重新打开终端。元数据提取失败会产生 warning 和最低限度记录，但 RAW 派生图也依赖 `exiftool -b -PreviewImage`，所以 RAW 缩略图仍会失败。

### `spawn ffmpeg ENOENT` 或视频无缩略图

安装 FFmpeg 并确认 `ffmpeg -version` 可执行。视频预览通过 FFmpeg 每两秒取帧并生成 `5x1` 联系表；短视频、损坏视频或不支持的 codec 可能使派生图生成失败。媒体身份 YAML 仍可存在。

### RAW 有记录但没有预览

当前支持走 RAW 预览路径的扩展名是 `.raf`、`.cr3`、`.arw`、`.dng`、`.nef`、`.rw2`、`.orf`，但默认扫描列表未包含后三种。先把扩展名加入 `scan.extensions`。实现只读取 ExifTool 的 `PreviewImage`；文件没有该 tag、预览为空或 Sharp 无法解码时不会尝试其他 RAW tag 或 RAW 显影。

### WebUI 有记录但图片 404

常见原因是删除了 `hashes.db`、来源路径已移动/离线、派生图缺失，或 scan 仅以 dry-run 运行。恢复原来源挂载并执行非 dry-run scan。`pn check` 的 `W024` 也会指出 embed 对应的 512 派生图缺失。

### 权限错误或 SQLite 无法打开

确认 vault、cache、state 对配置 UID/GID 可写，originals 对它可读；Windows 则检查 Docker Desktop 文件共享。SQLite 使用 WAL，还需要能在 cache 目录创建 `hashes.db-wal` 和 `hashes.db-shm`。

### `noter.internal` 无法访问

检查 hosts 条目、宿主机 80 端口占用、Caddy 日志和 noter 服务日志。原生开发没有 Caddy，应直接访问 `web.listen` 对应的端口。

## MVP 已知限制

- 没有认证、授权或 TLS；默认仅通过 `127.0.0.1:80` 提供 HTTP。
- 没有 CLI/API 的 note 或 album 创建、编辑功能；笔记依赖 Obsidian 模板，album 只能按 schema 人工维护。
- 扫描是单进程串行流程；Web 服务内扫描任务只保存在内存，重启即丢失状态。
- `check --fix` 不会修复引用目标、stack 内容、schema 或缺失派生图，也不会删除用户内容或猜测 ID。
- ExifTool 只读取有限字段；RAW 只尝试 `PreviewImage`；视频只生成联系表；不提取内嵌 motion video 文件。
- paired motion photo 和 sibling 只在同一次扫描的候选中配对；已有记录不会被扫描改写以补关系。
- 来源缓存以路径、大小、mtime 纳秒和 inode 判断未变化；缓存是优化，不是权威证明。
- `state` 路径尚未使用；MVP 的可重建机器数据均按已确认决定写入 `/cache`。
- `check` 对 schema 的部分要求比文档更严格或覆盖不完整，应同时以检查器输出和 [schema/SCHEMA-2.1.md](schema/SCHEMA-2.1.md) 人工审阅。
- Noter 生成的 note/stack ID 日期和时间戳统一使用 UTC，并显式写 `+00:00`。这是相对历史 schema“使用本地日期”行为的**明确偏离**；只有来源时区未知的 `taken_at_local` 故意不带 offset。
