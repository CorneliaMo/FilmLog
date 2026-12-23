# FilmLog 🎞️

单人自托管的移动端胶卷记录工具。使用 Next.js App Router、Dexie.js、Ant Design Mobile、Drizzle、SQLite 和 Leaflet。

## 启动

使用 Docker Compose v2 在仓库根目录运行

```sh
docker compose up -d --build
docker compose logs -f filmlog
```

服务默认仅监听宿主机 127.0.0.1:3000。应用没有登录和权限检查，任何能访问服务的人都能读写数据、查看历史坐标。请仅在受信任的私网使用，通过 HTTPS 反向代理提供手机访问，保留原始 Host。浏览器定位需要安全上下文和用户授权。地图打开时浏览器会向 OpenStreetMap 请求所查看区域的瓦片。离线启动要求 HTTPS（开发时可使用 localhost）。

## 离线使用与升级

先备份数据。更新代码后执行 `docker compose up -d --build`，保留原数据卷。首次联网访问会自动迁移旧库，原历史仍保留。生产构建用 `npm run build`，其中包含生成 public/sw.js 的步骤。开发模式不注册 Service Worker。

1. 在 iPhone 主屏幕打开 FilmLog，保持联网，等顶部从「仅在线」切换到「已同步」。点状态可确认「离线启动已就绪」、请求持久化存储并手动同步。请在实际使用的主屏幕应用里完成这一步。不要依赖另一个浏览器窗口的缓存。
2. 可以开飞行模式、彻底关闭再重开，检查已有库存和历史。胶卷及型号的增删改、封面和张数调整都在同一个 IndexedDB 事务内写入本机视图、历史与待发队列。无定位仍可保存，地图瓦片需要网络。时间取操作时的设备时间，请保持系统时钟准确。
3. 前台启动、回到前台、恢复联网、保存及前台每 30 秒会尝试同步。若手机有互联网但连不到服务器，请连接私网。关闭应用后没有后台同步保证。出现「待同步」时无需重复提交。冲突时点顶部提示，比对本机与服务器再选择。冲突未处理时暂停保存和后续同步。放弃修改只跳过当前操作，依赖它的后续操作可能需要单独处理。
4. 先等「已同步」再移除应用、清除网站数据、更换域名或设备。未同步的记录只在当前设备上，系统清理本地存储可能导致丢失。已同步的私密位置和封面也会保留在设备上，避免在公用设备使用。恢复备份或迁移实例时，确保没有待同步操作，并重新初始化客户端存储。不要把同一域名切换到无关的数据库。
5. 应用升级时保留上一版缓存，等所有旧窗口关闭后切换版本。如仍显示旧界面，联网后彻底关闭再打开。反向代理不要缓存 /sw.js 与 /api/sync，确保允许 JSON 请求体（替换封面可能接近 1 MB）。

### 数据同步原理

Service Worker 缓存启动页和版本化静态资源，应用内使用哈希路由。网络不通时可以从主屏幕启动并浏览此前未打开过的页面。业务数据独立存入 Dexie，不缓存 API、地图瓦片或 POST 响应。

设备按顺序向同源 /api/sync 提交操作。SQLite 在事务中检查 UUID、比较编辑前的值、合并不同字段的改动并写入操作历史。服务端收到事务的时间存为 syncedAt，时间线按操作时间排序。旧日志没有 UUID 或同步时间。队列清空后按日志序号拉取增量历史和当前库存，版本未变时只返回 204。首次拉取包含所有历史，本地采用单一数据快照，适合个人规模。

## 使用

1. 在「型号」里填写产品名和 ISO。封面可选，浏览器按最长边 480px 缩小，编码为 WebP Data URL 存入 SQLite。没有图片时使用统一图标。
2. 添加胶卷。编号自动转大写，全库唯一，已删除的编号也保留。价格单位为人民币元。总张数默认 36，可调整。首次减少张数会补全缺失的开封日期。
3. 在首页直接更新剩余张数，确认后才写入。首页按最近使用排序，拍完后从「已拍完」查看。点击卡片查看详情、编辑、删除或浏览有定位的张数变化足迹。
4. 「历史」按日期分组，支持胶卷和操作类型筛选。地点代表操作位置，定位失败或尚未完成时仍可保存。记录与变更在同一事务内写入，含当时的型号、封面变更和删除快照。软删除不会移除历史照片或坐标。历史只读，无回滚功能。

## 数据与备份

首次访问时自动执行 drizzle 目录中的迁移。容器使用命名卷 film-data，数据库位于 /data/filmlog.db。请勿执行 docker compose down -v，除非要清空数据。备份前停服务并复制整个目录，避免遗漏 WAL。备份含位置与封面，应保存在私密位置。

```sh
docker compose stop filmlog
mkdir -p ../filmlog-backup
docker compose cp filmlog:/data/. ../filmlog-backup/
docker compose start filmlog
```

## 本地开发

使用 Node.js 24、npm 和本地持久磁盘。默认数据库为 data/filmlog.db，可通过 FILMLOG_DB 指定文件路径。测试使用独立内存数据库。

```sh
npm ci
npm test
npm run dev
```

生产构建与本地启动（Linux 或 macOS）

```sh
npm run build
cp -R .next/static .next/standalone/.next/
cp -R public .next/standalone/
cp -R drizzle .next/standalone/
HOSTNAME=127.0.0.1 node .next/standalone/server.js
```

调整 lib/schema.ts 后生成并审核新迁移，连同 drizzle/meta 一并提交。

```sh
npx drizzle-kit generate --dialect sqlite --schema ./lib/schema.ts --out drizzle
```

## 内置胶卷型号

首次访问自动导入 Kodak UltraMax 400、Kodak Gold 200、Kodak ColorPlus 200 和 Lucky Color 200（乐凯彩色 200）。图标为 AI 绘制的示意图。导入只写入型号和对应的操作历史，不会增加实体库存。系统操作标记为「系统内置型号导入」，不采集位置。

升级时按 ISO、名称和常用别名匹配，忽略大小写、空格、连字符和下划线。匹配到的现有型号只补空封面，保留原编号、名称、备注和自定义图片。非标准命名可能作为不同型号保留。每款只导入一次，之后可以自由改名、换图、移除封面或删除，重启不会重置。
