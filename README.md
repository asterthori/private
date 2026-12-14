# 🗓️ 共同时间规划 · Cloudflare Pages 版

功能与 Python 版完全一致（名字识别、双端滑块 + 手动输入、周一开始的周视图、共同空闲计算、访问口令），区别只是：

| | Python 版 | Cloudflare 版 |
| --- | --- | --- |
| 后端 | `server.py` | Pages Functions（`functions/api/*.js`） |
| 数据 | `data.json` | Cloudflare **D1** 数据库（首次访问自动建表） |
| 访问 | 需电脑开机 + 内网穿透 | 7×24 在线，自带 HTTPS 网址 `xxx.pages.dev` |

## 目录结构

```
共同时间规划-cloudflare/
├── public/                 # 静态网页（与 Python 版 static/ 相同）
│   ├── index.html
│   ├── style.css
│   └── app.js
├── functions/api/          # Pages Functions = 后端接口
│   ├── _middleware.js      # 口令校验、自动建表、错误处理
│   ├── week.js             # GET/PUT /api/week
│   ├── users.js            # GET /api/users
│   ├── config.js           # GET /api/config
│   └── [[catchall]].js     # 其它 /api/* → 404
├── lib/shared.js           # 公共逻辑
├── schema.sql              # 建表语句（可选，程序会自动建表）
└── wrangler.toml.example   # 本地调试用（可选）
```

> [!IMPORTANT]
> Cloudflare 后台「直接拖拽上传文件夹」的方式**不会编译 `functions/` 目录**，接口会全部失效。
> 请使用下面的 **方式一（GitHub）** 或 **方式二（wrangler 命令行）**。

---

## 第 1 步：创建 D1 数据库（两种方式都需要）

1. 登录 https://dash.cloudflare.com
2. 左侧菜单 **存储和数据库 (Storage & Databases) → D1 SQL 数据库 → 创建 (Create)**
3. 名称填 `common-time-db`，位置选默认（或 Asia-Pacific），点创建

不需要手动建表，网站第一次被访问时会自动创建。

---

## 第 2 步：部署网站

### 方式一：通过 GitHub 部署（推荐，不用装任何软件）

1. 在 GitHub 新建一个仓库（可设为 Private），把 **`共同时间规划-cloudflare` 文件夹里的内容**上传到仓库根目录
   （网页上点 *Add file → Upload files*，把 `public`、`functions`、`lib` 三个文件夹和其它文件一起拖进去即可）
2. Cloudflare 后台 **Workers 和 Pages → 创建 → Pages → 连接到 Git**，选择该仓库
3. 构建设置：
   - 框架预设：**无 (None)**
   - 构建命令：**留空**
   - 构建输出目录：**`public`**
4. 点「保存并部署」

以后修改代码只需推送到 GitHub，Cloudflare 会自动重新部署。

### 方式二：通过 wrangler 命令行部署

需要先安装 Node.js（https://nodejs.org ，选 LTS）。然后在本文件夹打开 PowerShell：

```powershell
npx wrangler login                                   # 浏览器里授权一次
npx wrangler pages project create common-time --production-branch main
npx wrangler pages deploy public --project-name common-time
```

> `pages deploy` 必须在本文件夹（包含 `functions/` 的目录）下执行，才会把接口一起上传。

---

## 第 3 步：绑定数据库（关键！）

1. 进入刚创建的 Pages 项目 → **设置 (Settings) → 绑定 (Bindings) → 添加 → D1 数据库**
2. **变量名称必须填 `DB`**（大写），数据库选 `common-time-db`
3. 保存

## 第 4 步（可选）：设置访问口令

同一页面 **设置 → 变量和机密 (Variables and Secrets) → 添加**：
- 类型：**机密 (Secret)**
- 名称：`ACCESS_CODE`
- 值：你的口令

不设置则任何拿到网址的人都能访问和修改。

## 第 5 步：重新部署使配置生效

绑定和变量**只对之后的部署生效**：
- 方式一：项目 → 部署 (Deployments) → 最新一次部署右侧 `⋯` → **重试部署 (Retry deployment)**
- 方式二：再执行一次 `npx wrangler pages deploy public --project-name common-time`

完成后打开 `https://<项目名>.pages.dev` 即可使用 🎉

---

## 常见问题

**打开页面提示「服务器未绑定 D1 数据库」**
→ 第 3 步变量名不是 `DB`，或绑定后没有重新部署（第 5 步）。

**保存时报 404 / 405，或者提示「请求失败」**
→ 多半是用了拖拽上传，`functions/` 没有生效。请改用方式一或方式二。

**国内访问很慢或打不开**
→ `*.pages.dev` 在国内网络下不太稳定。可以在项目 → **自定义域 (Custom domains)** 绑定你自己的域名，通常会好一些；如果还是不行，就继续用 Python 版 + 内网穿透。

**怎么查看 / 备份 / 清空数据？**
→ Cloudflare 后台 → D1 → `common-time-db` → **控制台 (Console)**，可以直接执行 SQL：
```sql
SELECT * FROM users;
SELECT * FROM slots ORDER BY date, start_min;
DELETE FROM slots WHERE user = '某人';   -- 删除某人的全部时段
DELETE FROM users WHERE name = '某人';   -- 从成员列表中移除某人
```

**免费额度够用吗？**
→ D1 免费版每天 500 万次行读取、10 万次行写入；Pages Functions 每天 10 万次请求。几个人到几十人使用都绰绰有余（总览页每 15 秒自动刷新一次，单人开一整天约 5,800 次请求）。

---

## 本地调试（可选）

```powershell
copy wrangler.toml.example wrangler.toml
npx wrangler pages dev
```
会在 http://localhost:8788 启动，使用本地模拟的 D1。

> 注意：如果使用方式一（GitHub）部署，**不要把 `wrangler.toml` 提交到仓库**，否则 Cloudflare 会以它为准，覆盖后台里的数据库绑定设置。
