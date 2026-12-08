use super::*;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::thread;

#[tokio::test]
async fn request_and_grounded_result_round_trip_over_loopback() {
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let endpoint = format!("http://{}/generateContent", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        let (mut socket, _) = listener.accept().unwrap();
        socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        let mut reader = BufReader::new(&mut socket);
        let mut headers = String::new();
        loop {
            let mut line = String::new();
            assert_ne!(reader.read_line(&mut line).unwrap(), 0);
            if line == "\r\n" {
                break;
            }
            headers.push_str(&line.to_ascii_lowercase());
        }
        let len: usize = headers.lines().find_map(|s| s.strip_prefix("content-length: ")).unwrap().parse().unwrap();
        let mut body = vec![0; len];
        reader.read_exact(&mut body).unwrap();
        let result = json!({"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":"合成回答"}]},
            "groundingMetadata":{"searchEntryPoint":{"renderedContent":"<a href='https://www.google.com/search?q=test'>候補</a>"}}}]}).to_string();
        write!(
            socket,
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            result.len(),
            result
        )
        .unwrap();
        (headers, serde_json::from_slice::<Value>(&body).unwrap())
    });
    let html = send(client(false).unwrap(), &endpoint, "fixture-key", "本人の質問").await.unwrap();
    let (headers, body) = server.join().unwrap();
    assert!(headers.starts_with("post /generatecontent http/1.1") && headers.contains("x-goog-api-key: fixture-key"));
    assert_eq!(body, request_body("本人の質問"));
    assert!(html.contains("合成回答") && html.contains("候補"));
}

#[tokio::test]
async fn errors_and_redirects_are_terminal_and_drop_the_remote_body() {
    for (status, expected) in [("302 Found", "network"), ("403 Forbidden", "auth"), ("429 Too Many Requests", "quota")]
    {
        let socket = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let endpoint = format!("http://{}/", socket.local_addr().unwrap());
        let location = endpoint.clone();
        let server = thread::spawn(move || {
            let (mut conn, _) = socket.accept().unwrap();
            let mut reader = BufReader::new(&mut conn);
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                    break;
                }
            }
            write!(
                conn,
                "HTTP/1.1 {status}\r\nLocation: {location}\r\nContent-Length: 6\r\nConnection: close\r\n\r\nSECRET"
            )
            .unwrap();
        });
        assert_eq!(send(client(false).unwrap(), &endpoint, "fixture", "test").await, Err(expected));
        server.join().unwrap();
    }
}
