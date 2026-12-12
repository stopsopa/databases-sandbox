#!/usr/bin/env python3
# simplest static server: serves the directory of this file
#   python3 server.py [port]   (default port 8080)

import functools
import http.server
import os
import sys

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
root = os.path.dirname(os.path.abspath(__file__))

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=root)

with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as server:
    print(f"\n    serving {root}\n    http://localhost:{port}\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
