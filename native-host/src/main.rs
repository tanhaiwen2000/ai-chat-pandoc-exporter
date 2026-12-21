use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[derive(Deserialize)]
struct Request {
    markdown: String,
    filename: String,
    #[serde(rename = "tableStyle", default = "default_table_style")]
    table_style: String,
}

fn default_table_style() -> String {
    "grid".to_string()
}

// [新增] 支持在 exe 同目录放 config.json 自定义保存路径，默认保存到桌面
#[derive(Deserialize)]
struct HostConfig {
    #[serde(rename = "outputDir")]
    output_dir: Option<String>,
}

fn resolve_output_dir(exe_dir: &Path) -> PathBuf {
    let config_path = exe_dir.join("config.json");
    if let Ok(text) = fs::read_to_string(&config_path) {
        if let Ok(cfg) = serde_json::from_str::<HostConfig>(&text) {
            if let Some(dir) = cfg.output_dir {
                let trimmed = dir.trim();
                if !trimmed.is_empty() {
                    if trimmed.eq_ignore_ascii_case("desktop") {
                        if let Some(p) = dirs::desktop_dir() {
                            return p;
                        }
                    } else if trimmed.eq_ignore_ascii_case("downloads") {
                        if let Some(p) = dirs::download_dir() {
                            return p;
                        }
                    } else {
                        let custom = PathBuf::from(trimmed);
                        let _ = fs::create_dir_all(&custom);
                        if custom.is_dir() {
                            return custom;
                        }
                    }
                }
            }
        }
    }

    dirs::desktop_dir()
        .or_else(dirs::download_dir)
        .unwrap_or_else(env::temp_dir)
}

#[derive(Serialize)]
struct Response {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn read_native_message() -> io::Result<String> {
    let mut len_buf = [0u8; 4];
    io::stdin().read_exact(&mut len_buf)?;
    let msg_len = u32::from_le_bytes(len_buf) as usize;
    let mut body = vec![0u8; msg_len];
    io::stdin().read_exact(&mut body)?;
    String::from_utf8(body).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))
}

fn write_native_message(resp: &Response) -> io::Result<()> {
    let json = serde_json::to_vec(resp)?;
    let len = (json.len() as u32).to_le_bytes();
    let mut stdout = io::stdout();
    stdout.write_all(&len)?;
    stdout.write_all(&json)?;
    stdout.flush()
}

fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "AI_Conversation".to_string()
    } else {
        trimmed.chars().take(80).collect()
    }
}

fn find_pandoc() -> PathBuf {
    let candidates = [
        PathBuf::from("pandoc"),
        env::var("LOCALAPPDATA")
            .map(|p| PathBuf::from(p).join("Pandoc").join("pandoc.exe"))
            .unwrap_or_default(),
        PathBuf::from(r"C:\Program Files\Pandoc\pandoc.exe"),
    ];

    for c in candidates {
        if c == Path::new("pandoc") {
            let mut cmd = Command::new(&c);
            cmd.arg("--version");
            #[cfg(windows)]
            cmd.creation_flags(0x08000000);
            if cmd.output().map(|o| o.status.success()).unwrap_or(false) {
                return c;
            }
        } else if c.exists() {
            return c;
        }
    }
    PathBuf::from("pandoc")
}

fn run_conversion(req: Request) -> Result<String, String> {
    let exe_dir = env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."));

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let safe_name = sanitize_filename(&req.filename);
    let temp_md = env::temp_dir().join(format!("ai_chat_{}_{}.md", safe_name, ts));
    fs::write(&temp_md, req.markdown.as_bytes()).map_err(|e| format!("写入临时 MD 失败: {}", e))?;

    // [修改] 改为优先读取 config.json，未配置时默认存到桌面
    let out_dir = resolve_output_dir(&exe_dir);
    let out_docx = out_dir.join(format!("{}_{}.docx", safe_name, ts));

    let pandoc_bin = find_pandoc();
    let mut cmd = Command::new(&pandoc_bin);
    cmd.arg(&temp_md)
        .arg("-f")
        // [修改] 关闭 YAML 元数据与简易表格误判，修复 Q1 细长假表格
        .arg("markdown-yaml_metadata_block-simple_tables-multiline_tables+tex_math_dollars+tex_math_single_backslash+pipe_tables+raw_html")
        .arg("-t")
        .arg("docx")
        .arg("-o")
        .arg(&out_docx);

    let lua_filter = exe_dir.join("filters").join("polish.lua");
    if lua_filter.exists() {
        cmd.arg("--lua-filter").arg(&lua_filter);
    }

    let ref_name = if req.table_style == "threeline" {
        "reference-threeline.docx"
    } else {
        "reference-grid.docx"
    };
    let ref_doc = exe_dir.join(ref_name);
    if ref_doc.exists() {
        cmd.arg("--reference-doc").arg(&ref_doc);
    }

    #[cfg(windows)]
    cmd.creation_flags(0x08000000);

    let output = cmd
        .output()
        .map_err(|e| format!("无法启动 Pandoc ({}): {}", pandoc_bin.display(), e))?;

    let _ = fs::remove_file(&temp_md);

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Pandoc 转换报错: {}", stderr.trim()));
    }

    Ok(out_docx.to_string_lossy().to_string())
}

fn main() {
    let resp = match read_native_message() {
        Ok(raw) => match serde_json::from_str::<Request>(&raw) {
            Ok(req) => match run_conversion(req) {
                Ok(path) => Response {
                    ok: true,
                    path: Some(path),
                    error: None,
                },
                Err(err) => Response {
                    ok: false,
                    path: None,
                    error: Some(err),
                },
            },
            Err(e) => Response {
                ok: false,
                path: None,
                error: Some(format!("JSON 解析失败: {}", e)),
            },
        },
        Err(e) => Response {
            ok: false,
            path: None,
            error: Some(format!("读取消息失败: {}", e)),
        },
    };

    let _ = write_native_message(&resp);
}
