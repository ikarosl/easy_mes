# 怎样在提交前检查接口和依赖？

在仓库根目录安装依赖后，运行 `corepack pnpm architecture:check`。它会检查 API 源码、构建后端，在临时目录生成管理端请求并逐个比对。检查不会覆盖管理端文件。项目根目录的 [package.json](../package.json) 规定了 Node.js 和 pnpm 版本。

## 怎样在本地提交时自动检查？

先用 `git config --get core.hooksPath` 和 `git rev-parse --git-path hooks/pre-commit` 核对已有配置和钩子。有自己的提交钩子时，在其中调用 `corepack pnpm architecture:check --staged` 并保留失败状态。没有其他钩子时，已启用 `extensions.worktreeConfig` 的工作树可用 `git config --worktree core.hooksPath .githooks` 启用[项目钩子](../.githooks/pre-commit)。未启用时，`--worktree` 会影响同一仓库的其他工作树，先手动运行检查。

本地钩子跳过只改文档或普通页面的提交。编译和生成读取工作目录。如果暂存了检查涉及的文件，同时还有相关改动没暂存，请分开处理后再提交。不要把无关文件一起提交。[持续集成](../.github/workflows/architecture.yml)在拉取请求和推送到 main 时运行完整检查。

## 检查失败后怎么处理？

- 模块依赖有误时，按[模块分工](architecture.md)改用公开入口，移出领域层对数据库或 HTTP 框架的依赖。可运行 `corepack pnpm lint` 查看全部 ESLint 结果。
- 生成文件不一致时，核对接口定义，运行 `corepack pnpm openapi:generate` 并检查差异。单独核对生成文件用 `corepack pnpm openapi:check`。
- 普通业务响应新增存储服务、桶名、对象路径或文件校验值时，核对返回类型和实际序列化结果。附件管理和技术文件接口单独审阅。
- 检查会提示部分循环内执行 SQL 的写法、保存返回详情类型、候选接口和列表接口共用响应类型，以及已有响应增加至少 5 个字段路径的情况。页面直接调用普通列表查候选、收到变更通知后重复读取，由独立架构审阅对照[接口用途](api-conventions.md)核对。单个搜索框可以匹配多个字段。

## 怎样更新已核对的范围？

[基线](../scripts/architecture/baseline.json)按规则、文件、接口字段或代码位置记录已有问题的次数，也记录各接口成功响应的字段路径数。默认和当前提交比较，持续集成和目标分支的基准提交或推送前的提交比较。首次引入基线时由审阅者核对完整范围。

消除已有错误后，运行 `corepack pnpm architecture:check --record-review`，核实基线中已删除相应条目，和修复一起提交。这个命令也可在审阅提示和接口变动后更新记录。新增错误会阻止更新。手改本次基线无法放行较基准提交新增或扩大的错误。
