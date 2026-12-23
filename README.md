# FilmLog 🎞️

单人自托管的移动端胶卷记录工具。使用 Next.js App Router、Server Actions、Ant Design Mobile、Drizzle、SQLite 和 Leaflet。

## 启动

使用 Docker Compose v2 在仓库根目录运行

```sh
docker compose up -d --build
docker compose logs -f filmlog
```

服务默认仅监听宿主机 127.0.0.1:3000。应用没有登录和权限检查，任何能访问服务的人都能读写数据、查看历史坐标。请仅在受信任的私网使用，通过 HTTPS 反向代理提供手机访问，保留原始 Host。浏览器定位需要安全上下文和用户授权。地图打开时浏览器会向 OpenStreetMap 请求所查看区域的瓦片。未实现离线写入。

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
