"""Serve a built LinguaKids browser app on this computer only."""
from functools import partial
from http.client import HTTPConnection, HTTPException
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse
import json


class PreviewHandler(SimpleHTTPRequestHandler):
    def send_json(self, status, value):
        body = json.dumps(value, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/__preview_health":
            self.send_json(200, {'app': self.server.app_name})
            return
        if self.server.app_name == 'linguakids-connected-entry' and self.path.split('?',1)[0] != '/flutter_service_worker.js':
            self.send_response(307)
            # A redirect with no fragment inherits the browser's current hash
            # route while preserving any email callback query in this path.
            self.send_header('Location', 'http://localhost:3000' + self.path)
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        super().do_GET()

    def do_POST(self):
        if self.path != '/local-ai/translate' or self.server.app_name != 'linguakids-demo-preview':
            self.send_json(404, {'detail': 'This preview endpoint is not available.'})
            return
        port = self.server.server_port
        allowed_hosts = {f'127.0.0.1:{port}', f'localhost:{port}'}
        origin = self.headers.get('Origin')
        if (self.headers.get('Host') not in allowed_hosts or
                (origin is not None and origin not in {f'http://{host}' for host in allowed_hosts})):
            self.send_json(403, {'detail': 'Open LinguaKids on this computer to translate.'})
            return
        ai = self.server.translation_config
        if ai is None:
            self.send_json(503, {'detail': 'The local translation service is not configured for this preview.'})
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 4096 or self.headers.get_content_type() != 'application/json':
                raise ValueError
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict) or not isinstance(body.get('text'), str):
                raise ValueError
            text = body['text'].strip()
            direction = body.get('source_language'), body.get('target_language')
            if not 0 < len(text) <= 300 or direction not in (('en', 'fil'), ('fil', 'en')):
                raise ValueError
        except (ValueError, UnicodeDecodeError):
            self.send_json(422, {'detail': 'Enter 1–300 characters and choose English or Filipino.'})
            return
        request = {'text': text, 'source_language': direction[0], 'target_language': direction[1],
                   'model_version': ai['model_version']}
        with_backend = HTTPConnection('127.0.0.1', ai['inference_port'], timeout=50)
        try:
            with_backend.request('POST', '/translate', json.dumps(request).encode(),
                                 {'Content-Type': 'application/json', 'X-Inference-Key': ai['secret']})
            with with_backend.getresponse() as response:
                if response.status != 200:
                    if response.status == 429:
                        self.send_json(429, {'detail': 'The translator is busy. Try again in a moment.'})
                        return
                    raise ValueError
                translation = json.loads(response.read(16384)).get('translation')
                if not isinstance(translation, str) or not translation.strip():
                    raise ValueError
        except (OSError, HTTPException, ValueError, AttributeError):
            self.send_json(503, {'detail': 'The local translation model is unavailable. Try again in a moment.'})
            return
        finally:
            with_backend.close()
        self.send_json(200, {'translation': translation})

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=3000)
    parser.add_argument('--directory', default=str(root / '.preview/react-live'))
    parser.add_argument('--app-name', default='linguakids-react')
    parser.add_argument('--translation-config', type=Path)
    args = parser.parse_args()
    output = Path(args.directory).resolve()
    if not (output / "index.html").is_file():
        raise SystemExit("Preview build is missing. Run scripts/open_preview.ps1 to build it.")
    translation_config = None
    if args.translation_config:
        key_path = args.translation_config.resolve()
        if args.app_name != 'linguakids-demo-preview' or key_path.is_relative_to(output):
            raise SystemExit('Keep the private translation configuration outside the demo web directory.')
        config = json.loads(key_path.read_text(encoding='utf-8-sig'))
        port = config.get('inference_port')
        if (type(port) is not int or not 1024 <= port <= 65535 or port == args.port or
                not all(isinstance(config.get(key), str) and config[key].strip()
                        for key in ('secret', 'model_version'))):
            raise SystemExit('The private translation configuration is incomplete.')
        translation_config = config
    handler = partial(PreviewHandler, directory=str(output))
    print(f"LinguaKids: http://127.0.0.1:{args.port}", flush=True)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    server.app_name = args.app_name
    server.translation_config = translation_config
    server.serve_forever()
