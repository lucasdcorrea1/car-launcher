"""usage: python render_turn.py: photographs the 3D car all around into assets/www/car/turn/<theme>.js.

The car is black in them. paint.js has, in grey, what a white body adds to each picture, so that turn.js can
give the car any colour.

The page shows these pictures on head units that cannot run the 3D car. Run it after build_car.sh.
"""
import base64
import http.server
import json
import os
import pathlib
import re
import shutil
import subprocess
import tempfile
import threading

WWW = pathlib.Path(__file__).resolve().parents[2] / 'assets' / 'www'
OUT = WWW / 'car' / 'turn'
CHROME = os.environ.get('CHROME', r'C:\Program Files\Google\Chrome\Application\chrome.exe')
FRAMES = 180
SIZE = 560
BLACK = '#08090b'
# Rows that hold the car. The ones left out are empty, and would only take memory.
TOP, HEIGHT = 150, 320
THEMES = dict(re.findall(r"(\w+): \{ name: '[^']+', lights: (\[[^\]]+\])", (WWW / 'app.js').read_text('utf8')))

PAGE = """<body style="margin:0"><canvas id="c" style="width:%(size)dpx;height:%(size)dpx"></canvas>
<script src="/car/model.js"></script><script src="/car/car.js"></script><script>
const themes = {%(themes)s}, spots = [], small = document.createElement('canvas');
let view, car;
small.width = %(size)d;
small.height = %(height)d;
const brush = small.getContext('2d');
brush.imageSmoothingQuality = 'high';
const box = [0, 0, %(size)d, %(height)d];
function photograph(i) {
  car.lookFrom(-0.85 + i / %(frames)d * 2 * Math.PI);
  brush.clearRect(...box);
  brush.drawImage(document.getElementById('c'), 0, -%(top)d, %(size)d, %(size)d);
}
const send = async (name, i, quality) => post('/' + name + '/' + i, await new Promise((done) => small.toBlob(done, 'image/webp', quality)));
const post = (path, body) => fetch(path, { method: 'POST', body });
async function shoot() {
  for (const theme in themes) {
    car.setLights(themes[theme]);
    for (let i = 0; i < %(frames)d; i++) {
      photograph(i);
      // Something on the first or last row means that the car does not fit any more.
      const rows = [0, %(height)d - 1].map((y) => brush.getImageData(0, y, %(size)d, 1).data);
      if (rows.some((row) => row.some((value, n) => n %% 4 === 3 && value > 8))) await post('/error', 'cut at ' + theme + ' ' + i);
      if (spots.length < %(frames)d) spots.push(view.map((s) => [s.x, s.y, s.scale, s.strength].map((n) => +n.toFixed(3))));
      await send(theme, i, .9);
    }
  }
  car.setLights(themes.neon);
  for (let i = 0; i < %(frames)d; i++) {
    car.setColor('%(black)s');
    photograph(i);
    const black = brush.getImageData(...box).data;
    car.setColor('#ffffff');
    photograph(i);
    const layer = brush.getImageData(...box);
    for (let n = 0; n < black.length; n += 4) {
      const gain = [0, 1, 2].reduce((sum, c) => sum + layer.data[n + c] - black[n + c], 0) / 3;
      layer.data[n] = layer.data[n + 1] = layer.data[n + 2] = Math.max(0, gain) * layer.data[n + 3] / 255;
      layer.data[n + 3] = 255;
    }
    brush.putImageData(layer, 0, 0);
    await send('paint', i, .8);
  }
  await post('/spots', JSON.stringify(spots));
}
car = Car.start(document.getElementById('c'), { color: '%(black)s', lights: themes.neon,
  onView: (list) => { view = list; }, onReady: () => setTimeout(shoot, 500), onError: (e) => post('/error', '' + e) });
</script>""" % {'size': SIZE, 'top': TOP, 'height': HEIGHT, 'frames': FRAMES, 'black': BLACK, 'themes': ','.join(f'{k}:{v}' for k, v in THEMES.items())}

done = threading.Event()
pictures = {}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args):
        super().__init__(*args, directory=str(WWW))

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path != '/render':
            super().do_GET()
            return
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.end_headers()
        self.wfile.write(PAGE.encode())

    def do_POST(self):
        body = self.rfile.read(int(self.headers['Content-Length']))
        if self.path == '/error':
            print(body.decode())
            done.set()
        elif self.path == '/spots':
            turn = {'size': SIZE, 'top': TOP / SIZE, 'height': HEIGHT / SIZE, 'color': BLACK, 'spots': json.loads(body)}
            (OUT / 'spots.js').write_text('window.CAR_TURN = ' + json.dumps(turn, separators=(',', ':')) + ';\n')
            for theme, shots in pictures.items():
                variable = 'CAR_PAINT' if theme == 'paint' else 'CAR_PICTURES'
                (OUT / f'{theme}.js').write_text(f'window.{variable} = ' + json.dumps(shots, separators=(',', ':')) + ';\n')
            done.set()
        else:
            # They come in order, one at a time.
            pictures.setdefault(self.path.split('/')[1], []).append(base64.b64encode(body).decode())
        self.send_response(204)
        self.end_headers()


shutil.rmtree(OUT, ignore_errors=True)
OUT.mkdir(parents=True)
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
    chrome = subprocess.Popen([CHROME, '--headless=new', f'--user-data-dir={profile}', '--force-device-scale-factor=2',
                               '--window-size=900,900', f'http://127.0.0.1:{server.server_port}/render'])
    done.wait(420)
    chrome.terminate()
    chrome.wait()
print({theme: len(shots) for theme, shots in pictures.items()}, sum(f.stat().st_size for f in OUT.iterdir()) // 1024, 'KB')
