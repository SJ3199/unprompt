#!/usr/bin/env python3
"""本地 mock 中转：验证插件/CLI 的请求格式与 SSE 流式解析，不连真实 Muse。"""
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

TOKEN = "mock-token"

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("access-control-allow-origin", "*")
        self.send_header("access-control-allow-headers", "authorization,content-type")
        self.end_headers(); self.wfile.write(body)
    def do_OPTIONS(self): self._json({"ok": True})
    def do_GET(self):
        if self.path == "/health":
            authed = self.headers.get("authorization") == f"Bearer {TOKEN}"
            self._json({"ok": True, "service": "mock-relay", "paired": authed, "configured": True})
        else:
            self._json({"error": "not found"}, 404)
    def do_POST(self):
        if self.path != "/analyze":
            return self._json({"error": "not found"}, 404)
        if self.headers.get("authorization") != f"Bearer {TOKEN}":
            return self._json({"error": "配对令牌不正确"}, 401)
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        assert body["task"] == "image-to-prompt", body
        assert body["category"] and body["system"] and body["image"], body.keys()
        text = f"【mock】已收到分类={body['category']} 意图={body['intent']}，图片{len(body['image'])}字符。奶油粉拼贴海报，柔和正面光。"
        self.send_response(200)
        self.send_header("content-type", "text/event-stream; charset=utf-8")
        self.send_header("access-control-allow-origin", "*")
        self.end_headers()
        for i in range(0, len(text), 10):
            chunk = "data: " + json.dumps({"delta": text[i:i+10]}, ensure_ascii=False) + "\n\n"
            self.wfile.write(chunk.encode()); self.wfile.flush()
        self.wfile.write(b"data: [DONE]\n\n")

if __name__ == "__main__":
    print("mock relay on http://127.0.0.1:18787  token=mock-token")
    HTTPServer(("127.0.0.1", 18787), H).serve_forever()
