use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use echo_lib::ai::hub::adapters::{anthropic, gemini, ollama, openai_compat};
use echo_lib::ai::hub::{
    normalize_http_error, validate_endpoint, validate_max_output_tokens, validate_temperature,
    validate_timeout_seconds, AiHub, HubChatRequest, HubErrorKind, HubMessage, HubMessageRole,
    HubProviderId, HubStreamEventType, HubTokenUsage, StreamChunkResult,
};
use echo_lib::database::ai_providers::{
    get_ai_provider_config, list_ai_provider_configs, upsert_ai_provider_config,
};
use echo_lib::database::migrations::{run_migrations, CURRENT_SCHEMA_VERSION};
use echo_lib::database::{get_app_setting, set_app_setting};
use echo_lib::security::{
    delete_api_key, get_api_key, has_api_key, mask_api_key, sanitize_secret_text, store_api_key,
};
use rusqlite::Connection;
use serde_json::json;

fn sample_request(provider: &str, model: &str) -> HubChatRequest {
    HubChatRequest {
        request_id: "req-1".to_string(),
        provider: provider.to_string(),
        model: model.to_string(),
        system_instruction: Some("Be concise.".to_string()),
        messages: vec![
            HubMessage {
                role: HubMessageRole::User,
                content: "Hello".to_string(),
            },
            HubMessage {
                role: HubMessageRole::Assistant,
                content: "Hi there".to_string(),
            },
            HubMessage {
                role: HubMessageRole::User,
                content: "Summarize Rust".to_string(),
            },
        ],
        stream: true,
        temperature: Some(0.3),
        max_output_tokens: Some(256),
        timeout_seconds: Some(15),
    }
}

fn spawn_mock_http_server(
    status: &str,
    content_type: &str,
    body_chunks: Vec<String>,
    delay_ms: u64,
) -> (String, thread::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock server");
    let addr = listener.local_addr().expect("local addr");
    let status = status.to_string();
    let content_type = content_type.to_string();

    let handle = thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let mut req_buf = [0u8; 4096];
            let _ = stream.read(&mut req_buf);

            let header = format!(
                "HTTP/1.1 {}\r\nContent-Type: {}\r\nConnection: close\r\n\r\n",
                status, content_type
            );
            let _ = stream.write_all(header.as_bytes());
            let _ = stream.flush();

            for chunk in body_chunks {
                if delay_ms > 0 {
                    thread::sleep(Duration::from_millis(delay_ms));
                }
                if stream.write_all(chunk.as_bytes()).is_err() {
                    break;
                }
                let _ = stream.flush();
            }
        }
    });

    (format!("http://127.0.0.1:{}", addr.port()), handle)
}

#[test]
fn test_exact_nine_providers_catalog() {
    assert_eq!(HubProviderId::ALL.len(), 9);
    let ids: Vec<&str> = HubProviderId::ALL.iter().map(|p| p.as_str()).collect();
    assert_eq!(
        ids,
        vec![
            "ollama",
            "openai",
            "gemini",
            "anthropic",
            "deepseek",
            "groq",
            "openrouter",
            "xai",
            "mistral"
        ]
    );

    assert!(HubProviderId::parse("lmstudio").is_err());
    assert!(HubProviderId::parse("llamacpp").is_err());
    assert!(HubProviderId::parse("localmaxxer").is_err());
}

#[test]
fn test_endpoint_validation_enforces_https_for_cloud_and_allows_local_ollama() {
    assert_eq!(
        validate_endpoint(HubProviderId::Ollama, "http://127.0.0.1:11434/").unwrap(),
        "http://127.0.0.1:11434"
    );
    assert!(validate_endpoint(HubProviderId::Ollama, "ftp://127.0.0.1:11434").is_err());
    assert!(validate_endpoint(HubProviderId::Ollama, "http://user:pass@127.0.0.1:11434").is_err());

    // Cloud providers must use HTTPS
    for cloud in [
        HubProviderId::OpenAi,
        HubProviderId::Gemini,
        HubProviderId::Anthropic,
        HubProviderId::DeepSeek,
        HubProviderId::Groq,
        HubProviderId::OpenRouter,
        HubProviderId::Xai,
        HubProviderId::Mistral,
    ] {
        let err = validate_endpoint(cloud, "http://api.example.com/v1").unwrap_err();
        assert_eq!(err.kind, HubErrorKind::InvalidEndpoint);
        assert!(validate_endpoint(cloud, "https://api.example.com/v1/").is_ok());
    }

    assert!(validate_endpoint(HubProviderId::OpenAi, "https://api.openai.com/v1?key=abc").is_err());
    assert!(validate_endpoint(HubProviderId::OpenAi, "https://api.openai.com/v1#frag").is_err());
    assert!(validate_timeout_seconds(1).is_err());
    assert!(validate_timeout_seconds(600).is_err());
    assert!(validate_timeout_seconds(60).is_ok());
    assert!(validate_temperature(Some(2.5)).is_err());
    assert!(validate_temperature(Some(0.7)).is_ok());
    assert!(validate_max_output_tokens(Some(0)).is_err());
    assert!(validate_max_output_tokens(Some(1024)).is_ok());
}

#[test]
fn test_openai_compatible_adapter_models_chat_and_sse() {
    let models_json = json!({
        "data": [
            { "id": "model-b", "owned_by": "test", "context_length": 128000 },
            { "id": "whisper-1", "owned_by": "openai" },
            { "id": "model-a", "name": "Model Alpha" }
        ]
    });
    let models = openai_compat::parse_models_response(HubProviderId::OpenAi, &models_json).unwrap();
    assert_eq!(models.len(), 2);
    assert_eq!(models[0].id, "model-a");
    assert_eq!(models[0].display_name, "Model Alpha");
    assert_eq!(models[1].context_length, Some(128000));

    let req = sample_request("openai", "model-a");
    let body = openai_compat::build_chat_body(&req, true);
    assert_eq!(body["messages"][0]["role"], "system");
    assert_eq!(body["messages"][0]["content"], "Be concise.");
    assert_eq!(body["stream"], true);
    assert_eq!(body["stream_options"]["include_usage"], true);

    let chat_resp_json = json!({
        "model": "model-a",
        "choices": [{
            "message": { "role": "assistant", "content": "Rust is fast and safe." },
            "finish_reason": "stop"
        }],
        "usage": { "prompt_tokens": 10, "completion_tokens": 6, "total_tokens": 16 }
    });
    let resp = openai_compat::parse_chat_response(HubProviderId::DeepSeek, &req, &chat_resp_json).unwrap();
    assert_eq!(resp.content, "Rust is fast and safe.");
    assert_eq!(
        resp.usage,
        Some(HubTokenUsage {
            prompt_tokens: Some(10),
            completion_tokens: Some(6),
            total_tokens: Some(16),
        })
    );

    assert_eq!(
        openai_compat::parse_sse_data(
            HubProviderId::Groq,
            r#"{"choices":[{"delta":{"content":"Hel"}}]}"#
        ),
        StreamChunkResult::Delta("Hel".to_string())
    );
    assert_eq!(
        openai_compat::parse_sse_data(
            HubProviderId::OpenAi,
            r#"{"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":9,"total_tokens":14}}"#
        ),
        StreamChunkResult::Usage(HubTokenUsage {
            prompt_tokens: Some(5),
            completion_tokens: Some(9),
            total_tokens: Some(14),
        })
    );
    assert!(matches!(
        openai_compat::parse_sse_data(HubProviderId::OpenAi, "[DONE]"),
        StreamChunkResult::Done { .. }
    ));
    assert!(matches!(
        openai_compat::parse_sse_data(HubProviderId::Mistral, "{not-json"),
        StreamChunkResult::Error(e) if e.kind == HubErrorKind::MalformedResponse
    ));
}

#[test]
fn test_anthropic_adapter_request_response_and_sse() {
    let req = sample_request("anthropic", "claude-model");
    let body = anthropic::build_messages_body(&req, true);
    assert_eq!(body["system"], "Be concise.");
    assert_eq!(body["max_tokens"], 256);
    assert_eq!(body["messages"].as_array().unwrap().len(), 3);
    assert_eq!(body["messages"][0]["role"], "user");

    let resp_json = json!({
        "model": "claude-model",
        "content": [{ "type": "text", "text": "Hello from Claude" }],
        "stop_reason": "end_turn",
        "usage": { "input_tokens": 12, "output_tokens": 4 }
    });
    let resp = anthropic::parse_messages_response(&req, &resp_json).unwrap();
    assert_eq!(resp.content, "Hello from Claude");
    assert_eq!(resp.usage.unwrap().total_tokens, Some(16));

    assert_eq!(
        anthropic::parse_sse_data(r#"{"type":"content_block_delta","delta":{"text":"Hi"}}"#),
        StreamChunkResult::Delta("Hi".to_string())
    );
    assert!(matches!(
        anthropic::parse_sse_data(r#"{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":8}}"#),
        StreamChunkResult::Done { finish_reason: Some(r), .. } if r == "end_turn"
    ));
    assert!(matches!(
        anthropic::parse_sse_data("{broken"),
        StreamChunkResult::Error(e) if e.kind == HubErrorKind::MalformedResponse
    ));
}

#[test]
fn test_gemini_adapter_request_response_and_sse() {
    let req = sample_request("gemini", "models/gemini-test");
    assert_eq!(
        gemini::generate_url("https://generativelanguage.googleapis.com", &req.model, true),
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-test:streamGenerateContent?alt=sse"
    );

    let body = gemini::build_generate_body(&req);
    assert_eq!(body["system_instruction"]["parts"][0]["text"], "Be concise.");
    assert_eq!(body["contents"][1]["role"], "model");
    assert_eq!(body["generationConfig"]["maxOutputTokens"], 256);

    let models_json = json!({
        "models": [
            {
                "name": "models/gemini-gen",
                "displayName": "Gemini Gen",
                "inputTokenLimit": 100000,
                "supportedGenerationMethods": ["generateContent"]
            },
            {
                "name": "models/gemini-embed",
                "supportedGenerationMethods": ["embedContent"]
            }
        ]
    });
    let models = gemini::parse_models_response(&models_json).unwrap();
    assert_eq!(models.len(), 1);
    assert_eq!(models[0].id, "gemini-gen");

    let sse = r#"{"candidates":[{"content":{"parts":[{"text":"Streamed"}]}}],"usageMetadata":{"promptTokenCount":3,"candidatesTokenCount":2,"totalTokenCount":5}}"#;
    assert_eq!(
        gemini::parse_sse_data(sse),
        StreamChunkResult::DeltaAndUsage {
            delta: "Streamed".to_string(),
            usage: HubTokenUsage {
                prompt_tokens: Some(3),
                completion_tokens: Some(2),
                total_tokens: Some(5),
            }
        }
    );
}

#[test]
fn test_ollama_ndjson_parser() {
    assert_eq!(
        ollama::parse_ndjson_line(r#"{"message":{"content":"chunk1"},"done":false}"#),
        StreamChunkResult::Delta("chunk1".to_string())
    );
    assert!(matches!(
        ollama::parse_ndjson_line(r#"{"message":{"content":""},"done":true,"done_reason":"stop","prompt_eval_count":7,"eval_count":3}"#),
        StreamChunkResult::Done {
            finish_reason: Some(r),
            usage: Some(u)
        } if r == "stop" && u.total_tokens == Some(10)
    ));
    assert!(matches!(
        ollama::parse_ndjson_line("{bad-ndjson"),
        StreamChunkResult::Error(e) if e.kind == HubErrorKind::MalformedResponse
    ));
}

#[test]
fn test_credential_redaction_and_http_error_normalization() {
    let secret = "sk-proj-supersecretkey123456";
    let masked = mask_api_key(secret);
    assert!(!masked.contains("supersecret"));
    assert!(masked.ends_with("3456"));

    let redacted = sanitize_secret_text(
        &format!("Unauthorized using {} and Bearer tok_abc123", secret),
        Some(secret),
    );
    assert!(!redacted.contains(secret));
    assert!(!redacted.contains("tok_abc123"));
    assert!(redacted.contains("[REDACTED]"));

    let auth_err = normalize_http_error(
        HubProviderId::OpenAi,
        401,
        &format!(r#"{{"error":{{"message":"Invalid key {}"}}}}"#, secret),
        Some(secret),
    );
    assert_eq!(auth_err.kind, HubErrorKind::Authentication);
    assert!(!auth_err.message.contains(secret));

    let rate_err = normalize_http_error(
        HubProviderId::Groq,
        429,
        r#"{"error":{"message":"Rate limit reached"}}"#,
        None,
    );
    assert_eq!(rate_err.kind, HubErrorKind::RateLimit);
}

#[test]
fn test_database_migration_v13_and_defaults() {
    let conn = Connection::open_in_memory().expect("open in-memory db");
    run_migrations(&conn).expect("run migrations");

    let version: i32 = conn
        .query_row("PRAGMA user_version;", [], |r| r.get(0))
        .unwrap();
    assert_eq!(version, CURRENT_SCHEMA_VERSION);

    // AI Hub must be disabled by default
    assert_eq!(
        get_app_setting(&conn, "ai_hub_enabled").unwrap().as_deref(),
        Some("false")
    );
    assert_eq!(
        get_app_setting(&conn, "ai_hub_default_provider").unwrap().as_deref(),
        Some("")
    );

    let configs = list_ai_provider_configs(&conn).unwrap();
    assert_eq!(configs.len(), 9);
    assert!(configs.iter().all(|c| !c.enabled));

    let ollama_cfg = get_ai_provider_config(&conn, "ollama").unwrap().unwrap();
    assert_eq!(ollama_cfg.base_endpoint, "http://127.0.0.1:11434");

    // Persist non-secret config and default provider
    upsert_ai_provider_config(&conn, "ollama", true, "http://127.0.0.1:11434", "llama3.2", 45, "{}")
        .unwrap();
    set_app_setting(&conn, "ai_hub_default_provider", "ollama").unwrap();

    let updated = get_ai_provider_config(&conn, "ollama").unwrap().unwrap();
    assert!(updated.enabled);
    assert_eq!(updated.selected_model, "llama3.2");
    assert_eq!(updated.timeout_seconds, 45);

    // Idempotent re-run
    run_migrations(&conn).expect("re-run migrations");
    let still = get_ai_provider_config(&conn, "ollama").unwrap().unwrap();
    assert_eq!(still.selected_model, "llama3.2");
}

#[test]
fn test_ollama_mock_server_discovery_stream_cancel_and_timeout() {
    let hub = AiHub::new();

    // 1. Model discovery
    let (tags_ep, tags_handle) = spawn_mock_http_server(
        "200 OK",
        "application/json",
        vec![json!({
            "models": [
                { "name": "llama3.2:latest", "size": 2000000000u64, "details": { "family": "llama" } }
            ]
        })
        .to_string()],
        0,
    );
    let discovered = tauri::async_runtime::block_on(hub.discover_models(HubProviderId::Ollama, &tags_ep, None, 10))
        .unwrap();
    tags_handle.join().unwrap();
    assert!(discovered.discovery_supported);
    assert_eq!(discovered.models.len(), 1);
    assert_eq!(discovered.models[0].id, "llama3.2:latest");

    // 2. Streaming NDJSON chat
    let (stream_ep, stream_handle) = spawn_mock_http_server(
        "200 OK",
        "application/x-ndjson",
        vec![
            "{\"message\":{\"content\":\"Hello \"},\"done\":false}\n".to_string(),
            "{\"message\":{\"content\":\"world\"},\"done\":false}\n".to_string(),
            "{\"message\":{\"content\":\"\"},\"done\":true,\"done_reason\":\"stop\",\"prompt_eval_count\":4,\"eval_count\":2}\n".to_string(),
        ],
        0,
    );
    let mut events = Vec::new();
    let req = sample_request("ollama", "llama3.2:latest");
    let resp = tauri::async_runtime::block_on(hub.chat_stream(HubProviderId::Ollama, &stream_ep, None, &req, 10, |ev| {
            events.push(ev);
        }))
        .unwrap();
    stream_handle.join().unwrap();
    assert_eq!(resp.content, "Hello world");
    assert!(!resp.cancelled);
    assert_eq!(resp.usage.unwrap().total_tokens, Some(6));
    assert!(events.iter().any(|e| e.event_type == HubStreamEventType::Delta));
    assert!(events.iter().any(|e| e.event_type == HubStreamEventType::Done));

    // 3. Cancellation mid-stream
    let (cancel_ep, cancel_handle) = spawn_mock_http_server(
        "200 OK",
        "application/x-ndjson",
        vec![
            "{\"message\":{\"content\":\"part1\"},\"done\":false}\n".to_string(),
            "{\"message\":{\"content\":\"part2\"},\"done\":false}\n".to_string(),
            "{\"message\":{\"content\":\"part3\"},\"done\":false}\n".to_string(),
        ],
        40,
    );
    let hub_clone = hub.clone();
    let cancelled_seen = Arc::new(AtomicBool::new(false));
    let cancelled_flag = Arc::clone(&cancelled_seen);
    let req_cancel = HubChatRequest {
        request_id: "cancel-me".to_string(),
        ..sample_request("ollama", "llama3.2:latest")
    };
    let resp = tauri::async_runtime::block_on(hub.chat_stream(
            HubProviderId::Ollama,
            &cancel_ep,
            None,
            &req_cancel,
            10,
            |ev| {
                if ev.event_type == HubStreamEventType::Delta {
                    hub_clone.cancel_request("cancel-me");
                }
                if ev.event_type == HubStreamEventType::Cancelled {
                    cancelled_flag.store(true, Ordering::SeqCst);
                }
            },
        ))
        .unwrap();
    cancel_handle.join().unwrap();
    assert!(resp.cancelled);
    assert!(cancelled_seen.load(Ordering::SeqCst));

    // 4. Malformed endpoint / offline Ollama
    let offline_err = tauri::async_runtime::block_on(hub.discover_models(HubProviderId::Ollama, "http://127.0.0.1:1", None, 5))
        .unwrap_err();
    assert_eq!(offline_err.kind, HubErrorKind::Network);
}

#[test]
fn test_ollama_split_chunks_and_timeout() {
    let hub = AiHub::new();

    // Split a single JSON line across two TCP chunks to verify line buffering
    let (split_ep, split_handle) = spawn_mock_http_server(
        "200 OK",
        "application/x-ndjson",
        vec![
            "{\"message\":{\"con".to_string(),
            "tent\":\"SplitOK\"},\"done\":true,\"prompt_eval_count\":2,\"eval_count\":1}\n".to_string(),
        ],
        10,
    );
    let req = sample_request("ollama", "llama3.2:latest");
    let resp = tauri::async_runtime::block_on(hub.chat_stream(
        HubProviderId::Ollama,
        &split_ep,
        None,
        &req,
        10,
        |_| {},
    ))
    .unwrap();
    split_handle.join().unwrap();
    assert_eq!(resp.content, "SplitOK");
    assert_eq!(resp.usage.unwrap().total_tokens, Some(3));

    // Verify per-request timeout against a delayed mock server
    let (slow_ep, slow_handle) = spawn_mock_http_server(
        "200 OK",
        "application/json",
        vec![r#"{"models":[]}"#.to_string()],
        6500,
    );
    let timeout_err = tauri::async_runtime::block_on(hub.discover_models(
        HubProviderId::Ollama,
        &slow_ep,
        None,
        5,
    ))
    .unwrap_err();
    let _ = slow_handle.join();
    assert_eq!(timeout_err.kind, HubErrorKind::Timeout);
}

#[cfg(target_os = "windows")]
#[test]
fn test_windows_credential_manager_lifecycle() {
    struct CleanupGuard(String);
    impl Drop for CleanupGuard {
        fn drop(&mut self) {
            let _ = delete_api_key(&self.0);
        }
    }

    let target = format!("echo_test_disposable_{}", uuid::Uuid::new_v4());
    let _guard = CleanupGuard(target.clone());

    // Initially absent
    assert!(!has_api_key(&target).expect("check absent credential"));
    assert_eq!(get_api_key(&target).expect("get absent credential"), None);

    // Store
    let secret_v1 = "sk-test-disposable-1234567890abcd";
    store_api_key(&target, secret_v1).expect("store credential v1");
    assert!(has_api_key(&target).expect("check stored credential"));
    assert_eq!(
        get_api_key(&target).expect("retrieve credential v1").as_deref(),
        Some(secret_v1)
    );
    assert!(!mask_api_key(secret_v1).contains("disposable"));

    // Replace
    let secret_v2 = "sk-test-replaced-9876543210wxyz";
    store_api_key(&target, secret_v2).expect("replace credential v2");
    assert_eq!(
        get_api_key(&target).expect("retrieve credential v2").as_deref(),
        Some(secret_v2)
    );

    // Delete & confirm deletion
    assert!(delete_api_key(&target).expect("delete credential"));
    assert!(!has_api_key(&target).expect("confirm deletion"));
    assert_eq!(get_api_key(&target).expect("confirm get None"), None);
    assert!(!delete_api_key(&target).expect("second delete returns false"));
}

#[test]
fn test_utf8_multibyte_split_across_tcp_chunks_and_empty_request_id() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind utf8 mock server");
    let addr = listener.local_addr().expect("local addr");
    let handle = thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let mut req_buf = [0u8; 4096];
            let _ = stream.read(&mut req_buf);
            let full = "{\"message\":{\"content\":\"Hi 🚀 café\"},\"done\":true}\n";
            let bytes = full.as_bytes();
            let emoji_pos = full.find('🚀').unwrap() + 2; // Split right in the middle of the 4-byte emoji
            let header = "HTTP/1.1 200 OK\r\nContent-Type: application/x-ndjson\r\nConnection: close\r\n\r\n";
            let _ = stream.write_all(header.as_bytes());
            let _ = stream.write_all(&bytes[..emoji_pos]);
            let _ = stream.flush();
            thread::sleep(Duration::from_millis(15));
            let _ = stream.write_all(&bytes[emoji_pos..]);
            let _ = stream.flush();
        }
    });

    let hub = AiHub::new();
    let ep = format!("http://127.0.0.1:{}", addr.port());
    let req = sample_request("ollama", "llama3.2:latest");
    let resp = tauri::async_runtime::block_on(hub.chat_stream(
        HubProviderId::Ollama,
        &ep,
        None,
        &req,
        10,
        |_| {},
    ))
    .unwrap();
    handle.join().unwrap();
    assert_eq!(resp.content, "Hi 🚀 café");

    // Empty request_id must be rejected cleanly to prevent cancellation-map collisions
    let bad_req = HubChatRequest {
        request_id: "   ".to_string(),
        ..sample_request("ollama", "llama3.2:latest")
    };
    let err = tauri::async_runtime::block_on(hub.chat_stream(
        HubProviderId::Ollama,
        &ep,
        None,
        &bad_req,
        10,
        |_| {},
    ))
    .unwrap_err();
    assert_eq!(err.kind, HubErrorKind::Unsupported);
}

#[test]
fn test_duplicate_active_request_id_rejected_without_overwriting() {
    let (ep, handle) = spawn_mock_http_server(
        "200 OK",
        "application/x-ndjson",
        vec![
            "{\"message\":{\"content\":\"first\"},\"done\":false}\n".to_string(),
            "{\"message\":{\"content\":\"\"},\"done\":true}\n".to_string(),
        ],
        80,
    );

    let hub = AiHub::new();
    let hub_dup = hub.clone();
    let ep_dup = ep.clone();
    let dup_result = Arc::new(std::sync::Mutex::new(None));
    let dup_result_cb = Arc::clone(&dup_result);
    let tried_dup = Arc::new(AtomicBool::new(false));
    let tried_dup_cb = Arc::clone(&tried_dup);

    let req1 = HubChatRequest {
        request_id: "dup-id-1".to_string(),
        ..sample_request("ollama", "llama3.2:latest")
    };

    let resp = tauri::async_runtime::block_on(hub.chat_stream(
        HubProviderId::Ollama,
        &ep,
        None,
        &req1,
        10,
        move |ev| {
            if ev.event_type == HubStreamEventType::Delta && !tried_dup_cb.swap(true, Ordering::SeqCst) {
                let req2 = HubChatRequest {
                    request_id: "dup-id-1".to_string(),
                    ..sample_request("ollama", "llama3.2:latest")
                };
                let hub_t = hub_dup.clone();
                let ep_t = ep_dup.clone();
                let res = std::thread::spawn(move || {
                    tauri::async_runtime::block_on(hub_t.chat(
                        HubProviderId::Ollama,
                        &ep_t,
                        None,
                        &req2,
                        10,
                    ))
                })
                .join()
                .unwrap();
                *dup_result_cb.lock().unwrap() = Some(res.unwrap_err().kind);
            }
        },
    ))
    .unwrap();
    handle.join().unwrap();

    assert_eq!(resp.content, "first");
    assert_eq!(
        *dup_result.lock().unwrap(),
        Some(HubErrorKind::Unsupported)
    );
}
