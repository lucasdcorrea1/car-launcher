// Stands in for the 3D car on head units without a working WebGL: pictures of it taken all around,
// made by tools/car/render_turn.py. Same drag and lights, drawn on a plain canvas.
(function () {
  'use strict';

  const REST_SECONDS = 3;
  const TURN_SECONDS = 7;
  const SHINE_SECONDS = 5;
  const AFTER_TOUCH_SECONDS = 5;
  // Pictures decoded before their turn, and how many stay in memory: all of them would take over 100 MB.
  const AHEAD = 16;
  const BEHIND = 4;
  const KEPT = 40;
  const DECODERS = 3;

  function toBlob(base64) {
    const text = atob(base64);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return new Blob([bytes], { type: 'image/webp' });
  }

  // Away from the page's thread where the WebView can do it (Chrome 50).
  function decode(base64, done) {
    const blob = toBlob(base64);
    if (window.createImageBitmap) {
      createImageBitmap(blob).then(done, () => done(null));
      return;
    }
    const image = new Image();
    const address = URL.createObjectURL(blob);
    image.onload = image.onerror = () => {
      URL.revokeObjectURL(address);
      done(image.naturalWidth ? image : null);
    };
    image.src = address;
  }

  // onView gets where the calipers are, like the one in car.js.
  function start(canvas, onView) {
    const { size: pictureSize, top, height, color, spots } = window.CAR_TURN;
    const count = spots.length;
    const brush = canvas.getContext('2d');
    let theme = null;
    let packed = [];
    // Pictures come with the car in black; paint holds what a white body adds to each of them.
    let paint = null;
    let tint = null;
    let wantedTint = null;
    let tintedAt = 0;
    let batch = 0;
    let decoded = {};
    let decoding = {};
    let busy = 0;
    let angle = 0;
    let speed = 0;
    let heading = 1;
    let startAngle = 0;
    let cycleStart = 0;
    let last = 0;
    let touch = null;
    let shown = -1;

    const wrap = (n) => (n % count + count) % count;

    function distance(a, b) {
      const gap = Math.abs(a - b);
      return Math.min(gap, count - gap);
    }

    // One file with every picture of the theme; the old theme stays on screen until it arrives.
    function setTheme(name) {
      theme = name;
      const script = document.createElement('script');
      script.src = 'car/turn/' + name + '.js';
      script.onload = () => {
        script.remove();
        if (name !== theme) return;
        packed = window.CAR_PICTURES;
        delete window.CAR_PICTURES;
        startOver();
      };
      document.body.append(script);
    }

    function setColor(hex) {
      wantedTint = hex === color ? null : hex;
      if (!wantedTint || paint) return;
      paint = [];
      const script = document.createElement('script');
      script.src = 'car/turn/paint.js';
      script.onload = () => {
        script.remove();
        paint = window.CAR_PAINT;
        delete window.CAR_PAINT;
      };
      document.body.append(script);
    }

    // The last picture drawn stays on the canvas until the new ones are ready.
    function startOver() {
      batch++;
      Object.keys(decoded).forEach(forget);
      decoding = {};
      busy = 0;
    }

    function drop(picture) {
      if (picture.close) picture.close();
      else if (picture.getContext) picture.width = 0;
    }

    function forget(i) {
      drop(decoded[i]);
      delete decoded[i];
    }

    function painted(picture, layer) {
      const sheet = document.createElement('canvas');
      sheet.width = picture.width;
      sheet.height = picture.height;
      const ink = sheet.getContext('2d');
      ink.drawImage(layer, 0, 0);
      ink.globalCompositeOperation = 'multiply';
      ink.fillStyle = tint;
      ink.fillRect(0, 0, sheet.width, sheet.height);
      ink.globalCompositeOperation = 'lighter';
      ink.drawImage(picture, 0, 0);
      ink.globalCompositeOperation = 'destination-in';
      ink.drawImage(picture, 0, 0);
      drop(picture);
      drop(layer);
      return sheet;
    }

    function want(i, center) {
      if (busy >= DECODERS || decoded[i] || decoding[i]) return;
      const mine = batch;
      const keep = (picture) => {
        if (mine !== batch) {
          if (picture) drop(picture);
          return;
        }
        busy--;
        delete decoding[i];
        if (!picture) return;
        decoded[i] = picture;
        const keys = Object.keys(decoded);
        if (keys.length > KEPT) forget(keys.reduce((far, key) => (distance(+key, center) > distance(+far, center) ? key : far)));
      };
      decoding[i] = true;
      busy++;
      decode(packed[i], (picture) => {
        if (!picture || !tint || mine !== batch) keep(picture);
        else decode(paint[i], (layer) => keep(layer && mine === batch ? painted(picture, layer) : picture));
      });
    }

    // At most a few times per second: a finger on the colour bar asks for far more.
    function mixPaint(seconds) {
      if (wantedTint === tint || seconds - tintedAt < .15 || (wantedTint && !(paint && paint.length))) return;
      tint = wantedTint;
      tintedAt = seconds;
      startOver();
    }

    function prepare(center) {
      if (!packed.length) return;
      for (let i = 0; i <= AHEAD && busy < DECODERS; i++) {
        want(wrap(center + i * heading), center);
        if (i <= BEHIND) want(wrap(center - i * heading), center);
      }
    }

    // A slow decoder shows fewer pictures instead of stopping.
    function nearest(center) {
      for (let i = 0; i <= AHEAD; i++) {
        if (decoded[wrap(center - i * heading)]) return decoded[wrap(center - i * heading)];
        if (decoded[wrap(center + i * heading)]) return decoded[wrap(center + i * heading)];
      }
      return null;
    }

    function move(seconds) {
      // In thirtieths of a second, so that the speed is the same at any frame rate.
      const steps = Math.min(.2, seconds - last) * 30;
      last = seconds;
      if (touch) {
        cycleStart = 0;
        return;
      }
      if (Math.abs(speed) > .05) {
        angle += speed * steps;
        speed *= Math.pow(.93, steps);
        cycleStart = 0;
        return;
      }
      if (!cycleStart) {
        // Comes to rest on a picture, never between two.
        const rest = Math.round(angle);
        angle += (rest - angle) * Math.min(1, .15 * steps);
        if (Math.abs(rest - angle) > .01) return;
        startAngle = angle = wrap(rest);
        heading = 1;
        cycleStart = seconds + AFTER_TOUCH_SECONDS - REST_SECONDS;
      }
      const part = Math.min(1, Math.max(0, (seconds - cycleStart - REST_SECONDS) / TURN_SECONDS));
      angle = startAngle + count * part * part * (3 - 2 * part);
      if (part === 1) {
        startAngle = angle = wrap(Math.round(angle));
        cycleStart = seconds;
      }
    }

    // smooth mixes neighbour pictures, which moves the car even less than one picture at a time.
    function draw(seconds, smooth) {
      move(seconds);
      mixPaint(seconds);
      const frame = wrap(Math.round(angle));
      prepare(frame);
      const first = decoded[wrap(Math.floor(angle))];
      const second = decoded[wrap(Math.floor(angle) + 1)];
      const part = angle - Math.floor(angle);
      const mixed = smooth && first && second && part > .02 && part < .98;
      const picture = mixed ? first : nearest(frame);
      const size = Math.min(pictureSize, Math.round(canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 1.5)));
      if (!size || !picture) return;
      if (canvas.width !== size) canvas.width = canvas.height = size;
      const y = top * size;
      const tall = height * size;
      brush.globalCompositeOperation = 'source-over';
      brush.clearRect(0, y - 1, size, tall + 2);
      if (mixed) brush.globalAlpha = 1 - part;
      brush.drawImage(picture, 0, y, size, tall);
      if (mixed) {
        brush.globalCompositeOperation = 'lighter';
        brush.globalAlpha = part;
        brush.drawImage(second, 0, y, size, tall);
        brush.globalAlpha = 1;
      }

      // A soft light running over the body; source-atop keeps it off the background.
      const x = (seconds / SHINE_SECONDS % 1 * 2.2 - .6) * size;
      const shine = brush.createLinearGradient(x - size * .16, 0, x + size * .16, size * .12);
      shine.addColorStop(0, 'rgba(255,255,255,0)');
      shine.addColorStop(.5, 'rgba(255,255,255,.2)');
      shine.addColorStop(1, 'rgba(255,255,255,0)');
      brush.globalCompositeOperation = 'source-atop';
      brush.fillStyle = shine;
      brush.fillRect(Math.max(0, x - size * .25), y, size * .5, tall);

      canvas.style.transform = 'translateY(' + Math.sin(seconds * 1.3) * .5 + '%) rotate(' + Math.sin(seconds * .8) * .35 + 'deg)';
      if (frame === shown) return;
      shown = frame;
      onView(spots[frame].map((spot) => ({ x: spot[0], y: spot[1], scale: spot[2], strength: spot[3] })));
    }

    function release() {
      touch = null;
    }

    canvas.addEventListener('pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId);
      touch = { id: event.pointerId, x: event.clientX };
      speed = 0;
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!touch || touch.id !== event.pointerId) return;
      speed = (touch.x - event.clientX) / canvas.clientWidth * 4 / (2 * Math.PI) * count;
      if (speed) heading = speed > 0 ? 1 : -1;
      angle += speed;
      touch.x = event.clientX;
    });
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);

    return { setTheme, setColor, draw };
  }

  window.Turn = { start };
})();
