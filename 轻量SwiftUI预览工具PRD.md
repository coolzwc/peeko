# 轻量 SwiftUI 所见即所得预览工具 · PRD

> ⚠️ **形态升级（2026-12-07 晚）：npx 零配置**  
> 工具已升级为**可发布 npx 包**：`npx peekoo init <目录>` 生成干净 SwiftUI 工程（零 Peeko 依赖），`npx peekoo dev` 从项目 `Sources/` 自动发现入口视图（解析 `WindowGroup`）并热替换，工具链全部缓存到 `~/.peeko/`，用户工程不被污染。下文 §3.3 / FR / 验收里的 `Preview/` 目录、`npm run dev` 等描述均已过时，现行用法见 `README.md`、`集成指南.md`。

> ⚠️ **方案变更（2026-12-07）：L1 编译层已从 Injection 换成自研「视图即插件」**
>
> 变更原因（均为实测，非推断）：
> 1. `run.sh` 依赖的 `@sweetpad/hotreload` **npm 包不存在**（registry 404）。
> 2. **Injection 路线必须有 Xcode**：InjectionNext 三种模式分别依赖 Xcode SourceKit、DerivedData 的 `.xcactivitylog`（Xcode 16.3+ 需 `EMIT_FRONTEND_COMMAND_LINES=YES`）、patch Xcode 内 `swift-frontend`；维护者对纯 SwiftPM 的说法是 "unchartered territory"（issue #56）。
> 3. 唯一不依赖 Xcode 的注入库 **SwiftReload** 补丁器只处理 `func` / `class` 声明，**struct 与计算属性（含 `var body`）不在处理范围**，撑不起 SwiftUI。
>
> 现行架构：被预览代码不进 app target，由 `npm run dev`（`tools/lp-dev.mjs`）用 swiftc 单独编成 dylib，宿主 `HotReloadAgent` 轮询 `.hotreload/`、dlopen、通过 `LPViewFactory` 拿到 `AnyView` 替换根视图。实测单次热替换约 2s（Intel / macOS 14.8.9 / Swift 6.0.3，仅 CLT）。
>
> **与本文档的差异**：§3.3 四层架构中 L1 改为自研薄层；ADR-1 前提失效；FR-4「状态保持」口径改为「`@AppStorage` 保留、`@State` 重置」；新增 npm 集成形态（见 `集成指南.md`）。其余 MVP 目标、非目标、Roadmap 判据基本不变。
> 现行说明见 `README.md`。

| 项 | 内容 |
|---|---|
| 产品代号 | Peeko |
| 文档版本 | v0.1 |
| 状态 | 待 P1（macOS 首次编译验证）确认 |
| 日期 | 2026-12-07 |
| 目标平台 | macOS 14+ / Swift 6.0 / Apple Silicon & Intel |
| 定位 | 自用开发工具，非上架产品 |
| 核心策略 | **编译层外包，体验层自研** |
| 相关文档 | `README.md`（使用说明）、`方案梳理.md`（精简决策版） |

---

## 1. 背景与问题

### 1.1 现状
开发 macOS 小工具时，写 SwiftUI 的最小闭环本应是「改代码 → 看效果」。但目前唯一的官方所见即所得入口是 **Xcode Previews + Canvas**，它要求：

- 安装十几个 GB 的完整 Xcode；
- 创建并维护 `.xcodeproj` 工程；
- 每次项目打开、索引、预览编译都伴随显著等待；
- 即使只写一个 `MenuBarExtra` 菜单栏小工具，也要背整套 IDE。

对于「不上架、不签名、本地自用的 SwiftUI 小工具」，这些成本与产出严重不匹配。

### 1.2 根因拆解
Xcode 预览由四层组成：

| 层 | 职责 | 是否笨重来源 |
|---|---|---|
| L1 增量编译 Swift（dylib / preview-thunk） | 把变更文件重编成动态库 | ✅ **是**，绑定完整工具链 |
| L2 预览进程隔离（stub + debug.dylib + XPC） | 预览崩了不拖垮 IDE | 中等 |
| L3 入口声明（`#Preview` 宏） | 静态发现可预览视图 | 轻 |
| L4 Canvas 渲染窗口与刷新调度 | 显示 + 变更检测 | 轻 |

**结论**：用户感知的「笨重」几乎全部来自 L1。L2–L4 本身都是几十到几百行代码的轻活。

### 1.3 机会
L1 已有成熟开源实现（InjectionIII / InjectionNext）：它同样做「增量编译 → 生成 dylib → 注入运行中的进程」，并把 SwiftPM 缺失的 linker flag、环境变量由 SweetPad 自动补齐。**把 L1 外包，自己只做 L2–L4，即可用极小成本复刻 80% 的预览体验。**

---

## 2. 产品目标

### 2.1 一句话目标
> 让 macOS 小工具开发者**不打开 Xcode**，改一行 SwiftUI 代码后约 1 秒内在独立窗口看到结果。

### 2.2 成功指标

| 指标 | 定义 | 目标 |
|---|---|---|
| **北极星** | 日均打开 Xcode 次数 | 从「每次调 UI」降至 **0** |
| 刷新延迟 | 保存 → 界面变化可见（P95） | ≤ 2s（目标 ~1s） |
| 状态保持率 | 热更后 `@State` / `@AppStorage` 值保留 | 100% |
| 热更成功率 | 合规变更（见 §7）触发成功刷新的比例 | ≥ 95% |
| 首次冷启动 | `./run.sh` → 窗口出现 | ≤ 60s（含 SwiftPM 依赖拉取） |
| 环境成本 | 是否需要完整 Xcode.app | **否**，仅 Command Line Tools |

### 2.3 目标用户与场景

**Persona**：独立开发者 / 业余做自用 macOS 小工具的人，熟悉 SwiftUI 基础，使用 VS Code / Cursor，机器不愿装完整 Xcode。

**User Story**：
- 作为小工具开发者，我想改 `Text` 的字体后立刻看到效果，不用 Cmd+R，以便快速调间距和配色。
- 作为小工具开发者，我想在浅色和深色下并排看同一个界面，以便一次改完两种模式。
- 作为小工具开发者，我想让预览常驻菜单栏、点开即用，以便不占 Dock 和桌面窗口。
- 作为小工具开发者，我想在写错语法时保留上一次正常界面，以便对照着改而不是面对白屏。

### 2.4 非目标（Non-Goals，明确不做）

| 不做 | 原因 |
|---|---|
| 上架 App Store / Developer ID 签名 / 公证 | 自用工具，超出预览范畴 |
| iOS 真机 / 模拟器预览 | 引入 Xcode 工具链依赖，违背初衷 |
| Canvas 式属性面板双向改写源码 | 需 SwiftSyntax 结构化源码改写，月级工程 |
| 拖拽搭建 / 低代码可视化编辑 | 另一个产品形态 |
| SwiftUI → Flutter 转译 | 保真度下降 + 数周成本，自用场景不划算 |
| 自研增量编译器 / dlopen 加载器 | 重造 L1，收益≈0、坑极深 |
| 100% 支持任意 SwiftUI 语法 | 承认边界，超限降级 |

---

## 3. 方案与架构

### 3.1 核心策略

> **编译层外包，体验层自研。只走「Injection + SwiftPM 宿主」这一条路线。**

### 3.2 路线选型对比

| 路线 | 一次性成本 | 保真度 | 状态保持 | 结论 |
|---|---|---|---|---|
| **A. Injection + SwiftPM 宿主** | **0.5~1 天** | 100% 原生 SwiftUI | ✅ 注入活进程，天然保留 | ✅ **采纳** |
| B. 自写 dlopen / 增量 thunk | 数周 | 100% | 需自研 | ❌ 重踩 Swift ABI 不稳定、`-interposable`、符号约定 |
| C. SwiftUI 子集 → Flutter 转译 + 热重载 | 数周起 | 近似（Flutter 控件 ≠ SwiftUI 控件） | ✅ | ❌ 拿复杂度换跨平台，自用不划算 |

### 3.3 四层架构

```
┌─ L4 体验层（自研）──────────────────────────────────────┐
│  WindowGroup / MenuBarExtra 宿主                          │
│  PreviewVariantsView（浅色/深色 + 多尺寸并排）              │
│  Settings（形态 / 变体开关）                               │
└─────────────────────────────────────────────────────────┘
                    ↑ 渲染 & 交互
┌─ L3 刷新桥接（自研，2 行）───────────────────────────────┐
│  @ObserveInjection var inject   // 订阅注入通知            │
│  .enableInjection()             // AnyView 类型擦除防 diff 崩 │
└─────────────────────────────────────────────────────────┘
                    ↑ 变更通知
┌─ L1 编译 + 注入（外包，零代码）──────────────────────────┐
│  InjectionNext / InjectionIII：增量编译 → dylib → 注入进程  │
│  SweetPad：自动补齐 -Xlinker -interposable、关沙盒/       │
│           Hardened Runtime、EMIT_FRONTEND_COMMAND_LINES   │
└─────────────────────────────────────────────────────────┘
                    ↑ 保存事件
┌─ L2 变更检测（自研，约 60 行）───────────────────────────┐
│  PreviewWatcher：DispatchSource 监听 + 0.35s 去抖 + 日志   │
└─────────────────────────────────────────────────────────┘
```

**数据流**：`⌘S` → 文件监听（或 Injection 自带监听）→ 增量编译 dylib → 注入活进程 → `@ObserveInjection` 使视图失效 → SwiftUI 重建 body → 窗口刷新，`@State` / `@AppStorage` 保留。

### 3.4 与 Xcode Previews 的差异（刻意选择）

| 维度 | Xcode Previews | Peeko |
|---|---|---|
| 编译 | AOT `-Onone` + debug.dylib / thunk | 交给 Injection，产物同为 dylib |
| 运行载体 | 每次变更常重启独立预览进程 | **注入常驻活进程**，不重启 |
| 状态 | 多数场景重置 | **保留** |
| 进程隔离 | 有（XPC + stub） | v0.1 无，v0.2 补错误隔离 |
| 可视化编辑 | 有（Canvas 双向改码） | 明确不做 |

### 3.5 借鉴自 Flutter 热重载 / Xcode 预览的架构原则
1. **分层且层间只传「变更集」**，不传全量；
2. **状态与视图分离**，预览状态外置，重建视图不销毁状态；
3. **两档刷新**：能热更就热更，不能就降级重启，并明确告知用户；
4. **开发态与发布态分离**：预览用的 flag / 注解仅作用于 debug，不污染产物。

> 抄的是架构，不是编译器实现。Dart VM 的 `reloadSources` 无法在 Swift 侧复刻，也不必复刻。

---

## 4. MVP 范围（v0.1）

### 4.1 MVP 定义
> **最小可验证闭环：一个窗口、一个入口、改代码保存即刷新、状态不丢、一键启动。**

MVP **只承诺**下列 6 项。工程里已存在的「菜单栏形态 / 多变体面板」属于**预置增强（P2）**，代码先行交付，但不计入 MVP 验收，待 P1 验证通过后再启用。这样做是为了让首次验证的失败面收敛到最小。

### 4.2 MVP 功能清单

| ID | 功能 | 说明 | 优先级 |
|---|---|---|---|
| FR-1 | 预览宿主窗口 | 普通 `WindowGroup`，标题 Peeko，等价于 Canvas 画布 | P0 |
| FR-2 | 单一预览入口 | 约定 `PreviewView.swift` 的 `PreviewView` 为唯一被预览视图 | P0 |
| FR-3 | 保存自动刷新 | 修改 `PreviewView.swift` 保存后约 1s 自动刷新，无需 Cmd+R | P0 |
| FR-4 | 状态保持 | `@State` / `@AppStorage` 值在热更后不丢 | P0 |
| FR-5 | 热更接线 | `Inject` 依赖 + `-Xlinker -interposable`（仅 debug）+ 两行注解 | P0 |
| FR-6 | 一键启动 | `run.sh` 走 SweetPad 热重载环境，含 `--plain` 回退 | P0 |

### 4.3 MVP 验收标准（可测试）

| ID | 验收用例 | 预期结果 |
|---|---|---|
| AC-1 | 干净 Mac（仅 CLT + InjectionNext + SweetPad）执行 `./run.sh` | 出现 Peeko 窗口，无编译错误 |
| AC-2 | 将 `Text(greeting).font(.title2.bold())` 改为 `.font(.largeTitle)` 并保存 | **≤ 2s** 内窗口字体变化，进程未重启 |
| AC-3 | 点击「+1」使 count=3，再修改文案并保存 | count 仍为 **3**，`greeting` 保持用户输入值 |
| AC-4 | 修改 `VStack` 的 `spacing` / 增删一个 `Button` | 布局即时更新 |
| AC-5 | 新增一个带存储属性后保存 | 预览重置或崩溃 → 重启 App 恢复（符合 §7 边界，不算缺陷） |
| AC-6 | 执行 `./run.sh --plain` | 窗口正常出现，但改代码不热更（明确的降级路径） |

### 4.4 MVP 明确不做
- 菜单栏形态、多变体面板（代码已预置，**不纳入 v0.1 验收**）
- 错误浮层 / 保持上次成功预览
- 多预览入口、设备预设持久化
- 日志面板、注入状态指示器
- 任何形式的源码改写或代码生成

### 4.5 MVP 排期与成本

| 阶段 | 内容 | 时间 |
|---|---|---|
| P0 环境准备 | CLT、InjectionNext、SweetPad | 0.5 天 |
| P1 编译验证（**唯一不确定项**） | Mac 上首次 `./run.sh`，修复工具链/API/flag 报错 | 0.5 天 |
| 合计 | | **1 天** |

> 工程代码已交付（`Peeko.zip`），代码成本计 0。P1 是唯一风险点：当前工程在 Linux 沙盒编写，**未经 macOS 编译验证**。

---

## 5. 功能规格（含预置增强）

### 5.1 FR-1 预览宿主
- 默认普通窗口，`minWidth 360 / minHeight 460`，`.windowResizability(.contentSize)`。
- 首次 `onAppear` 启动 `PreviewWatcher`。

### 5.2 FR-7 双形态切换（P2，已预置）
- `Cmd+,` 打开 Settings：`普通窗口`（默认） / `菜单栏`。
- 菜单栏形态使用 `MenuBarExtra` + `.menuBarExtraStyle(.window)`，系统图标 `eye`，点开弹出面板。
- 形态切换写入 `@AppStorage("previewMode")`，**重启 App 后生效**。
- 兼容性：`defaultLaunchBehavior` 为 macOS 14+ API；低版本部署需删除该行并手动关窗口。

### 5.3 FR-8 多变体面板（P2，已预置）
- 开关 `@AppStorage("showVariants")`，开启后以 `PreviewVariantsView` 替代单视图。
- 并排渲染 `PreviewView` 两栏：**浅色 / 深色**。
- 顶部分段控件切换尺寸：**手机 320×420 / 平板 500×420 / 桌面 720×460**。
- 「深色预览」总开关可强制两栏均为深色。
- 被预览主体始终是 `PreviewView`，变体仅叠加 `.environment(\.colorScheme)` 与 frame —— **用户仍只改一个文件**。

### 5.4 FR-9 热更接线约束
- `Package.swift`：`Inject` ≥1.2.4；`.unsafeFlags(["-Xlinker","-interposable"], .when(configuration: .debug))`。
- 根视图必须同时具备 `@ObserveInjection var inject` 与 `.enableInjection()`；只给根视图加即可，子树改动由整树失效拾取。
- macOS App 必须关沙盒与 Hardened Runtime（SweetPad 自动设 `ENABLE_APP_SANDBOX=NO` / `ENABLE_HARDENED_RUNTIME=NO`）。
- Xcode 16.3+ 需 `EMIT_FRONTEND_COMMAND_LINES=YES`（SweetPad 自动设）。

---

## 6. 非功能需求

| 类目 | 要求 |
|---|---|
| 性能 | 热更 P95 ≤ 2s；宿主常驻内存 ≤ 150MB；宿主启动 ≤ 2s（不含首次编译） |
| 依赖 | 仅 Command Line Tools；不依赖完整 Xcode.app；全部工具免费开源 |
| 兼容 | macOS 14+ / Swift 6.0 / arm64 + x86_64；InjectionNext 或 InjectionIII |
| 隔离 | v0.1 不保证预览崩溃不拖垮宿主；v0.2 通过错误隔离 + 保持上次成功预览补齐 |
| 安全 | 仅本地文件监听与本地进程注入；不联网、不上传代码、无遥测 |
| 可维护 | 预览相关 flag / 注解仅作用于 debug；Release 构建不受污染 |
| 可移植 | 纯 SwiftPM，无 `.xcodeproj`；可用 VS Code / Cursor / Zed 任一编辑器 |

---

## 7. 热更边界与降级策略

### 7.1 变更分类

| 变更类型 | 档位 | 行为 |
|---|---|---|
| body 内布局 / 样式 / 文案 / 方法体 | 🟢 热更 | 保存即刷新，状态保留 |
| 新增/删除带存储属性、改函数签名、改类型定义 | 🔴 重启 | Injection 不支持，重启 App |
| 新增 `.swift` 文件 / 改名 / 删除 | 🔴 重启 | 已知限制，重启一次 |
| 改 `Package.swift` 依赖 / 资源文件 | 🔴 重启 | 需完整重建 |
| 语法错误 | 🟡 v0.1：控制台报错 / 预览失效<br>🟢 v0.2：保持上次成功预览 + 错误浮层 | 不白屏 |

### 7.2 降级路径
1. 优先：`./run.sh`（SweetPad 热重载环境）
2. 注入不可用：退 InjectionIII 经典模式手动加载 bundle
3. 仍不可用：`./run.sh --plain` + 手动重启 —— **仍达成「不开 Xcode」的核心目标**

**总止损线**：若 P1 一天内跑不通，停在第 3 档，沉没成本仅半天，不再投入。

---

## 8. 决策记录（ADR 摘要）

| ID | 决策 | 理由 |
|---|---|---|
| ADR-1 | 编译层外包给 Injection，不自研 dlopen / 增量 thunk | 自研需处理 Swift ABI 不稳定、符号约定、`-interposable`，数周成本且无额外收益 |
| ADR-2 | 不引入 SwiftUI→Flutter 转译 | Flutter 控件 ≠ SwiftUI 控件，保真度下降；自用场景不需要「一份 UI 跑多端」 |
| ADR-3 | 纯 SwiftPM、无 `.xcodeproj` | 避免回到 Xcode 工程体系；SwiftPM 缺失的 Build Settings 由 SweetPad 补齐 |
| ADR-4 | 注入常驻活进程，而非每次重启独立预览进程 | 比 Xcode 预览更快，且天然保留状态 |
| ADR-5 | 不做 Canvas 式双向源码改写 | 需 SwiftSyntax 结构化改写，是「设计工具」而非「预览工具」，月级工程 |
| ADR-6 | MVP 只承诺单视图闭环，预置增强不计入验收 | 收敛首次验证的失败面，避免多变量同时排错 |

---

## 9. 后续功能规划（Roadmap）

> 排期以「P1 验证通过」为前提。每项均标注价值 / 成本 / 优先级，未达终止条件即停。

### v0.2 · 稳定性（建议优先，2~3 天）

| ID | 功能 | 价值 | 成本 | 优先级 | 验收 |
|---|---|---|---|---|---|
| F-01 | **错误隔离浮层** | 语法错误时保留上一次成功预览，旁边叠错误提示，不白屏 | 0.5 天 | **P1** | 写错一个括号 → 界面仍可看见 + 显示错误信息 |
| F-02 | **注入状态指示器** | 宿主顶部显示「已连接 / 注入中 / 未连接」，消除「改了没反应」的困惑 | 0.5 天 | **P1** | 断开 InjectionNext → 指示器变红 |
| F-03 | **结构变更检测 + 一键重启** | 自动识别「加了存储属性」等 🔴 变更，提示并一键重启 | 0.5 天 | P1 | 加属性 → 弹出「需重启」按钮而非直接崩 |
| F-04 | 日志面板 | 窗口内显示监听/注入日志，不用切终端 | 0.5 天 | P2 | 保存后日志出现时间戳记录 |
| F-05 | 崩溃隔离（子进程承载预览） | 预览崩了宿主不退出 | 1~2 天 | P2 | 强制注入失败 → 宿主存活并可重载 |

> v0.2 是**投入产出比最高**的一段：全部在体验层，不碰编译层，直接解决「不敢 trust 这个工具」的问题。

### v0.3 · 多预览能力（2~3 天）

| ID | 功能 | 价值 | 成本 | 优先级 | 验收 |
|---|---|---|---|---|---|
| F-06 | 多预览入口注册 | 像 `#Preview` 一样声明多个视图，侧栏切换 | 1 天 | P1 | 注册 3 个视图 → 下拉切换即时预览 |
| F-07 | 变体配置持久化 | 尺寸档位 / 深色开关写入 `@AppStorage`，重启保留 | 0.5 天 | P2 | 重启后保持上次档位 |
| F-08 | 自定义设备预设 | 用户可增改尺寸列表（JSON 配置） | 0.5 天 | P2 | 加一个 1440×900 → 面板出现 |
| F-09 | 新旧版本并排 diff | 保留上一版渲染快照，与当前版并排高亮差异 | 1 天 | P2 | 改颜色 → 两版并排可见差异 |

### v1.0 · 体验层探索（需先评估，1~2 周）

| ID | 功能 | 判断 |
|---|---|---|
| F-10 | 只读视图树检查器 | 显示当前视图的节点层级与修饰符链，辅助调布局。**只读**，不改源码 |
| F-11 | 轻量属性面板 | ⚠️ **默认不做**。仅支持「改已存在的字面量参数」可控制在 2~3 天；一旦要支持任意属性/双向改码即触达 ADR-5 红线，须重新立项 |
| F-12 | 预览快照导出 PNG | 低成本，可顺带做 |
| F-13 | 预览历史 / 回滚 | 依赖 F-09，评估后再定 |

### Never · 明确排除

| 项 | 排除理由 |
|---|---|
| Canvas 式 SwiftSyntax 双向源码改写 | ADR-5，另一个产品形态 |
| SwiftUI → Flutter / 多端转译 | ADR-2 |
| 自研增量编译器 / dlopen 加载器 | ADR-1 |
| 拖拽搭建 / 低代码 schema | 与「写代码的人」这一 persona 不符 |
| iOS 真机 / 模拟器 / 上架签名公证 | 必然拉回 Xcode 工具链 |

### 优先级判据（Go / No-Go）
新增功能必须同时满足三条，否则进 Never：
1. **不触碰 L1 编译层**；
2. **不改「只改一个 `PreviewView.swift`」的使用心智**；
3. **能减少打开 Xcode 的次数，或减少因预览不可信产生的等待**。

---

## 10. 里程碑

| 里程碑 | 内容 | 时间 | 出口条件 |
|---|---|---|---|
| M0 工程交付 | ✅ 已完成：`Peeko.zip` + README + 方案梳理 + 本 PRD | — | 代码可读、文档可执行 |
| **M1 MVP 验证** | Mac 上 P0+P1，跑通 AC-1~AC-6 | **1 天** | AC-2 / AC-3 通过即宣布 MVP 达成 |
| M2 稳定性 | v0.2 F-01~F-03 | 2 天 | 写错语法不再白屏 |
| M3 多预览 | v0.3 F-06 / F-07 | 2 天 | 多入口切换可用 |
| M4 评估点 | 复盘北极星指标 | — | 若 Xcode 打开次数已为 0 → **停**，不再投入 |

> **M1 之后任何阶段都可停**。判断标准只有一条：它有没有让你更少打开 Xcode。有就继续，没有就停在 M1。

---

## 11. 依赖、风险与应对

| 风险 | 概率 | 影响 | 应对 |
|---|---|---|---|
| 工程未经 macOS 编译验证 | 高 | M1 阻塞 | 预留 0.5 天修 API/flag 报错；报错信息发回即收口，**不扩功能** |
| InjectionNext 本机连不上 | 中 | 热更失效 | 退 InjectionIII 经典模式；再退 `--plain` 手动重启 |
| `defaultLaunchBehavior` API 不可用 | 中 | 编译错 | 删该行（README 已注明） |
| 改存储属性导致注入崩溃 | 高（用户操作） | 预览重置 | §7 已列明边界；v0.2 F-03 自动检测提示重启 |
| 工具链大版本升级致 flag 失效 | 低 | 热更失效 | 每次 Xcode/Swift 大版本复核一次 linker flag，维护成本近 0 |
| Injection 项目停止维护 | 低 | 长期可用性 | 产物为纯 SwiftPM，可替换注入引擎；L2–L4 自研层不受影响 |

**外部依赖清单**：Xcode Command Line Tools、InjectionNext（或 InjectionIII）、SweetPad（VS Code 扩展）、Inject（SPM 包）、Node/npx（仅 `run.sh` 用）。

---

## 12. 成本总账

| 项 | 成本 |
|---|---|
| 环境（CLT + InjectionNext + SweetPad） | 0.5 天，全部免费 |
| 工程代码 | **0**（已交付） |
| MVP 验证与修错 | 0.5 天 |
| 日常写视图 | **0** —— 只改 `PreviewView.swift` |
| 维护 | 近 0，仅工具链大版本复核 |
| 硬件 | 任意 Mac + CLT，**不需要完整 Xcode** |

**成本上限守门规则**：任一阶段若开始涉及「自己编译 Swift / 改写源码 / 引入第二套 UI 框架」，立即停止并回到 §2.4 非目标清单复核。

---

## 13. 附录

### 13.1 工程目录
```
Peeko/
├── Package.swift                     # SwiftPM 清单 + interposable flag
├── run.sh                            # 一键启动（--plain 降级）
├── .vscode/settings.json             # SweetPad 热重载开关
├── README.md                         # 使用说明 / 排错
├── 方案梳理.md                        # 精简决策版
├── 轻量SwiftUI预览工具PRD.md          # 本文档
└── Sources/Peeko/
    ├── PeekoApp.swift         # 窗口/菜单栏双形态宿主 + Settings
    ├── PreviewView.swift             # ⭐ 用户唯一需要改的文件
    ├── PreviewVariantsView.swift     # 多变体面板（预置增强）
    └── PreviewWatcher.swift          # 文件监听 + 去抖
```

### 13.2 术语
| 术语 | 含义 |
|---|---|
| 编译层（L1） | 增量编译 Swift 生成 dylib 并注入进程，本方案外包给 Injection |
| 体验层（L2–L4） | 变更检测、刷新桥接、预览宿主，本方案自研 |
| 热更 🟢 | 不重启进程、保留状态的刷新 |
| 重启 🔴 | 结构变更导致注入不可用，需重跑 App |
| interposable | linker flag，允许运行时替换函数实现，注入的前提 |
| thunk / debug.dylib | Xcode 预览的增量编译产物形态，本方案不直接复刻 |

### 13.3 未决问题（Open Questions）
1. M1 验证所用 macOS / Swift / InjectionNext 具体版本组合 → 验证后回填文档头「目标平台」。
2. 是否需要在 v0.2 引入子进程隔离（F-05）→ 取决于 M1 实测注入崩溃频率。
3. F-11 轻量属性面板是否立项 → M4 复盘后再定，默认不做。
