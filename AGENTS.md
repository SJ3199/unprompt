# AGENTS.md

Unprompt：Chrome 图片反推提示词插件 + Rust 核心。

## 结构
- `src/` Rust 反推核心（维度约束、意图路由、平台编译）
- `extension/` MV3 插件（悬浮窗 content.js、background、shared.js 三接入）
- `relay/` Muse 多租户中转 Worker
- `docs/` 设计规则、产品评审、输出长度规范

## 命令
- `cargo test` 核心测试
- `node --check extension/*.js` 插件语法检查

## 硬约束
- 密钥/凭据绝不进仓库：`keys/*.pem`、token、API key 一律排除，提交前扫描
- manifest `key` 是公钥（钉扩展 ID），可公开；私钥不可
- 输出字数预算见 docs/prompt-length.md，不得放宽
- UI 做减法：复制按钮最大、预览小图、设置极简，见 docs/design-rules.md
- 改维度约束须同步 Rust 核心与 extension/shared.js、categories.json
