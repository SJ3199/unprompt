use base64::{engine::general_purpose::STANDARD, Engine};
use image_to_prompt::*;
use std::collections::HashMap;
use std::io::Read;
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("错误：{}", e);
            ExitCode::FAILURE
        }
    }
}

struct Opts {
    pos: Vec<String>,
    map: HashMap<String, String>,
    flags: Vec<String>,
}
impl Opts {
    fn parse(args: &[String]) -> Self {
        let mut o = Opts { pos: vec![], map: HashMap::new(), flags: vec![] };
        let mut i = 0;
        while i < args.len() {
            let a = &args[i];
            if let Some(k) = a.strip_prefix("--") {
                if let Some((k, v)) = k.split_once('=') {
                    o.map.insert(k.to_string(), v.to_string());
                } else if i + 1 < args.len() && !args[i + 1].starts_with("--") {
                    o.map.insert(k.to_string(), args[i + 1].clone());
                    i += 1;
                } else {
                    o.flags.push(k.to_string());
                }
            } else {
                o.pos.push(a.clone());
            }
            i += 1;
        }
        o
    }
    fn get(&self, k: &str) -> Option<&str> {
        self.map.get(k).map(|s| s.as_str())
    }
    fn has(&self, k: &str) -> bool {
        self.flags.iter().any(|f| f == k) || self.map.contains_key(k)
    }
    fn env_or(&self, k: &str, env: &str) -> Option<String> {
        self.get(k).map(|s| s.to_string()).or_else(|| std::env::var(env).ok())
    }
}

const HELP: &str = "\
dim14 — 十四维图片拆解（Rust 核心）

用法：
  image-to-prompt categories [--json]
  image-to-prompt analyze <图片路径|URL> [选项]
  image-to-prompt compile --platform <平台> (--text <文本> | --file <文件>)
  image-to-prompt export-categories <输出路径>
  image-to-prompt test-connection [--backend api|muse] [后端选项]

analyze 选项：
  --category <id|中文名>   默认 full（全图复现）；见 categories
  --intent <意图>          recreate|borrow-style|borrow-composition|borrow-both|multi-image|repair
  --format <格式>          paragraph（默认，一段中文）| json（元素级结构化）
  --platform <平台>        generic|midjourney|flux|gpt-image|stable-diffusion
  --custom <目标>          category=custom 时的抽取目标
  --extra <补充要求>
  --dry-run                只输出完整请求包，不调用模型（无 key 也可测）

双后端：
  --backend api（默认）    OpenAI 兼容：--base-url/--api-key/--model
                           环境变量 ITP_API_BASE_URL / ITP_API_KEY / ITP_API_MODEL
  --backend muse           我的 Muse 中转：--relay-url/--relay-token
                           环境变量 ITP_RELAY_URL / ITP_RELAY_TOKEN
";

fn run(args: &[String]) -> Result<(), String> {
    let Some(cmd) = args.first() else {
        print!("{}", HELP);
        return Ok(());
    };
    let opts = Opts::parse(&args[1..]);
    match cmd.as_str() {
        "categories" => {
            if opts.has("json") {
                println!("{}", export_categories_json());
            } else {
                for c in CATEGORIES {
                    println!("{:<14} {} — {}", c.id, c.name, c.focus);
                }
            }
            Ok(())
        }
        "export-categories" => {
            let path = opts.pos.first().ok_or("缺少输出路径")?;
            std::fs::write(path, export_categories_json()).map_err(|e| e.to_string())?;
            println!("已导出 {} 个分类到 {}", CATEGORIES.len(), path);
            Ok(())
        }
        "compile" => {
            let platform = Platform::parse(opts.get("platform").unwrap_or("generic"))
                .ok_or("未知平台")?;
            let text = if let Some(t) = opts.get("text") {
                t.to_string()
            } else if let Some(f) = opts.get("file") {
                std::fs::read_to_string(f).map_err(|e| e.to_string())?
            } else {
                let mut s = String::new();
                std::io::stdin().read_to_string(&mut s).map_err(|e| e.to_string())?;
                s
            };
            println!("{}", compile_platform(text.trim(), platform));
            Ok(())
        }
        "analyze" => analyze(&opts),
        "test-connection" => test_connection(&opts),
        "-h" | "--help" | "help" => {
            print!("{}", HELP);
            Ok(())
        }
        other => Err(format!("未知子命令 {}，用 --help 查看用法", other)),
    }
}

fn image_ref(input: &str) -> Result<String, String> {
    if input.starts_with("http://") || input.starts_with("https://") || input.starts_with("data:") {
        return Ok(input.to_string());
    }
    let bytes = std::fs::read(input).map_err(|e| format!("读图片失败 {}：{}", input, e))?;
    let mime = match input.rsplit('.').next().unwrap_or("").to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => "image/png",
    };
    Ok(format!("data:{};base64,{}", mime, STANDARD.encode(&bytes)))
}

fn analyze(opts: &Opts) -> Result<(), String> {
    let input = opts.pos.first().ok_or("缺少图片路径或 URL")?;
    let cat = category(opts.get("category").unwrap_or("full"))
        .ok_or("未知分类，用 categories 查看")?;
    let intent = Intent::parse(opts.get("intent").unwrap_or("recreate")).ok_or("未知意图")?;
    let format = OutputFormat::parse(opts.get("format").unwrap_or("paragraph")).ok_or("未知格式")?;
    let platform = Platform::parse(opts.get("platform").unwrap_or("generic")).ok_or("未知平台")?;
    let backend = opts.get("backend").unwrap_or("api");
    let system = build_system_prompt(cat, intent, format, platform, opts.get("custom"));
    let user = build_user_prompt(cat, intent, opts.get("extra"));
    let img = image_ref(input)?;

    if opts.has("dry-run") {
        let pkg = match backend {
            "muse" => serde_json::json!({
                "backend": "muse",
                "relay_url": opts.env_or("relay-url", "ITP_RELAY_URL").unwrap_or_else(|| "<未配置>".into()),
                "request": build_relay_request(cat, intent, format, platform, &system, &user, &redact_image_ref(&img)),
            }),
            _ => serde_json::json!({
                "backend": "api",
                "base_url": opts.env_or("base-url", "ITP_API_BASE_URL").unwrap_or_else(|| "https://api.openai.com/v1".into()),
                "request": build_api_request(
                    &opts.env_or("model", "ITP_API_MODEL").unwrap_or_else(|| "<未配置模型>".into()),
                    &system, &user, &redact_image_ref(&img)),
            }),
        };
        println!("{}", serde_json::to_string_pretty(&pkg).unwrap());
        return Ok(());
    }

    match backend {
        "api" => {
            let base = opts.env_or("base-url", "ITP_API_BASE_URL")
                .unwrap_or_else(|| "https://api.openai.com/v1".into());
            let key = opts.env_or("api-key", "ITP_API_KEY")
                .ok_or("未配置 API key：--api-key 或环境变量 ITP_API_KEY（或先用 --dry-run）")?;
            let model = opts.env_or("model", "ITP_API_MODEL")
                .ok_or("未配置模型：--model 或环境变量 ITP_API_MODEL")?;
            let url = format!("{}/chat/completions", base.trim_end_matches('/'));
            let resp = ureq::post(&url)
                .set("Authorization", &format!("Bearer {}", key))
                .send_json(build_api_request(&model, &system, &user, &img))
                .map_err(|e| format!("API 请求失败：{}", e))?;
            let v: serde_json::Value = resp.into_json().map_err(|e| e.to_string())?;
            let text = v["choices"][0]["message"]["content"].as_str()
                .ok_or_else(|| format!("API 响应无内容：{}", v))?;
            println!("{}", text.trim());
            Ok(())
        }
        "muse" => {
            let relay = opts.env_or("relay-url", "ITP_RELAY_URL")
                .ok_or("未配置中转地址：--relay-url 或环境变量 ITP_RELAY_URL")?;
            let token = opts.env_or("relay-token", "ITP_RELAY_TOKEN")
                .ok_or("未配置配对令牌：--relay-token 或环境变量 ITP_RELAY_TOKEN")?;
            let url = format!("{}/analyze", relay.trim_end_matches('/'));
            let resp = ureq::post(&url)
                .set("Authorization", &format!("Bearer {}", token))
                .send_json(build_relay_request(cat, intent, format, platform, &system, &user, &img))
                .map_err(|e| format!("中转请求失败：{}", e))?;
            let body = resp.into_string().map_err(|e| e.to_string())?;
            println!("{}", parse_relay_body(&body));
            Ok(())
        }
        other => Err(format!("未知后端 {}（api|muse）", other)),
    }
}

/// 解析中转响应：SSE（data: {\"delta\":\"...\"} / data: [DONE]）或普通 JSON（{\"text\":...}）。
pub fn parse_relay_body(body: &str) -> String {
    let trimmed = body.trim();
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(trimmed) {
        if let Some(t) = v["text"].as_str() {
            return t.trim().to_string();
        }
    }
    let mut out = String::new();
    for line in body.lines() {
        let Some(data) = line.trim().strip_prefix("data:") else { continue };
        let data = data.trim();
        if data == "[DONE]" || data.is_empty() {
            continue;
        }
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(data) {
            if let Some(d) = v["delta"].as_str().or_else(|| v["text"].as_str()) {
                out.push_str(d);
            }
        } else {
            out.push_str(data);
        }
    }
    if out.is_empty() {
        trimmed.to_string()
    } else {
        out.trim().to_string()
    }
}

fn test_connection(opts: &Opts) -> Result<(), String> {
    match opts.get("backend").unwrap_or("api") {
        "muse" => {
            let relay = opts.env_or("relay-url", "ITP_RELAY_URL").ok_or("未配置中转地址")?;
            let token = opts.env_or("relay-token", "ITP_RELAY_TOKEN").unwrap_or_default();
            let resp = ureq::get(&format!("{}/health", relay.trim_end_matches('/')))
                .set("Authorization", &format!("Bearer {}", token))
                .call()
                .map_err(|e| format!("中转连接失败：{}", e))?;
            println!("中转 /health {}：{}", resp.status(), resp.into_string().unwrap_or_default());
            Ok(())
        }
        _ => {
            let base = opts.env_or("base-url", "ITP_API_BASE_URL")
                .unwrap_or_else(|| "https://api.openai.com/v1".into());
            let key = opts.env_or("api-key", "ITP_API_KEY").ok_or("未配置 API key")?;
            let resp = ureq::get(&format!("{}/models", base.trim_end_matches('/')))
                .set("Authorization", &format!("Bearer {}", key))
                .call()
                .map_err(|e| format!("API 连接失败：{}", e))?;
            println!("API /models 状态 {}", resp.status());
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::parse_relay_body;
    #[test]
    fn sse_delta_concat() {
        let body = "data: {\"delta\":\"奶油粉\"}\n\ndata: {\"delta\":\"购物篮\"}\n\ndata: [DONE]\n";
        assert_eq!(parse_relay_body(body), "奶油粉购物篮");
    }
    #[test]
    fn json_text() {
        assert_eq!(parse_relay_body("{\"text\":\" hello \"}"), "hello");
    }
}
