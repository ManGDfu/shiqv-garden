# CloudBase 邮箱登录与跨设备存档接入

本项目已经实现 CloudBase 稳定版 JavaScript SDK 3.11.2 的真实认证及 PG 存档适配器。没有真实环境时，`public/cloudbase-config.json` 保持 `enabled: false`，游戏继续使用本机存档。只有登录界面、本机测试或模拟接口通过，均不代表真实云存档已完成。

## 当前接入状态（2026-11-28）

0.3.0已更新原CloudBase公开网页，界面改版不修改认证、数据库、RLS和存档schema。已对0.2.1源码包比对领域、存储及完整认证同步共10个关键文件，字节相同；当前实际main的10组模拟云存档回归与线上真实SDK匿名权限拒绝检查通过。最新链接及发布凭据见`../docs/cloudbase-deployment-v0.3.0.json`。

以下为0.2.1及更早的真实账号验收与开通过程，按原日期保留，不视为0.3.0重新输入玩家密码。

0.2.1已修复主页面首次读档通知循环、读取前误开新档及同步状态误报。10组真实主页面集成回归与原账号3项只读云端验收通过：第二份手机尺寸上下文没有游戏IndexedDB，仅带登录会话，仍能下载相同真实云档，写入尝试为0。证据为`docs/main-cloud-checks.json`与`docs/cloudbase-restore-readonly-checks.json`。原云档已另存为服务器受限恢复快照，验收未重置或覆盖玩家数据。

已连接用户持有的上海环境 `shiqu-garden-d7guc7twt4e78daf3`，套餐为六个月体验版，当前到期时间为2027-05-26，自动续费及超额按量均关闭。已开启邮箱与密码登录、内置邮件代发，创建浏览器 Publishable Key，执行存档表迁移。

真实邮箱注册由用户在验收窗口完成；随后真实密码登录、两个隔离浏览器存储的双向同步、CAS冲突、伪造owner写入拒绝、匿名读取拒绝、重载后恢复共8项检查通过，见`docs/cloudbase-live-checks.json`。会话仅在验收进程内存中转交，不写文件或日志。`verify-rls.sql`也已在真实PG执行，验证两个归属的隔离、匿名拒绝、CAS和版本触发器，并回滚全部测试行；请求ID为`3f5b933b-85ad-45dd-bffc-ea7453fc2161`。

免费环境添加魔搭安全域名已实测返回`OperationDenied.FreePackageDenied`。用户选择并确认将新版前端放到同环境免费静态托管，已于2026-11-26 15:27（北京时间）发布271个文件并远端校验通过。公开入口：[拾趣小园0.2.0](https://shiqu-garden-d7guc7twt4e78daf3-1525658281.tcloudbaseapp.com/)。默认域名可能出现首次访问提示，确认即可；适合本次课程小范围使用。

实际已发布HTTPS页面通过电脑和手机尺寸模拟的6项检查，包含开局、场景、字体／图片／脚本、横屏及真实CloudBase权限拒绝；见`docs/published-v0.2.0-checks.json`。本次首访直接打开游戏，没有遇到访问中间页。实体手机及其与电脑之间的线上账号同步仍可由用户补验；此前真实双浏览器云存档验收见文首记录。

待发布域名的来源权限也已预检：测试工具在浏览器内存中为该域名返回本地构建，真实数据库请求可通过来源检查，再按匿名权限被PG拒绝。此项仅验证CORS路线，不代表上传、CDN／TLS或手机线上验收。真实Web SDK会把SQLSTATE包装为`DATABASE_23505`等格式，适配器会规范化后识别首次建档冲突，相关回归测试已加入。

## 1. 开通由小组持有的环境

1. 使用小组负责人自己的腾讯云账号进入 [CloudBase 控制台](https://tcb.cloud.tencent.com/)，按平台要求完成实名认证和服务授权。
2. 创建上海 `ap-shanghai` 的 PostgreSQL 环境。PG 数据库随该环境自动启用，无需另外购买数据库服务器。新建环境以控制台实际可选项为准；不要为此寻找旧的 NoSQL 免费环境。本项目已由负责人创建的环境 ID 为 `shiqu-garden-d7guc7twt4e78daf3`。
3. 只在确认订单金额为 **0 元** 时领取免费体验环境。官方 PG 体验版有资源点和续期限制，不能视为永久无限资源；若控制台只有付费选项，请先停在订单页，不要开通自动续费或付费升级。

**保留魔搭前端时要先核实跨域功能。** 截至 2026-11-26，官方 [PG 套餐功能表](https://cloud.tencent.com/document/product/876/127357) 中，体验版的“安全域名（添加跨域域名）”一栏为 `-`，付费版为支持。因此，免费环境能否从当前魔搭页面调用，必须以实际控制台和请求结果验证，不能承诺。若功能被锁定，先记录控制台提示，再决定前端托管或套餐；本接入没有自动购买或升级逻辑。

可优先免费验证**同环境静态托管**：在这个 PG 环境开通“静态网站托管”，上传 `dist/` 的内容到网站根目录，使根目录包含 `index.html`，复制控制台实际生成的 HTTPS 默认域名。平台会自动把该环境静态托管域名加入安全域名列表，无需手动增加魔搭外部来源。默认域名仅供开发测试，首次访问会显示“访问提示中间页”，点击“确定访问”再进入；不能作为无提示、长期正式发布的承诺。静态流量、存储、数据库和认证共用环境额度。参考：[静态部署](https://docs.cloudbase.net/hosting/web-hosting-static)、[默认安全域名](https://docs.cloudbase.net/service/safety-domain)、[默认域名当前规则](https://docs.cloudbase.net/service/alias)。

Publishable Key 是请求的身份凭据，安全域名是浏览器来源限制，两者用途不同。当前统一文档仍要求 Web 来源白名单；不要把 Publishable Key 当作绕过跨域配置的方法。新 PG 环境的具体校验及免费权益仍以实际请求和控制台为准。

## 2. 启用邮箱与密码登录

在“身份认证 → 登录方式”启用邮箱验证码及常规密码登录。进入邮箱设置，打开“开启邮件代发 / 内置邮件代发”。CloudBase 已提供零配置邮件服务，注册阶段默认无需自行搭建邮件服务器。平台有每日发件限制，确切额度及是否需要调整以自己的控制台为准，不承诺无限发送。

注册步骤是“填写邮箱和密码 → 获取邮件验证码 → 输入验证码完成注册”。适配器把 SDK 返回的 `data.verifyOtp` 回调仅保留在内存；取消、切换登录或退出时清理。密码和验证码不会写入游戏存档、配置或源码。已有账号使用邮箱和密码登录；注册阶段不使用收费短信。

参考：[零配置邮件服务公告](https://docs.cloudbase.net/changelog/updates/auth-email-sms-limit)、[邮箱配置](https://docs.cloudbase.net/authentication-v2/method/email-login)、[v3 认证接口](https://docs.cloudbase.net/api-reference/webv3/authentication)。

## 3. 创建私有存档表

在该环境 PG 数据库的 SQL 控制台执行同目录 `001-cloud-saves.sql`。这是首次建表迁移：若表已存在，脚本会失败并保留现有表；不要为了重跑而删除存档表。表列为：

- `owner_id text`：用户 ID，主键；同一个账号只有一份当前存档。
- `version integer`：云端并发版本，独立于游戏存档的 `revision`。
- `payload jsonb`：完整游戏存档。
- `updated_at timestamptz`：数据库生成的更新时间。

SQL 仅为 `authenticated` 授予 SELECT、所需列的 INSERT/UPDATE；匿名用户没有访问权限。RLS 以 `auth.uid()` 限制所有读写归属。不要把用户 ID 改为 UUID：CloudBase 身份 ID 是 text/varchar(64)。更新同时匹配主键和旧 `version`，数据库一条语句完成比较和写入；零行更新或首次插入主键冲突会提示存档冲突，绝不无条件覆盖。触发器还强制首版本为 1、后续版本每次加 1、归属不变，并生成服务器时间。

参考：[PG 初始化](https://docs.cloudbase.net/database/postgresql/initialization)、[RLS 权限](https://docs.cloudbase.net/database/postgresql/data-permission)、[PG 身份 ID](https://docs.cloudbase.net/en/authentication-v2/auth/auth-pg)。

## 4. 配置公开参数和实际来源域名

环境 ID 可在该环境“环境总览 / 概览”查看。进入该环境“环境配置 → API Key”（部分界面叫“环境管理 → API 密钥”）生成或复制 **Publishable Key**，编辑 `public/cloudbase-config.json`。不要在腾讯云总账号的 SecretId / SecretKey 页面寻找该公开 Key。参考：[官方控制台位置](https://docs.cloudbase.net/ai/quickstart/web)、[PG Key 类型](https://docs.cloudbase.net/authentication-v2/auth/auth-pg)。

```json
{
  "enabled": true,
  "envId": "shiqu-garden-d7guc7twt4e78daf3",
  "region": "ap-shanghai",
  "publishableKey": "实际的Publishable Key"
}
```

这些是浏览器公开参数。只能填写 **Publishable Key**，绝不能填写管理员 API Key、SecretId、SecretKey、数据库密码、自定义登录私钥或 SMTP 授权码。Publishable Key 的安全边界由 RLS 保证。

把实际承载游戏的页面来源加入安全域名或 HTTP 网关跨域配置，包含实际域名及本地开发来源。魔搭应用通常在 iframe 中，页面顶层 `modelscope.cn` 不一定是请求使用的来源；在游戏 iframe 的开发者工具检查 `location.origin` 或请求头 `Origin`，按该环境控制台允许的格式登记。域名配置生效可能需要等待。若出现免费套餐功能限制，请按第 1 节处理。

重新执行 `npm run build`，把新的构建文件与公开配置上传到前端托管。只更新本地配置，不会改变已发布的游戏。SDK 仅在启用云端后按需加载，本机模式无需调用 CloudBase。

### 可选：通过官方 CLI 授权开发机

如需开发者代为执行建表和检查，可使用 CloudBase CLI 的设备码授权；这与 GitHub 授权独立，不需要把腾讯云密码或 Secret 发到聊天。以下前两步只进行登录和查看环境，不发布游戏、不购买资源：

```powershell
npx --yes --package @cloudbase/cli@3.9.4 tcb login
npx --yes --package @cloudbase/cli@3.9.4 tcb env list
```

在浏览器打开 CLI 显示的官方授权链接、输入用户码并确认后，开发机将持有本地凭证。不要分享或提交 CLI 的 `auth.json`。验证能看到本项目环境后，可以先执行只读查询：

```powershell
npx --yes --package @cloudbase/cli@3.9.4 tcb db execute -e shiqu-garden-d7guc7twt4e78daf3 --sql "SELECT 1" --json
```

建表可使用第 3 节的 SQL 控制台，或经审核后的 CLI SQL/迁移命令。DDL 应省略 `--role`，使用平台默认的应用管理角色；不要硬填平台保留的 `postgres` 角色。只有实际执行建表、读回权限并测试玩家请求后，才算部署完成。参考：[官方 CLI 登录](https://docs.cloudbase.net/cli-v1/login)、[PG 执行 SQL](https://docs.cloudbase.net/cli-v1/db/postgresql/execute)。

## 5. 发布前真实验收

请在自己持有的环境中逐项完成；应使用两个不同浏览器或手机与电脑，不能只靠同一个浏览器刷新判断：

1. 邮箱收到验证码并完成注册；退出后可以使用密码重新登录。取消注册、验证码输错及断网时能恢复操作，不误报成功。
2. 设备 A 登录账号甲并保存，设备 B 登录同一账号读到相同进度；在控制台确认 `shiqu_saves` 存在甲的记录。
3. A 和 B 都读取同一云端版本后，A 先保存，B 再保存，B 必须看到冲突选择；A 的数据不能被无提示覆盖。首次在两设备同时建档也要检查主键冲突处理。
4. 账号乙只能读取自己的记录；匿名请求不能读取或更改甲、乙的记录。管理员 SQL 查询默认可能绕过 RLS，不能用管理员查询成功证明玩家权限正确。
5. 本机旧存档仍在，登录时能选择存档，退出及切换账号后不会把上一账号数据自动上传到下一账号。
6. 分别从实际电脑链接和手机链接验证登录、读取、保存及重新打开；确认邮箱限额、跨域权限及环境额度没有拦截请求。

没有真实环境 ID、公开 Key 和控制台配置时，不能仅凭契约测试声称已完成云端部署。本项目实际已完成范围见文首状态；实体手机补验与原魔搭游客档迁移不包含在浏览器模拟结果中。不同来源的IndexedDB不能自动互读，请先从旧站导出，再在新站导入。
